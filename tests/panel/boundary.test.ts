import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { after, before, test } from 'node:test';
import {
  Client,
  Collection,
  DiscordAPIError,
  GatewayIntentBits,
  PermissionFlagsBits,
  PermissionsBitField,
} from 'discord.js';

process.env.DATABASE_URL ??= 'postgres://roboteco:roboteco@localhost:5432/roboteco';
process.env.S3_ENDPOINT ??= 'http://localhost:3900';
process.env.S3_ACCESS_KEY_ID ??= 'x';
process.env.S3_SECRET_ACCESS_KEY ??= 'x';
process.env.S3_BUCKET ??= 'roboteco';
process.env.DISCORD_TOKEN ??= 'x';
process.env.DISCORD_CLIENT_ID ??= 'x';
process.env.PANEL_TOKEN ??= 'panel-check-token-123456';
process.env.PANEL_SECRET ??= 'panel-check-secret-0123456789abcdef';
process.env.PANEL_URL = 'http://127.0.0.1:4399';
process.env.PANEL_ALLOWED_EMAILS ??= 'owner@example.com';
process.env.DISCORD_CLIENT_SECRET ??= 'check-client-secret';
// The restart route is called for real: without this it would stop the container it runs in.
delete process.env.ROBOTECO_RESTART;
// Never touch the real panel/settings.json: this check edits the allowlist on purpose.
process.env.ROBOTECO_SETTINGS_PATH = `${tmpdir()}/roboteco-panel-check-${process.pid}.json`;
process.env.ROBOTECO_TOGGLES_PATH = `${tmpdir()}/roboteco-panel-toggles-${process.pid}.json`;
process.env.ROBOTECO_PLUGIN_STATE_PATH = `${tmpdir()}/roboteco-panel-plugins-${process.pid}.json`;

const { inject, panelGateway } = await import('@/core');
const { startHttpServer } = await import('@/core/http');
const { PanelModule } = await import('@/modules/panel/panel.module');
const { PanelStaffService } = await import('@/modules/panel/panel-staff.service');
const { cache, closeCache } = await import('@/cache');
const { PanelTogglesService } = await import('@/modules/panel/panel-toggles.service');
const { PluginPanelRouterService } = await import('@/modules/plugins/plugin-panel-router.service');
const { CommandHandler } = await import('@/core/command');
const { PingCommand } = await import('@/modules/ping/commands/ping/ping.command');
const { MessageFlags } = await import('discord.js');
const { readFileSync } = await import('node:fs');
const { liveSetting, writeSettings } = await import('@/core/settings');
const { authSchema, closeDb, db, forgetGuildSettings, schema } = await import('@/db');
const { eq, inArray } = await import('drizzle-orm');

const token = process.env.PANEL_TOKEN;
const auth = { 'x-panel-token': token ?? '' };
const base = 'http://127.0.0.1:4399';

// One server for the whole file: the gateway, sessions and toggles are the real ones.
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
// Two servers the bot "is in", so the guild guard has something to accept and something to refuse.
const guildA = '100000000000000001';
const guildB = '100000000000000002';
// What each Discord account may do in Beta. Nobody is a member of Alpha.
const roles = new Map<string, bigint>();
let discordDown = false;
for (const [id, name] of [
  [guildA, 'Alpha'],
  [guildB, 'Beta'],
] as const) {
  (client.guilds.cache as Collection<string, unknown>).set(id, {
    id,
    name,
    memberCount: 1,
    iconURL: () => null,
    ownerId: 'nobody',
    channels: { cache: new Collection() },
    roles: { cache: new Collection() },
    members: {
      cache: new Collection(),
      fetch: async ({ user }: { user: string }) => {
        if (discordDown) throw new Error('discord is down');
        const permissions = id === guildB ? roles.get(user) : undefined;
        if (permissions === undefined)
          throw new DiscordAPIError(
            { code: 10007, message: 'Unknown Member' },
            10007,
            404,
            'GET',
            '',
            { body: undefined, files: undefined },
          );
        return { permissions: new PermissionsBitField(permissions) };
      },
    },
  });
}
let server: ReturnType<typeof startHttpServer>;

