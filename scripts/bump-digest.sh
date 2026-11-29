#!/usr/bin/env bash
# bump-digest.sh — grava neste repositório o digest que o CI acabou de publicar.
#
# ## Por que isto existe
#
# Todo manifesto em `deploy/` fixa **digest**, não tag:
#
#     image: registry.giomartins.dev:5000/roboteco@sha256:f5952031...
#
# Fixar digest é a escolha certa (imutável, e é o que impede "upgrade de versão"
# acidental no meio de outra mudança). Mas o CI publica no registry e alguém
# precisa escrever o digest novo no manifesto — senão o pod continua na imagem
# velha, para sempre, com o CI verde.
#
# ## Por que aqui e não no repositório de infra
#
# O manifesto mora no mesmo repositório do código que ele descreve. Um deploy
# passa a ser um commit só, revisável junto da mudança que o motivou, e não um
# commit anônimo num repositório diferente. O repositório de infra ficou só com
# o que é bootstrap de cluster (namespace, credencial de registry, ArgoCD).
#
# ## Uso
#
#   ./scripts/bump-digest.sh <app> <digest>
#
# Ex.: ./scripts/bump-digest.sh roboteco sha256:52326c1d3002...
#
# Sai com 0 quando não há nada a fazer (digest já é o do manifesto) — o
# workflow não deve falhar por isso.
set -euo pipefail

: "${1:?uso: bump-digest.sh <app> <digest>}"
APP="$1"
DIGEST="$2"

case "$DIGEST" in
  sha256:*) ;;
  *) echo "invalid digest: $DIGEST" >&2; exit 2 ;;
esac

REGISTRY_HOST="registry.giomartins.dev:5000"

# O filtro exige `image:` no começo da linha: um comentário que cite a imagem
# não deve casar, ou o script reescreveria texto.
#
# `while read` em vez de `mapfile`: o bash 3.2 do macOS (o script roda no runner
# E na mão) não tem `mapfile`.
#
# O filtro aceita `@sha256:` E `:tag`. Tag existe só no PRIMEIRO deploy de um
# app: o manifesto nasce com `:latest` porque o digest ainda não foi publicado,
# e este script troca por `@sha256:` no primeiro run do CI. Depois disso a linha
# nunca mais volta a ter tag.
FILES=$(grep -rlE "^[[:space:]]*image: ${REGISTRY_HOST}/${APP}(@sha256:|:)" deploy --include='*.yaml' 2>/dev/null || true)

if [ -z "$FILES" ]; then
  echo "::error::no manifest under deploy/ references ${REGISTRY_HOST}/${APP}@sha256:..."
  echo "If this is a new app, create the manifest before enabling the bump."
  exit 1
fi

CHANGED=0
# `IFS` com newline: nomes de arquivo do repo não têm espaço, e isso evita
# depender de arrays (bash 3.2 do macOS não tem `mapfile`).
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
  # `perl -pi` em vez de `sed -i`: o BSD sed do macOS e o GNU sed do runner
  # têm sintaxes de `-i` diferentes, e este script roda nos dois.
  if grep -q "${REGISTRY_HOST}/${APP}@sha256:" "$f"; then
    # Caminho normal: digest antigo -> digest novo. `\@` NÃO é decoração: em
    # Perl, dentro de string com aspas duplas, `@sha256` é interpolado como
    # ARRAY (nome de array válido) e vira string vazia — o regex deixa de
    # casar e o script "funciona" sem mudar nada.
    perl -pi -e "s|(${REGISTRY_HOST}/${APP})\@sha256:[0-9a-f]{64}|\$1\@${DIGEST}|g" "$f"
  else
    # Primeiro deploy: a linha ainda tem `:tag`. Troca a tag pelo digest.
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

# Só PREPARA (`git add`); o commit é do workflow, um por run.
# shellcheck disable=SC2086
git add $FILES
echo "staged"
