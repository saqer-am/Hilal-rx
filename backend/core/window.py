"""
HILAL Rx - core/window.py

Eating-window calculation.

THE ONE RULE IN THIS FILE:
    Never work in wall-clock time. Normalise everything to MINUTES-FROM-IFTAR.

The eating window runs from iftar (maghrib) on day N to suhoor end (fajr) on
day N+1. It crosses midnight. Every downstream module (compile, solve, proof)
operates purely in the integer domain [0, W] where t=0 is iftar and t=W is the
moment the fast begins. Wall-clock is reintroduced only at render time.

Meal anchors within the window:
    iftar meal   : t = 0            .. IFTAR_MEAL_MIN
    suhoor meal  : t = W - SUHOOR_MEAL_MIN .. W

The overnight gap from the last dose to the next first dose is
(t_first + cycle_min) - t_last. Manual clock-only windows assume a 24-hour cycle.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone

DAY_MIN = 1440
IFTAR_MEAL_MIN = 45     # duration of the iftar meal
SUHOOR_MEAL_MIN = 45    # duration of the suhoor meal
SLOT_MIN = 15           # time discretisation


def hhmm_to_min(hhmm: str) -> int:
    """'18:12' -> 1092 minutes past local midnight."""
    h, m = hhmm.strip().split(":")
    h, m = int(h), int(m)
    if not (0 <= h < 24 and 0 <= m < 60):
        raise ValueError(f"invalid time: {hhmm!r}")
    return h * 60 + m


def min_to_hhmm(mins: int) -> str:
    """Minutes past local midnight (may exceed 1440) -> 'HH:MM'."""
    mins %= DAY_MIN
    return f"{mins // 60:02d}:{mins % 60:02d}"


@dataclass(frozen=True)
class Window:
    """The eating window, normalised to minutes-from-iftar."""

    iftar_wall: int          # minutes past midnight, day N
    suhoor_end_wall: int     # minutes past midnight, day N+1
    eating_window_min: int   # W - TRUE elapsed minutes, DST-safe
    fast_duration_min: int   # TRUE elapsed minutes, DST-safe

    # meal anchors, in minutes-from-iftar
    iftar_meal_start: int
    iftar_meal_end: int
    suhoor_meal_start: int
    suhoor_meal_end: int
    iftar_instant: datetime | None = None

    @property
    def n_slots(self) -> int:
        return self.eating_window_min // SLOT_MIN

    @property
    def cycle_min(self) -> int:
        """Elapsed minutes from one dawn to the next, including solar drift."""
        return self.fast_duration_min + self.eating_window_min

    def to_wall(self, t: int) -> str:
        """minutes-from-iftar -> wall clock 'HH:MM'."""
        if self.iftar_instant is not None:
            # Advance in UTC so a skipped or repeated hour maps to the correct clock time.
            instant = self.iftar_instant.astimezone(timezone.utc) + timedelta(minutes=t)
            return instant.astimezone(self.iftar_instant.tzinfo).strftime("%H:%M")
        return min_to_hhmm(self.iftar_wall + t)

    def as_dict(self) -> dict:
        d = asdict(self)
        d.pop("iftar_instant")
        d["iftar"] = min_to_hhmm(self.iftar_wall)
        d["suhoor_end"] = min_to_hhmm(self.suhoor_end_wall)
        return d


def build_window_exact(
    iftar_wall_min: int,
    suhoor_end_wall_min: int,
    eating_window_min: int,
    fast_duration_min: int,
    *,
    iftar_instant: datetime | None = None,
) -> Window:
    """
    Build a Window from TRUE elapsed minutes computed upstream from tz-aware
    datetimes. DST-safe. This is the path core/adhan.py uses.

    build_window() below derives the durations from wall-clock subtraction,
    which is correct only when the day is exactly 1440 minutes long.
    """
    if iftar_instant is not None and iftar_instant.utcoffset() is None:
        raise ValueError("iftar_instant must be timezone-aware")
    if eating_window_min <= 0 or fast_duration_min <= 0:
        raise ValueError(
            f"degenerate window: eating={eating_window_min} fast={fast_duration_min}"
        )
    if eating_window_min < IFTAR_MEAL_MIN + SUHOOR_MEAL_MIN:
        raise ValueError(
            f"eating window {eating_window_min} min cannot contain both meals"
        )
    return Window(
        iftar_wall=iftar_wall_min,
        suhoor_end_wall=suhoor_end_wall_min,
        eating_window_min=eating_window_min,
        fast_duration_min=fast_duration_min,
        iftar_meal_start=0,
        iftar_meal_end=IFTAR_MEAL_MIN,
        suhoor_meal_start=eating_window_min - SUHOOR_MEAL_MIN,
        suhoor_meal_end=eating_window_min,
        iftar_instant=iftar_instant,
    )


def build_window(iftar: str, suhoor_end: str) -> Window:
    """
    Build the eating window from wall-clock iftar (maghrib) and suhoor end (fajr).

    suhoor_end is on the FOLLOWING day, so the window always wraps midnight.
    """
    iftar_w = hhmm_to_min(iftar)
    suhoor_w = hhmm_to_min(suhoor_end)

    # wrap: suhoor end is next-day, so add a full day before subtracting
    W = (suhoor_w + DAY_MIN) - iftar_w

    if not (0 < W < DAY_MIN):
        raise ValueError(
            f"degenerate eating window: iftar={iftar} suhoor_end={suhoor_end} -> {W} min"
        )

    if W < IFTAR_MEAL_MIN + SUHOOR_MEAL_MIN:
        raise ValueError(
            f"eating window {W} min cannot contain both meals "
            f"({IFTAR_MEAL_MIN} + {SUHOOR_MEAL_MIN} min)"
        )

    return Window(
        iftar_wall=iftar_w,
        suhoor_end_wall=suhoor_w,
        eating_window_min=W,
        fast_duration_min=DAY_MIN - W,
        iftar_meal_start=0,
        iftar_meal_end=IFTAR_MEAL_MIN,
        suhoor_meal_start=W - SUHOOR_MEAL_MIN,
        suhoor_meal_end=W,
    )


def fmt_dur(mins: int) -> str:
    """908 -> '15 h 08 min'. Used in the arithmetic proof."""
    return f"{mins // 60} h {mins % 60:02d} min"
