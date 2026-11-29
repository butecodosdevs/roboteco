"""The outbox dispatcher.

A row is claimed by bumping `attempts` inside a short `FOR UPDATE SKIP LOCKED`
transaction, then the webhook is called after that transaction closed: holding a row
lock across an HTTP call is how one slow peer stops every writer. A claimed row is
invisible to the next claim loop because `attempts` already moved, so two replicas
deliver different rows instead of the same one twice.

On failure the row keeps `attempts` and records `last_error`. After `max_attempts` it
stops being claimed and stays in the table with the error visible — a dead letter
that can be read with a SELECT, which is better than a retry that loops forever.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from typing import Final

import httpx
import structlog
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from political_compass.domain.events import SHARING_EVENTS
from political_compass.infrastructure.bus.webhook import WebhookClient

from ..db.models import OutboxRow

logger: Final = structlog.get_logger()

#: Only the two events the bot acts on leave the process. The rest stay in the
#: outbox as the audit trail, which is why the table is not pruned.
DISPATCHED: Final = frozenset(SHARING_EVENTS)


class OutboxDispatcher:
    def __init__(
        self,
        sessions: async_sessionmaker[AsyncSession],
        webhook: WebhookClient | None,
        *,
        batch: int = 20,
        max_attempts: int = 5,
    ) -> None:
        self._sessions = sessions
        self._webhook = webhook
        self._batch = batch
        self._max_attempts = max_attempts

    async def run_forever(self, interval: float = 1.0) -> None:
        while True:
            try:
                settled = await self.drain()
            except Exception:  # the loop must survive one bad batch
                logger.exception("outbox_drain_failed")
                settled = 0
            if settled == 0:
                await asyncio.sleep(interval)

    async def drain(self) -> int:
        """Delivers one batch and reports how many rows it settled."""
        claimed = await self._claim()
        for row_id, event, payload, attempts in claimed:
            if event not in DISPATCHED or self._webhook is None:
                # Kept as an audit row, never sent: there is no consumer.
                await self._settle(row_id, delivered=True)
                continue
            try:
                await self._webhook.send(event, payload)
            except httpx.HTTPError as error:
                logger.warning(
                    "outbox_delivery_failed",
                    event=event,
                    attempt=attempts,
                    error=str(error),
                )
                await self._settle(row_id, delivered=False, error=str(error))
            else:
                await self._settle(row_id, delivered=True)
        return len(claimed)

    async def _claim(self) -> list[tuple[int, str, dict[str, object], int]]:
        """Marks a batch as in flight. Committed before any network call."""
        async with self._sessions() as session, session.begin():
            rows = (
                await session.scalars(
                    select(OutboxRow)
                    .where(
                        OutboxRow.delivered_at.is_(None),
                        OutboxRow.attempts < self._max_attempts,
                    )
                    .order_by(OutboxRow.id)
                    .limit(self._batch)
                    .with_for_update(skip_locked=True)
                )
            ).all()
            claimed = [
                (row.id, row.event, row.payload, row.attempts + 1) for row in rows
            ]
            for row_id, _, _, _ in claimed:
                await session.execute(
                    update(OutboxRow)
                    .where(OutboxRow.id == row_id)
                    .values(attempts=OutboxRow.attempts + 1)
                )
        return claimed

    async def _settle(self, row_id: int, *, delivered: bool, error: str | None = None) -> None:
        async with self._sessions() as session, session.begin():
            values: dict[str, object] = {}
            if delivered:
                values["delivered_at"] = datetime.now(UTC)
            if error is not None:
                values["last_error"] = error[:500]
            if values:
                await session.execute(
                    update(OutboxRow).where(OutboxRow.id == row_id).values(**values)
                )
