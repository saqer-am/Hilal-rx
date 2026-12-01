"""
HILAL Rx - core/fixtures.py

Loads the preloaded demo fixtures.

WHY THIS EXISTS: the demo must NEVER depend on a live prayer-times API.
Prayer times and patients live in data/fixtures/ so the presentation is
reproducible and cannot break on stage.
"""

from __future__ import annotations

import json
from pathlib import Path

from .window import Window, build_window

FIXTURE_DIR = Path(__file__).resolve().parent.parent / "data" / "fixtures"


def _load(name: str) -> dict:
    return json.loads((FIXTURE_DIR / name).read_text(encoding="utf-8"))


def windows() -> dict:
    return {k: v for k, v in _load("windows.json").items() if not k.startswith("_")}


def patients() -> dict:
    return {k: v for k, v in _load("patients.json").items() if not k.startswith("_")}


def get_window(key: str = "riyadh_ramadan") -> Window:
    w = windows()[key]
    return build_window(w["iftar"], w["suhoor_end"])


def get_patient(key: str) -> dict:
    return patients()[key]
