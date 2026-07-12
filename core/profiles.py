"""
HILAL Rx - core/profiles.py

The drug constraint database and the verification gate.

THE ONE RULE IN THIS FILE:
    If a profile is not VERIFIED, the solver does not produce an actionable
    timetable. Full stop. This is enforced here, server-side, and tested.

Statuses
--------
VERIFIED         A pharmacist has signed off the rule against a named source.
                 Only these may produce an actionable schedule.
PHARMACIST_VERIFY  Scaffolded. Values are placeholders. MUST NOT SOLVE.
DEMO_SYNTHETIC   Illustrative values for the hackathon demo. Solves ONLY in
                 demo mode, and every output is stamped as unverified.

CODEX: do not invent clinical values. Scaffold with PHARMACIST_VERIFY and stop.
Saqer sources and verifies every rule. That database is the moat.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from enum import Enum
from pathlib import Path

PROFILE_DIR = Path(__file__).resolve().parent.parent / "data" / "profiles"


class Status(str, Enum):
    VERIFIED = "VERIFIED"
    PHARMACIST_VERIFY = "PHARMACIST_VERIFY"
    DEMO_SYNTHETIC = "DEMO_SYNTHETIC"


class FoodState(str, Enum):
    WITH_FOOD = "with_food"
    EMPTY_STOMACH = "empty_stomach"
    ANY = "any"


class UnverifiedProfileError(RuntimeError):
    """Raised when the solver is asked to act on an unverified rule."""


@dataclass
class Spacing:
    with_tag: str
    min_separation_h: float


@dataclass
class Profile:
    id: str
    name_en: str
    name_ar: str
    route: str                       # "oral" | "topical" | "injection" | ...
    doses_per_day: int

    # interval constraints (minutes)
    min_interval_min: int | None = None
    max_interval_min: int | None = None

    # food constraints
    food_state: FoodState = FoodState.ANY
    min_gap_after_food_min: int = 0    # empty_stomach: wait this long AFTER a meal
    min_gap_before_food_min: int = 0   # empty_stomach: finish this long BEFORE a meal

    # anchoring
    forced_anchor: str | None = None   # "iftar" | "suhoor" -> must sit at that meal
    preferred_window: str | None = None  # "early" | "late" -> soft objective only

    # risk
    fasting_hazard: str | None = None  # e.g. "hypoglycaemia" -> forces escalation
    tags: list[str] = field(default_factory=list)
    spacing_conflicts: list[Spacing] = field(default_factory=list)

    # provenance - MANDATORY
    status: Status = Status.PHARMACIST_VERIFY
    source_document: str = ""
    source_section: str = ""
    rule_version: str = "0.0"
    verified_by: str | None = None
    verified_at: str | None = None

    @property
    def is_oral(self) -> bool:
        return self.route == "oral"

    @property
    def escalates(self) -> bool:
        return self.fasting_hazard is not None or "narrow_therapeutic_index" in self.tags


def _parse(raw: dict) -> Profile:
    raw = dict(raw)
    raw["food_state"] = FoodState(raw.get("food_state", "any"))
    raw["status"] = Status(raw.get("status", "PHARMACIST_VERIFY"))
    raw["spacing_conflicts"] = [Spacing(**s) for s in raw.get("spacing_conflicts", [])]
    known = Profile.__dataclass_fields__.keys()
    return Profile(**{k: v for k, v in raw.items() if k in known})


def load_profiles(directory: Path | None = None) -> dict[str, Profile]:
    directory = directory or PROFILE_DIR
    out: dict[str, Profile] = {}
    for p in sorted(directory.glob("*.json")):
        prof = _parse(json.loads(p.read_text(encoding="utf-8")))
        out[prof.id] = prof
    return out


def gate(profiles: list[Profile], *, demo_mode: bool = False) -> None:
    """
    THE GATE. Enforced server-side, before any solve.

    Production: only VERIFIED profiles may solve.
    Demo mode:  DEMO_SYNTHETIC additionally permitted, output must be stamped.
    PHARMACIST_VERIFY never solves, in any mode.
    """
    allowed = {Status.VERIFIED}
    if demo_mode:
        allowed.add(Status.DEMO_SYNTHETIC)

    blocked = [p for p in profiles if p.status not in allowed]
    if blocked:
        raise UnverifiedProfileError(
            "Solver refused: unverified medication rules.\n"
            + "\n".join(f"  - {p.id}: status={p.status.value}" for p in blocked)
            + "\n\nPharmacist review required. HILAL does not act on unverified rules."
        )


def demo_stamp(profiles: list[Profile]) -> str | None:
    if any(p.status is Status.DEMO_SYNTHETIC for p in profiles):
        return (
            "DEMONSTRATION ONLY - synthetic constraint values, not clinically "
            "verified. Not for patient use."
        )
    return None
