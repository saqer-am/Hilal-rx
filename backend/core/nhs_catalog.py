"""Offline NHS dm+d catalogue import and search.

dm+d identifies products used by the NHS. It does not provide clinical
decision support, so imported rows are display/search data only and never
become HILAL solver constraints.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import BinaryIO


ROOT = Path(__file__).resolve().parent.parent
NHS_DMD_DB_PATH = ROOT / "data" / "nhs_dmd.sqlite3"
NHS_DMD_SOURCE_URL = (
    "https://www.nhsbsa.nhs.uk/pharmacies-gp-practices-and-appliance-"
    "contractors/nhs-dictionary-medicines-and-devices-dmd"
)
NHS_TRUD_API_DOCS = (
    "https://digital.nhs.uk/developer/api-catalogue/"
    "technology-reference-update-distribution-api"
)
NHS_TRUD_ITEM_ID = 24

_CONCEPT_CLASSES = ("VTM", "VMP", "VMPP", "AMP", "AMPP")
_ID_TAGS = {
    "VTM": "VTMID",
    "VMP": "VPID",
    "VMPP": "VPPID",
    "AMP": "APID",
    "AMPP": "APPID",
}
_FILE_CLASS = re.compile(r"(?:^|/)f_(vtm|vmp|vmpp|amp|ampp)2_.*\.xml$", re.I)


class NhsDmdError(RuntimeError):
    """Raised when an official dm+d release cannot be imported safely."""


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1].upper()


def _normalise_search(value: str) -> str:
    return " ".join(value.casefold().split())


def _direct_text(element: ET.Element) -> dict[str, str]:
    values: dict[str, str] = {}
    for child in element:
        text = (child.text or "").strip()
        if text:
            values[_local_name(child.tag)] = text
    return values


def iter_xml_records(stream: BinaryIO, concept_class: str) -> Iterator[dict]:
    """Stream one dm+d concept-class XML file without retaining the tree."""

    concept_class = concept_class.upper()
    if concept_class not in _ID_TAGS:
        raise NhsDmdError(f"unsupported dm+d concept class: {concept_class}")

    id_tag = _ID_TAGS[concept_class]
    element_stack: list[ET.Element] = []
    for event, element in ET.iterparse(stream, events=("start", "end")):
        if event == "start":
            element_stack.append(element)
            continue

        if _local_name(element.tag) == concept_class:
            values = _direct_text(element)
            code = values.get(id_tag, "")
            name = values.get("NM") or values.get("DESC") or values.get("ABBREVNM")
            if code and name:
                yield {
                    "dmd_id": code,
                    "name": name,
                    "name_normalized": _normalise_search(name),
                    "concept_class": concept_class,
                    "vtm_id": values.get("VTMID", ""),
                    "vmp_id": values.get("VPID", ""),
                    "vmpp_id": values.get("VPPID", ""),
                    "amp_id": values.get("APID", ""),
                    "supplier_id": values.get("SUPPCD", ""),
                    "source_status": "NHS_DMD",
                }
            element.clear()
            if len(element_stack) > 1:
                element_stack[-2].remove(element)
        element_stack.pop()


def iter_archive_records(
    archive_path: Path, *, classes: Iterable[str] = _CONCEPT_CLASSES
) -> Iterator[dict]:
    """Yield all selected concept records from an official dm+d ZIP release."""

    selected = {item.upper() for item in classes}
    unknown = selected - set(_CONCEPT_CLASSES)
    if unknown:
        raise NhsDmdError(f"unsupported dm+d concept classes: {sorted(unknown)}")

    try:
        archive = zipfile.ZipFile(archive_path)
    except (OSError, zipfile.BadZipFile) as exc:
        raise NhsDmdError("dm+d archive is not a readable ZIP file") from exc

    matched = 0
    with archive:
        for member in archive.infolist():
            match = _FILE_CLASS.search(member.filename.replace("\\", "/"))
            if not match:
                continue
            concept_class = match.group(1).upper()
            if concept_class not in selected:
                continue
            matched += 1
            with archive.open(member) as stream:
                yield from iter_xml_records(stream, concept_class)

    if not matched:
        raise NhsDmdError(
            "dm+d archive contains none of the expected VTM/VMP/VMPP/AMP/AMPP XML files"
        )


def _create_schema(connection: sqlite3.Connection) -> bool:
    connection.executescript(
        """
        PRAGMA journal_mode=DELETE;
        PRAGMA synchronous=NORMAL;
        CREATE TABLE medicines (
            dmd_id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            name_normalized TEXT NOT NULL,
            concept_class TEXT NOT NULL,
            vtm_id TEXT NOT NULL DEFAULT '',
            vmp_id TEXT NOT NULL DEFAULT '',
            vmpp_id TEXT NOT NULL DEFAULT '',
            amp_id TEXT NOT NULL DEFAULT '',
            supplier_id TEXT NOT NULL DEFAULT '',
            source_status TEXT NOT NULL
        );
        CREATE INDEX medicines_name_prefix ON medicines(name_normalized);
        CREATE INDEX medicines_class ON medicines(concept_class);
        CREATE TABLE metadata (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        """
    )
    try:
        connection.execute(
            "CREATE VIRTUAL TABLE medicines_fts USING fts5("
            "dmd_id UNINDEXED, name, tokenize='unicode61')"
        )
    except sqlite3.OperationalError:
        return False
    return True


def build_database(
    records: Iterable[dict],
    destination: Path = NHS_DMD_DB_PATH,
    *,
    metadata: Mapping[str, object] | None = None,
) -> dict:
    """Build an atomic SQLite search cache from streamed dm+d records."""

    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temp_handle = tempfile.NamedTemporaryFile(
        prefix=f"{destination.stem}-", suffix=".sqlite3", dir=destination.parent, delete=False
    )
    temp_path = Path(temp_handle.name)
    temp_handle.close()
    count = 0
    class_counts = {name: 0 for name in _CONCEPT_CLASSES}

    try:
        connection = sqlite3.connect(temp_path)
        try:
            fts_enabled = _create_schema(connection)
            insert_sql = (
                "INSERT OR REPLACE INTO medicines "
                "(dmd_id, name, name_normalized, concept_class, vtm_id, vmp_id, "
                "vmpp_id, amp_id, supplier_id, source_status) "
                "VALUES (:dmd_id, :name, :name_normalized, :concept_class, :vtm_id, "
                ":vmp_id, :vmpp_id, :amp_id, :supplier_id, :source_status)"
            )
            fts_sql = "INSERT INTO medicines_fts (dmd_id, name) VALUES (?, ?)"
            for record in records:
                connection.execute(insert_sql, record)
                if fts_enabled:
                    connection.execute(fts_sql, (record["dmd_id"], record["name"]))
                count += 1
                concept_class = record["concept_class"]
                class_counts[concept_class] = class_counts.get(concept_class, 0) + 1
                if count % 10_000 == 0:
                    connection.commit()

            if count == 0:
                raise NhsDmdError("dm+d release produced no searchable records")

            imported_at = datetime.now(timezone.utc).isoformat()
            values = {
                "source": "NHS dictionary of medicines and devices (dm+d)",
                "source_url": NHS_DMD_SOURCE_URL,
                "imported_at": imported_at,
                "count": count,
                "class_counts": class_counts,
                "fts_enabled": fts_enabled,
                **dict(metadata or {}),
            }
            connection.executemany(
                "INSERT OR REPLACE INTO metadata (key, value) VALUES (?, ?)",
                ((key, json.dumps(value, ensure_ascii=False)) for key, value in values.items()),
            )
            connection.commit()
        finally:
            connection.close()
        os.replace(temp_path, destination)
    except Exception:
        temp_path.unlink(missing_ok=True)
        raise

    return {
        "count": count,
        "class_counts": class_counts,
        "database": str(destination),
        "size_bytes": destination.stat().st_size,
    }


def import_archive(
    archive_path: Path,
    destination: Path = NHS_DMD_DB_PATH,
    *,
    classes: Iterable[str] = _CONCEPT_CLASSES,
    metadata: Mapping[str, object] | None = None,
) -> dict:
    return build_database(
        iter_archive_records(Path(archive_path), classes=classes),
        destination,
        metadata=metadata,
    )


@dataclass(frozen=True)
class TrudConfig:
    api_key: str
    item_id: int = NHS_TRUD_ITEM_ID
    timeout_seconds: int = 120

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> "TrudConfig":
        values = env if env is not None else os.environ
        api_key = values.get("TRUD_API_KEY", "").strip()
        if not api_key:
            raise NhsDmdError(
                "TRUD_API_KEY is required. Create a free NHS TRUD account, "
                "subscribe to NHSBSA dm+d item 24, accept the OGL, and put "
                "the API key in deployment secrets."
            )
        try:
            item_id = int(values.get("NHS_DMD_TRUD_ITEM", str(NHS_TRUD_ITEM_ID)))
            timeout = int(values.get("NHS_DMD_TIMEOUT_SECONDS", "120"))
        except ValueError as exc:
            raise NhsDmdError("NHS dm+d item and timeout settings must be integers") from exc
        return cls(api_key=api_key, item_id=item_id, timeout_seconds=timeout)


def _request_json(url: str, *, timeout: int) -> dict:
    request = urllib.request.Request(
        url,
        headers={"Accept": "application/json", "User-Agent": "HILAL-Rx/1.0"},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as exc:
        raise NhsDmdError(
            "NHS TRUD release lookup failed. Check the API key and item 24 subscription."
        ) from exc


def _release_metadata(payload: dict) -> tuple[str, dict]:
    releases = payload.get("releases")
    if not isinstance(releases, list) or not releases:
        raise NhsDmdError(
            "NHS TRUD returned no dm+d release. Confirm item 24 is subscribed."
        )
    release = releases[0]
    archive_url = release.get("archiveFileUrl")
    if not isinstance(archive_url, str):
        raise NhsDmdError("NHS TRUD release has no archive download URL")
    parsed = urllib.parse.urlparse(archive_url)
    if parsed.scheme != "https" or parsed.hostname not in {
        "isd.digital.nhs.uk",
        "digital.nhs.uk",
    }:
        raise NhsDmdError("NHS TRUD returned an unexpected archive host")
    metadata = {
        "release_id": release.get("id"),
        "release_name": release.get("name"),
        "release_date": release.get("releaseDate"),
        "archive_sha256": (
            release.get("archiveFileSha256")
            or release.get("archiveFileHash")
            or release.get("sha256Hash")
        ),
    }
    return archive_url, metadata


def download_latest_release(config: TrudConfig) -> tuple[Path, dict]:
    """Download the latest subscribed item 24 archive to a temporary file."""

    releases_url = (
        "https://isd.digital.nhs.uk/trud/api/v1/keys/"
        f"{urllib.parse.quote(config.api_key, safe='')}/items/{config.item_id}/releases?latest"
    )
    archive_url, metadata = _release_metadata(
        _request_json(releases_url, timeout=config.timeout_seconds)
    )
    handle = tempfile.NamedTemporaryFile(prefix="nhs-dmd-", suffix=".zip", delete=False)
    archive_path = Path(handle.name)
    digest = hashlib.sha256()
    request = urllib.request.Request(archive_url, headers={"User-Agent": "HILAL-Rx/1.0"})
    try:
        with handle:
            with urllib.request.urlopen(request, timeout=config.timeout_seconds) as response:
                while chunk := response.read(1024 * 1024):
                    handle.write(chunk)
                    digest.update(chunk)
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError) as exc:
        archive_path.unlink(missing_ok=True)
        raise NhsDmdError(
            "NHS dm+d download failed. Check the TRUD key and item 24 subscription."
        ) from exc

    expected_hash = metadata.get("archive_sha256")
    actual_hash = digest.hexdigest()
    if expected_hash and str(expected_hash).casefold() != actual_hash.casefold():
        archive_path.unlink(missing_ok=True)
        raise NhsDmdError("NHS dm+d archive failed its SHA-256 integrity check")
    metadata["download_sha256"] = actual_hash
    return archive_path, metadata


class NhsDmdCache:
    """Read-only access to the generated dm+d SQLite search database."""

    def __init__(self, path: Path = NHS_DMD_DB_PATH):
        self.path = Path(path)

    def _connect(self) -> sqlite3.Connection:
        uri = f"file:{self.path.resolve().as_posix()}?mode=ro"
        connection = sqlite3.connect(uri, uri=True)
        connection.row_factory = sqlite3.Row
        return connection

    def _metadata(self, connection: sqlite3.Connection) -> dict:
        rows = connection.execute("SELECT key, value FROM metadata").fetchall()
        return {row["key"]: json.loads(row["value"]) for row in rows}

    def status(self) -> dict:
        base = {
            "ready": False,
            "count": 0,
            "source": "NHS dictionary of medicines and devices (dm+d)",
            "source_url": NHS_DMD_SOURCE_URL,
            "trud_documentation": NHS_TRUD_API_DOCS,
        }
        if not self.path.exists():
            return base
        try:
            with self._connect() as connection:
                metadata = self._metadata(connection)
                count = connection.execute("SELECT COUNT(*) FROM medicines").fetchone()[0]
        except (sqlite3.DatabaseError, OSError):
            return {**base, "error": "NHS dm+d cache is unreadable"}
        return {
            **base,
            "ready": count > 0,
            "count": count,
            "release": metadata.get("release_name"),
            "release_date": metadata.get("release_date"),
            "imported_at": metadata.get("imported_at"),
            "class_counts": metadata.get("class_counts", {}),
        }

    def search(self, query: str, *, limit: int) -> list[dict]:
        if not self.path.exists():
            return []
        normalised = _normalise_search(query)
        if not normalised:
            return []
        try:
            with self._connect() as connection:
                exact = connection.execute(
                    "SELECT * FROM medicines WHERE dmd_id = ?", (normalised,)
                ).fetchone()
                if exact:
                    return [dict(exact)]
                has_fts = bool(
                    connection.execute(
                        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='medicines_fts'"
                    ).fetchone()
                )
                if has_fts:
                    tokens = [f'"{token.replace(chr(34), chr(34) * 2)}"*' for token in normalised.split()]
                    expression = " AND ".join(tokens)
                    rows = connection.execute(
                        "SELECT m.* FROM medicines_fts f "
                        "JOIN medicines m ON m.dmd_id = f.dmd_id "
                        "WHERE medicines_fts MATCH ? "
                        "ORDER BY CASE WHEN m.name_normalized LIKE ? THEN 0 ELSE 1 END, "
                        "bm25(medicines_fts), length(m.name), m.name LIMIT ?",
                        (expression, f"{normalised}%", limit),
                    ).fetchall()
                else:
                    rows = connection.execute(
                        "SELECT * FROM medicines WHERE name_normalized LIKE ? OR dmd_id = ? "
                        "ORDER BY CASE WHEN name_normalized LIKE ? THEN 0 ELSE 1 END, "
                        "length(name), name LIMIT ?",
                        (f"%{normalised}%", normalised, f"{normalised}%", limit),
                    ).fetchall()
        except (sqlite3.DatabaseError, OSError):
            return []
        return [dict(row) for row in rows]

    def get(self, medicine_id: str) -> dict | None:
        if not self.path.exists():
            return None
        code = medicine_id.removeprefix("nhs-dmd:")
        if not code:
            return None
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT * FROM medicines WHERE dmd_id = ?", (code,)
                ).fetchone()
        except (sqlite3.DatabaseError, OSError):
            return None
        return dict(row) if row else None
