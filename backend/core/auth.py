"""Persistent identities, sessions, and pharmacist verification for HILAL Rx."""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import sqlite3
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path


ROLES = {"PATIENT", "PHARMACIST", "CLINIC_ADMIN"}
PHARMACIST_VERIFICATION_STATES = {
    "NOT_SUBMITTED",
    "PENDING_REGISTER_CHECK",
    "VERIFIED",
    "REJECTED",
    "REVALIDATION_REQUIRED",
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: datetime | None = None) -> str:
    return (value or _now()).isoformat()


def _normalise_email(value: str) -> str:
    return value.strip().casefold()


def _hash_password(password: str, salt: bytes | None = None) -> tuple[str, str]:
    if len(password) < 10:
        raise ValueError("password must contain at least 10 characters")
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 210_000)
    return salt.hex(), digest.hex()


class AuthStore:
    def __init__(self, path: str | Path):
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._db = sqlite3.connect(self.path, check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._create_schema()

    def _create_schema(self) -> None:
        with self._lock, self._db:
            self._db.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    email TEXT NOT NULL UNIQUE,
                    password_salt TEXT,
                    password_hash TEXT,
                    role TEXT NOT NULL,
                    legal_name TEXT NOT NULL DEFAULT '',
                    organisation_id TEXT,
                    email_verified INTEGER NOT NULL DEFAULT 0,
                    account_status TEXT NOT NULL DEFAULT 'ACTIVE',
                    demo_account INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS pharmacist_verifications (
                    user_id TEXT PRIMARY KEY,
                    jurisdiction TEXT NOT NULL,
                    regulator_name TEXT NOT NULL,
                    registration_number TEXT NOT NULL,
                    workplace_email TEXT NOT NULL,
                    status TEXT NOT NULL,
                    method TEXT,
                    checked_by_user_id TEXT,
                    checked_at TEXT,
                    expires_at TEXT,
                    evidence_note TEXT NOT NULL DEFAULT '',
                    prescribing_authority INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY(user_id) REFERENCES users(id)
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL,
                    revoked_at TEXT,
                    FOREIGN KEY(user_id) REFERENCES users(id)
                );
                CREATE TABLE IF NOT EXISTS auth_audit (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    actor_user_id TEXT,
                    action TEXT NOT NULL,
                    target_user_id TEXT,
                    detail TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );
                CREATE UNIQUE INDEX IF NOT EXISTS idx_regulator_registration
                ON pharmacist_verifications(jurisdiction, registration_number);
                """
            )

    def close(self) -> None:
        self._db.close()

    def _audit(
        self,
        action: str,
        *,
        actor_user_id: str | None = None,
        target_user_id: str | None = None,
        detail: dict | str = "",
    ) -> None:
        payload = json.dumps(detail, sort_keys=True) if isinstance(detail, dict) else detail
        self._db.execute(
            "INSERT INTO auth_audit(actor_user_id, action, target_user_id, detail, created_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (actor_user_id, action, target_user_id, payload, _iso()),
        )

    def create_user(
        self,
        *,
        email: str,
        password: str,
        role: str,
        legal_name: str = "",
        organisation_id: str | None = None,
    ) -> dict:
        role = role.upper()
        if role not in {"PATIENT", "PHARMACIST"}:
            raise ValueError("public registration supports patient or pharmacist accounts")
        email = _normalise_email(email)
        if "@" not in email:
            raise ValueError("a valid email address is required")
        salt, digest = _hash_password(password)
        user_id = secrets.token_urlsafe(12)
        with self._lock, self._db:
            try:
                self._db.execute(
                    "INSERT INTO users(id,email,password_salt,password_hash,role,legal_name,"
                    "organisation_id,created_at) VALUES (?,?,?,?,?,?,?,?)",
                    (
                        user_id,
                        email,
                        salt,
                        digest,
                        role,
                        legal_name.strip(),
                        organisation_id,
                        _iso(),
                    ),
                )
            except sqlite3.IntegrityError as exc:
                raise ValueError("an account already exists for this email") from exc
            self._audit("ACCOUNT_CREATED", target_user_id=user_id, detail={"role": role})
        return self.get_user(user_id)

    def authenticate(self, email: str, password: str) -> dict | None:
        with self._lock:
            row = self._db.execute(
                "SELECT * FROM users WHERE email = ?", (_normalise_email(email),)
            ).fetchone()
        if not row or not row["password_salt"] or row["account_status"] != "ACTIVE":
            return None
        _, candidate = _hash_password(password, bytes.fromhex(row["password_salt"]))
        if not hmac.compare_digest(candidate, row["password_hash"]):
            return None
        return self.get_user(row["id"])

    def create_session(self, user_id: str, *, hours: int = 12) -> tuple[str, str]:
        self.get_user(user_id)
        token = secrets.token_urlsafe(40)
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        expires_at = _now() + timedelta(hours=hours)
        with self._lock, self._db:
            self._db.execute(
                "INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)",
                (token_hash, user_id, _iso(), _iso(expires_at)),
            )
            self._audit("SESSION_CREATED", actor_user_id=user_id, target_user_id=user_id)
        return token, _iso(expires_at)

    def revoke_session(self, token: str) -> None:
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        with self._lock, self._db:
            row = self._db.execute(
                "SELECT user_id FROM sessions WHERE token_hash = ?", (token_hash,)
            ).fetchone()
            self._db.execute(
                "UPDATE sessions SET revoked_at = ? WHERE token_hash = ?", (_iso(), token_hash)
            )
            if row:
                self._audit(
                    "SESSION_REVOKED",
                    actor_user_id=row["user_id"],
                    target_user_id=row["user_id"],
                )

    def user_for_token(self, token: str) -> dict | None:
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        with self._lock:
            row = self._db.execute(
                "SELECT user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?",
                (token_hash,),
            ).fetchone()
        if not row or row["revoked_at"]:
            return None
        try:
            expires_at = datetime.fromisoformat(row["expires_at"])
        except ValueError:
            return None
        if _now() >= expires_at:
            return None
        user = self.get_user(row["user_id"])
        return user if user["account_status"] == "ACTIVE" else None

    def get_user(self, user_id: str) -> dict:
        with self._lock:
            row = self._db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row:
                raise KeyError("no such user")
            verification = self._db.execute(
                "SELECT * FROM pharmacist_verifications WHERE user_id = ?", (user_id,)
            ).fetchone()
        result = {
            "id": row["id"],
            "email": row["email"],
            "role": row["role"],
            "legal_name": row["legal_name"],
            "organisation_id": row["organisation_id"],
            "email_verified": bool(row["email_verified"]),
            "account_status": row["account_status"],
            "demo_account": bool(row["demo_account"]),
            "created_at": row["created_at"],
            "pharmacist_verification": None,
        }
        if verification:
            result["pharmacist_verification"] = {
                "jurisdiction": verification["jurisdiction"],
                "regulator_name": verification["regulator_name"],
                "registration_number": verification["registration_number"],
                "workplace_email": verification["workplace_email"],
                "status": verification["status"],
                "method": verification["method"],
                "checked_at": verification["checked_at"],
                "expires_at": verification["expires_at"],
                "evidence_note": verification["evidence_note"],
                "prescribing_authority": bool(verification["prescribing_authority"]),
            }
        elif row["role"] == "PHARMACIST":
            result["pharmacist_verification"] = {"status": "NOT_SUBMITTED"}
        return result

    def apply_for_pharmacist_verification(
        self,
        user_id: str,
        *,
        legal_name: str,
        jurisdiction: str,
        registration_number: str,
        workplace_email: str,
        organisation_id: str,
    ) -> dict:
        user = self.get_user(user_id)
        if user["role"] != "PHARMACIST":
            raise ValueError("only pharmacist accounts can submit this verification")
        jurisdiction = jurisdiction.upper()
        regulators = {"GB": "GPhC", "NI": "PSNI", "SA": "SCFHS"}
        if jurisdiction not in regulators:
            raise ValueError("jurisdiction must be GB, NI, or SA")
        if not legal_name.strip() or not registration_number.strip():
            raise ValueError("legal name and registration number are required")
        workplace_email = _normalise_email(workplace_email)
        if "@" not in workplace_email:
            raise ValueError("a valid workplace email is required")
        with self._lock, self._db:
            self._db.execute(
                "UPDATE users SET legal_name=?, organisation_id=? WHERE id=?",
                (legal_name.strip(), organisation_id.strip(), user_id),
            )
            try:
                self._db.execute(
                    """INSERT INTO pharmacist_verifications(
                        user_id,jurisdiction,regulator_name,registration_number,
                        workplace_email,status,evidence_note
                    ) VALUES (?,?,?,?,?,'PENDING_REGISTER_CHECK','')
                    ON CONFLICT(user_id) DO UPDATE SET
                        jurisdiction=excluded.jurisdiction,
                        regulator_name=excluded.regulator_name,
                        registration_number=excluded.registration_number,
                        workplace_email=excluded.workplace_email,
                        status='PENDING_REGISTER_CHECK', method=NULL,
                        checked_by_user_id=NULL, checked_at=NULL, expires_at=NULL,
                        evidence_note='', prescribing_authority=0""",
                    (
                        user_id,
                        jurisdiction,
                        regulators[jurisdiction],
                        registration_number.strip().upper(),
                        workplace_email,
                    ),
                )
            except sqlite3.IntegrityError as exc:
                raise ValueError("this professional registration is already in use") from exc
            self._audit(
                "PHARMACIST_VERIFICATION_SUBMITTED",
                actor_user_id=user_id,
                target_user_id=user_id,
                detail={"jurisdiction": jurisdiction, "regulator": regulators[jurisdiction]},
            )
        return self.get_user(user_id)

    def pending_pharmacists(self) -> list[dict]:
        with self._lock:
            rows = self._db.execute(
                "SELECT user_id FROM pharmacist_verifications "
                "WHERE status='PENDING_REGISTER_CHECK' ORDER BY user_id"
            ).fetchall()
        return [self.get_user(row["user_id"]) for row in rows]

    def decide_pharmacist_verification(
        self,
        user_id: str,
        *,
        admin_user_id: str,
        approved: bool,
        legal_name_match: bool,
        profession_match: bool,
        registration_active: bool,
        workplace_email_checked: bool,
        prescribing_authority: bool,
        evidence_note: str,
        validity_days: int = 365,
    ) -> dict:
        target = self.get_user(user_id)
        if target["role"] != "PHARMACIST" or not target["pharmacist_verification"]:
            raise ValueError("no pharmacist verification application exists")
        checks = {
            "legal_name_match": legal_name_match,
            "profession_match": profession_match,
            "registration_active": registration_active,
            "workplace_email_checked": workplace_email_checked,
        }
        passed = approved and all(checks.values())
        status = "VERIFIED" if passed else "REJECTED"
        expires_at = _iso(_now() + timedelta(days=validity_days)) if passed else None
        with self._lock, self._db:
            self._db.execute(
                """UPDATE pharmacist_verifications SET status=?, method='MANUAL_REGISTER_CHECK',
                    checked_by_user_id=?, checked_at=?, expires_at=?, evidence_note=?,
                    prescribing_authority=? WHERE user_id=?""",
                (
                    status,
                    admin_user_id,
                    _iso(),
                    expires_at,
                    evidence_note.strip(),
                    int(passed and prescribing_authority),
                    user_id,
                ),
            )
            if passed:
                self._db.execute("UPDATE users SET email_verified=1 WHERE id=?", (user_id,))
            self._audit(
                f"PHARMACIST_{status}",
                actor_user_id=admin_user_id,
                target_user_id=user_id,
                detail={**checks, "prescribing_authority": prescribing_authority},
            )
        return self.get_user(user_id)

    def ensure_demo_user(self, role: str) -> dict:
        role = role.upper()
        demo = {
            "PATIENT": ("patient@demo.hilal.local", "Demo Patient", None),
            "PHARMACIST": (
                "pharmacist@demo.hilal.local",
                "Dr Rayan Al-Anezi",
                "demo-pharmacy",
            ),
            "CLINIC_ADMIN": ("admin@demo.hilal.local", "HILAL Demo Administrator", "demo-pharmacy"),
        }
        if role not in demo:
            raise ValueError("unknown demo role")
        email, legal_name, organisation_id = demo[role]
        with self._lock, self._db:
            row = self._db.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
            if row:
                self._db.execute(
                    "UPDATE users SET legal_name=?, organisation_id=? WHERE id=?",
                    (legal_name, organisation_id, row["id"]),
                )
                if role == "PHARMACIST":
                    self._db.execute(
                        "UPDATE pharmacist_verifications SET workplace_email=? WHERE user_id=?",
                        ("rayan@demo-pharmacy.hilal.local", row["id"]),
                    )
                return self.get_user(row["id"])
            user_id = secrets.token_urlsafe(12)
            self._db.execute(
                """INSERT INTO users(
                    id,email,role,legal_name,organisation_id,email_verified,
                    account_status,demo_account,created_at
                ) VALUES (?,?,?,?,?,1,'ACTIVE',1,?)""",
                (user_id, email, role, legal_name, organisation_id, _iso()),
            )
            if role == "PHARMACIST":
                self._db.execute(
                    """INSERT INTO pharmacist_verifications(
                        user_id,jurisdiction,regulator_name,registration_number,
                        workplace_email,status,method,checked_at,expires_at,
                        evidence_note,prescribing_authority
                    ) VALUES (?,?,?,?,?,'VERIFIED','DEMONSTRATION_RECORD',?,?,?,0)""",
                    (
                        user_id,
                        "GB",
                        "GPhC",
                        "DEMO-2072027",
                        "rayan@demo-pharmacy.hilal.local",
                        _iso(),
                        _iso(_now() + timedelta(days=3650)),
                        "Synthetic registration used only to demonstrate role enforcement.",
                    ),
                )
            self._audit("DEMO_ACCOUNT_CREATED", target_user_id=user_id, detail={"role": role})
        return self.get_user(user_id)


def pharmacist_is_verified(user: dict) -> bool:
    verification = user.get("pharmacist_verification") or {}
    if user.get("role") != "PHARMACIST" or verification.get("status") != "VERIFIED":
        return False
    expires_at = verification.get("expires_at")
    if not expires_at:
        return False
    try:
        return datetime.fromisoformat(expires_at) > _now()
    except ValueError:
        return False
