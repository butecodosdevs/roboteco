"""The aggregate's invariants. No database, no HTTP, no clock we do not control."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from political_compass.domain.events import (
    SharingDisabled,
    SharingEnabled,
    StatementAnswered,
)
from political_compass.domain.statements import PAGE_SIZES, STATEMENTS
from political_compass.domain.test import CompassTest, NotYourToken, TestFinishedError

NOW = datetime(2026, 1, 1, 12, 0, tzinfo=UTC)
ALL = sum(PAGE_SIZES)


def make(**overrides: object) -> CompassTest:
    fields: dict[str, object] = {
        "test_id": "t1",
        "edit_token": "tok",
        "guild_id": "g1",
        "user_id": "u1",
        "channel_id": "c1",
        "consent_at": NOW,
        "now": NOW,
    }
    fields.update(overrides)
    return CompassTest.start(**fields)  # type: ignore[arg-type]


def answer_all(test: CompassTest, value: int = 1) -> None:
    for statement in STATEMENTS:
        test.answer(statement.id, value, 1000)
    test.finish(NOW)


def test_a_test_starts_on_page_one_with_no_answers() -> None:
    test = make()
    assert test.page == 1
    assert test.answers == {}
    assert test.consent_at == NOW
    assert not test.finished


def test_answering_records_the_page_and_the_duration() -> None:
    test = make()
    event = test.answer(8, 2, 4321)
    assert isinstance(event, StatementAnswered)
    assert event.statement_id == 8
    assert event.answer == 2
    assert event.duration_ms == 4321
    assert test.page == 2  # ids 1-7 are page 1
    assert test.durations[8] == 4321


def test_answering_the_same_statement_twice_replaces_instead_of_duplicating() -> None:
    test = make()
    test.answer(1, 1, 500)
    test.answer(1, 4, 900)
    assert test.answers == {1: 4}
    assert test.durations == {1: 900}
    assert len(test.answers) == 1


def test_an_answer_outside_one_to_four_is_refused() -> None:
    test = make()
    for bad in (0, 5, -1, 99):
        with pytest.raises(ValueError):
            test.answer(1, bad, 100)


def test_a_finished_test_refuses_further_answers() -> None:
    test = make()
    answer_all(test)
    with pytest.raises(TestFinishedError):
        test.answer(1, 1, 100)


def test_finishing_needs_every_statement_answered() -> None:
    test = make()
    test.answer(1, 1, 100)
    assert test.finish(NOW) is None
    assert not test.finished


def test_finishing_freezes_the_coordinates_and_emits_the_event() -> None:
    test = make()
    answer_all(test, value=1)
    assert test.finished
    assert test.economic is not None
    assert test.social is not None
    # A second finish is a no-op, not a second event.
    assert test.finish(NOW) is None


def test_finish_returns_coordinates_matching_the_pure_formula() -> None:
    from political_compass.domain.scoring import score

    test = make()
    for statement in STATEMENTS:
        test.answer(statement.id, 4 if statement.agree == "+" else 1, 100)
    event = test.finish(NOW)
    assert event is not None
    expected = score(test.answers)
    assert event.economic == pytest.approx(expected["x"])
    assert event.social == pytest.approx(expected["y"])


def test_the_first_browser_claims_the_link_and_a_second_is_refused() -> None:
    test = make()
    test.claim("cookie-a", NOW)
    # A refresh in the same browser is fine.
    test.claim("cookie-a", NOW)
    with pytest.raises(NotYourToken):
        test.claim("cookie-b", NOW)


def test_enabling_sharing_creates_a_token_and_the_event() -> None:
    test = make()
    event = test.enable_sharing("share-1", NOW)
    assert isinstance(event, SharingEnabled)
    assert test.share_token == "share-1"
    assert event.channel_id == "c1"
    assert event.guild_id == "g1"
    # Starting twice keeps the token and emits nothing: a second event would make the
    # bot post a second message, and stopping would delete only one of them.
    assert test.enable_sharing("share-1", NOW) is None
    assert test.share_token == "share-1"


def test_releasing_the_claim_lets_the_next_browser_in() -> None:
    test = make()
    test.claim("cookie-1", NOW)
    with pytest.raises(NotYourToken):
        test.claim("cookie-2", NOW)
    test.release_claim()
    test.claim("cookie-2", NOW)
    assert test.claim_cookie == "cookie-2"


def test_disabling_sharing_clears_the_token_once() -> None:
    test = make()
    test.enable_sharing("share-1", NOW)
    event = test.disable_sharing(NOW)
    assert isinstance(event, SharingDisabled)
    assert test.share_token is None
    # Stopping twice emits nothing: the second press is not an error.
    assert test.disable_sharing(NOW) is None


def test_durations_are_clamped_so_a_stale_tab_cannot_skew_metrics() -> None:
    test = make()
    test.answer(1, 1, 10 * 60 * 60 * 1000)
    assert test.durations[1] == 60 * 60 * 1000
    test.answer(2, 1, -5)
    assert test.durations[2] == 0


def test_resume_points_at_the_first_unanswered_statement() -> None:
    test = make()
    assert test.resume() == 1
    for statement in STATEMENTS[:10]:
        test.answer(statement.id, 1, 100)
    assert test.resume() == 11


def test_progress_reports_answered_out_of_the_statement_count() -> None:
    test = make()
    test.answer(1, 1, 100)
    assert test.progress == (1, 62)
    # `total` counts statements, not pages: the page indicator reads `page`.
    assert test.page == 1
    assert ALL == 62


def test_a_test_without_consent_cannot_be_constructed() -> None:
    with pytest.raises(TypeError):
        CompassTest(  # type: ignore[call-arg]
            id="t1",
            guild_id="g1",
            user_id="u1",
            channel_id="c1",
            edit_token="tok",
            started_at=NOW,
        )
