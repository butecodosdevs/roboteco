import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Collection } from 'discord.js';

process.env.DATABASE_URL ??= 'postgres://roboteco:roboteco@localhost:5432/roboteco';
process.env.S3_ENDPOINT ??= 'http://localhost:3900';
process.env.S3_ACCESS_KEY_ID ??= 'x';
process.env.S3_SECRET_ACCESS_KEY ??= 'x';
process.env.S3_BUCKET ??= 'roboteco';
process.env.DISCORD_TOKEN ??= 'x';
process.env.DISCORD_CLIENT_ID ??= 'x';

const { inject } = await import('@/core');
const { PanelService } = await import('@/modules/panel/panel.service');
const { closeDb, db, schema } = await import('@/db');
const { inArray } = await import('drizzle-orm');

const run = `${Date.now()}`;
const [guildA, guildB] = [`7${run}1`, `7${run}2`];
const hour = 3_600_000;
const day = 24 * hour;
const ago = (ms: number) => new Date(Date.now() - ms);
const open = { status: 'open' as const };

const guild = (id: string) => ({
  id,
  name: id,
  memberCount: 1,
  iconURL: () => null,
  members: { cache: new Collection([['target', { displayName: 'Target Name' }]]) },
  channels: { cache: new Collection([['general', { name: 'geral' }]]) },
});
const client = {
  guilds: { cache: new Collection([guildA, guildB].map((id) => [id, guild(id)])) },
  users: { cache: new Collection() },
};

type Body = any;

async function ask(method = 'GET', guildId = guildA): Promise<{ status: number; body: Body }> {
  let status = 0;
  let text = '';
  const response = {
    writeHead(code: number) {
      status = code;
      return this;
    },
    end(body: string) {
      text = body;
    },
  };
  const url = new URL(`http://x/api/panel/moderation?guild=${guildId}`);
  await inject(PanelService).handle(
    { headers: { 'x-panel-token': 'secret-token' } } as never,
    response as never,
    url,
    { client: client as never, token: 'secret-token', method, body: undefined },
  );
  return { status, body: JSON.parse(text) };
}

const report = (over: Partial<typeof schema.reports.$inferInsert>) => ({
  guildId: guildA,
  reporterId: 'reporter',
  targetId: 'target',
  reason: 'spam',
  ...over,
});
let number = 0;
const modCase = (over: Partial<typeof schema.moderationCases.$inferInsert>) => ({
  guildId: guildA,
  number: ++number,
  action: 'warn' as const,
  targetId: 'target',
  moderatorId: 'mod',
  ...over,
});

before(async () => {
  await db.insert(schema.reports).values([
    report({ reason: 'newest', ...open, createdAt: ago(hour / 2), channelId: 'general' }),
    report({
      reason: 'oldest',
      ...open,
      createdAt: ago(20 * day),
      channelId: 'general',
      messageId: 'm1',
    }),
    report({ reason: 'answered', status: 'resolved', createdAt: ago(2 * day) }),
    report({ reason: 'dropped', status: 'dismissed', createdAt: ago(7 * day - hour) }),
    report({ reason: 'last week', status: 'resolved', createdAt: ago(7 * day + hour) }),
    report({ reason: 'before', status: 'resolved', createdAt: ago(14 * day + hour) }),
    report({ status: 'resolved', createdAt: ago(31 * day), channelId: 'other' }),
    report({ reason: 'secret of B', ...open, guildId: guildB }),
  ]);
  await db
    .insert(schema.moderationCases)
    .values([
      modCase({ createdAt: ago(40 * day), action: 'kick' }),
      modCase({ createdAt: ago(10 * day), action: 'ban' }),
      modCase({ createdAt: ago(6 * day) }),
      modCase({ createdAt: ago(day) }),
      modCase({ createdAt: ago(hour), action: 'unban' }),
      modCase({ createdAt: ago(hour), action: 'untimeout' }),
      modCase({ guildId: guildB, reason: 'secret of B' }),
    ]);
});

after(async () => {
  const ids = [guildA, guildB];
  await db.delete(schema.reports).where(inArray(schema.reports.guildId, ids));
  await db.delete(schema.moderationCases).where(inArray(schema.moderationCases.guildId, ids));
  await closeDb();
});

test('the queue holds only open reports, the longest wait first', async () => {
  const { body } = await ask();
  assert.deepEqual(
    body.queue.map((r: Body) => r.reason),
    ['oldest', 'newest'],
  );
  assert.equal(body.reports.open, 2);
});

test('a report links to its message only when it is about a message', async () => {
  const { body } = await ask();
  const [oldest, newest] = body.queue;
  assert.equal(oldest.messageUrl, `https://discord.com/channels/${guildA}/general/m1`);
  assert.equal(newest.messageUrl, null);
  assert.equal(oldest.targetName, 'Target Name');
  assert.equal(oldest.reporterName, null, 'someone Discord has not cached is shown by id');
});

test('the weeks split at seven days, and answered means any closed report', async () => {
  const { body } = await ask();
  assert.deepEqual(body.reports, { open: 2, late: 1, week: 3, weekAnswered: 2, previousWeek: 1 });
});

test('undoing a punishment is not counted as one, but stays in the history', async () => {
  const { body } = await ask();
  assert.deepEqual(body.punishments, { week: 2, previousWeek: 1 });
  assert.deepEqual(
    body.byAction,
    [
      { action: 'warn', total: 2 },
      { action: 'ban', total: 1 },
    ],
    'the 40 day old kick is outside the 30 days',
  );
  assert.equal(body.casesTotal, 6);
  assert.deepEqual(
    body.cases.map((c: Body) => c.number),
    [6, 5, 4, 3, 2, 1],
  );
});

test('channels are named, and reports without a channel or older than 30 days are left out', async () => {
  const { body } = await ask();
  assert.deepEqual(body.byChannel, [{ channelId: 'general', channelName: 'geral', total: 2 }]);
});

test('one server never sees the reports and cases of another', async () => {
  const a = await ask();
  assert.ok(!JSON.stringify(a.body).includes('secret of B'));
  const b = await ask('GET', guildB);
  assert.equal(b.body.queue.length, 1);
  assert.equal(b.body.casesTotal, 1);
});

test('the history stops at 50 but the total does not', async () => {
  const extra = Array.from({ length: 50 }, () => modCase({ createdAt: ago(60 * day) }));
  await db.insert(schema.moderationCases).values(extra);
  const { body } = await ask();
  assert.equal(body.cases.length, 50);
  assert.equal(body.casesTotal, 56);
});

test('the route only reads', async () => {
  assert.equal((await ask('POST')).status, 405);
  assert.equal((await ask('PUT')).status, 405);
});
