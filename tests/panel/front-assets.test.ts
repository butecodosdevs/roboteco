import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { Client, Collection, GatewayIntentBits } from 'discord.js';

process.env.DATABASE_URL ??= 'postgres://roboteco:roboteco@localhost:5432/roboteco';
process.env.S3_ENDPOINT ??= 'http://localhost:3900';
process.env.S3_ACCESS_KEY_ID ??= 'x';
process.env.S3_SECRET_ACCESS_KEY ??= 'x';
process.env.S3_BUCKET ??= 'roboteco';
process.env.DISCORD_TOKEN ??= 'x';
process.env.DISCORD_CLIENT_ID ??= 'x';
process.env.PANEL_TOKEN ??= 'front-assets-token-123456';
process.env.PANEL_SECRET ??= 'front-assets-secret-0123456789abcdef';
process.env.PANEL_URL = 'http://127.0.0.1:4400';
process.env.PANEL_ALLOWED_EMAILS ??= 'owner@example.com';

const { startHttpServer } = await import('@/core/http');
const { closeDb } = await import('@/db');

/**
 * The bot serves `web/` straight from disk, so the build output is the deployed
 * artifact. These checks fail if it is missing, if it carries a hashed filename
 * (`serveStatic`'s name allowlist would refuse it), or if it stopped being a
 * three-file build.
 */
const web = resolve('web');
const built = {
  index: readFileSync(resolve(web, 'index.html'), 'utf8'),
  js: readFileSync(resolve(web, 'app.js'), 'utf8'),
  css: readFileSync(resolve(web, 'app.css'), 'utf8'),
};

const port = 4400;
const base = `http://127.0.0.1:${port}`;
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
for (const [id, name] of [
  ['100000000000000001', 'Alpha'],
  ['100000000000000002', 'Beta'],
] as const) {
  (client.guilds.cache as Collection<string, unknown>).set(id, {
    id,
    name,
    memberCount: 1,
    iconURL: () => null,
    members: { cache: new Collection() },
  });
}
let server: ReturnType<typeof startHttpServer>;

before(() => {
  server = startHttpServer(client, port);
});

after(async () => {
  server.close();
  await client.destroy();
  await closeDb();
});

test('the page loads three fixed-name files and nothing else', () => {
  // A content hash in the name would build fine and 404 in production, because
  // `serveStatic` only accepts `/^[\w.-]+$/`.
  const referenced = [...built.index.matchAll(/(?:src|href)="\/([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(referenced.sort(), ['app.css', 'app.js']);
  assert.match(built.index, /<div id="root">/);
});

test('GET / serves the built index', async () => {
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /text\/html/);
  assert.equal(await response.text(), built.index);
});

test('GET /app.js and /app.css are served with the right types', async () => {
  const js = await fetch(`${base}/app.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type') ?? '', /javascript/);
  assert.equal(await js.text(), built.js);

  const css = await fetch(`${base}/app.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type') ?? '', /text\/css/);
  assert.equal(await css.text(), built.css);
});

test('the old single-file panel is gone, not shadowed', async () => {
  for (const stale of ['/panel.css', '/index.html.bak']) {
    const response = await fetch(`${base}${stale}`);
    assert.equal(response.status, 404, `${stale} must not be served`);
  }
});

test('a path traversal attempt stays a 404', async () => {
  // `serveStatic` refuses anything outside its allowlist; this is the check that
  // the front being static did not quietly loosen it.
  for (const probe of ['/../package.json', '/%2e%2e/package.json', '/web/../package.json']) {
    const response = await fetch(`${base}${probe}`);
    assert.equal(response.status, 404, `${probe} must not be served`);
  }
});

test('the panel API is not reachable as a static file', async () => {
  // The assets test runs without `PanelModule`, so `/api/panel/*` falls through
  // to the 404 handler. The authorization itself is `boundary.test.ts`'s job; what
  // matters here is that `/api/panel` was never served from `web/`.
  const response = await fetch(`${base}/api/panel/guilds`);
  assert.equal(response.status, 404);
});
