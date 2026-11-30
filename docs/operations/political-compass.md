# Operating the political compass

## What it is

A second Deployment, `political-compass`, in the same `roboteco` namespace, behind the same Ingress at `/political`. Python 3.14, its own image, its own Alembic migrations, its own outbox.

## What it's for

A separate runtime with a separate release. The bot deploys when `src/` changes, the compass deploys when `services/political-compass/` changes, and neither can break the other's boot. `cd.yml` builds both images in one matrix run — `fail-fast: false`, because the cluster must not end up with a new bot against an old service.

## How it works

### Configuration

| Variable | From | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | `Secret roboteco` | Same Postgres as the bot; Alembic owns `compass_tests` and `compass_outbox` |
| `COMPASS_INVITE_SECRET` | `Secret roboteco` | Signs the invite, and signs `/erase` |
| `BOT_WEBHOOK_SECRET` | `Secret roboteco` | Signs `SharingEnabled` / `SharingDisabled` |
| `COMPASS_PUBLIC_URL` | the manifest | `https://roboteco.giomartins.dev/political` — what the bot puts in front of `/?t=` |
| `COMPASS_URL` | the manifest | `http://political-compass:8000`, on the bot's Deployment — no `/political` suffix, `CompassService` appends it |
| `BOT_WEBHOOK_URL` | the manifest | `http://roboteco:3000/api/compass/webhook` |
| `COMPASS_WEB_DIR` | the manifest | `/app/web`, where the ConfigMap is mounted |
| `LOG_FORMAT` | the manifest | `json` in the cluster |

The two secrets live in the same `Secret roboteco` the bot already reads, on purpose: both processes must hold identical values, and two copies of one secret in two places is how they drift.

The bot needs the mirror image of three of those — `COMPASS_URL`, `COMPASS_INVITE_SECRET`, `COMPASS_PUBLIC_URL` — plus `BOT_WEBHOOK_SECRET` for the inbound webhook. Without `COMPASS_URL` and `COMPASS_PUBLIC_URL` the command answers "not reachable" instead of handing out a link that leads nowhere.

### Migrations

The Deployment's initContainer runs `alembic upgrade head` on every boot. It is idempotent, and it is how a migration reaches the cluster without a Job that ArgoCD applies once and never updates. The same image carries the migration code, so a migration and the code that needs it can never be a version apart.

If a migration fails, the initContainer fails, the pod never starts, and the previous ReplicaSet keeps serving. `kubectl -n roboteco logs deploy/political-compass -c migrate`.

### Health

| Endpoint | Touches Postgres | Used by |
| --- | --- | --- |
| `/healthz` | no | liveness |
| `/readyz` | `SELECT 1` | readiness |
| `/metrics` | no | Prometheus |

Liveness must not touch the database: a slow query would restart a process that is working, which turns a hiccup into a crash loop. Readiness is the one allowed to fail while Postgres is slow.

### The pages

`services/political-compass/web/` is a `configMapGenerator` named `political-compass-web`, mounted read-only at `/app/web`. It is a second generator, not a key in the panel's, because both directories contain an `index.html` and a ConfigMap cannot hold two files with the same key. Every page file must be listed there, `i18n.js` included, or the page is served without its copy. Fixed names and no hash, like the panel's: editing the CSS is a ConfigMap swap and a kubelet refresh, not a rebuild of the Python image.

### Watching it

- **Requests**: the `observe` middleware logs one line per request with `route`, `method`, `status` and `duration_ms`, and increments `http_requests{route,method,status}`.
- **The outbox**: a growing `compass_outbox` is the signal. Rows are claimed with `FOR UPDATE SKIP LOCKED` and `attempts` goes up before each call, so a row with a high `attempts` is a dead bot route:

  ```sh
  kubectl -n roboteco exec deploy/postgres -- psql -U roboteco -c \
    "select event, attempts, created_at from compass_outbox order by created_at desc limit 10"
  ```

- **Erases**: `/erase` logs one `tests_erased` line with `user_id`, `guild_id` and how many rows went, which is the audit trail for a `/privacy delete`.

### Rotating a secret

`COMPASS_INVITE_SECRET` is in two processes and is used for two things: minting invites and signing the bot's two routes (`/erase`, `/reclaim`). Rotating it invalidates every invite in flight — an old link fails verification and the page gets the same `not_found` a link that never existed gets, so the member re-runs the command, which mints a link under the new key. Before that, `/reclaim` is also a 401, so a locked-out member has to wait for the roll. It does *not* invalidate a share token, because those are random and stored.

Roll it in the `Secret`, then restart both: `kubectl -n roboteco rollout restart deploy/roboteco deploy/political-compass`. Restart them together; between the two restarts one side mints what the other rejects.

### Rollback

Images are pinned per app by digest, so `git revert` the `deploy: political-compass arm64 image` commit and let ArgoCD sync. A rollback does not undo a migration; Alembic is forward-only here, so a rollback that needs the old schema has to be its own `alembic downgrade` in a migration with a new revision.

## Local development

```sh
cd services/political-compass
uv sync
uv run pytest                 # testcontainers starts its own Postgres
uv run uvicorn political_compass.interfaces.http.app:create_app --factory --port 8000
```

`create_app` refuses to start without `COMPASS_INVITE_SECRET`, on purpose: without the key every invite fails to verify, which looks exactly like "no tests exist".

The bot needs `COMPASS_URL=http://127.0.0.1:8000`, `COMPASS_PUBLIC_URL=http://127.0.0.1:8000/political`, the same `COMPASS_INVITE_SECRET`, and `BOT_WEBHOOK_SECRET` matching the service's. The pages are served by the service, so there is no separate front dev server.
