"""The whole flow through HTTP: notice, accept, 62 answers, share, watch, revoke.

Every assertion here is about behaviour a member or a spectator can observe. Where
the check needs the database — the outbox rows, the single-use claim, the durations —
it reads the table directly instead of trusting the response the app just built.
"""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from sqlalchemy import select

from tests.conftest import all_on_the_agree_side

pytestmark = pytest.mark.usefixtures("app_env")


async def outbox_events() -> list[tuple[str, dict[str, Any]]]:
    from political_compass.infrastructure.db import session
    from political_compass.infrastructure.db.models import OutboxRow

    async with session.sessions()() as active:
        rows = (await active.scalars(select(OutboxRow).order_by(OutboxRow.id))).all()
    return [(row.event, row.payload) for row in rows]


async def test_before_accept_there_is_no_test(client: httpx.AsyncClient, invite: str) -> None:
    response = await client.get(f"/political/api/own/{invite}")
    # 404, not 401: the page shows the notice on 404 and nothing was stored.
    assert response.status_code == 404
    assert response.json()["detail"] == "not_found"


async def test_accepting_creates_the_row_and_opens_on_page_one(
    client: httpx.AsyncClient, invite: str
) -> None:
    response = await client.post(f"/political/api/start/{invite}")
    assert response.status_code == 200
    body = response.json()
    assert body["answered"] == 0
    assert body["total"] == 62
    assert body["finished"] is False
    assert body["sharing"] is False
    assert body["current"]["id"] == 1
    # The claim cookie is HttpOnly and scoped to /political.
    cookie = response.headers["set-cookie"]
    assert "compass_claim=" in cookie
    assert "HttpOnly" in cookie
    assert "Path=/political" in cookie


async def test_a_malformed_invite_is_a_404_not_a_400(
    client: httpx.AsyncClient,
) -> None:
    response = await client.post("/political/api/start/not-a-signed-token")
    assert response.status_code == 404


async def test_an_invite_signed_with_another_key_is_refused(
    client: httpx.AsyncClient,
) -> None:
    from political_compass.invite import mint

    forged = mint("another-secret", guild_id="1", user_id="2", channel_id="3")
    response = await client.post(f"/political/api/start/{forged}")
    assert response.status_code == 404


async def test_the_second_browser_is_forbidden_not_told_the_test_is_gone(
    client: httpx.AsyncClient, invite: str
) -> None:
    first = await client.post(f"/political/api/start/{invite}")
    assert first.status_code == 200
    claim = first.cookies["compass_claim"]

    # A second browser: same URL, no cookie.
    async with httpx.AsyncClient(
        transport=client._transport, base_url="http://testserver"
    ) as second:
        response = await second.get(f"/political/api/own/{invite}")
    # 403: the test exists, this browser is not the one that owns it.
    assert response.status_code == 403
    assert response.json()["detail"] == "not_your_token"

    # The first browser keeps working, because the cookie matches.
    again = await client.get(
        f"/political/api/own/{invite}", cookies={"compass_claim": claim}
    )
    assert again.status_code == 200


