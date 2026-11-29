"""`scoring.py` is pure, small, and 100% covered: a wrong sign there is a wrong
chart for every member. The ±10 table from the issue is the test."""

from __future__ import annotations

import pytest

from political_compass.domain.scoring import ANSWERS, quadrant, score, strike
from political_compass.domain.statements import (
    EXPECTED_WEIGHT_SUM,
    PAGE_COUNT,
    PAGE_SIZES,
    STATEMENTS,
    ids_on_page,
)


def test_the_catalogue_is_62_statements_on_six_pages() -> None:
    assert len(STATEMENTS) == 62
    assert PAGE_COUNT == 6
    assert [len(ids_on_page(page)) for page in range(1, PAGE_COUNT + 1)] == list(PAGE_SIZES)
    # 7 / 14 / 18 / 12 / 5 / 6 is the site's own pacing.
    assert list(PAGE_SIZES) == [7, 14, 18, 12, 5, 6]


def test_weights_sum_to_the_documented_totals() -> None:
    for axis, expected in EXPECTED_WEIGHT_SUM.items():
        total = sum(s.weight for s in STATEMENTS if s.axis == axis)
        assert total == pytest.approx(expected), axis


def test_ids_are_contiguous_from_one() -> None:
    assert [s.id for s in STATEMENTS] == list(range(1, 63))


def test_every_agree_side_lands_on_plus_ten() -> None:
    answers = {s.id: (1 if s.agree == "+" else 4) for s in STATEMENTS}
    totals = score(answers)
    assert totals["x"] == pytest.approx(9.96)
    assert totals["y"] == pytest.approx(10.00)


def test_the_opposite_side_lands_on_minus_ten() -> None:
    answers = {s.id: (4 if s.agree == "+" else 1) for s in STATEMENTS}
    totals = score(answers)
    assert totals["x"] == pytest.approx(-9.96)
    assert totals["y"] == pytest.approx(-10.00)


def test_a_mild_answer_counts_half() -> None:
    # Statement 1 is x, weight 1.12, agree "-". Answering 1 (strongly agree with
    # the "-" side) is worth -1.12/2, answering 2 (agree) is worth -1.12/4.
    assert strike(1.12, 1, "-") == pytest.approx(-0.56)
    assert strike(1.12, 2, "-") == pytest.approx(-0.28)
    assert strike(1.12, 3, "-") == pytest.approx(0.28)
    assert strike(1.12, 4, "-") == pytest.approx(0.56)


def test_the_agree_sign_flips_the_contribution() -> None:
    assert strike(1.0, 1, "+") == pytest.approx(0.5)
    assert strike(1.0, 1, "-") == pytest.approx(-0.5)
    assert strike(1.0, 4, "+") == pytest.approx(-0.5)
    assert strike(1.0, 4, "-") == pytest.approx(0.5)


def test_an_empty_answer_set_scores_zero() -> None:
    assert score({}) == {"x": 0.0, "y": 0.0}


def test_a_partial_answer_set_scores_only_what_was_answered() -> None:
    only_first = score({1: 1})
    assert only_first["y"] == 0.0  # statement 1 is on x
    assert only_first["x"] == pytest.approx(strike(1.12, 1, "-"))


def test_answers_outside_one_to_four_are_not_valid_values() -> None:
    assert ANSWERS == (1, 2, 3, 4)


@pytest.mark.parametrize(
    ("economic", "social", "expected"),
    [
        (0.0, 0.0, "auth_right"),
        (5.0, -5.0, "lib_right"),
        (-5.0, 5.0, "auth_left"),
        (-5.0, -5.0, "lib_left"),
    ],
)
def test_quadrants_follow_the_sign(economic: float, social: float, expected: str) -> None:
    assert quadrant(economic, social) == expected
