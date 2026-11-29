#!/usr/bin/env bash
# bump-digest.sh — records the digest the CI just published into this repository.
#
# ## Why this exists
#
# Every manifest under `deploy/` pins a **digest**, not a tag:
#
#     image: registry.giomartins.dev:5000/roboteco@sha256:f5952031...
#
# Pinning a digest is the right choice (immutable, and it is what prevents an
# accidental "version upgrade" in the middle of another change). But the CI pushes
# to the registry and someone has to write the new digest into the manifest —
# otherwise the pod stays on the old image forever, with a green CI.
#
# ## Why here and not in the infra repository
#
# The manifest lives in the same repository as the code it describes. A deploy
# becomes a single commit, reviewable next to the change that motivated it, and
# not an anonymous commit in a different repository. The infra repository kept
# only what is cluster bootstrap (namespace, registry credential, ArgoCD).
#
# ## Usage
#
#   ./scripts/bump-digest.sh <app> <digest>
#
# E.g.: ./scripts/bump-digest.sh roboteco sha256:52326c1d3002...
#
# Exits 0 when there is nothing to do (the manifest already has the digest) — the
# workflow must not fail because of that.
set -euo pipefail

: "${1:?usage: bump-digest.sh <app> <digest>}"
APP="$1"
DIGEST="$2"

case "$DIGEST" in
  sha256:*) ;;
  *) echo "invalid digest: $DIGEST" >&2; exit 2 ;;
esac

REGISTRY_HOST="registry.giomartins.dev:5000"

# The filter requires `image:` at the start of the line: a comment that mentions
# the image must not match, or the script would rewrite text.
#
# `while read` instead of `mapfile`: macOS's bash 3.2 (the script runs on the
# runner AND by hand) has no `mapfile`.
#
# The filter accepts `@sha256:` AND `:tag`. A tag exists only on an app's FIRST
# deploy: the manifest is born with `:latest` because the digest has not been
# published yet, and this script swaps it for `@sha256:` on the CI's first run.
# After that the line never goes back to a tag.
FILES=$(grep -rlE "^[[:space:]]*image: ${REGISTRY_HOST}/${APP}(@sha256:|:)" deploy --include='*.yaml' 2>/dev/null || true)

if [ -z "$FILES" ]; then
  echo "::error::no manifest under deploy/ references ${REGISTRY_HOST}/${APP}@sha256:..."
  echo "If this is a new app, create the manifest before enabling the bump."
  exit 1
fi

CHANGED=0
# `IFS` with a newline: repo filenames have no spaces, and this avoids depending
# on arrays (macOS's bash 3.2 has no `mapfile`).
OLDIFS="$IFS"; IFS='
'
for f in $FILES; do
  IFS="$OLDIFS"
  [ -n "$f" ] || continue
  if grep -q "${REGISTRY_HOST}/${APP}@${DIGEST}\b" "$f"; then
    echo "  $f already at ${DIGEST:0:19}..."
    continue
  fi
  echo "  $f: updating to ${DIGEST:0:19}..."
  # `perl -pi` instead of `sed -i`: macOS's BSD sed and the runner's GNU sed have
  # different `-i` syntaxes, and this script runs on both.
  if grep -q "${REGISTRY_HOST}/${APP}@sha256:" "$f"; then
    # Normal path: old digest -> new digest. `\@` is NOT decoration: in Perl,
    # inside a double-quoted string, `@sha256` is interpolated as an ARRAY (a
    # valid array name) and becomes an empty string — the regex stops matching and
    # the script "works" without changing anything.
    perl -pi -e "s|(${REGISTRY_HOST}/${APP})\@sha256:[0-9a-f]{64}|\$1\@${DIGEST}|g" "$f"
  else
    # First deploy: the line still has `:tag`. Swap the tag for the digest.
    perl -pi -e "s|(${REGISTRY_HOST}/${APP}):[A-Za-z0-9._-]+|\$1\@${DIGEST}|g" "$f"
  fi
  CHANGED=1
  IFS='
'
done
IFS="$OLDIFS"

if [ "$CHANGED" -eq 0 ]; then
  echo "nothing to do (digest already in the manifest)"
  exit 0
fi

# Only PREPARES (`git add`); the commit is the workflow's, one per run.
# shellcheck disable=SC2086
git add $FILES
echo "staged"
