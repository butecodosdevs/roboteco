"""The one place that signs a request to the bot.

`HMAC-SHA256(secret, f"{timestamp}.{body}")` in a header beside the timestamp, and the
bot recomputes it over the raw body it received. Signing the timestamp too is what
bounds replay: a captured request stops verifying once the clock moves past the
tolerance, without the service having to keep a nonce table.
"""

from __future__ import annotations

import hashlib
import hmac
import json
from datetime import UTC, datetime
from typing import Any, Final

import httpx

#: The header names, in one place, because the bot has the mirror image of this.
SIGNATURE_HEADER: Final = "X-Compass-Signature"
TIMESTAMP_HEADER: Final = "X-Compass-Timestamp"


def sign(secret: str, timestamp: str, body: bytes) -> str:
    return hmac.new(
        secret.encode(), f"{timestamp}.".encode() + body, hashlib.sha256
    ).hexdigest()


#: How far the timestamp may be from now, in seconds. Both sides use the same number.
TOLERANCE_SECONDS: Final = 300


def verify(
    secret: str,
    timestamp: str | None,
    body: bytes,
    signature: str | None,
    *,
    now: datetime | None = None,
) -> bool:
    """The mirror of the bot's check, for the one request the bot sends back here:
    `/privacy delete`. Same envelope, same tolerance, no nonce table."""
    if not (timestamp and signature):
        return False
    try:
        sent = int(timestamp)
    except ValueError:
        return False
    moment = now or datetime.now(UTC)
    if abs(moment.timestamp() - sent) > TOLERANCE_SECONDS:
        return False
    return hmac.compare_digest(sign(secret, timestamp, body), signature)



class WebhookClient:
    """Posts one event to the bot. Raises on a non-2xx so the outbox retries."""

    def __init__(self, url: str, secret: str, timeout: float = 5.0) -> None:
        self._url = url
        self._secret = secret
        self._timeout = timeout

    async def send(self, event: str, payload: dict[str, Any]) -> None:
        body = json.dumps({"event": event, "payload": payload}, separators=(",", ":")).encode()
        timestamp = str(int(datetime.now(UTC).timestamp()))
        async with httpx.AsyncClient(timeout=self._timeout) as client:
            response = await client.post(
                self._url,
                content=body,
                headers={
                    "content-type": "application/json",
                    SIGNATURE_HEADER: sign(self._secret, timestamp, body),
                    TIMESTAMP_HEADER: timestamp,
                },
            )
            response.raise_for_status()
