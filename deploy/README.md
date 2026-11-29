# roboteco in the cluster

The community's Discord bot (`butecodosdevs/roboteco`) and its web admin panel,
at `roboteco.giomartins.dev`.

## What runs here

| Object | What it is |
| --- | --- |
| `Deployment/roboteco` | the bot plus the panel's HTTP server (one process, one pod) |
| `Deployment/postgres` | the bot's database. PVC `postgres-data` |
| `Deployment/garage` | the bot's S3 object storage. PVC `garage-data` |
| `Deployment/valkey` | the bot's cache (plugin KV, counters). No PVC |
| `PVC/roboteco-panel` | `panel/settings.json`, `panel/commands.json` and `panel/plugins.json` |
| `CronJob/pg-backup` | daily database dump to the Garage bucket |
| `Service/roboteco` `:3000` | the Ingress backend |
| `Ingress/ing-roboteco` | `roboteco.giomartins.dev` → `roboteco:3000` |

The namespace is the bot's **whole** environment: nothing is shared with
`persistence/`. Creating or destroying `roboteco` touches no other app, and
another service's `DROP DATABASE` does not reach the bot.

The price is RAM: `postgres` asks for 256Mi and `garage` 128Mi. On a node with
four cores and 24Gi, that is a cheap trade for real isolation.

The database starts empty and the schema comes from the migration
`initContainer`; the `roboteco` bucket comes from Garage's `--single-node`, with
the S3 key already in the `roboteco` Secret.

## First bring-up, in order

### 1. Namespace and registry credential (on the host)

```bash
sudo bash k8s/bootstrap/namespaces.sh
```

`roboteco` is already on the list. Without the `imagePullSecret` the pod sits in
`ImagePullBackOff` and ArgoCD shows `Synced`/`Progressing` — the Secret is manual
bootstrap because it holds a credential.

### 2. Database, bucket and the bot's Secret (on the host, with the bot's `.env` at hand)

```bash
sudo bash k8s/bootstrap/roboteco-secret.sh --env /path/to/.env
```

Creates the namespace's three Secrets (`postgres`, `garage`, `roboteco`). It reads
from `.env`: `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`,
`PANEL_ALLOWED_EMAILS`. On the first run it generates: `POSTGRES_PASSWORD`, the S3
key, `GARAGE_RPC_SECRET`, `PANEL_SECRET` (if `.env` does not bring one) and
`PANEL_TOKEN`. Running it again **reuses** the passwords already in the Secrets —
rotating `POSTGRES_PASSWORD` with a populated PVC does not change the database's
real password and would break `DATABASE_URL`.

The panel login uses the **same app** as the bot in the Discord Developer Portal:
besides `DISCORD_CLIENT_SECRET` (OAuth2 tab), register
`https://roboteco.giomartins.dev/api/auth/callback/discord` as a redirect. Without
that Discord refuses the return with `invalid_redirect_uri`.

The script is idempotent. After running it:

```bash
sudo k3s kubectl -n roboteco rollout restart deploy/roboteco
```

### 3. DNS and Access (Terraform, manual)

`roboteco.giomartins.dev` is in `locals.tf` (`services`) and in
`excluded_hostnames` (`variables.tf`). The record only exists after an apply:

```bash
gh workflow run tf-ci-cd.yml -f apply_plan=sim
```

Without the apply the Ingress receives no traffic — the record does not resolve.
The host stays out of Cloudflare Access on purpose: the panel has its own login
(Discord), and two redirects in a row do not close.

### 4. Image and deploy

The whole pipeline lives in this repository:

| Workflow | Where it runs | What it does |
| --- | --- | --- |
| `ci.yml` | `ubuntu-latest` | typecheck, lint, migration on a fresh database, `panel:check` |
| `cd.yml` | `vps-arm64` | arm64 build, push, digest commit in `deploy/`, ArgoCD webhook |

`cd.yml` is named for what it does on `main`. It has no `pull_request` trigger:
`ci.yml` already proves the code compiles, including the plugin stage's Rust
toolchain (`pnpm plugins:build` in its Tests step), so a second build on a PR only
ever caught a Dockerfile mistake — which, on `main`, publishes nothing and leaves
production on the previous image. Keeping it cost more than it gave: every PR
touched the cluster runner and collected a check the ruleset does not require, so
a red one blocked nothing.

The split is not a preference. `ci.yml` runs on a GitHub runner because this repo
is public and takes fork PRs: a stranger's code must never run in a pod that has
the registry credential mounted. `cd.yml` runs on `vps-arm64` because the
registry is `registry.support.svc.cluster.local:5000` — plain HTTP, no public DNS,
reachable only from inside the cluster. No GitHub runner would push an image
there. Only commits already on `main` reach that pod.

The deploy is a commit: `cd.yml` runs `scripts/bump-digest.sh`, commits the
digest into `deploy/deployment.yaml` and pushes it with the `DEPLOY_KEY` deploy key
(write on this repository only; no account PAT), then calls the ArgoCD webhook so
it re-reads git right away. ArgoCD applies.

