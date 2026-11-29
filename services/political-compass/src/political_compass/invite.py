"""The invite the bot mints for `/compasso-politico`.

An unsigned token in the URL would mean the page takes `guild_id` and `user_id` from
the request body, and anyone could file a test against any guild. So the token *is*
the claim: `base64url(guild_id:user_id:channel_id) . hmac_sha256`, signed with a
secret only the bot and this service hold.

Deterministic on purpose: the same member in the same channel gets the same token, so
running the command again re-opens the test they already started instead of creating a
second one. "Resume where you stopped" then needs no lookup route and no extra table —
the row is already addressed by the link.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
from dataclasses import dataclass

MAX_AGE_SECONDS = 90 * 24 * 60 * 60


class BadInvite(Exception):
    """Malformed, unsigned, or signed with another key."""


@dataclass(frozen=True, slots=True)
class Invite:
    guild_id: str
    user_id: str
    channel_id: str


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _mac(secret: str, body: str) -> str:
    return _b64(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())


def mint(secret: str, *, guild_id: str, user_id: str, channel_id: str) -> str:
    body = _b64(f"{guild_id}:{user_id}:{channel_id}".encode())
    return f"{body}.{_mac(secret, body)}"


def verify(secret: str, token: str) -> Invite:
    body, _, signature = token.partition(".")
    if not body or not signature:
        raise BadInvite(token)
    # `compare_digest`, so a token whose base64 was fiddled with cannot pass on a
    # coincidence of the digest.
    if not hmac.compare_digest(_mac(secret, body), signature):
        raise BadInvite(token)

    try:
        guild_id, user_id, channel_id = _unb64(body).decode().split(":")
    except (ValueError, UnicodeDecodeError) as error:
        raise BadInvite(token) from error
    if not (guild_id and user_id and channel_id):
        raise BadInvite(token)
    return Invite(guild_id=guild_id, user_id=user_id, channel_id=channel_id)