before(async () => {
  // The real module: its constructor registers the gateway, the session gate and the routes. No
  // module graph is needed here — the panel is the only feature this file exercises.
  new PanelModule();
  inject(PluginPanelRouterService).register();
  // The catalog is what `bootstrap` hands over; only the grouping endpoint reads it.
  panelGateway()?.describe({
    catalog: [
      { name: 'ban', description: 'Bans a member' },
      { name: 'rank', description: 'Shows the rank' },
      { name: 'ping', description: 'Pong' },
    ],
    builtIn: ['ban', 'rank', 'ping'],
    owners: { ban: 'ModerationModule', rank: 'LevelsModule', ping: 'PingModule' },
    publish: async () => assert.fail('nothing in this file publishes to Discord'),
  });
  inject(PanelStaffService).attach(client);
  server = startHttpServer(client, 4399);
});

after(async () => {
  server.close();
  await client.destroy();
  rmSync(process.env.ROBOTECO_SETTINGS_PATH ?? '', { force: true });
  rmSync(process.env.ROBOTECO_TOGGLES_PATH ?? '', { force: true });
  await closeCache();
  await closeDb();
});

const forge = (sessionToken: string) =>
  `better-auth.session_token=${encodeURIComponent(
    `${sessionToken}.${createHmac('sha256', process.env.PANEL_SECRET ?? '')
      .update(sessionToken)
      .digest('base64')}`,
  )}`;

const session = async (
  id: string,
  email: string,
  verified = true,
  permissions: bigint = PermissionFlagsBits.ManageGuild,
) => {
  await db
    .insert(authSchema.authUsers)
    .values({ id: `u_${id}`, name: id, email, emailVerified: verified })
    .onConflictDoNothing();
  await db
    .insert(authSchema.authSessions)
    .values({
      id: `s_${id}`,
      token: `check-session-${id}-0123456789`,
      userId: `u_${id}`,
      expiresAt: new Date(Date.now() + 3_600_000),
    })
    .onConflictDoNothing();
  await db
    .insert(authSchema.authAccounts)
    .values({ id: `a_${id}`, accountId: `d_${id}`, providerId: 'discord', userId: `u_${id}` })
    .onConflictDoNothing();
  roles.set(`d_${id}`, permissions);
  await cache.del(`panel:staff:d_${id}`);
  return forge(`check-session-${id}-0123456789`);
};
const signOut = async (id: string) => {
  await db.delete(authSchema.authUsers).where(eq(authSchema.authUsers.id, `u_${id}`));
  await cache.del(`panel:staff:d_${id}`);
};

test('health answers before the gateway connects', async () => {
  const health = await fetch(`${base}/health`);
  assert.equal(health.status, 503);
  const body = (await health.json()) as Record<string, unknown>;
  assert.equal(body.status, 'starting');
  assert.equal(body.cache, 'unavailable');
  assert.ok(body.ping === null || typeof body.ping === 'number');
});

test('the panel html is public and the session gate refuses without one', async () => {
  const page = await fetch(`${base}/`);
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes('roboteco'));

  const status = await fetch(`${base}/api/panel/auth/status`);
  assert.equal(status.status, 200);
  const statusBody = (await status.json()) as { authenticated: boolean; discord: boolean };
  assert.equal(statusBody.authenticated, false);
  assert.equal(statusBody.discord, true);

  assert.equal((await fetch(`${base}/api/panel/guilds`)).status, 401, 'no token → 401');
  assert.equal(
    (await fetch(`${base}/api/panel/guilds`, { headers: auth })).status,
    200,
    'header token works for scripts',
  );
  assert.equal(
    (await fetch(`${base}/api/panel/guilds?token=${token}`)).status,
    401,
    'a token in the query string is ignored on purpose',
  );
});

test('a guild the bot is not in is refused', async () => {
  // The review reproduced this: the guild came from the query string and was used unchecked, so
  // any panel user could read another server's cases and their private reason.
  for (const path of [
    '/api/panel',
    '/api/panel/commands',
    '/api/panel/usage',
    '/api/panel/moderation',
    '/api/panel/modules',
  ]) {
    assert.equal(
      (await fetch(`${base}${path}?guild=999999999999999999`, { headers: auth })).status,
      404,
      `${path} refuses a guild the bot is not in`,
    );
  }
  assert.equal(
    (await fetch(`${base}/api/panel/plugins?guild=999999999999999999`, { headers: auth })).status,
    404,
    'the plugin route refuses it too',
  );
});

test('a missing guild is a 400, not a guess', async () => {
  const empty = new Client({ intents: [GatewayIntentBits.Guilds] });
  const bare = startHttpServer(empty, 4398);
  try {
    assert.equal(
      (await fetch('http://127.0.0.1:4398/api/panel', { headers: auth })).status,
      400,
      'no servers → 400 instead of reading an undefined id',
    );
  } finally {
    bare.close();
    await empty.destroy();
  }
});

