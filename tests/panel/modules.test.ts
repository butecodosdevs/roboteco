import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { Collection, PermissionFlagsBits, PermissionsBitField } from 'discord.js';

process.env.DATABASE_URL ??= 'postgres://roboteco:roboteco@localhost:5432/roboteco';
process.env.S3_ENDPOINT ??= 'http://localhost:3900';
process.env.S3_ACCESS_KEY_ID ??= 'x';
process.env.S3_SECRET_ACCESS_KEY ??= 'x';
process.env.S3_BUCKET ??= 'roboteco';
process.env.DISCORD_TOKEN ??= 'x';
process.env.DISCORD_CLIENT_ID ??= 'x';

const { inject, resolveApp } = await import('@/core');
const { AppModule } = await import('@/app.module');
const { PanelModulesService } = await import('@/modules/panel/panel-modules.service');
const { PanelCatalogService } = await import('@/modules/panel/panel-catalog.service');
const { closeDb, db, schema, updateGuildSettings, forgetGuildSettings } = await import('@/db');
const { inArray } = await import('drizzle-orm');

const run = `${Date.now()}`;
const [guildA, guildB] = [`6${run}1`, `6${run}2`];
const day = 86_400_000;
const all = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];

// The Discord side: what exists in the server and what the bot may do there.
let mine: bigint[];
let channels: Map<string, bigint[]>;
let roles: Map<string, number>;
const client = () => {
  const guild = {
    members: {
      me: { permissions: new PermissionsBitField(mine), roles: { highest: { position: 5 } } },
    },
    channels: {
      cache: new Collection(
        [...channels].map(([id, allowed]) => [
          id,
          { name: `name-${id}`, permissionsFor: () => new PermissionsBitField(allowed) },
        ]),
      ),
    },
    roles: {
      cache: new Collection(
        [...roles].map(([id, position]) => [id, { name: `name-${id}`, position }]),
      ),
    },
  };
  return { guilds: { cache: new Collection([[guildA, guild]]) } } as never;
};
const report = (guild = guildA, locale = 'en-US') =>
  inject(PanelModulesService).report(client(), guild, locale);
const one = async (id: string) => {
  const found = (await report()).modules.find((m) => m.id === id);
  assert.ok(found, `${id} is listed`);
  return found;
};
const set = (changes: Parameters<typeof updateGuildSettings>[2], guild = guildA) =>
  updateGuildSettings(guild, 'en-US', changes);

before(() => {
  const app = resolveApp(AppModule);
  const commands = [...app.commands.values()].map((command) => command.toJSON());
  inject(PanelCatalogService).describe({
    catalog: commands,
    builtIn: commands.map((c) => c.name),
    owners: Object.fromEntries(
      app.modules.flatMap((module) => module.commands.map((name) => [name, module.name])),
    ),
    publish: async () => assert.fail('nothing here publishes'),
  });
});
async function clean() {
  const ids = [guildA, guildB];
  await db.delete(schema.guilds).where(inArray(schema.guilds.id, ids));
  await db.delete(schema.commandUsage).where(inArray(schema.commandUsage.guildId, ids));
  await db.delete(schema.feeds).where(inArray(schema.feeds.guildId, ids));
  for (const id of ids) forgetGuildSettings(id);
}
beforeEach(async () => {
  await clean();
  mine = [PermissionFlagsBits.Administrator];
  channels = new Map([['here', all]]);
  roles = new Map([['low', 1]]);
});
after(async () => {
  await clean();
  await closeDb();
});

test('a server that set nothing up has only the modules that need no setup', async () => {
  const { modules } = await report();
  assert.deepEqual(
    modules.filter((m) => m.on).map((m) => m.id),
    ['moderation', 'levels'],
  );
  assert.ok(modules.every((m) => m.problem === null));
});

test('setting a module up turns it on and shows its channel', async () => {
  await set({ reportsChannelId: 'here' });
  const reports = await one('reports');
  assert.equal(reports.on, true);
  assert.equal(reports.problem, null);
  assert.deepEqual(reports.channels, ['name-here']);
});

