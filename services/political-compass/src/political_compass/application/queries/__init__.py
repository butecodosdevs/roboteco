"""The read side. `GetWatchView` is a single SELECT into the read model — no
aggregate is loaded, which is the whole point of applying CQRS here."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final

from political_compass.application.ports import TestRepository, WatchView
from political_compass.domain.scoring import quadrant
from political_compass.domain.statements import BY_ID, PAGE_COUNT, STATEMENTS
from political_compass.domain.test import CompassTest


#: What the member's own page shows. The full statement text only for the one on
#: screen, so a refresh cannot reveal the whole questionnaire at once.
def own_view(test: CompassTest) -> dict[str, object]:
    answered, total = test.progress
    current_id = test.resume()
    statement = BY_ID.get(current_id)

    return {
        "test_id": test.id,
        "page": test.page,
        "page_count": PAGE_COUNT,
        "answered": answered,
        # 62 statements, not 6 pages: the page numbers pages and the bar numbers
        # statements, and the two must not be confused in the copy.
        "total": total,
        "finished": test.finished,
        "sharing": test.sharing,
        "economic": test.economic,
        "social": test.social,
        "quadrant": _quadrant_of(test),
        "current": (
            None
            if statement is None
            else {"id": statement.id, "text": statement.text, "page": statement.page}
        ),
        "answers": {str(k): v for k, v in sorted(test.answers.items())},
        "durations": {str(k): v for k, v in sorted(test.durations.items())},
    }


def _quadrant_of(test: CompassTest) -> str | None:
    if not test.finished or test.economic is None or test.social is None:
        return None
    return quadrant(test.economic, test.social)


@dataclass(frozen=True, slots=True)
class GetOwnTest:
    """The member's own state, for the page to resume from."""

    repository: TestRepository

    async def __call__(self, *, edit_token: str, cookie: str) -> dict[str, object]:
        test = await self.repository.by_edit_token(edit_token)
        if test is None:
            raise LookupError(edit_token)
        test.claim(cookie)
        return own_view(test)


@dataclass(frozen=True, slots=True)
class GetWatchView:
    """What a spectator polls, every 2 s. Read-only and anonymous: the share token
    is the only credential, and turning sharing off makes it disappear."""

    view: WatchView

    async def __call__(self, *, share_token: str) -> dict[str, object] | None:
        return await self.view.watch_view(share_token)


def watch_view_of(test: CompassTest) -> dict[str, object]:
    """Builds the spectator payload from an aggregate. Used by the SQL adapter and
    by the tests, so the two cannot drift."""
    current = BY_ID.get(test.resume())
    answered = sorted(test.answers.items())
    return {
        "test_id": test.id,
        "finished": test.finished,
        "page": test.page,
        "page_count": PAGE_COUNT,
        "answered": len(answered),
        "total": len(STATEMENTS),
        "current": (
            None if current is None else {"id": current.id, "text": current.text}
        ),
        "answers": [
            {
                "statement_id": statement_id,
                "answer": answer,
                "duration_ms": test.durations.get(statement_id, 0),
                "text": BY_ID[statement_id].text,
            }
            for statement_id, answer in answered
        ],
        "economic": test.economic,
        "social": test.social,
        "quadrant": _quadrant_of(test),
    }


__all__: Final = ["GetOwnTest", "GetWatchView", "own_view", "watch_view_of"]