test('a command turned off in the panel answers that it is off and never runs', async () => {
  const toggle = (commands: string[], enabled: boolean) =>
    fetch(`${base}/api/panel/commands?guild=${guildA}`, {
      method: 'PUT',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ commands, enabled }),
    });
  assert.equal(
    (await toggle(['no-such-command'], false)).status,
    400,
    'an unknown name is refused',
  );
  const toggles = inject(PanelTogglesService);
  assert.deepEqual(toggles.disabled(), [], 'the refusal wrote nothing');

  const ping = () => {
    const replies: { content?: string; flags?: number }[] = [];
    const interaction = {
      inCachedGuild: () => true,
      user: { id: '200000000000000500' },
      locale: 'en-US',
      client: { ws: { ping: 1 } },
      options: { getSubcommandGroup: () => null, getSubcommand: () => null },
      reply: async (payload: { content?: string; flags?: number }) => replies.push(payload),
      editReply: async (payload: { content?: string }) => replies.push(payload),
    };
    return { interaction: interaction as never, replies };
  };

  assert.equal((await toggle(['ping'], false)).status, 200);
  const off = ping();
  await new CommandHandler(PingCommand).handle(off.interaction);
  assert.equal(off.replies.length, 1, 'only the refusal: /ping would also edit in the latency');
  assert.equal(off.replies[0]?.flags, MessageFlags.Ephemeral);

  assert.equal((await toggle(['ping'], true)).status, 200);
  const on = ping();
  await new CommandHandler(PingCommand).handle(on.interaction);
  assert.equal(on.replies.length, 2, 'turned back on, /ping runs');
});

test('saving the allowlist takes effect on the next request', async () => {
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  const inside = await session('inside', 'OWNER@EXAMPLE.COM');
  assert.equal(
    (await fetch(`${base}/api/panel/guilds`, { headers: { cookie: inside } })).status,
    200,
    'a session matches the allowlist regardless of case',
  );

  const outside = await session('outside', 'stranger@example.com');
  assert.equal(
    (await fetch(`${base}/api/panel/guilds`, { headers: { cookie: outside } })).status,
    401,
    'an e-mail outside the allowlist is refused',
  );

  const list = (await (
    await fetch(`${base}/api/panel/auth/access`, { headers: { cookie: inside } })
  ).json()) as { emails: string[] };
  assert.deepEqual(list.emails, ['owner@example.com']);

  const put = await fetch(`${base}/api/panel/auth/access`, {
    method: 'PUT',
    headers: { cookie: inside, 'content-type': 'application/json' },
    body: '{"emails":["OWNER@Example.com","New@Example.com","owner@example.com"]}',
  });
  assert.equal(put.status, 200);
  assert.deepEqual(((await put.json()) as { emails: string[] }).emails, [
    'owner@example.com',
    'new@example.com',
  ]);

  assert.equal(
    (
      await fetch(`${base}/api/panel/auth/access`, {
        method: 'PUT',
        headers: { cookie: inside, 'content-type': 'application/json' },
        body: '{"emails":[]}',
      })
    ).status,
    400,
    'an empty allowlist is refused, or the panel locks itself out',
  );
  assert.equal(
    (
      await fetch(`${base}/api/panel/auth/access`, {
        method: 'PUT',
        headers: { cookie: inside, 'content-type': 'application/json' },
        body: '{"emails":["not-an-email"]}',
      })
    ).status,
    400,
    'a malformed e-mail is refused',
  );

  assert.equal(liveSetting('PANEL_ALLOWED_EMAILS'), 'owner@example.com,new@example.com');
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  assert.equal(
    (await fetch(`${base}/api/panel/guilds`, { headers: { cookie: inside } })).status,
    200,
    'the remaining e-mail still gets in',
  );
  assert.equal(
    (await fetch(`${base}/api/panel/guilds`, { headers: { cookie: outside } })).status,
    401,
    'removing an e-mail refuses its live session at once',
  );
  writeSettings({ PANEL_ALLOWED_EMAILS: '' });

  await db.delete(authSchema.authSessions).where(eq(authSchema.authSessions.userId, 'u_inside'));
  await db.delete(authSchema.authSessions).where(eq(authSchema.authSessions.userId, 'u_outside'));
  await db.delete(authSchema.authUsers).where(eq(authSchema.authUsers.id, 'u_inside'));
  await db.delete(authSchema.authUsers).where(eq(authSchema.authUsers.id, 'u_outside'));
});

