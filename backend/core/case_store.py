"""Durable storage for HILAL patient-to-pharmacist handoffs.

The solver remains deterministic and in-memory while it runs. This store only
serialises completed solver output and the surrounding review state so a
process restart cannot orphan a case that a patient has already submitted.
"""

from __future__ import annotations

import json
import os
import sqlite3
from dataclasses import asdict
from pathlib import Path

from .profiles import FoodState, Profile, Spacing, Status
from .solve import Dose, SolveResult


DEFAULT_DB = Path(__file__).resolve().parent.parent / "data" / "hilal_cases.sqlite3"


def _profile_to_dict(profile: Profile) -> dict:
    payload = asdict(profile)
    payload["food_state"] = profile.food_state.value
    payload["status"] = profile.status.value
    return payload


def _profile_from_dict(payload: dict) -> Profile:
    data = dict(payload)
    data["food_state"] = FoodState(data.get("food_state", FoodState.ANY.value))
    data["status"] = Status(data.get("status", Status.PHARMACIST_VERIFY.value))
    data["spacing_conflicts"] = [
        item if isinstance(item, Spacing) else Spacing(**item)
        for item in data.get("spacing_conflicts", [])
    ]
    return Profile(**data)


def _result_to_dict(result: SolveResult) -> dict:
    return asdict(result)


def _result_from_dict(payload: dict) -> SolveResult:
    data = dict(payload)
    data["schedule"] = [
        item if isinstance(item, Dose) else Dose(**item)
        for item in data.get("schedule", [])
    ]
    return SolveResult(**data)


def encode_case(case: dict) -> str:
    payload = dict(case)
    payload["profiles"] = {
        profile_id: _profile_to_dict(profile)
        for profile_id, profile in case.get("profiles", {}).items()
    }
    payload["result"] = _result_to_dict(case["result"])
    return json.dumps(payload, ensure_ascii=True, separators=(",", ":"))


def decode_case(payload: str) -> dict:
    data = json.loads(payload)
    data["profiles"] = {
        profile_id: _profile_from_dict(profile)
        for profile_id, profile in data.get("profiles", {}).items()
    }
    data["result"] = _result_from_dict(data["result"])
    return data


class CaseStore:
    def __init__(self, path: str | Path | None = None) -> None:
        configured = path or os.getenv("HILAL_CASE_DB") or DEFAULT_DB
        self.path = Path(configured)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._initialise()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=10)
        connection.execute("PRAGMA journal_mode=WAL")
        connection.execute("PRAGMA synchronous=NORMAL")
        return connection

    def _initialise(self) -> None:
        with self._connect() as connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS cases (
                    case_id TEXT PRIMARY KEY,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """
            )

    def load_all(self) -> dict[str, dict]:
        with self._connect() as connection:
            rows = connection.execute("SELECT case_id, payload FROM cases").fetchall()
        return {case_id: decode_case(payload) for case_id, payload in rows}

    def save(self, case: dict) -> None:
        payload = encode_case(case)
        with self._connect() as connection:
            connection.execute(
                """
                INSERT INTO cases(case_id, payload, updated_at)
                VALUES (?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(case_id) DO UPDATE SET
                    payload = excluded.payload,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (case["case_id"], payload),
            )

    def delete(self, case_id: str) -> None:
        with self._connect() as connection:
            connection.execute("DELETE FROM cases WHERE case_id = ?", (case_id,))

    def clear(self) -> None:
        with self._connect() as connection:
            connection.execute("DELETE FROM cases")

    def ping(self) -> dict:
        with self._connect() as connection:
            connection.execute("SELECT 1").fetchone()
            mode_row = connection.execute("PRAGMA journal_mode").fetchone()
            journal_mode = str(mode_row[0]).lower() if mode_row else "unknown"
        return {"ok": True, "journal_mode": journal_mode}
