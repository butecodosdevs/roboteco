import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { Client, Collection, GatewayIntentBits, MessageFlags } from 'discord.js';

process.env.DATABASE_URL ??= 'postgres://roboteco:roboteco@localhost:5432/roboteco';
process.env.S3_ENDPOINT ??= 'http://localhost:3900';
process.env.S3_ACCESS_KEY_ID ??= 'x';
process.env.S3_SECRET_ACCESS_KEY ??= 'x';
process.env.S3_BUCKET ??= 'roboteco';
process.env.DISCORD_TOKEN ??= 'x';
process.env.DISCORD_CLIENT_ID ??= 'x';
process.env.PANEL_TOKEN ??= 'compass-token-123456';
process.env.PANEL_SECRET ??= 'compass-secret-0123456789abcdef0';
process.env.PANEL_ALLOWED_EMAILS ??= 'owner@example.com';
process.env.COMPASS_URL = 'http://127.0.0.1:4402';
process.env.COMPASS_PUBLIC_URL = 'http://127.0.0.1:4402/political';
process.env.COMPASS_INVITE_SECRET = 'golden-secret';
process.env.BOT_WEBHOOK_SECRET = 'webhook-secret-0123456789';

const { inject } = await import('@/core');
const { startHttpServer } = await import('@/core/http');
const { CommandHandler } = await import('@/core/command');
const { cache, closeCache } = await import('@/cache');
const { closeDb } = await import('@/db');
const { CompassModule } = await import('@/modules/compass/compass.module');
const { CompassService, verifyWebhook } = await import('@/modules/compass/compass.service');
const { CompassCommand } = await import('@/modules/compass/commands/compass/compass.command');

const ids = {
  guildId: '100000000000000001',
  userId: '200000000000000002',
  channelId: '300000000000000003',
};

/**
 * The same vector `services/political-compass/tests/unit/test_invite.py` asserts on.
 * Both processes mint this token, so a change on one side must fail here.
 */
const GOLDEN =
  'MTAwMDAwMDAwMDAwMDAwMDAxOjIwMDAwMDAwMDAwMDAwMDAwMjozMDAwMDAwMDAwMDAwMDAwMDM' +
  '.BPCVgTTNI0j_E0OSETX48bzvdw_ivfnEkCuGZ_rDRzc';

const sign = (body: string, timestamp = String(Math.floor(Date.now() / 1000))) => ({
  'x-compass-timestamp': timestamp,
  'x-compass-signature': createHmac('sha256', process.env.BOT_WEBHOOK_SECRET ?? '')
    .update(`${timestamp}.${body}`)
    .digest('hex'),
});

interface Posted {
  channelId: string;
  payload: unknown;
}

const posted: Posted[] = [];
const deleted: string[] = [];
let messageId = 0;

/** Only what the module touches: `channels.fetch` → sendable channel → send / delete. */
function fakeClient(): Client {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  (client.guilds.cache as Collection<string, unknown>).set(ids.guildId, {
    id: ids.guildId,
    name: 'Alpha',
    memberCount: 1,
    iconURL: () => null,
    members: { cache: new Collection() },
  });
  client.channels.fetch = (async (channelId: string) => ({
    id: channelId,
    isSendable: () => true,
    send: async (payload: unknown) => {
      posted.push({ channelId, payload });
      messageId += 1;
      return { id: `70000000000000${messageId}`, channelId };
    },
    messages: {
      delete: async (id: string) => {
        deleted.push(id);
      },
    },
  })) as never;
  return client;
}

const client = fakeClient();
const port = 4403;
const base = `http://127.0.0.1:${port}`;
let server: ReturnType<typeof startHttpServer>;
let eraseBody = '';
let eraseHeaders: Record<string, string | string[] | undefined> = {};
let compass: ReturnType<typeof createServer>;

before(async () => {
  // The service's side of `/erase`, so the bot is exercised against real HTTP instead
  // of a stubbed `fetch`.
  compass = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      eraseBody = Buffer.concat(chunks).toString('utf8');
      eraseHeaders = request.headers;
      response.writeHead(200).end('{"removed":1}');
    });
  });
  await new Promise<void>((resolve) => compass.listen(4402, '127.0.0.1', resolve));
  new CompassModule();
  server = startHttpServer(client, port);
});

after(async () => {
  server?.close();
  await new Promise<void>((resolve) => compass?.close(() => resolve()));
  await client.destroy();
  await closeCache();
  await closeDb();
});

test('the invite is byte for byte the vector the Python side verifies', () => {
  assert.equal(inject(CompassService).invite(process.env.COMPASS_INVITE_SECRET ?? '', ids), GOLDEN);
});