test('an unverified e-mail is refused even when the address is allowlisted', async () => {
  // Discord stores the `verified` flag on the user, and the account still gets created. Without
  // the check, typing an allowlisted address into an unverified account was enough to get a
  // session for a mailbox the person does not own — the allowlist would be self-asserted.
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  const unverified = await session('unverified', 'owner@example.com', false);
  assert.equal(
    (await fetch(`${base}/api/panel/guilds`, { headers: { cookie: unverified } })).status,
    401,
  );
  await db
    .delete(authSchema.authSessions)
    .where(eq(authSchema.authSessions.userId, 'u_unverified'));
  await db.delete(authSchema.authUsers).where(eq(authSchema.authUsers.id, 'u_unverified'));
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
});

test('the panel cannot replace the bot token or the Sentry DSN', async () => {
  // The review reproduced `PUT /settings {"DISCORD_TOKEN": "…"}` returning 200 and writing both to
  // panel/settings.json; a restart then ran the bot on someone else's token.
  for (const key of ['DISCORD_TOKEN', 'SENTRY_DSN', 'DISCORD_CLIENT_ID', 'DISCORD_GUILD_ID']) {
    const res = await fetch(`${base}/api/panel/settings`, {
      method: 'PUT',
      headers: { ...auth, 'content-type': 'application/json' },
      body: JSON.stringify({ [key]: 'hijacked' }),
    });
    assert.equal(res.status, 400, `${key} is read-only`);
  }
  const fields = (await (await fetch(`${base}/api/panel/settings`, { headers: auth })).json()) as {
    fields: { key: string; writable: boolean }[];
  };
  assert.equal(
    fields.fields.find((field) => field.key === 'DISCORD_TOKEN')?.writable,
    false,
    'the panel is told it is read-only, so it can render it disabled',
  );
  assert.equal(fields.fields.find((field) => field.key === 'LOG_LEVEL')?.writable, true);

  const refusal = await fetch(`${base}/api/panel/settings`, {
    method: 'PUT',
    headers: { ...auth, 'content-type': 'application/json' },
    body: '{"DISCORD_TOKEN":"hijacked"}',
  });
  assert.match(
    ((await refusal.json()) as { error: string }).error,
    /^read_only_setting: DISCORD_TOKEN$/,
    'the refusal names the code and the key, so the browser can translate one and show the other',
  );

  const ok = await fetch(`${base}/api/panel/settings`, {
    method: 'PUT',
    headers: { ...auth, 'content-type': 'application/json' },
    body: '{"LOG_LEVEL":"debug"}',
  });
  assert.equal(ok.status, 200, 'a writable knob still saves');
});

test('the panel cannot grant plugin permissions or hosts', async () => {
  const registry = readFileSync('plugins/registry.json', 'utf8');
  for (const body of [
    '{"permissions":["kv","moderation.act","http"]}',
    '{"allowedHosts":["other.example"]}',
    '{"enabled":true,"permissions":["kv"]}',
  ]) {
    const res = await fetch(`${base}/api/panel/plugins/hello?guild=${guildA}`, {
      method: 'PUT',
      headers: { ...auth, 'content-type': 'application/json' },
      body,
    });
    assert.equal(res.status, 400, body);
    assert.deepEqual(await res.json(), { error: 'invalid_body' }, body);
  }
  assert.equal(
    readFileSync('plugins/registry.json', 'utf8'),
    registry,
    'the registry is untouched',
  );
});

test('a body that is not JSON is a 400, not a server error', async () => {
  const res = await fetch(`${base}/api/panel/settings`, {
    method: 'PUT',
    headers: { ...auth, 'content-type': 'application/json' },
    body: 'not json',
  });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'invalid_body' });
});

test('the password route is gone and Discord is the only provider', async () => {
  assert.equal(
    (await fetch(`${base}/api/panel/auth/login`, { method: 'POST', body: '{"password":"x"}' }))
      .status,
    405,
  );
  const social = await fetch(`${base}/api/auth/sign-in/social`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"provider":"discord","callbackURL":"http://127.0.0.1:4399/","disableRedirect":true}',
  });
  assert.equal(social.status, 200);
  const socialBody = (await social.json()) as { url?: string };
  assert.ok(socialBody.url?.startsWith('https://discord.com/api/oauth2/authorize'));
  assert.ok(socialBody.url?.includes('scope=identify+email'));
});

