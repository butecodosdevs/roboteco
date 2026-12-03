"""The invite format is a contract with the bot, so it is pinned by a vector.

`src/modules/compass/compass.service.ts` mints the same token, in TypeScript. If either
side changes the encoding, the signature, or the field order, this vector stops
matching and the failure says which side moved.
"""

from __future__ import annotations

import pytest

from political_compass.invite import BadInvite, mint, verify

SECRET = "golden-secret"
IDS = {
    "guild_id": "100000000000000001",
    "user_id": "200000000000000002",
    "channel_id": "300000000000000003",
}

#: Produced by the bot side (`compass.service.ts`) for the ids above.
GOLDEN = (
    "MTAwMDAwMDAwMDAwMDAwMDAxOjIwMDAwMDAwMDAwMDAwMDAwMjozMDAwMDAwMDAwMDAwMDAwMDM"
    ".BPCVgTTNI0j_E0OSETX48bzvdw_ivfnEkCuGZ_rDRzc"
)


def test_the_invite_matches_the_bot_side_vector() -> None:
    assert mint(SECRET, **IDS) == GOLDEN  # type: ignore[arg-type]


def test_the_invite_round_trips_every_field() -> None:
    invite = verify(SECRET, GOLDEN)
    assert (invite.guild_id, invite.user_id, invite.channel_id) == (
        IDS["guild_id"],
        IDS["user_id"],
        IDS["channel_id"],
    )


def test_the_same_ids_always_mint_the_same_token() -> None:
    # Determinism is what makes a second `/compasso-politico` resume the same test.
    assert mint(SECRET, **IDS) == mint(SECRET, **IDS)  # type: ignore[arg-type]


def test_another_key_or_a_fiddled_body_is_refused() -> None:
    with pytest.raises(BadInvite):
        verify("another-secret", GOLDEN)
    body, _, mac = GOLDEN.partition(".")
    with pytest.raises(BadInvite):
        verify(SECRET, f"{body}x.{mac}")
    with pytest.raises(BadInvite):
        verify(SECRET, "no-dot-here")
