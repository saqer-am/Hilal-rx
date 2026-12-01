import os
import tempfile
from pathlib import Path


# Synthetic role sessions are explicitly enabled only for the test environment.
os.environ["HILAL_ENABLE_DEMO_AUTH"] = "1"

# Keep durable handoff tests isolated from a developer's local case database.
_case_db = Path(tempfile.gettempdir()) / f"hilal_cases_pytest_{os.getpid()}.sqlite3"
for suffix in ("", "-wal", "-shm"):
    Path(f"{_case_db}{suffix}").unlink(missing_ok=True)
os.environ["HILAL_CASE_DB"] = str(_case_db)