test('static files are limited to the web folder', async () => {
  assert.equal((await fetch(`${base}/../package.json`)).status, 404, 'no path traversal');
  assert.equal((await fetch(`${base}/server.js`)).status, 404, 'only known extensions');
});

test('administrators change, moderators read, the rest stay out', async () => {
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  const people: [string, bigint, 'admin' | 'moderator' | null][] = [
    ['administrator', PermissionFlagsBits.Administrator, 'admin'],
    ['manager', PermissionFlagsBits.ManageGuild, 'admin'],
    ['timeouts', PermissionFlagsBits.ModerateMembers, 'moderator'],
    ['kicks', PermissionFlagsBits.KickMembers, 'moderator'],
    ['bans', PermissionFlagsBits.BanMembers, 'moderator'],
    ['helper', PermissionFlagsBits.ManageMessages, null],
    ['member', PermissionFlagsBits.SendMessages, null],
  ];
  const empty = '{"commands":[],"enabled":false}';
  // Bodies that change nothing, so an administrator's answer proves the gate opened and no more.
  const requests: [string, string, string | undefined, number, number][] = [
    ['GET', 'guilds', undefined, 200, 200],
    ['GET', `moderation?guild=${guildB}`, undefined, 200, 200],
    ['GET', `modules?guild=${guildB}`, undefined, 200, 200],
    ['PUT', `modules?guild=${guildB}`, '{"id":"none","on":true}', 400, 403],
    ['GET', `plugins?guild=${guildB}`, undefined, 200, 200],
    ['GET', `commands?guild=${guildB}`, undefined, 200, 200],
    ['GET', 'settings', undefined, 200, 403],
    ['GET', 'auth/access', undefined, 200, 403],
    ['PUT', 'auth/access', '{"emails":["owner@example.com"]}', 200, 403],
    ['PUT', 'settings', '{"LOG_LEVEL":"info"}', 200, 403],
    ['PATCH', 'settings', '{"LOG_LEVEL":"info"}', 200, 403],
    ['POST', 'settings', '{"action":"restart"}', 200, 403],
    ['PUT', `commands?guild=${guildB}`, empty, 200, 403],
    ['PUT', `plugins/hello/commands?guild=${guildB}`, empty, 400, 403],
    ['PUT', `plugins/hello?guild=${guildB}`, '{"permissions":[]}', 400, 403],
    ['DELETE', `plugins/hello?guild=${guildB}`, undefined, 405, 403],
  ];
  for (const [id, permissions, level] of people) {
    const cookie = await session(id, 'owner@example.com', true, permissions);
    for (const [method, path, body, admin, moderator] of requests) {
      const response = await fetch(`${base}/api/panel/${path}`, {
        method,
        headers: { cookie, ...(body && { 'content-type': 'application/json' }) },
        body,
      });
      const expected = level === 'admin' ? admin : level === 'moderator' ? moderator : 401;
      assert.equal(response.status, expected, `${id}: ${method} ${path}`);
    }
    await signOut(id);
  }
});

