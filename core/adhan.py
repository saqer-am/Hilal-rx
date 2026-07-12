"""
HILAL Rx - core/adhan.py

The prayer-time engine. OFFLINE. No API, no network, no rate limit, no
external dependency that can die during a demo or in a coach in Makkah.

Uses adhanpy (a Python port of the Batoulapps Adhan library - the same
calculation family that powers many adhan apps).

    pip install adhanpy


THE DESIGN, AND WHY IT IS RIGHT
-------------------------------
The user does NOT log their prayer times. That would be absurd - a month of
Ramadan is 30 pairs of times and they change every single day.

Instead the user CALIBRATES ONCE:

    city (or lat/lon)  +  calculation method  +  offsets

The offsets exist because calculation methods disagree. Fajr is defined as the
sun reaching an angle below the horizon, and the authorities pick different
angles: Muslim World League 18 degrees, Umm al-Qura 18.5, ISNA 15, Egyptian
19.5. Same city, same day, different Fajr - sometimes by twenty minutes.

For an adhan app, twenty minutes is a rounding error on when you pray.
For HILAL it is a medication constraint that moves. So the user nudges the
engine to match the mosque they actually follow, ONCE, and from then on every
day of the month is computed automatically.


THE DRIFT - THIS IS THE IMPORTANT PART
--------------------------------------
Fajr and Maghrib move every day, so the eating window moves every day.

    Riyadh, Ramadan 2027:  day 1 window = 11 h 30
                           day 29 window = 10 h 52

The window SHRINKS by 38 minutes across the month. Therefore a regimen can be
feasible on day 1 and PROVABLY IMPOSSIBLE by day 23.

No reminder app can tell you that. HILAL can, before the fast begins.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date as Date
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from adhanpy.calculation import CalculationMethod
from adhanpy.PrayerTimes import PrayerTimes

from .window import Window, build_window_exact

# Calculation methods the user can choose. The differences are real.
METHODS = {
    "UmmAlQura": CalculationMethod.UMM_AL_QURA,      # Saudi default
    "MWL": CalculationMethod.MUSLIM_WORLD_LEAGUE,
    "Egyptian": CalculationMethod.EGYPTIAN,
    "Karachi": CalculationMethod.KARACHI,
    "ISNA": CalculationMethod.NORTH_AMERICA,
    "Dubai": CalculationMethod.DUBAI,
    "Qatar": CalculationMethod.QATAR,
    "Kuwait": CalculationMethod.KUWAIT,
    "MoonSighting": CalculationMethod.MOON_SIGHTING_COMMITTEE,
    "UOIF": CalculationMethod.UOIF,
}

# Bundled cities: lat, lon, tz, sensible default method.
# Twenty cities covers the demo and most real users. No geocoding API needed.
CITIES = {
    "Riyadh":     (24.7136,  46.6753, "Asia/Riyadh",      "UmmAlQura"),
    "Makkah":     (21.3891,  39.8579, "Asia/Riyadh",      "UmmAlQura"),
    "Madinah":    (24.5247,  39.5692, "Asia/Riyadh",      "UmmAlQura"),
    "Jeddah":     (21.4858,  39.1925, "Asia/Riyadh",      "UmmAlQura"),
    "Dammam":     (26.3927,  49.9777, "Asia/Riyadh",      "UmmAlQura"),
    "Dubai":      (25.2048,  55.2708, "Asia/Dubai",       "Dubai"),
    "Abu Dhabi":  (24.4539,  54.3773, "Asia/Dubai",       "Dubai"),
    "Doha":       (25.2854,  51.5310, "Asia/Qatar",       "Qatar"),
    "Kuwait City":(29.3759,  47.9774, "Asia/Kuwait",      "Kuwait"),
    "Manama":     (26.2285,  50.5860, "Asia/Bahrain",     "Qatar"),
    "Muscat":     (23.5880,  58.3829, "Asia/Muscat",      "Dubai"),
    "Cairo":      (30.0444,  31.2357, "Africa/Cairo",     "Egyptian"),
    "Amman":      (31.9539,  35.9106, "Asia/Amman",       "MWL"),
    "Istanbul":   (41.0082,  28.9784, "Europe/Istanbul",  "MWL"),
    "London":     (51.5074,  -0.1278, "Europe/London",    "MWL"),
    "Birmingham": (52.4862,  -1.8904, "Europe/London",    "MWL"),
    "Manchester": (53.4808,  -2.2426, "Europe/London",    "MWL"),
    "Leicester":  (52.6369,  -1.1398, "Europe/London",    "MWL"),
    "Paris":      (48.8566,   2.3522, "Europe/Paris",     "UOIF"),
    "Stockholm":  (59.3293,  18.0686, "Europe/Stockholm", "MWL"),
    "New York":   (40.7128, -74.0060, "America/New_York", "ISNA"),
    "Kuala Lumpur":(3.1390, 101.6869, "Asia/Kuala_Lumpur","MWL"),
}


class WindowImplausible(RuntimeError):
    """The computed window is not something HILAL will schedule against."""


@dataclass(frozen=True)
class Calibration:
    """
    Set ONCE by the user. Every day of the month is derived from it.

    fajr_offset_min / maghrib_offset_min let the user match the mosque they
    actually follow, which may not match any calculation method exactly.
    """

    city: str
    method: str = "UmmAlQura"
    fajr_offset_min: int = 0
    maghrib_offset_min: int = 0
    # optional manual override for a city not in the bundled list
    lat: float | None = None
    lon: float | None = None
    tz: str | None = None

    def resolve_place(self) -> tuple[float, float, str]:
        if self.lat is not None and self.lon is not None and self.tz:
            return self.lat, self.lon, self.tz
        if self.city not in CITIES:
            raise KeyError(
                f"unknown city {self.city!r}. Supply lat/lon/tz, or pick one of: "
                + ", ".join(sorted(CITIES))
            )
        lat, lon, tz, _ = CITIES[self.city]
        return lat, lon, tz

    @property
    def calc(self) -> CalculationMethod:
        if self.method not in METHODS:
            raise KeyError(f"unknown method {self.method!r}")
        return METHODS[self.method]


@dataclass(frozen=True)
class DayWindow:
    date: Date
    window: Window
    fajr: str
    maghrib: str
    calibration: Calibration
    high_latitude_uncertainty: bool = False
    note: str | None = None

    @property
    def extreme(self) -> bool:
        """A genuine, real, brutal high-latitude fast. Not an error. Flag it."""
        return self.window.eating_window_min < EXTREME_WINDOW_MIN

    @property
    def warning(self) -> str | None:
        if not self.extreme:
            return None
        w = self.window
        return (
            f"EXTREME FAST: {w.fast_duration_min // 60} h "
            f"{w.fast_duration_min % 60:02d} min, leaving an eating window of "
            f"only {w.eating_window_min // 60} h {w.eating_window_min % 60:02d} "
            f"min. Most multi-dose regimens cannot fit inside this. "
            f"Pharmacist review is strongly advised before fasting."
        )


# A 3-hour eating window is not a bug. Stockholm in July genuinely has a
# ~21 h fast. Refusing to compute it would be wrong. We compute it, FLAG it,
# and let the solver honestly prove that most regimens cannot fit inside it.
# Only a truly degenerate window (fajr not occurring, clock errors) is refused.
# Below FLAG: the window is not WRONG - at 59N in July a 3-hour eating window
# is real. But at high latitude the calculation methods diverge sharply and
# WHICH times apply is a scholarly question, not a computational one. Some
# authorities direct you to follow Makkah or the nearest moderate latitude.
#
# So HILAL computes it, FLAGS it, and BLOCKS APPROVAL until a human acknowledges
# the window itself. It neither refuses (paternalistic) nor silently schedules
# against a contested window (dangerous). And it never issues a religious ruling.
HIGH_LATITUDE_FLAG_MIN = 240        # under 4 h -> flag, block approval
IMPLAUSIBLE_WINDOW_MIN = 60         # under 1 h -> the data is broken, refuse
MIN_SENSIBLE_WINDOW_MIN = 60        # retained: legacy alias
EXTREME_WINDOW_MIN = 300          # under 5 h -> extreme high-latitude fast


def _hhmm(dt: datetime) -> str:
    return f"{dt.hour:02d}:{dt.minute:02d}"


def day_window(cal: Calibration, d: Date) -> DayWindow:
    """
    The eating window for ONE day.

        fast          = fajr(d)      -> maghrib(d)     (dawn to sunset)
        eating window = maghrib(d)   -> fajr(d + 1)    (sunset to next dawn)

    Note it needs TOMORROW's fajr. Getting this backwards is the single easiest
    mistake to make here, and it silently produces a plausible-looking wrong
    answer.
    """
    lat, lon, tz = cal.resolve_place()
    z = ZoneInfo(tz)

    today = PrayerTimes((lat, lon), datetime(d.year, d.month, d.day),
                        calculation_method=cal.calc)
    nxt = d + timedelta(days=1)
    tomorrow = PrayerTimes((lat, lon), datetime(nxt.year, nxt.month, nxt.day),
                           calculation_method=cal.calc)

    maghrib = today.maghrib.astimezone(z) + timedelta(minutes=cal.maghrib_offset_min)
    fajr_next = tomorrow.fajr.astimezone(z) + timedelta(minutes=cal.fajr_offset_min)
    fajr_today = today.fajr.astimezone(z) + timedelta(minutes=cal.fajr_offset_min)

    # TRUE elapsed minutes between tz-AWARE instants. DST-SAFE.
    # Wall-clock subtraction (HH:MM difference, assume a 1440-min day) is an
    # hour out across a DST boundary and produces a plausible-looking wrong
    # answer - the worst kind.
    eating = int((fajr_next - maghrib).total_seconds() // 60)
    fast = int((maghrib - fajr_today).total_seconds() // 60)

    if eating < IMPLAUSIBLE_WINDOW_MIN or fast <= 0:
        raise WindowImplausible(
            f"{cal.city} on {d}: computed eating window is {eating} min "
            f"({_hhmm(maghrib)} to {_hhmm(fajr_next)}). This is not a scheduling "
            f"problem, it is a data problem. HILAL will not schedule against it. "
            f"Check the calculation method, the offsets, or enter times manually."
        )

    w = build_window_exact(
        iftar_wall_min=maghrib.hour * 60 + maghrib.minute,
        suhoor_end_wall_min=fajr_next.hour * 60 + fajr_next.minute,
        eating_window_min=eating,
        fast_duration_min=fast,
    )

    hi_lat = eating < HIGH_LATITUDE_FLAG_MIN
    note = None
    if hi_lat:
        note = (
            f"HIGH LATITUDE WARNING. The eating window here is only "
            f"{eating // 60} h {eating % 60:02d} min. At this latitude the "
            f"calculation methods diverge sharply and true astronomical Fajr may "
            f"not occur at all. Which times apply is a scholarly question, not a "
            f"computational one - some authorities direct you to follow Makkah or "
            f"the nearest moderate latitude. HILAL will compute against these "
            f"times but WILL NOT release an approved schedule until a pharmacist "
            f"and, if you wish, a scholar have reviewed the window itself."
        )

    return DayWindow(
        date=d,
        window=w,
        fajr=_hhmm(fajr_today),
        maghrib=_hhmm(maghrib),
        calibration=cal,
        high_latitude_uncertainty=hi_lat,
        note=note,
    )


def month_windows(
    cal: Calibration, start: Date, days: int = 30
) -> tuple[list[DayWindow], list[dict]]:
    """
    Every day of the fast. This is where the drift becomes visible.

    Returns (windows, skipped). CODEX WAS RIGHT: the old version swallowed
    WindowImplausible with a bare `continue`, so a day that could not be
    computed silently vanished and the caller never knew. A missing day is not
    the same as a feasible day. Skipped days are now RETURNED and must be shown.
    """
    out: list[DayWindow] = []
    skipped: list[dict] = []
    for i in range(days):
        d = start + timedelta(days=i)
        try:
            out.append(day_window(cal, d))
        except WindowImplausible as e:
            skipped.append({"date": d.isoformat(), "reason": str(e)})
    return out, skipped


def drift(cal: Calibration, start: Date, days: int = 30) -> dict:
    """
    How the eating window moves across the month.

    THIS IS THE FEATURE. The window is not constant, so feasibility is not
    constant. Returns the shortest day - the day the regimen is most likely
    to break.
    """
    ws, skipped = month_windows(cal, start, days)
    if not ws:
        raise WindowImplausible(f"no plausible windows for {cal.city} from {start}")

    shortest = min(ws, key=lambda x: x.window.eating_window_min)
    longest = max(ws, key=lambda x: x.window.eating_window_min)

    return {
        "days": len(ws),
        "skipped": skipped,
        "high_latitude_days": [w.date.isoformat() for w in ws
                               if w.high_latitude_uncertainty],
        "first": ws[0],
        "last": ws[-1],
        "shortest": shortest,
        "longest": longest,
        "shrinks_by_min": longest.window.eating_window_min
        - shortest.window.eating_window_min,
        "windows": ws,
    }
