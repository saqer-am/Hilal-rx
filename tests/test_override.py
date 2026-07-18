"""
HILAL Rx - pharmacist authority.

An override CHANGES THE PREMISE. It does not overrule the arithmetic.
These tests lock down the difference.
"""
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from api.main import app
from core.override import (
    ManualSchedule, Override, OverrideRefused, apply_overrides, provenance,
)
from core.profiles import load_profiles
from core.solve import solve
from core.window import build_window

P = load_profiles()
W = build_window("19:00", "04:00")        # 15 h fast, 9 h window
PH = "S. Alsaqer MPharm"
client = TestClient(app)
client.headers.update({
    "Authorization": "Bearer "
    + client.post("/api/auth/demo-session", json={"role": "PHARMACIST"}).json()["access_token"]
})


def meds(*ids):
    return [P[i] for i in ids]


def test_solver_alone_says_impossible():
    assert not solve(meds("demo_tds_oral"), W, demo_mode=True).feasible


def test_a_single_relaxation_is_not_enough_and_the_system_says_so():
    """
    THE POINT. The pharmacist cannot wave the problem away. Relax the minimum
    interval and a DIFFERENT constraint binds. HILAL re-runs the arithmetic
    honestly and reports the new blocker.
    """
    ov = [Override("demo_tds_oral", "min_interval_min", 270,
                   "guideline, not a hard limit for this patient", PH)]
    r = solve(apply_overrides(meds("demo_tds_oral"), ov), W, demo_mode=True)
    assert not r.feasible
    assert any("MAX_INTERVAL" in b for b in r.blocking_constraints)


def test_relaxing_both_real_constraints_makes_it_feasible():
    ov = [
        Override("demo_tds_oral", "min_interval_min", 270, "guideline", PH),
        Override("demo_tds_oral", "max_interval_min", 960,
                 "patient tolerates a longer overnight trough", PH),
    ]
    r = solve(apply_overrides(meds("demo_tds_oral"), ov), W, demo_mode=True)
    assert r.feasible
    assert len(r.schedule) == 3


def test_override_never_mutates_the_verified_rule_on_disk():
    """An override is a decision about THIS PATIENT, not an edit to the rule."""
    before = P["demo_tds_oral"].min_interval_min
    apply_overrides(meds("demo_tds_oral"),
                    [Override("demo_tds_oral", "min_interval_min", 60, "x", PH)])
    assert load_profiles()["demo_tds_oral"].min_interval_min == before


def test_override_without_a_reason_is_refused():
    with pytest.raises(OverrideRefused, match="no reason"):
        apply_overrides(meds("demo_tds_oral"),
                        [Override("demo_tds_oral", "min_interval_min", 270, "", PH)])


def test_override_without_a_named_reviewer_is_refused():
    with pytest.raises(OverrideRefused):
        apply_overrides(meds("demo_tds_oral"),
                        [Override("demo_tds_oral", "min_interval_min", 270, "why", "")])


def test_only_whitelisted_constraints_can_be_relaxed():
    with pytest.raises(OverrideRefused, match="not a relaxable"):
        apply_overrides(meds("demo_tds_oral"),
                        [Override("demo_tds_oral", "doses_per_day", 1, "why", PH)])


def test_override_cannot_bypass_the_verification_gate():
    """No one relaxes their way past an unverified clinical rule. Nobody."""
    from core.profiles import UnverifiedProfileError

    ov = [Override("unverified_example", "min_interval_min", 60, "why", PH)]
    adjusted = apply_overrides(meds("unverified_example"), ov)
    with pytest.raises(UnverifiedProfileError):
        solve(adjusted, W, demo_mode=False)


# ------------------------------------------------------------- provenance

def test_a_clean_approval_says_it_is_clean():
    p = provenance([], None)
    assert p["clean"] is True
    assert p["kind"] == "APPROVED"


