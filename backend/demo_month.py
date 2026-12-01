"""
HILAL Rx - the drift demo.    python demo_month.py

Shows the thing no reminder app can do: the eating window MOVES every day,
so feasibility moves every day, so a regimen can be feasible on day 1 and
provably impossible by day 15.
"""
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from core.adhan import Calibration, drift
from core.month import solve_month
from core.profiles import load_profiles

P = load_profiles()
BAR = "=" * 74

def main():
    cal = Calibration(city="Riyadh", method="UmmAlQura",
                      fajr_offset_min=0, maghrib_offset_min=0)
    start = date(2027, 2, 7)

    print(f"\n{BAR}\nCALIBRATION - set ONCE by the user, never again\n{BAR}")
    print(f"  City               {cal.city}")
    print(f"  Method             {cal.method}")
    print(f"  Fajr offset        {cal.fajr_offset_min:+d} min   (match your mosque)")
    print(f"  Maghrib offset     {cal.maghrib_offset_min:+d} min")

    d = drift(cal, start, 29)
    f, l = d["first"], d["last"]
    print(f"\n{BAR}\nTHE DRIFT - fajr and maghrib move EVERY DAY\n{BAR}")
    print(f"  Day  1  {f.date}   iftar {f.maghrib}   window "
          f"{f.window.eating_window_min//60}h{f.window.eating_window_min%60:02d}")
    print(f"  Day 29  {l.date}   iftar {l.maghrib}   window "
          f"{l.window.eating_window_min//60}h{l.window.eating_window_min%60:02d}")
    print(f"\n  The eating window SHRINKS by {d['shrinks_by_min']} minutes across the fast.")
    print("  Therefore feasibility is NOT constant.")

    meds = ["metformin_500_bd", "gliclazide_mr_od", "demo_tds_tight"]
    m = solve_month([P[i] for i in meds], cal, start, 29, demo_mode=True)

    print(f"\n{BAR}\nSOLVING THE REGIMEN ON ALL 29 DAYS\n{BAR}\n")
    for line in m.summary().splitlines():
        print(f"  {line}")

    print(f"\n{BAR}\nPER-DAY\n{BAR}")
    for x in m.days:
        w = x.day.window.eating_window_min
        fd = x.day.window.fast_duration_min
        mark = "  ok" if x.feasible else " XXX"
        star = "   <-- BREAKS HERE" if (m.first_failure and
               x.day_index == m.first_failure.day_index) else ""
        print(f" {mark}  day {x.day_index:2}  {x.day.date}  iftar {x.day.maghrib}"
              f"  window {w//60}h{w%60:02d}  fast {fd//60}h{fd%60:02d}{star}")

    if m.first_failure:
        print(f"\n{BAR}\nPROOF ON THE DAY IT BREAKS\n{BAR}\n")
        for line in m.first_failure.result.proof.splitlines():
            print(f"  {line}")

    print(f"\n{BAR}")
    print("  No dose was generated. No timetable released. Pharmacist review required.")
    print(f"{BAR}\n")

if __name__ == "__main__":
    main()
