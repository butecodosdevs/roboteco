"""structlog: JSON in production, pretty in dev, tokens never in the clear.

`edit_token` and `share_token` are the whole security model for a private link, so
they are hashed to eight hex characters before they reach a log line — the same
treatment a password gets, and enough to correlate lines about one test.
"""

from __future__ import annotations

import hashlib
import logging
import sys
from collections.abc import MutableMapping
from typing import Any, Final

import structlog

from political_compass.config import settings

REDACTED_KEYS: Final = frozenset({"edit_token", "share_token", "cookie", "claim_cookie"})


def fingerprint(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()[:8]


def redact(
    _logger: Any, _name: str, event_dict: MutableMapping[str, Any]
) -> MutableMapping[str, Any]:
    for key in list(event_dict):
        if key in REDACTED_KEYS and isinstance(event_dict[key], str):
            event_dict[key] = f"sha256:{fingerprint(event_dict[key])}"
    return event_dict


def configure_logging() -> None:
    logging.basicConfig(format="%(message)s", stream=sys.stdout, level=logging.INFO)
    renderer = (
        structlog.processors.JSONRenderer()
        if settings().log_format == "json"
        else structlog.dev.ConsoleRenderer(colors=False)
    )
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            redact,
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            renderer,
        ],
        wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
        cache_logger_on_first_use=True,
    )