async def test_the_link_alone_does_not_hand_the_owner_answers_to_another_browser(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    await client.post(
        f"/political/api/test/{invite}",
        json={"statement_id": 1, "answer": 1, "duration_ms": 1234},
    )

    async with httpx.AsyncClient(
        transport=client._transport, base_url="http://testserver"
    ) as second:
        response = await second.post(f"/political/api/start/{invite}")
    # `POST /start` is idempotent for the owner only; the link is in the URL, so it
    # cannot be the credential.
    assert response.status_code == 403
    assert "answers" not in response.json()


async def test_the_claim_cannot_be_computed_from_the_link(
    client: httpx.AsyncClient, invite: str
) -> None:
    first = await client.post(f"/political/api/start/{invite}")
    claim = first.cookies["compass_claim"]
    # The old bug: the cookie was `edit_token[:32]`, which is in the URL.
    assert claim != invite[:32]
    # Nor is it the body, which decodes to `guild:user:channel`.
    assert claim != invite.partition(".")[0]


async def test_concurrent_accepts_do_not_raise_on_the_unique_index(
    client: httpx.AsyncClient, invite: str
) -> None:
    import asyncio

    # A double click on Accept: all of them share no cookie yet, exactly like five
    # tabs opened at once.
    responses = await asyncio.gather(
        *(
            client.post(f"/political/api/start/{invite}")
            for _ in range(5)
        )
    )
    statuses = sorted(response.status_code for response in responses)
    # One claim wins; the rest see "already claimed by another browser". None is a 500.
    assert statuses.count(200) == 1, statuses
    assert set(statuses) <= {200, 403}, statuses


async def test_the_bot_can_release_a_claim_so_a_locked_out_member_gets_back_in(
    client: httpx.AsyncClient, invite: str
) -> None:
    import hashlib
    import hmac
    import json
    import time

    first = await client.post(f"/political/api/start/{invite}")
    assert first.status_code == 200
    # The browser that owned it is gone: no cookie.
    async with httpx.AsyncClient(
        transport=client._transport, base_url="http://testserver"
    ) as second:
        assert (await second.get(f"/political/api/own/{invite}")).status_code == 403

        body = json.dumps({"edit_token": invite}).encode()
        timestamp = str(int(time.time()))
        signature = hmac.new(
            b"test-invite-secret", f"{timestamp}.".encode() + body, hashlib.sha256
        ).hexdigest()
        released = await second.post(
            "/political/api/reclaim",
            content=body,
            headers={
                "content-type": "application/json",
                "X-Compass-Signature": signature,
                "X-Compass-Timestamp": timestamp,
            },
        )
        assert released.status_code == 200
        assert released.json() == {"released": True}

        # Same member, same invite, new browser: now it can claim the test again.
        again = await second.post(f"/political/api/start/{invite}")
    assert again.status_code == 200
    assert again.json()["total"] == 62


async def test_reclaim_without_the_bot_signature_is_refused(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    response = await client.post("/political/api/reclaim", json={"edit_token": invite})
    assert response.status_code == 401
    # Still claimed: an unsigned caller changed nothing.
    async with httpx.AsyncClient(
        transport=client._transport, base_url="http://testserver"
    ) as second:
        assert (await second.get(f"/political/api/own/{invite}")).status_code == 403


async def test_answers_accumulate_and_finish_freezes_the_coordinates(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    payloads = all_on_the_agree_side()

    for payload in payloads[:-1]:
        response = await client.post(f"/political/api/test/{invite}", json=payload)
        assert response.status_code == 200
        assert response.json()["finished"] is False

    last = await client.post(f"/political/api/test/{invite}", json=payloads[-1])
    assert last.status_code == 200
    body = last.json()
    assert body["finished"] is True
    assert body["economic"] == pytest.approx(9.96)
    assert body["social"] == pytest.approx(10.00)
    assert body["quadrant"] == "auth_right"


async def test_the_same_statement_twice_replaces_instead_of_counting_twice(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    await client.post(
        f"/political/api/test/{invite}",
        json={"statement_id": 1, "answer": 1, "duration_ms": 100},
    )
    second = await client.post(
        f"/political/api/test/{invite}",
        json={"statement_id": 1, "answer": 4, "duration_ms": 900},
    )
    body = second.json()
    assert body["answers"] == {"1": 4}
    assert body["durations"] == {"1": 900}


async def test_a_finished_test_refuses_new_answers(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    for payload in all_on_the_agree_side():
        await client.post(f"/political/api/test/{invite}", json=payload)

    response = await client.post(
        f"/political/api/test/{invite}",
        json={"statement_id": 1, "answer": 1, "duration_ms": 10},
    )
    assert response.status_code == 409
    assert response.json()["detail"] == "finished"


async def test_an_out_of_range_answer_is_rejected_before_the_domain(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    for bad in (
        {"statement_id": 1, "answer": 5, "duration_ms": 10},
        {"statement_id": 63, "answer": 1, "duration_ms": 10},
        {"statement_id": 1, "answer": 1, "duration_ms": -1},
    ):
        response = await client.post(f"/political/api/test/{invite}", json=bad)
        assert response.status_code == 422, bad


async def test_watch_is_404_before_sharing_and_after_stopping(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    share = await client.post(f"/political/api/share/{invite}")
    assert share.status_code == 200
    token = share.json()["share_token"]
    assert share.json()["watch_url"].endswith(f"/watch.html?t={token}")

    watching = await client.get(f"/political/api/watch/{token}")
    assert watching.status_code == 200
    assert watching.json()["answered"] == 0

    stopped = await client.delete(f"/political/api/share/{invite}")
    assert stopped.status_code == 200
    revoked = await client.get(f"/political/api/watch/{token}")
    assert revoked.status_code == 404


async def test_the_spectator_sees_the_answers_and_the_per_statement_time(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    await client.post(
        f"/political/api/test/{invite}",
        json={"statement_id": 1, "answer": 3, "duration_ms": 4321},
    )
    token = (await client.post(f"/political/api/share/{invite}")).json()["share_token"]

    view = (await client.get(f"/political/api/watch/{token}")).json()
    assert view["answered"] == 1
    assert view["current"]["id"] == 2
    (only,) = view["answers"]
    assert only["statement_id"] == 1
    assert only["answer"] == 3
    assert only["duration_ms"] == 4321


async def test_sharing_twice_keeps_the_same_link_and_emits_one_event(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    first = (await client.post(f"/political/api/share/{invite}")).json()["share_token"]
    second = (await client.post(f"/political/api/share/{invite}")).json()["share_token"]
    # A second press must not invalidate the link somebody already has open.
    assert first == second

    # And must not emit a second event: the bot would post a second message and only
    # remember one of them, so stopping sharing would leave the other in the channel.
    names = [name for name, _ in await outbox_events()]
    assert names.count("SharingEnabled") == 1


async def test_the_accept_is_idempotent_so_a_refresh_does_not_wipe_the_test(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    await client.post(
        f"/political/api/test/{invite}",
        json={"statement_id": 1, "answer": 2, "duration_ms": 500},
    )
    again = await client.post(f"/political/api/start/{invite}")
    assert again.status_code == 200
    assert again.json()["answered"] == 1


async def test_the_outbox_carries_the_start_and_both_sharing_events(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    await client.post(f"/political/api/share/{invite}")
    await client.delete(f"/political/api/share/{invite}")

    names = [name for name, _ in await outbox_events()]
    assert names[0] == "TestStarted"
    assert "SharingEnabled" in names
    assert "SharingDisabled" in names


async def test_the_second_browser_claim_is_recorded_so_a_forwarded_link_dies(
    client: httpx.AsyncClient, invite: str
) -> None:
    from sqlalchemy import func

    from political_compass.infrastructure.db import session
    from political_compass.infrastructure.db.models import CompassTestRow

    await client.post(f"/political/api/start/{invite}")
    async with session.sessions()() as active:
        claims = await active.scalar(select(func.count(CompassTestRow.claimed_at)))
    assert claims == 1


async def test_the_catalogue_serves_62_statements_on_six_pages(client: httpx.AsyncClient) -> None:
    body = (await client.get("/political/api/catalogue")).json()
    assert body["page_count"] == 6
    assert len(body["statements"]) == 62
    assert [len(page) for page in body["pages"]] == [7, 14, 18, 12, 5, 6]


async def test_health_and_ready_are_cheap_and_separate(client: httpx.AsyncClient) -> None:
    assert (await client.get("/healthz")).json() == {"status": "ok"}
    assert (await client.get("/readyz")).json() == {"status": "ok"}


async def test_metrics_export_the_domain_counters(client: httpx.AsyncClient, invite: str) -> None:
    await client.post(f"/political/api/start/{invite}")
    body = (await client.get("/metrics")).text
    assert "compass_tests_started_total" in body
    assert "compass_http_requests_total" in body


async def test_erase_of_an_unsigned_request_is_refused(
    client: httpx.AsyncClient, invite: str
) -> None:
    await client.post(f"/political/api/start/{invite}")
    # A delete endpoint anybody can call is a way to delete anybody's test.
    response = await client.post("/political/api/erase", json={"user_id": "200000000000000001"})
    assert response.status_code == 401
    assert (await client.get(f"/political/api/own/{invite}")).status_code == 200


async def test_erase_signed_by_the_bot_removes_the_member_tests(
    client: httpx.AsyncClient, invite: str
) -> None:
    import hashlib
    import hmac
    import json
    import time

    await client.post(f"/political/api/start/{invite}")
    body = json.dumps({"guild_id": None, "user_id": "200000000000000001"}).encode()
    timestamp = str(int(time.time()))
    signature = hmac.new(
        b"test-invite-secret", f"{timestamp}.".encode() + body, hashlib.sha256
    ).hexdigest()

    response = await client.post(
        "/political/api/erase",
        content=body,
        headers={
            "content-type": "application/json",
            "X-Compass-Signature": signature,
            "X-Compass-Timestamp": timestamp,
        },
    )
    assert response.status_code == 200
    assert response.json()["removed"] == 1
    # The row is gone, so the private link is dead — the strongest possible revoke.
    assert (await client.get(f"/political/api/own/{invite}")).status_code == 404


async def test_erase_with_a_stale_timestamp_is_refused(client: httpx.AsyncClient) -> None:
    import hashlib
    import hmac
    import json
    import time

    body = json.dumps({"guild_id": None, "user_id": "1"}).encode()
    timestamp = str(int(time.time()) - 3600)
    signature = hmac.new(
        b"test-invite-secret", f"{timestamp}.".encode() + body, hashlib.sha256
    ).hexdigest()
    response = await client.post(
        "/political/api/erase",
        content=body,
        headers={
            "content-type": "application/json",
            "X-Compass-Signature": signature,
            "X-Compass-Timestamp": timestamp,
        },
    )
    assert response.status_code == 401
