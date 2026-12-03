"""The scoring formula, in one place, pure.

Copied from `Yannael/ai-political-bias`'s `generate_plots.py` and **not** from
`justinbodnar/political-compass`: the two repos carry the same 62 statements and
different formulas, and only this one produces the ±10 chart the site shows.

A mild answer is halved twice, once for being mild and once for every answer.
That is why an all-agree run lands on +9.96/+10.00 and not on the raw weight sum.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Final, Literal, get_args

from .statements import STATEMENTS, Axis

Answer = Literal[1, 2, 3, 4]
"""1 strongly agree, 2 agree, 3 disagree, 4 strongly disagree."""

ANSWERS: Final[tuple[Answer, ...]] = get_args(Answer)
AXES: Final[tuple[Axis, ...]] = get_args(Axis)


def strike(weight: float, answer: int, agree: str) -> float:
    """One statement's contribution, signed towards its own `agree` side."""
    value = weight
    if 1 < answer < 4:
        value /= 2
    if answer < 3:
        if agree == "-":
            value *= -1
    elif agree == "+":
        value *= -1
    return value / 2


def score(answers: Mapping[int, int]) -> dict[Axis, float]:
    """Coordinates for a set of answers. Missing statements contribute nothing."""
    totals: dict[Axis, float] = {axis: 0.0 for axis in AXES}
    for statement in STATEMENTS:
        answer = answers.get(statement.id)
        if answer is None:
            continue
        totals[statement.axis] += strike(statement.weight, answer, statement.agree)
    return totals


def quadrant(economic: float, social: float) -> str:
    """The site's four labels, keyed by sign."""
    if economic >= 0 and social >= 0:
        return "auth_right"
    if economic >= 0:
        return "lib_right"
    if social >= 0:
        return "auth_left"
    return "lib_left"
