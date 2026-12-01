"""
HILAL Rx - core/proof.py

Renders the arithmetic proof of infeasibility.

THE GOVERNING PRINCIPLE:
    The infeasibility proof must rest on ARITHMETIC ALONE, never on a
    contested clinical judgement.

Three doses at >=6 h minimum spacing require a 12 h span. The eating window is
8 h 52 min. That is not a clinical claim, it is subtraction, and no pharmacist
can dispute it. All clinical content lives in the VERIFIED profile; this module
only does arithmetic on it.

That separation is what makes the demo unfalsifiable.
"""

from __future__ import annotations

from .profiles import Profile
from .window import DAY_MIN, Window, fmt_dur

HUMAN = {
    "IN_WINDOW": "Oral administration restricted to non-fasting hours",
    "MIN_INTERVAL": "Minimum permitted spacing between doses",
    "MAX_INTERVAL": "Maximum permitted interval between doses",
    "FOOD": "Food-state requirement (with food / empty stomach)",
    "SPACING": "Required separation from an interacting medicine",
}


def _humanise(label: str, by_id: dict[str, Profile]) -> str:
    kind, _, rest = label.partition("::")
    base = HUMAN.get(kind, kind)
    names = " + ".join(
        by_id[i].name_en for i in rest.split("|") if i in by_id
    ) or rest
    return f"{base} - {names}"


def _span_proof(p: Profile, w: Window) -> str | None:
    """n doses at >= min_interval require (n-1)*min_interval of span."""
    if not p.min_interval_min or p.doses_per_day < 2:
        return None
    need = (p.doses_per_day - 1) * p.min_interval_min
    have = w.eating_window_min
    if need <= have:
        return None
    return (
        f"  {p.name_en}:\n"
        f"    {p.doses_per_day} doses require "
        f"({p.doses_per_day} - 1) x {fmt_dur(p.min_interval_min)} "
        f"= {fmt_dur(need)} of span.\n"
        f"    Eating window available          = {fmt_dur(have)}.\n"
        f"    {fmt_dur(need)} > {fmt_dur(have)}  ->  IMPOSSIBLE."
    )


def _wrap_proof(p: Profile, w: Window) -> str | None:
    """
    If every dose sits inside the eating window, the overnight gap
    (last dose -> first dose next day) is AT LEAST the fast duration.
    """
    if not p.max_interval_min:
        return None
    if w.fast_duration_min <= p.max_interval_min:
        return None
    return (
        f"  {p.name_en}:\n"
        f"    With all doses inside the eating window, the overnight interval\n"
        f"    is at least  {w.cycle_min} min - {w.eating_window_min} min "
        f"= {fmt_dur(w.fast_duration_min)} (the fast).\n"
        f"    Maximum permitted interval       = {fmt_dur(p.max_interval_min)}.\n"
        f"    {fmt_dur(w.fast_duration_min)} > {fmt_dur(p.max_interval_min)}"
        f"  ->  IMPOSSIBLE."
    )


def render_proof(
    profiles: list[Profile], w: Window, blocking: list[str]
) -> str:
    by_id = {p.id: p for p in profiles}

    lines = [
        "NO REVIEWABLE SCHEDULE FOUND",
        "",
        "Blocking constraints:",
    ]
    for lab in blocking:
        lines.append(f"  - {_humanise(lab, by_id)}")

    lines += [
        f"  - Fasting interval: {fmt_dur(w.fast_duration_min)}"
        f"  ->  eating window: {fmt_dur(w.eating_window_min)}",
        "",
        "Proof:",
    ]

    proofs = []
    touched = {lab.partition('::')[2].split('|')[0] for lab in blocking}
    for pid in touched:
        p = by_id.get(pid)
        if not p:
            continue
        for fn in (_span_proof, _wrap_proof):
            r = fn(p, w)
            if r:
                proofs.append(r)

    if proofs:
        lines.extend(proofs)
    else:
        lines.append(
            "  The listed constraints cannot be satisfied simultaneously within\n"
            f"  the {fmt_dur(w.eating_window_min)} eating window."
        )

    lines += [
        "",
        "Pharmacist review required:",
        "  A formulation, frequency or treatment-plan review may be needed.",
        "  HILAL does not propose a clinical change and has generated no dose.",
    ]
    return "\n".join(lines)