test('/compasso-politico hands over the private link, ephemerally', async () => {
  const replies: { content?: string; flags?: number }[] = [];
  const interaction = {
    inCachedGuild: () => true,
    guildId: ids.guildId,
    channelId: ids.channelId,
    user: { id: ids.userId },
    locale: 'pt-BR',
    options: { getSubcommandGroup: () => null, getSubcommand: () => null },
    reply: async (payload: { content?: string; flags?: number }) => replies.push(payload),
  };
  await new CommandHandler(CompassCommand).handle(interaction as never);

  assert.equal(replies.length, 1);
  assert.equal(
    replies[0]?.flags,
    MessageFlags.Ephemeral,
    'the link is the claim, so it is private',
  );
  // Deterministic: running it again is the same test, not a second one.
  assert.ok(replies[0]?.content?.includes(`?t=${encodeURIComponent(GOLDEN)}`));
});

test('an unsigned webhook is a 401 and posts nothing', async () => {
  const body = JSON.stringify({
    event: 'SharingEnabled',
    payload: {
      test_id: 't1',
      guild_id: ids.guildId,
      channel_id: ids.channelId,
      share_token: 'abc',
    },
  });
  const response = await fetch(`${base}/api/compass/webhook`, { method: 'POST', body });
  assert.equal(response.status, 401);
  assert.equal(posted.length, 0);
});

test('a stale timestamp is refused even with a valid signature', async () => {
  // Replay is bounded by the timestamp being inside the signature, so a captured
  // request stops working once the clock moves past the tolerance.
  const body = JSON.stringify({ event: 'SharingDisabled', payload: { test_id: 't1' } });
  const response = await fetch(`${base}/api/compass/webhook`, {
    method: 'POST',
    body,
    headers: sign(body, String(Math.floor(Date.now() / 1000) - 3600)),
  });
  assert.equal(response.status, 401);
});

test('SharingEnabled posts the watch link in the originating channel', async () => {
  const body = JSON.stringify({
    event: 'SharingEnabled',
    payload: {
      test_id: 't-live',
      guild_id: ids.guildId,
      channel_id: ids.channelId,
      user_id: ids.userId,
      share_token: 'share-abc',
    },
  });
  const response = await fetch(`${base}/api/compass/webhook`, {
    method: 'POST',
    body,
    headers: sign(body),
  });
  assert.equal(response.status, 204);

  assert.equal(posted.length, 1);
  assert.equal(posted[0]?.channelId, ids.channelId);
  const content = posted[0]?.payload as string;
  assert.ok(content.includes(`<@${ids.userId}>`), 'the poster is named');
  assert.ok(content.includes('watch.html?t=share-abc'), 'the spectator link is in the message');

  // Remembered so `SharingDisabled` — which carries only the test id — can delete it.
  assert.equal(await cache.get('compass:watch:t-live'), `${ids.channelId}:700000000000001`);
});

test('SharingDisabled deletes that message and forgets it', async () => {
  const body = JSON.stringify({ event: 'SharingDisabled', payload: { test_id: 't-live' } });
  const response = await fetch(`${base}/api/compass/webhook`, {
    method: 'POST',
    body,
    headers: sign(body),
  });
  assert.equal(response.status, 204);
  assert.deepEqual(deleted, ['700000000000001']);
  assert.equal(await cache.get('compass:watch:t-live'), null);
});

test('a second SharingDisabled is a no-op, not a second delete', async () => {
  const body = JSON.stringify({ event: 'SharingDisabled', payload: { test_id: 't-live' } });
  await fetch(`${base}/api/compass/webhook`, { method: 'POST', body, headers: sign(body) });
  assert.equal(deleted.length, 1, 'the key was taken with GETDEL, so nothing is left to delete');
});

test('/privacy delete reaches the service, signed with the shared key', async () => {
  await inject(CompassService).erase(undefined, ids.userId);

  assert.equal(eraseBody, JSON.stringify({ guild_id: null, user_id: ids.userId }));
  // No guild means every guild — and the signature is over the bytes the service reads.
  const timestamp = String(eraseHeaders['x-compass-timestamp']);
  const signature = String(eraseHeaders['x-compass-signature']);
  assert.equal(
    signature,
    createHmac('sha256', process.env.COMPASS_INVITE_SECRET ?? '')
      .update(`${timestamp}.${eraseBody}`)
      .digest('hex'),
  );
});

test('the verifier accepts what it signed and refuses a fiddled body', () => {
  const body = '{"event":"SharingEnabled"}';
  const headers = sign(body);
  const now = Math.floor(Date.now() / 1000);
  assert.equal(
    verifyWebhook(
      process.env.BOT_WEBHOOK_SECRET ?? '',
      { signature: headers['x-compass-signature'], timestamp: headers['x-compass-timestamp'] },
      body,
      now,
    ),
    true,
  );
  assert.equal(
    verifyWebhook(
      process.env.BOT_WEBHOOK_SECRET ?? '',
      { signature: headers['x-compass-signature'], timestamp: headers['x-compass-timestamp'] },
      `${body} `,
      now,
    ),
    false,
  );
});