test('a deleted channel is a problem', async () => {
  await set({ reportsChannelId: 'gone' });
  assert.deepEqual((await one('reports')).problem, { code: 'missing_channel', detail: null });
});

test('a channel the bot cannot write in is a problem, unless it only reads there', async () => {
  channels.set('quiet', [PermissionFlagsBits.ViewChannel]);
  await set({ reportsChannelId: 'quiet', honeypotChannelId: 'quiet' });
  assert.deepEqual((await one('reports')).problem, { code: 'no_access', detail: 'name-quiet' });
  assert.equal((await one('honeypot')).problem, null);
});

test('a role the bot hands out must be below its own', async () => {
  roles.set('same', 5);
  for (const [role, problem] of [
    ['low', null],
    ['same', { code: 'role_above', detail: 'name-same' }],
    ['gone', { code: 'missing_role', detail: null }],
  ] as const) {
    await set({ verificationRoleId: role });
    assert.deepEqual((await one('verification')).problem, problem, role);
  }
});

test('a role the bot only mentions may be above its own', async () => {
  roles.set('staff', 9);
  await set({ ticketsStaffRoleId: 'staff' });
  assert.equal((await one('tickets')).problem, null);
});

test('a missing permission is named, and only on modules that are on', async () => {
  mine = [PermissionFlagsBits.ManageMessages];
  await set({ embedsEnabled: true });
  assert.deepEqual((await one('embeds')).problem, {
    code: 'missing_permission',
    detail: 'ManageWebhooks',
  });
  assert.equal((await one('antiraid')).problem, null);
});

test('one broken feed channel among good ones is found', async () => {
  const feed = (channelId: string) => ({ guildId: guildA, channelId, url: 'u', title: 't' });
  await db.insert(schema.feeds).values([feed('here'), feed('gone')]);
  const feeds = await one('feeds');
  assert.equal(feeds.problem?.code, 'missing_channel');
  assert.deepEqual(feeds.channels, ['name-here']);
});

test('use counts the last 7 days and compares with the 7 before', async () => {
  const use = (command: string, days: number, userId = 'u1', guildId = guildA) => ({
    guildId,
    command,
    userId,
    source: 'builtin' as const,
    usedAt: new Date(Date.now() - days * day),
  });
  await db
    .insert(schema.commandUsage)
    .values([
      use('rank', 1),
      use('levels', 2, 'u2'),
      use('safety', 6.9),
      use('rank', 7.1),
      use('rank', 13.9, 'u3'),
      use('rank', 14.1),
      use('rank', 1, 'u9', guildB),
    ]);
  const { modules, commands, people } = await report();
  assert.deepEqual(commands, { week: 3, previousWeek: 2 });
  assert.deepEqual(people, { week: 2, previousWeek: 2 });
  const uses = new Map(modules.map((m) => [m.id, m.uses]));
  assert.equal(uses.get('levels'), 2, 'both commands of the module');
  assert.equal(uses.get('safety'), 1);
});

test('one server never shows the setup of another', async () => {
  await set({ reportsChannelId: 'here' }, guildB);
  assert.equal((await one('reports')).on, false);
});

test('every setup command exists, and is shown in the reader’s language', async () => {
  const paths = new Set<string>();
  const walk = (nodes: { name: string; options?: unknown }[], parent: string) => {
    for (const node of nodes) {
      paths.add(`${parent}${node.name}`);
      walk((node.options as typeof nodes) ?? [], `${parent}${node.name} `);
    }
  };
  walk(inject(PanelCatalogService).commands() as never, '');
  const english = (await report()).modules;
  for (const { command } of english) assert.ok(paths.has(command.slice(1)), command);
  const portuguese = (await report(guildA, 'pt-BR')).modules;
  assert.ok(portuguese.some((m, i) => m.command !== english[i]?.command));
});
