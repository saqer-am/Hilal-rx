"""
HILAL Rx - Phase 0 demo runner.

    python demo.py

Prints the three demonstration patients end to end. Prayer times are PRELOADED
fixtures - never depend on a live API during a presentation.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from core.fixtures import get_patient, get_window, windows
from core.profiles import load_profiles
from core.solve import solve
from core.window import fmt_dur

WKEY = "riyadh_ramadan"                    # preloaded fixture - no live API
WCFG = windows()[WKEY]
IFTAR, SUHOOR_END = WCFG["iftar"], WCFG["suhoor_end"]
P = load_profiles()

BAR = "=" * 74


def show(title, ids, w):
    print(f"\n{BAR}\n{title}\n{BAR}")
    r = solve([P[i] for i in ids], w, demo_mode=True)

    if r.demo_warning:
        print(f"\n  [!] {r.demo_warning}\n")

    if r.feasible:
        print("  PROPOSED SCHEDULE  (status: %s - FOR PROFESSIONAL REVIEW)\n" % r.status)
        for d in r.schedule:
            print(f"    {d.wall}   {d.name_en}")
            print(f"            -> {d.rationale}")
    else:
        print()
        for line in r.proof.splitlines():
            print(f"  {line}")

    if r.escalations:
        print("\n  ESCALATIONS:")
        for e in r.escalations:
            print(f"    ! {e}")
    return r


def main():
    w = get_window(WKEY)
    print(f"\n{BAR}\nHILAL Rx — Phase 0\n{BAR}")
    print(f"  City           {WCFG['city']} ({WCFG['calc_method']}, preloaded)")
    print(f"  Iftar          {IFTAR}")
    print(f"  Suhoor ends    {SUHOOR_END}")
    print(f"  Eating window  {fmt_dur(w.eating_window_min)}")
    print(f"  Fast           {fmt_dur(w.fast_duration_min)}")

    p1 = get_patient("patient_1_feasible")
    p2 = get_patient("patient_2_sensitive")
    p3 = get_patient("patient_3_unsat")

    show(f"PATIENT 1 — {p1['label']}", p1["medication_ids"], w)
    show(f"PATIENT 2 — {p2['label']}", p2["medication_ids"], w)
    show(f"PATIENT 3 — {p3['label']}", p3["medication_ids"], w)

    print(f"\n{BAR}\nPHARMACIST SELECTS a pre-approved rescue option -> SOLVER RE-RUNS\n{BAR}")
    rescued = [i for i in p3["medication_ids"] if i != "demo_tds_oral"]
    rescued.append(p3["rescue_id"])
    show("PATIENT 3 — after pharmacist-selected rescue", rescued, w)

    print(f"\n{BAR}")
    print("  Reminders are NOT created here. Only a pharmacist approval")
    print("  transitions the case to APPROVED -> CALENDAR_REMINDERS_CREATED.")
    print(f"{BAR}\n")


if __name__ == "__main__":
    main()
