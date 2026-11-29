# roboteco no cluster

O bot do Discord da comunidade (`butecodosdevs/roboteco`) e o painel web de
administração, em `roboteco.giomartins.dev`.

## O que roda aqui

| Objeto | O que é |
| --- | --- |
| `Deployment/roboteco` | o bot + o servidor HTTP do painel (um processo, um pod) |
| `Deployment/postgres` | o banco do bot. PVC `postgres-data` |
| `Deployment/garage` | object storage S3 do bot. PVC `garage-data` |
| `Deployment/valkey` | cache do bot (KV de plugin, contadores). Sem PVC |
| `PVC/roboteco-panel` | `panel/settings.json` e `panel/commands.json` |
| `CronJob/pg-backup` | dump diário do banco para o bucket do Garage |
| `Service/roboteco` `:3000` | backend do Ingress |
| `Ingress/ing-roboteco` | `roboteco.giomartins.dev` → `roboteco:3000` |

O namespace é o ambiente **inteiro** do bot: nada é compartilhado com
`persistence/`. Criar ou destruir o `roboteco` não toca em nenhum outro app, e
um `DROP DATABASE` de outro serviço não alcança o bot.

O preço é RAM: `postgres` pede 256Mi e `garage` 128Mi. Num nó com quatro núcleos
e 24Gi, é troca barata por isolamento de verdade.

O banco nasce vazio e o schema vem do `initContainer` de migração; o bucket
`roboteco` nasce do `--single-node` do Garage, com a chave S3 que já está no
Secret `roboteco`.

## Primeira subida, em ordem

### 1. Namespace e credencial do registry (no host)

```bash
sudo bash k8s/bootstrap/namespaces.sh
```

O `roboteco` já está na lista. Sem o `imagePullSecret` o pod fica em
`ImagePullBackOff` e o ArgoCD mostra `Synced`/`Progressing` — o Secret é
bootstrap manual porque contém credencial.

### 2. Banco, bucket e Secret do bot (no host, com o `.env` do bot à mão)

```bash
sudo bash k8s/bootstrap/roboteco-secret.sh --env /caminho/para/o/.env
```

Cria os três Secrets do namespace (`postgres`, `garage`, `roboteco`). Lê do
`.env`: `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`,
`PANEL_ALLOWED_EMAILS`. Gera no primeiro run: `POSTGRES_PASSWORD`, a chave S3,
`GARAGE_RPC_SECRET`, `PANEL_SECRET` (se o `.env` não trouxer um) e
`PANEL_TOKEN`. Rodar de novo **reaproveita** as senhas que já estão nos
Secrets — girar `POSTGRES_PASSWORD` com o PVC populado não muda a senha real do
banco e quebraria o `DATABASE_URL`.

O login do painel usa o **mesmo app** do bot no Discord Developer Portal: além
de `DISCORD_CLIENT_SECRET` (aba OAuth2), registre
`https://roboteco.giomartins.dev/api/auth/callback/discord` como redirect. Sem
isso o Discord recusa o retorno com `invalid_redirect_uri`.

O script é idempotente. Depois de rodar:

```bash
sudo k3s kubectl -n roboteco rollout restart deploy/roboteco
```

### 3. DNS e Access (Terraform, manual)

`roboteco.giomartins.dev` está em `locals.tf` (`services`) e em
`excluded_hostnames` (`variables.tf`). O registro só existe depois de um apply:

```bash
gh workflow run tf-ci-cd.yml -f apply_plan=sim
```

Sem o apply o Ingress não recebe tráfego — o registro não resolve. O host fica
fora do Cloudflare Access de propósito: o painel tem login próprio (Discord), e
dois redirects em sequência não fecham.

### 4. Imagem

O pipeline inteiro vive neste repositório:

| Workflow | Onde roda | O que faz |
| --- | --- | --- |
| `ci.yml` | `ubuntu-latest` | typecheck, lint, migração num banco novo, `panel:check` |
| `image.yml` | `vps-arm64` | build arm64, push, commit do digest em `deploy/` |

A divisão não é preferência. `ci.yml` roda em runner do GitHub porque este repo
é público e recebe PR de fork: código de estranho nunca deve rodar num pod que
tem a credencial do registry montada. `image.yml` roda no `vps-arm64` porque o
registry é `registry.support.svc.cluster.local:5000` — HTTP puro, sem DNS
público, só alcançável de dentro do cluster. Nenhum runner do GitHub empurraria
imagem para lá.