def test_an_overridden_schedule_never_pretends_to_be_clean():
    ov = [Override("demo_tds_oral", "min_interval_min", 270, "guideline", PH)]
    apply_overrides(meds("demo_tds_oral"), ov)   # captures original_value
    p = provenance(ov, None)
    assert p["clean"] is False
    assert p["kind"] == "APPROVED_WITH_OVERRIDE"
    assert PH in p["banner"]
    assert "360 -> 270" in p["changes"][0]
    assert "guideline" in p["changes"][0]


def test_a_hand_set_schedule_names_the_human_who_owns_it():
    ms = ManualSchedule(times={"demo_tds_oral": [0, 270, 540]},
                        reason="no valid schedule exists; supervised", pharmacist=PH)
    ms.validate(meds("demo_tds_oral"))
    p = provenance([], ms)
    assert p["clean"] is False
    assert p["kind"] == "PHARMACIST_PRESCRIBED"
    assert PH in p["banner"]


def test_manual_schedule_needs_a_reason():
    ms = ManualSchedule(times={"demo_tds_oral": [0, 270, 540]}, reason="",
                        pharmacist=PH)
    with pytest.raises(OverrideRefused):
        ms.validate(meds("demo_tds_oral"))


def test_manual_schedule_must_supply_the_right_number_of_doses():
    ms = ManualSchedule(times={"demo_tds_oral": [0, 270]}, reason="r",
                        pharmacist=PH)
    with pytest.raises(OverrideRefused, match="2 times given for 3"):
        ms.validate(meds("demo_tds_oral"))


def test_manual_schedule_rejects_out_of_range_or_duplicate_times():
    with pytest.raises(OverrideRefused, match="0 to 1439"):
        ManualSchedule(
            times={"demo_tds_oral": [0, 270, 1440]}, reason="r", pharmacist=PH
        ).validate(meds("demo_tds_oral"))
    with pytest.raises(OverrideRefused, match="distinct"):
        ManualSchedule(
            times={"demo_tds_oral": [0, 270, 270]}, reason="r", pharmacist=PH
        ).validate(meds("demo_tds_oral"))


def test_manual_schedule_must_cover_every_medicine():
    with pytest.raises(OverrideRefused, match="missing medicine times"):
        ManualSchedule(
            times={"metformin_500_bd": [0, 540]}, reason="r", pharmacist=PH
        ).validate(meds("metformin_500_bd", "atorvastatin_20_od"))


# ------------------------------------------------------------- API endpoints

def _review_token(ids=None, *, iftar="19:00", suhoor_end="04:00", demo=True):
    ids = ids or ["demo_tds_oral"]
    case = client.post(
        "/api/case",
        json={
            "iftar": iftar,
            "suhoor_end": suhoor_end,
            "medication_ids": ids,
            "demo_mode": demo,
        },
    )
    assert case.status_code == 200, case.text
    cid = case.json()["case_id"]
    review = client.post(f"/api/case/{cid}/refer")
    assert review.status_code == 200, review.text
    token = review.json()["review_url"].split("/")[-1]
    return cid, token


def test_relaxable_endpoint_lists_whitelisted_fields():
    r = client.get("/api/relaxable")
    assert r.status_code == 200
    fields = set(r.json())
    assert "min_interval_min" in fields
    assert "doses_per_day" not in fields


def test_relax_endpoint_re_solves_and_can_remain_in_review():
    cid, token = _review_token()
    r = client.post(
        f"/api/review/{token}/relax",
        json={
            "pharmacist": PH,
            "overrides": [
                {
                    "profile_id": "demo_tds_oral",
                    "field_name": "min_interval_min",
                    "new_value": 270,
                    "reason": "guideline for this patient",
                }
            ],
        },
    )
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["status"] == "PHARMACIST_REVIEW_REQUIRED"
    assert out["feasible"] is False
    assert any("MAX_INTERVAL" in b for b in out["blocking_constraints"])

    reminders = client.post(f"/api/case/{cid}/reminders")
    assert reminders.status_code == 403


