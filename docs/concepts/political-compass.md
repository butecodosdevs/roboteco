# Political compass

## What it is

A second service in this repository: `services/political-compass`, Python 3.14, FastAPI, its own tests and its own image. The bot reaches it over HTTP and the service reaches the bot back with a signed webhook.

The member runs `/compasso-politico`, receives a private link, answers 62 statements over 6 pages, and can flip a blue bar to share their progress live. When they do, the bot posts a watch link in the channel where the command ran, and anyone who opens it sees the answers land in real time.

## What it's for

A long form questionnaire has no business inside the bot process. It needs its own request rate, its own pages, its own database tables and its own release cadence, and none of that is Discord. The bot keeps the two things that *are* Discord: the slash command and the channel message.

The split is also what makes the sharing feature honest. A spectator page is unauthenticated by nature — whoever holds the link sees the test. Keeping that page in a separate service means the bot's session cookies, its panel and its `Client` object are never in the same address space as an anonymous viewer.

## How it works

### The layers

| Layer | Knows | Does not know |
| --- | --- | --- |
| `domain/` | statements, scoring, the `CompassTest` aggregate, domain events | SQL, HTTP, JSON, pydantic |
| `application/` | commands and queries, `Protocol` ports | how a port is implemented |
| `infrastructure/` | SQLAlchemy, the outbox, the webhook client | the routers |
| `interfaces/` | FastAPI, static files, metrics, logging | SQL |

`domain` and `application` talk to `application/ports/__init__.py`, which is nothing but `Protocol` classes. `infrastructure` is the only layer allowed to import SQLAlchemy, `interfaces` the only one allowed to import FastAPI, and `tests/unit/test_layers.py` walks the real source with `ast` and fails the build when that stops being true. A `from fastapi import ...` in the aggregate is a red test, not a review comment.

### The invite

The link is `base64url(guild_id:user_id:channel_id)` followed by an HMAC-SHA256 of that body, keyed by `COMPASS_INVITE_SECRET`:

```
MTAwMDAwMDAwMDAwMDAwMDAxOjIwMDAwMDAwMDAwMDAwMDAwMjozMDAwMDAwMDAwMDAwMDAwMDM.BPCVgTTNI0j_E0OSETX48bzvdw_ivfnEkCuGZ_rDRzc
```

Two properties, both load bearing:

- **Signed**, so the page cannot invent a guild. Without the signature the test would have to be told whose it is in the request body, and anyone could file a test against anyone.
- **Deterministic**, so `/compasso-politico` run twice returns the same link and resumes the same test. That is why there is no lookup route and no extra table: the token *is* the lookup. `channel_id` rides in the token because the sharing message goes to the channel where the command ran, even if the member opens the link elsewhere.

The bot mints it in `src/modules/compass/compass.service.ts`, the service verifies it in `src/political_compass/invite.py`, and both are pinned to one golden vector in `tests/unit/test_invite.py`. If either side changes the encoding, the field order or the signature, that test names the side that moved.

### The test and its consent

`GET /political/api/own/{edit_token}` answers 404 until a row exists. Nothing is written when the link is opened — the notice comes first, and `POST /political/api/start/{edit_token}` is where consent lives and where the row is born. A member who closes the page before accepting leaves no trace.

Answers accumulate on the aggregate, one page at a time (`POST /test/{edit_token}`), and the aggregate refuses a statement that does not belong to the open page or a test that is already finished. `edit_token` is a `Text` column rather than `String(64)` because the signed invite is longer than 64 characters.

### Sharing, and the outbox

`POST /share/{edit_token}` mints a `share_token` and emits `SharingEnabled`; `DELETE` nulls the token and emits `SharingDisabled`. Turning sharing off kills the spectator link, because the query the watch page uses filters on a non-null token.

The events never travel inline. `SqlTestRepository.save(test, events)` writes the aggregate *and* the `compass_outbox` row in one transaction, so a test that was saved always has its event and an event always has its test. A dispatcher claims rows with `FOR UPDATE SKIP LOCKED`, increments `attempts` **before** the HTTP call, and posts to the bot. That ordering is deliberate: a crash between the claim and the call loses a delivery, which is the right way to lose one, instead of retrying a request that may have succeeded.

The bot's side is a raw route. `src/core/raw-route.ts` is a small seam for endpoints that must see the bytes as sent, because `readBody` parses JSON and an HMAC over a re-serialised body never matches. The route verifies `HMAC-SHA256(secret, f"{timestamp}.{body}")` with a 300 second tolerance, posts or deletes the watch message, and remembers the message as `roboteco:compass:watch:<test_id>` → `channelId:messageId` in Valkey so the delete can find it later.

### Erasing

`/privacy delete` calls `CompassModule.onUserErase`, which `POST`s `/political/api/erase` signed with the same secret. `guild_id: null` means every guild. The delete removes the row, which kills the private link and the spectator link at once — the strongest form of revoke, because there is nothing left to revoke.

## Example: the whole flow

```
/compasso-politico
  → CompassService.link()            signed invite, ephemeral reply
  → browser: GET  /political/api/own/{invite}        404, show the notice
  → browser: POST /political/api/start/{invite}      row born, consent recorded
  → browser: POST /political/api/test/{invite}       one page per request
  → browser: POST /political/api/share/{invite}      SharingEnabled
      → outbox row → dispatcher → POST /api/compass/webhook (signed)
      → bot posts the watch link in the originating channel
  → spectator: GET /political/api/watch/{share_token} every 2 s
  → browser: DELETE /political/api/share/{invite}    SharingDisabled
      → bot deletes the message, spectator link is a 404
```

Polling and not SSE: the page has to survive a closed laptop lid and a phone that changed networks, and a 2 second poll over one row is cheaper than the reconnect logic a stream needs. The spec calls for "real time", and two seconds is what that means here.

## Where the pieces live

| Path | What |
| --- | --- |
| `src/modules/compass/` | the command, the invite mirror, the webhook route |
| `services/political-compass/src/political_compass/` | the service, layer by layer |
| `services/political-compass/tests/` | unit, integration against Postgres, e2e over the ASGI app |
| `services/political-compass/web/` | the pages: `index.html` for the test, `watch.html` for the spectator |
| `deploy/political-compass.yaml` | Service and Deployment |