O deploy é um commit: `image.yml` roda `scripts/bump-digest.sh`, commita o
digest em `deploy/deployment.yaml` e empurra com a deploy key `DEPLOY_KEY`
(escrita só neste repositório; sem PAT de conta) e chama o webhook do ArgoCD
para ele reler o git na hora. O ArgoCD aplica.

A deploy key existe porque `main` exige 1 aprovação: o GitHub recusa o
`Integration` do próprio Actions como bypass do ruleset
(`must be part of the ruleset source or owner organization`), mas aceita um
`DeployKey`. Um bump de digest não tem o que revisar — é o hash de uma imagem
que os testes já aprovaram.

**O commit do digest não dispara outro build.** Ele vai para `main` com
`[skip ci]` na mensagem, e `ci.yml` também ignora `deploy/**` e
`kustomization.yaml` no gatilho de push. Sem os dois, o ciclo seria: commit →
`ci` → `image` → build → digest novo → commit.

Disparar à mão:

```bash
gh workflow run image.yml -R butecodosdevs/roboteco
```

**A primeira subida de um app novo tem uma corrida**: o manifesto nasce com um
digest que ainda não existe no registry, e até o primeiro build terminar o pod
fica em `ImagePullBackOff`. É esperado — `bump-digest.sh` troca a linha e o sync
seguinte sobe o pod.

### 5. Comandos do Discord

O bot **não** registra slash commands sozinho no boot: o registro é um comando
separado, porque ele substitui o conjunto inteiro do escopo e rodar isso a cada
restart seria um POST no Discord por deploy.

```bash
sudo k3s kubectl -n roboteco exec deploy/roboteco -- \
  node --enable-source-maps dist/deploy-commands.js
```

Rodar de novo é necessário só quando um comando muda (nome, descrição,
opções). Não é preciso reiniciar o pod depois.

## Operação

```bash
# estado
sudo k3s kubectl -n roboteco get pods,svc,ingress
sudo k3s kubectl -n roboteco logs deploy/roboteco --tail=100

# log da migração (initContainer)
sudo k3s kubectl -n roboteco logs deploy/roboteco -c migrate

# o painel está no ar?
curl -s https://roboteco.giomartins.dev/health
```

### O que o painel escreve, e onde

| Arquivo | Fica em | Sobrevive a |
| --- | --- | --- |
| `panel/settings.json` | PVC `roboteco-panel` | redeploy (é volume) |
| `panel/commands.json` | PVC `roboteco-panel` | redeploy |
| `plugins/registry.json` | filesystem do container | restart do processo, **não** a um redeploy |

`plugins/registry.json` não é volume de propósito: o do git é a fonte da verdade
de qual plugin está instalado, e um volume esconderia a versão nova a cada
deploy. Ligar/desligar plugin é reversível — o deploy traz o registry de volta.

A allowlist de e-mails vive nos **dois** lugares: no Secret (`PANEL_ALLOWED_EMAILS`,
o estado inicial) e em `panel/settings.json` (o que o painel salva). O arquivo
ganha do Secret sempre que existe, então editar no painel funciona sem tocar no
Secret. O inverso não vale: mudar o Secret não sobrepõe um arquivo existente.

### Plugins: `.wasm` não vem na imagem

`plugins/dist/*.wasm` é buildado por `scripts/build-plugins.sh` e está no
`.gitignore`. A imagem copia só o `registry.json`, então no cluster todo plugin
aparece como "não carregou: ENOENT" e nenhum comando de plugin é registrado. Os
comandos embutidos (módulos do bot) funcionam normalmente.

Para levar um plugin ao cluster, o caminho é o repositório: buildar o `.wasm`,
commitar (tirando a linha `plugins/dist/` do `.gitignore`) e rebuildar a imagem.
Instalar plugin pelo painel não é suportado por desenho.

### Reiniciar pelo painel

`ROBOTECO_RESTART=docker` está setado no Deployment: o botão "Reiniciar" do
painel faz `kill -TERM 1`, o PID 1 é o node, e o kubelet sobe o container de
novo. Não há docker para falar — o nome da variável é histórico, o efeito é o
mesmo do compose.

## Por que um pod só

O painel lê estado do bot em memória (`client.guilds`, `client.isReady()`).
Separar em dois Deployments obrigaria a inventar uma RPC para responder o que
hoje é uma leitura de campo. O preço aceito: o painel cai junto com o bot — que
é o painel dele, então é honesto.

`strategy: Recreate` não é preferência: o PVC é `ReadWriteOnce` (dois pods
escrevendo os mesmos JSONs) e dois gateways com o mesmo token brigam pela sessão
do Discord.