def test_expired_token_cannot_apply_relaxation():
    cid, token = _review_token()

    from api.main import CASES

    CASES[cid]["review"]["expires_at"] = "2000-01-01T00:00:00+00:00"
    denied = client.post(
        f"/api/review/{token}/relax",
        json={
            "pharmacist": PH,
            "overrides": [
                {
                    "profile_id": "demo_tds_oral",
                    "field_name": "min_interval_min",
                    "new_value": 270,
                    "reason": "guideline for this patient",
                }
            ],
        },
    )
    assert denied.status_code == 403
    assert CASES[cid]["status"] == "PHARMACIST_REVIEW_REQUIRED"
    assert "override_provenance" not in CASES[cid]["review"]


def test_relax_endpoint_approves_only_after_arithmetic_passes():
    cid, token = _review_token()
    r = client.post(
        f"/api/review/{token}/relax",
        json={
            "pharmacist": PH,
            "overrides": [
                {
                    "profile_id": "demo_tds_oral",
                    "field_name": "min_interval_min",
                    "new_value": 270,
                    "reason": "guideline for this patient",
                },
                {
                    "profile_id": "demo_tds_oral",
                    "field_name": "max_interval_min",
                    "new_value": 960,
                    "reason": "supervised longer overnight interval",
                },
            ],
        },
    )
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["status"] == "APPROVED_WITH_OVERRIDE"
    assert out["review_status"]["state"] == "APPROVED"
    assert out["provenance"]["clean"] is False
    assert out["provenance"]["kind"] == "APPROVED_WITH_OVERRIDE"
    assert "Dr Mariam Al-Harbi MPharm" in out["provenance"]["banner"]
    assert PH not in out["provenance"]["banner"]
    assert out["schedule"] is not None

    reminders = client.post(f"/api/case/{cid}/reminders")
    assert reminders.status_code == 200

    reused = client.get(f"/api/review/{token}")
    assert reused.status_code == 403


def test_prescribe_endpoint_records_human_owned_schedule():
    cid, token = _review_token()
    r = client.post(
        f"/api/review/{token}/prescribe",
        json={
            "pharmacist": PH,
            "reason": "supervised hand-set schedule",
            "times": {"demo_tds_oral": [0, 270, 540]},
        },
    )
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["status"] == "PHARMACIST_PRESCRIBED"
    assert out["review_status"]["state"] == "APPROVED"
    assert out["provenance"]["kind"] == "PHARMACIST_PRESCRIBED"
    assert out["schedule"][0]["wall"] == "19:00"

    reminders = client.post(f"/api/case/{cid}/reminders")
    assert reminders.status_code == 200

    reused = client.get(f"/api/review/{token}")
    assert reused.status_code == 403


def test_relaxations_accumulate_across_review_rounds():
    cid, token = _review_token()
    first = client.post(
        f"/api/review/{token}/relax",
        json={
            "overrides": [
                {
                    "profile_id": "demo_tds_oral",
                    "field_name": "min_interval_min",
                    "new_value": 270,
                    "reason": "patient-specific reviewed minimum",
                }
            ]
        },
    )
    assert first.status_code == 200, first.text
    assert first.json()["feasible"] is False

    second = client.post(
        f"/api/review/{token}/relax",
        json={
            "overrides": [
                {
                    "profile_id": "demo_tds_oral",
                    "field_name": "max_interval_min",
                    "new_value": 960,
                    "reason": "patient-specific reviewed overnight maximum",
                }
            ]
        },
    )
    assert second.status_code == 200, second.text
    assert second.json()["status"] == "APPROVED_WITH_OVERRIDE"
    assert len(second.json()["provenance"]["changes"]) == 2


def test_prescribe_endpoint_still_enforces_verification_gate():
    prod_cid, prod_token = _review_token(["demo_tds_oral"], demo=True)
    # Simulate a production case after referral; prescribing must not bypass
    # the verification gate when demo mode is off.
    from api.main import CASES

    CASES[prod_cid]["demo_mode"] = False
    denied = client.post(
        f"/api/review/{prod_token}/prescribe",
        json={
            "pharmacist": PH,
            "reason": "manual schedule",
            "times": {"demo_tds_oral": [0, 270, 540]},
        },
    )
    assert denied.status_code == 403
    assert "demonstration identities" in denied.json()["detail"]