The deploy key exists because `main` requires 1 approval: GitHub refuses the
Actions `Integration` as a ruleset bypass
(`must be part of the ruleset source or owner organization`), but accepts a
`DeployKey`. A digest bump has nothing to review — it is the hash of an image the
tests already approved.

**The digest commit does not trigger another build.** It lands on `main` with
`[skip ci]` in the message, and `ci.yml` also ignores `deploy/**` and
`kustomization.yaml` on the push trigger. Without both, the cycle would be:
commit → `ci` → `cd` → build → new digest → commit.

Trigger it by hand:

```bash
gh workflow run cd.yml -R butecodosdevs/roboteco
```

**A new app's first boot has a race**: the manifest is born with a digest that
does not exist in the registry yet, and until the first build finishes the pod
sits in `ImagePullBackOff`. It is expected — `bump-digest.sh` swaps the line and
the next sync brings the pod up.

### 5. Discord commands

The bot does **not** register slash commands by itself on boot: registration is a
separate command, because it replaces the whole scope's set and running it on every
restart would be a POST to Discord per deploy.

```bash
sudo k3s kubectl -n roboteco exec deploy/roboteco -- \
  node --enable-source-maps dist/deploy-commands.js
```

Running it again is only needed when a command changes (name, description,
options). No pod restart afterwards.

## Operation

```bash
# state
sudo k3s kubectl -n roboteco get pods,svc,ingress
sudo k3s kubectl -n roboteco logs deploy/roboteco --tail=100

# migration log (initContainer)
sudo k3s kubectl -n roboteco logs deploy/roboteco -c migrate

# is the panel up?
curl -s https://roboteco.giomartins.dev/health
```

### What the panel writes, and where

| File | Lives in | Survives |
| --- | --- | --- |
| `panel/settings.json` | PVC `roboteco-panel` | redeploy (it is a volume) |
| `panel/commands.json` | PVC `roboteco-panel` | redeploy |
| `panel/plugins.json` | PVC `roboteco-panel` | redeploy |
| `plugins/registry.json` | container filesystem | process restart, **not** a redeploy |

`plugins/registry.json` is deliberately not a volume: the one in git is the source
of truth for which plugin is installed and what it may do, and a volume would hide
the new version on every deploy. Whether a plugin *runs* is the operator's decision,
so it is not in that file — it is `panel/plugins.json`, on the volume, and a plugin
nobody turned on is off. A plugin that arrives with a deploy arrives stopped, and
enabling it in the panel is what publishes its commands to Discord.

The email allowlist lives in **both** places: in the Secret (`PANEL_ALLOWED_EMAILS`,
the initial state) and in `panel/settings.json` (what the panel saves). The file
wins over the Secret whenever it exists, so editing in the panel works without
touching the Secret. The reverse does not hold: changing the Secret does not
override an existing file.

### Plugins: `.wasm` is built by the image

`plugins/dist/*.wasm` is a build artifact and is in `.gitignore`. The Dockerfile's
`plugins` stage compiles every directory under `plugins/` that has a
`Cargo.toml` (skipping `fixtures/` and `sdk/`) and copies the result into
`plugins/dist` in the runtime layer. Nothing has to be committed for a plugin to
reach the cluster: the source under `plugins/` is the whole input.

`plugins/registry.json` is what decides what is installed and what it may do. An
entry whose `wasm` path is missing from the image shows up in the panel as "did not
load: ENOENT" and registers no command. `enabled` is not in that file: it lives in
`panel/plugins.json`, and an entry nobody turned on is off — which is what the bot
logs (`No plugins installed in the registry` is the empty-registry case; a loaded
plugin logs `Plugin loaded`).

Installing a plugin from the panel is not supported by design: granting a plugin
permissions is a reviewed diff in `registry.json`, not a runtime action.

A plugin command only appears in Discord after a publish: either the panel's Enable
button, or `node --enable-source-maps dist/deploy-commands.js`. The manifest is read
from the `.wasm` at that moment, and the plugin commands are part of the bulk `PUT`
that replaces the whole command set.

### Restart from the panel

`ROBOTECO_RESTART=docker` is set in the Deployment: the panel's "Restart" button
does `kill -TERM 1`, PID 1 is node, and the kubelet brings the container back.
There is no docker to talk to — the variable name is historical, the effect is the
same as in the compose file.

## Why a single pod

The panel reads the bot's state from memory (`client.guilds`, `client.isReady()`).
Splitting into two Deployments would force inventing an RPC to answer what is today
a field read. The accepted price: the panel goes down with the bot — which is the
bot's own panel, so it is honest.

`strategy: Recreate` is not a preference: the PVC is `ReadWriteOnce` (two pods
writing the same JSONs) and two gateways with the same token fight over the Discord
session.