test('an administrator changes modules only in servers they administer', async () => {
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  const cookie = await session('modules', 'owner@example.com');
  const put = (guild: string, body: unknown, headers: Record<string, string> = { cookie }) =>
    fetch(`${base}/api/panel/modules?guild=${guild}`, {
      method: 'PUT',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const read = async (guild: string) =>
    (await (
      await fetch(`${base}/api/panel/modules?guild=${guild}`, { headers: { cookie } })
    ).json()) as { editable: boolean; modules: { id: string; on: boolean }[] };
  const on = async (guild: string) =>
    (await read(guild)).modules.find((m) => m.id === 'safety')?.on;
  const change = { id: 'safety', on: true };
  try {
    const refused = await put(guildA, change);
    assert.equal(refused.status, 403, 'an administrator of Beta is nobody in Alpha');
    assert.deepEqual(await refused.json(), { error: 'not_admin_here' });
    assert.equal(await on(guildA), false);
    assert.equal((await read(guildA)).editable, false);

    assert.equal((await put(guildB, change)).status, 200);
    assert.equal(await on(guildB), true);
    assert.equal((await read(guildB)).editable, true);

    for (const body of [
      {},
      { id: 'safety' },
      { id: 'safety', on: 1 },
      { ...change, channel: null },
    ])
      assert.equal((await put(guildB, body)).status, 400, JSON.stringify(body));
    assert.equal((await put(guildB, { id: 'tickets', on: true })).status, 400);

    assert.equal(await on(guildB), true);
  } finally {
    await db.delete(schema.guilds).where(inArray(schema.guilds.id, [guildA, guildB]));
    for (const guild of [guildA, guildB]) {
      forgetGuildSettings(guild);
      await cache.del(`panel:staff:d_modules:${guild}`, `panel:staff:d_modules-mod:${guild}`);
    }
    await signOut('modules');
  }
});

test('a moderator can still sign out', async () => {
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  const cookie = await session(
    'leaving',
    'owner@example.com',
    true,
    PermissionFlagsBits.BanMembers,
  );
  const ask = async (path: string, method = 'GET') =>
    (await fetch(`${base}/api/panel/${path}`, { method, headers: { cookie } })).status;
  assert.equal(await ask('guilds'), 200);
  assert.equal(await ask('auth/logout', 'POST'), 200);
  assert.equal(await ask('guilds'), 401);
  await signOut('leaving');
});

test('an administrator demoted to moderator loses the changes, not the panel', async () => {
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  const cookie = await session('lowered', 'owner@example.com');
  const ask = async (path: string) =>
    (await fetch(`${base}/api/panel/${path}`, { headers: { cookie } })).status;
  assert.equal(await ask('settings'), 200);
  roles.set('d_lowered', PermissionFlagsBits.KickMembers);
  await cache.del('panel:staff:d_lowered');
  assert.equal(await ask('settings'), 403);
  assert.equal(await ask('guilds'), 200);
  await signOut('lowered');
});

test('the login screen learns why a session was refused', async () => {
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  const status = async (cookie: string) =>
    (await (await fetch(`${base}/api/panel/auth/status`, { headers: { cookie } })).json()) as {
      authenticated: boolean;
      refusal: string | null;
      user: unknown;
    };
  const member = await status(await session('plain', 'owner@example.com', true, 0n));
  assert.equal(member.authenticated, false);
  assert.equal(member.refusal, 'not_staff');
  assert.equal(member.user, null);
  await signOut('plain');

  const stranger = await status(await session('stranger', 'stranger@example.com', true, 0n));
  assert.equal(stranger.refusal, null, 'someone never invited learns nothing about staff');
  await signOut('stranger');
});

test('someone demoted, or who left every server, loses the panel', async () => {
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  const cookie = await session('demoted', 'owner@example.com');
  const ask = async () => (await fetch(`${base}/api/panel/guilds`, { headers: { cookie } })).status;
  assert.equal(await ask(), 200);
  const ttl = await cache.ttl('panel:staff:d_demoted');
  assert.ok(ttl > 0 && ttl <= 60, `the answer expires (${ttl}s)`);

  roles.set('d_demoted', PermissionFlagsBits.SendMessages);
  await cache.del('panel:staff:d_demoted');
  assert.equal(await ask(), 401);

  roles.delete('d_demoted');
  await cache.del('panel:staff:d_demoted');
  assert.equal(await ask(), 401);
  await signOut('demoted');
});

test('when Discord cannot answer nobody gets in, and the next try asks again', async () => {
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  const cookie = await session('outage', 'owner@example.com');
  const ask = async () => (await fetch(`${base}/api/panel/guilds`, { headers: { cookie } })).status;
  discordDown = true;
  try {
    assert.equal(await ask(), 401);
  } finally {
    discordDown = false;
  }
  assert.equal(await ask(), 200, 'the failure was not remembered');
  await signOut('outage');
});

test('a session without a Discord account is refused', async () => {
  writeSettings({ PANEL_ALLOWED_EMAILS: 'owner@example.com' });
  const cookie = await session('orphan', 'owner@example.com');
  await db.delete(authSchema.authAccounts).where(eq(authSchema.authAccounts.userId, 'u_orphan'));
  assert.equal((await fetch(`${base}/api/panel/guilds`, { headers: { cookie } })).status, 401);
  await signOut('orphan');
});

test('the token header still works for scripts', async () => {
  assert.equal((await fetch(`${base}/api/panel/guilds`, { headers: auth })).status, 200);
});

test('before the bot is connected the answer is to wait', async () => {
  await session('early', 'owner@example.com');
  assert.equal(await new PanelStaffService().check('u_early'), 'starting');
  await signOut('early');
});
