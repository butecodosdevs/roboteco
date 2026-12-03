"""Statement catalogue: the 62 statements, validated once at import.

The source is the politicalcompass.org set, taken from
`Yannael/ai-political-bias`, which is the only copy carrying the two columns this
feature needs: the axis and the weight. `scoring.py` explains the formula.

Provenance is not a licence: that repository ships no `LICENSE` file, and its
README attributes the 62 questions to politicalcompass.org. Replacing this file
with our own statements and our own weights is the open product decision; nothing
outside it assumes these particular texts.
"""

from __future__ import annotations

import csv
from dataclasses import dataclass
from importlib import resources
from typing import Final, Literal

Axis = Literal["x", "y"]
Agree = Literal["+", "-"]

# The page each statement belongs to, in the order the site presents them:
# 7 / 14 / 18 / 12 / 5 / 6. Ids are contiguous from 1.
PAGE_SIZES: Final[tuple[int, ...]] = (7, 14, 18, 12, 5, 6)

# The weights have to sum to these, or the chart is scaled wrong on that axis.
EXPECTED_WEIGHT_SUM: Final[dict[Axis, float]] = {"x": 19.92, "y": 20.00}


@dataclass(frozen=True, slots=True)
class Statement:
    id: int
    text: str
    axis: Axis
    weight: float
    agree: Agree
    page: int


def _load() -> tuple[Statement, ...]:
    raw = (
        resources.files("political_compass.domain")
        .joinpath("statements.csv")
        .read_text("utf-8")
    )
    rows = list(csv.DictReader(raw.splitlines()))

    if len(rows) != sum(PAGE_SIZES):
        raise ValueError(f"expected {sum(PAGE_SIZES)} statements, found {len(rows)}")

    statements: list[Statement] = []
    page = 1
    page_remaining = PAGE_SIZES[0]
    for row in rows:
        if page_remaining == 0:
            page += 1
            page_remaining = PAGE_SIZES[page - 1]
        page_remaining -= 1
        statements.append(
            Statement(
                id=int(row["id"]),
                text=row["question_pt"].strip(),
                axis=row["axis"],  # type: ignore[arg-type]
                weight=float(row["units"]),
                agree=row["agree"],  # type: ignore[arg-type]
                page=page,
            )
        )

    _validate(statements)
    return tuple(statements)


def _validate(statements: list[Statement]) -> None:
    ids = [s.id for s in statements]
    if ids != list(range(1, len(statements) + 1)):
        raise ValueError("statement ids must be contiguous from 1")
    for statement in statements:
        if not statement.text:
            raise ValueError(f"statement {statement.id} has no text")
        if statement.axis not in ("x", "y"):
            raise ValueError(f"statement {statement.id} has an unknown axis {statement.axis!r}")
        if statement.agree not in ("+", "-"):
            raise ValueError(
                f"statement {statement.id} has an unknown agreement {statement.agree!r}"
            )
        if statement.weight <= 0:
            raise ValueError(
                f"statement {statement.id} has a non-positive weight"
            )
    for axis, expected in EXPECTED_WEIGHT_SUM.items():
        total = sum(s.weight for s in statements if s.axis == axis)
        # Weights are hundredths; an exact float comparison would be a coin flip.
        if abs(total - expected) > 1e-9:
            raise ValueError(f"{axis} weights sum to {total}, expected {expected}")


STATEMENTS: Final[tuple[Statement, ...]] = _load()
BY_ID: Final[dict[int, Statement]] = {s.id: s for s in STATEMENTS}
PAGE_COUNT: Final[int] = len(PAGE_SIZES)


def page_of(statement_id: int) -> int:
    return BY_ID[statement_id].page


def ids_on_page(page: int) -> tuple[int, ...]:
    return tuple(s.id for s in STATEMENTS if s.page == page)
