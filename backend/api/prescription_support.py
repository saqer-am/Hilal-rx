"""Structured prescription constraints for catalogue-only medicines.

Free text never enters the solver. Only fields the patient explicitly confirms
were copied from a current prescription or dispensing label become an
ephemeral profile. This lets HILAL schedule any catalogue medicine without
pretending that dm+d identity data contains clinical timing rules.
"""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from core.profiles import FoodState, Profile, Status


class PrescriptionRuleIn(BaseModel):
    catalogue_id: str = Field(min_length=1, max_length=200)
    base_profile_id: str | None = Field(default=None, max_length=200)
    display_name: str = Field(min_length=2, max_length=240)
    route: str = Field(default="oral", max_length=80)
    doses_per_day: int = Field(ge=1, le=12)
    minimum_spacing_min: int | None = Field(default=None, ge=15, le=1439)
    food_timing: Literal["none", "with_food", "iftar", "suhoor"] = "none"
    confirmed_from_current_prescription: bool = False

    @field_validator("catalogue_id", "display_name", "route")
    @classmethod
    def trim_text(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def validate_recorded_rule(self):
        if not self.confirmed_from_current_prescription:
            raise ValueError(
                "confirm that the timing rule was copied from the current "
                "prescription or dispensing label"
            )
        if self.minimum_spacing_min is not None and self.doses_per_day < 2:
            raise ValueError("minimum spacing requires at least two doses per day")
        if (
            self.minimum_spacing_min is None
            and self.food_timing == "none"
            and self.base_profile_id is None
        ):
            raise ValueError("record at least one structured timing instruction")
        if self.food_timing != "none" and self.normalized_route != "oral":
            raise ValueError("meal timing can be recorded only for an oral medicine")
        return self

    @property
    def normalized_route(self) -> str:
        route = self.route.casefold().replace("_", " ").strip()
        return "oral" if route in {"oral", "by mouth"} else route or "unknown"

    @property
    def profile_id(self) -> str:
        digest = hashlib.sha256(self.catalogue_id.encode("utf-8")).hexdigest()[:16]
        return f"prescription_{digest}"

    def to_profile(self, base: Profile | None = None) -> Profile:
        if self.food_timing == "none":
            food_state = base.food_state if base else FoodState.ANY
            anchor = base.forced_anchor if base else None
        else:
            food_state = FoodState.WITH_FOOD
            anchor = self.food_timing if self.food_timing in {"iftar", "suhoor"} else None
        recorded_at = datetime.now(timezone.utc).isoformat()
        source_document = "Current prescription or dispensing label"
        source_section = "Patient-confirmed frequency and timing instructions"
        if base:
            source_document += f"; remaining timing facts: {base.source_document}"
            source_section += f"; {base.source_section}"
        return Profile(
            id=self.profile_id,
            name_en=self.display_name,
            name_ar="",
            route=base.route if base else self.normalized_route,
            doses_per_day=self.doses_per_day,
            min_interval_min=(
                self.minimum_spacing_min
                if self.minimum_spacing_min is not None
                else base.min_interval_min if base else None
            ),
            max_interval_min=base.max_interval_min if base else None,
            food_state=food_state,
            min_gap_after_food_min=base.min_gap_after_food_min if base else 0,
            min_gap_before_food_min=base.min_gap_before_food_min if base else 0,
            forced_anchor=anchor,
            preferred_window=base.preferred_window if base else None,
            fasting_hazard=base.fasting_hazard if base else None,
            tags=list(base.tags) if base else [],
            spacing_conflicts=list(base.spacing_conflicts) if base else [],
            status=Status.PRESCRIPTION_RECORDED,
            source_document=source_document,
            source_section=source_section,
            rule_version="prescription-entry-v1",
            source_reviewed_by=base.source_reviewed_by if base else None,
            source_reviewed_at=base.source_reviewed_at if base else None,
            source_review_note=base.source_review_note if base else "",
            prescription_recorded_by="Patient-confirmed entry",
            prescription_recorded_at=recorded_at,
        )


def resolve_profiles(
    medication_ids: list[str],
    prescription_rules: list[PrescriptionRuleIn],
    known_profiles: dict[str, Profile],
) -> list[Profile]:
    missing = [item for item in medication_ids if item not in known_profiles]
    if missing:
        raise KeyError(f"unknown medication profiles: {missing}")
    if len(medication_ids) + len(prescription_rules) > 20:
        raise ValueError("a maximum of 20 medicines may be checked at once")

    profiles = [known_profiles[item] for item in medication_ids]
    custom = []
    for rule in prescription_rules:
        base = None
        if rule.base_profile_id:
            if rule.base_profile_id not in known_profiles:
                raise KeyError(f"unknown base profile: {rule.base_profile_id}")
            base = known_profiles[rule.base_profile_id]
            if base.status not in {Status.VERIFIED, Status.SOURCE_REVIEWED}:
                raise ValueError(
                    "a prescription entry cannot promote a blocked or synthetic "
                    "base profile into production"
                )
        custom.append(rule.to_profile(base))
    ids = [profile.id for profile in profiles + custom]
    if len(ids) != len(set(ids)):
        raise ValueError("duplicate medicine timing rules are not allowed")
    if not ids:
        raise ValueError("add at least one medicine timing rule")
    return profiles + custom
