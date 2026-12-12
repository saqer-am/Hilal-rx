"""Calculate fasting and eating windows offline with adhanpy.

The location, calculation method and optional offsets match a local timetable.
Recalculate each day because changes in dawn and sunset can affect whether a
regimen fits. Keep local times for display and elapsed minutes for scheduling.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date as Date
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from adhanpy.calculation import CalculationMethod
from adhanpy.PrayerTimes import PrayerTimes

from .window import Window, build_window_exact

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

# Latitude, longitude, IANA time zone and default calculation method.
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
    """The calculated times fail the checks for a usable scheduling window."""


@dataclass(frozen=True)
class Calibration:
    """Local timetable settings with signed offsets in minutes for each prayer."""

    city: str
    method: str = "UmmAlQura"
    fajr_offset_min: int = 0
    maghrib_offset_min: int = 0
    # Specifying all three fields overrides the city lookup.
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
        """Whether the eating window is short enough to warrant a warning."""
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


# Short windows can be valid at high latitude. Warn below five hours and
# flag windows below four hours for review before schedule approval.
HIGH_LATITUDE_FLAG_MIN = 240
IMPLAUSIBLE_WINDOW_MIN = 60
MIN_SENSIBLE_WINDOW_MIN = IMPLAUSIBLE_WINDOW_MIN  # Legacy alias
EXTREME_WINDOW_MIN = 300


def _hhmm(dt: datetime) -> str:
    return f"{dt.hour:02d}:{dt.minute:02d}"


def _elapsed_minutes(start: datetime, end: datetime) -> int:
    """Measure elapsed time even when the local UTC offset changes."""
    # Direct subtraction with the same ZoneInfo object uses wall-clock time.
    elapsed = end.astimezone(timezone.utc) - start.astimezone(timezone.utc)
    return int(elapsed.total_seconds() // 60)


def day_window(cal: Calibration, d: Date) -> DayWindow:
    """Measure the fast from Fajr to Maghrib and the eating window to the next Fajr."""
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

    eating = _elapsed_minutes(maghrib, fajr_next)
    fast = _elapsed_minutes(fajr_today, maghrib)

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
        iftar_instant=maghrib,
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
    """Return daily windows and the date and reason for each skipped day.

    Report skipped days separately so missing windows cannot count as feasible.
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
    """Summarise the range of eating windows, flagged dates and skipped days."""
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
