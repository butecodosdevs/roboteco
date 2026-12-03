"""Prometheus registry and the five domain metrics worth having.

Labels stay low cardinality on purpose: `guild_id` is fine (a handful of servers),
`user_id` is a log field and never a label, and there is no per-test metric at all —
that is the database's job.
"""

from __future__ import annotations

from typing import Final

from prometheus_client import CollectorRegistry, Counter, Gauge, Histogram, generate_latest

REGISTRY: Final = CollectorRegistry()

tests_started: Final = Counter(
    "compass_tests_started_total",
    "Tests started, after the member accepted the notice.",
    ["guild_id"],
    registry=REGISTRY,
)

tests_finished: Final = Counter(
    "compass_tests_finished_total",
    "Tests that reached the last page. started - finished is the drop-off.",
    ["guild_id"],
    registry=REGISTRY,
)

statement_duration: Final = Histogram(
    "compass_statement_duration_seconds",
    "How long one statement took to answer.",
    # A minute is already an abandoned tab; nothing useful happens past it.
    buckets=(0.5, 1, 2, 4, 8, 15, 30, 60),
    registry=REGISTRY,
)

shares_enabled: Final = Counter(
    "compass_shares_enabled_total",
    "Times a member turned the live sharing on.",
    registry=REGISTRY,
)

watch_active: Final = Gauge(
    "compass_watch_active",
    "Spectators polling right now. In-process, resets on restart; the database is "
    "the source of truth and this is only for the shape of the graph.",
    registry=REGISTRY,
)

http_requests: Final = Counter(
    "compass_http_requests_total",
    "Requests by route and status.",
    ["route", "method", "status"],
    registry=REGISTRY,
)


def render() -> bytes:
    return generate_latest(REGISTRY)
