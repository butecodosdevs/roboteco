import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  Collection,
  ComponentType,
  MessageFlags,
  OverwriteType,
  PermissionFlagsBits,
  PermissionsBitField,
} from 'discord.js';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import '@/app.module';
import { closeCache } from '@/cache';
import { customId, inject } from '@/core';
import { closeDb, db, schema, updateGuildSettings } from '@/db';
import { t } from '@/i18n';
import { LogDetailsButton } from '@/modules/logs/components/log-details.button';
import { PurgeLogDetailsJob } from '@/modules/logs/jobs/purge-log-details.job';
import { LogDetailsService } from '@/modules/logs/log-details.service';
import { LogsModule } from '@/modules/logs/logs.module';
import { LogsService } from '@/modules/logs/logs.service';
import { uniqueGuildId } from '../plugins/fakes';

const service = inject(LogsService);
const button = new LogDetailsButton();
const LOG = 'logchan00000000002';
const created: string[] = [];

after(async () => {
  await db.delete(schema.logDetails).where(inArray(schema.logDetails.guildId, created));
  for (const id of created) await db.delete(schema.guilds).where(eq(schema.guilds.id, id));
  await closeDb();
  await closeCache();
});

/** Every text display, and the custom ids of the buttons that can be pressed. */
function read(payload: any): { text: string; buttons: string[] } {
  const text: string[] = [];
  const buttons: string[] = [];
  const walk = (node: any) => {
    if (node.type === ComponentType.TextDisplay) text.push(node.content);
    if (node.type === ComponentType.Button && node.custom_id && !node.disabled) {
      buttons.push(node.custom_id);
    }
    for (const child of node.components ?? []) walk(child);
  };
  for (const component of payload.components ?? []) {
    walk(typeof component.toJSON === 'function' ? component.toJSON() : component);
  }
  return { text: text.join('\n'), buttons };
}

/** Discord's per-message limits count every component, nested ones included, and all text. */
function size(payload: any): { components: number; characters: number } {
  let components = 0;
  let characters = 0;
  const walk = (node: any) => {
    components++;
    if (node.type === ComponentType.TextDisplay) characters += node.content.length;
    for (const child of node.components ?? []) walk(child);
  };
  for (const component of payload.components ?? []) {
    walk(typeof component.toJSON === 'function' ? component.toJSON() : component);
  }
  return { components, characters };
}

async function guildIn(locale = 'en-US') {
  const posts: any[] = [];
  const channel = {
    id: LOG,
    isSendable: () => true,
    send: async (payload: any) => {
      posts.push(payload);
      return {};
    },
  };
  const id = uniqueGuildId();
  created.push(id);
  await updateGuildSettings(id, locale, { serverLogChannelId: LOG });
  const guild = {
    id,
    preferredLocale: locale,
    members: { me: { permissions: new PermissionsBitField([]) } },
    client: { user: { id: 'bot00000000000001' } },
    channels: { fetch: async (cid: string) => (cid === LOG ? channel : null) },
    fetchAuditLogs: async () => null,
  } as any;
  return { guild, posts, channel };
}

const overwrite = (id: string, allow: bigint[], deny: bigint[] = []) => ({
  id,
  type: OverwriteType.Role,
  allow: new PermissionsBitField(allow),
  deny: new PermissionsBitField(deny),
});

function channel(guild: any, over: Record<string, unknown>, overwrites: any[]) {
  return {
    guild,
    id: 'c1',
    name: 'tickets',
    parentId: null,
    parent: null,
    permissionsLocked: false,
    toString: () => '<#c1>',
    permissionOverwrites: { cache: new Collection(overwrites.map((o) => [o.id, o])) },
    ...over,
  } as any;
}

async function press(guild: any, customId: string, canViewAuditLog = true, locale = 'en-US') {
  const replies: any[] = [];
  const [, ...args] = customId.split(':');
  await button.execute(
    {
      guildId: guild.id,
      locale,
      memberPermissions: new PermissionsBitField(
        canViewAuditLog ? [PermissionFlagsBits.ViewAuditLog] : [],
      ),
      reply: async (payload: any) => replies.push({ kind: 'reply', payload }),
      update: async (payload: any) => replies.push({ kind: 'update', payload }),
    } as any,
    args,
  );
  return replies[0];
}

/** Presses the details button, then Next until the last page, and returns every page shown. */
async function allPages(guild: any, customId: string): Promise<any[]> {
  const pages = [(await press(guild, customId)).payload];
  for (let index = 1; index < 50; index++) {
    const next = `${customId}:${index}`;
    if (!read(pages[pages.length - 1]).buttons.includes(next)) break;
    pages.push((await press(guild, next)).payload);
  }
  return pages;
}

test('moving a channel into a category it syncs with logs one line, the diff behind the button', async () => {
  const { guild, posts } = await guildIn();
  const flags = Object.values(PermissionFlagsBits).slice(0, 30);
  await service.channelUpdated(
    channel(guild, { parentId: 'cat-a', parent: { name: 'MODERACAO' } }, [overwrite('r1', flags)]),
    channel(guild, { parentId: 'cat-b', parent: { name: 'FORUNS' }, permissionsLocked: true }, [
      overwrite('r1', []),
      overwrite('r2', [], [PermissionFlagsBits.ViewChannel]),
    ]),
  );
  assert.equal(posts.length, 1);
  const { text, buttons } = read(posts[0]);
  assert.equal(text.split('\n').length, 1, 'one line');
  assert.ok(text.includes(t('en-US', 'logs.log.changeSynced', { category: 'FORUNS' })));
  assert.ok(
    !text.includes(t('en-US', 'logs.permissions.CreateInstantInvite')),
    'no permission in the line itself',
  );
  assert.equal(buttons.length, 1, 'the diff is behind a button');
});

test('an overwrite change lists exactly the permissions that moved, grouped by result', async () => {
  const { guild, posts } = await guildIn();
  const P = PermissionFlagsBits;
  await service.channelUpdated(
    channel(guild, {}, [overwrite('r1', [P.SendMessages, P.ViewChannel], [P.AttachFiles])]),
    channel(guild, {}, [overwrite('r1', [P.AttachFiles, P.EmbedLinks, P.ViewChannel])]),
  );
  const [customId] = read(posts[0]).buttons;
  const reply = await press(guild, customId as string);
  assert.equal(reply.kind, 'reply');
  assert.ok(reply.payload.flags & MessageFlags.Ephemeral, 'only the member who pressed sees it');
  const lines = read(reply.payload).text.split('\n');
  const name = (flag: string) => t('en-US', `logs.permissions.${flag}` as any);
  const allowed = lines.find((l) => l.startsWith('✅')) ?? '';
  const reset = lines.find((l) => l.startsWith('➖')) ?? '';
  assert.ok(allowed.includes(name('AttachFiles')) && allowed.includes(name('EmbedLinks')));
  assert.ok(!allowed.includes(name('SendMessages')));
  assert.ok(reset.includes(name('SendMessages')), 'an allow that was removed is back to default');
  assert.ok(!lines.some((l) => l.startsWith('❌')), 'nothing became denied');
  assert.ok(!lines.join('\n').includes(name('ViewChannel')), 'an unchanged permission is left out');
});

test('a Portuguese server reads the permissions by their Portuguese names', async () => {
  const { guild, posts } = await guildIn('pt-BR');
  await service.channelUpdated(
    channel(guild, {}, [overwrite('r1', [])]),
    channel(guild, {}, [overwrite('r1', [PermissionFlagsBits.AttachFiles])]),
  );
  const [customId] = read(posts[0]).buttons;
  const details = read((await press(guild, customId as string)).payload).text;
  assert.ok(details.includes(t('pt-BR', 'logs.permissions.AttachFiles')));
  assert.notEqual(t('pt-BR', 'logs.permissions.AttachFiles'), 'AttachFiles');
  assert.ok(!details.includes('AttachFiles'), 'never the API flag');
});

test('only a member who can view the audit log sees the details', async () => {
  const { guild, posts } = await guildIn();
  await service.channelUpdated(
    channel(guild, {}, [overwrite('r1', [])]),
    channel(guild, {}, [overwrite('r1', [PermissionFlagsBits.SendMessages])]),
  );
  const [customId] = read(posts[0]).buttons;
  const refused = await press(guild, customId as string, false);
  assert.ok(refused.payload.flags & MessageFlags.Ephemeral);
  assert.equal(refused.payload.components, undefined, 'no details');
  assert.ok(!String(refused.payload.content).includes('<@&r1>'));
});

test('details too long for one message are split into pages, and every change is on one', async () => {
  const { guild, posts } = await guildIn();
  const roles = Array.from({ length: 25 }, (_, i) => `role${String(i).padStart(2, '0')}`);
  await service.channelUpdated(
    channel(
      guild,
      {},
      roles.map((id) => overwrite(id, [])),
    ),
    channel(
      guild,
      {},
      roles.map((id) => overwrite(id, [PermissionFlagsBits.SendMessages])),
    ),
  );
  const [customId] = read(posts[0]).buttons;
  const first = await press(guild, customId as string);
  const seen = [read(first.payload).text];
  let page = first;
  for (let index = 1; index < 10; index++) {
    const next = `${customId}:${index}`;
    if (!read(page.payload).buttons.includes(next)) break;
    page = await press(guild, next);
    assert.equal(page.kind, 'update', 'paging edits the same private message');
    seen.push(read(page.payload).text);
  }
  assert.ok(seen.length > 1, 'more than one page');
  for (const role of roles) {
    assert.ok(
      seen.some((text) => text.includes(`<@&${role}>`)),
      `${role} is on a page`,
    );
  }
});

test('expired details and a server the bot left answer that they expired', async () => {
  const { guild, posts } = await guildIn();
  await service.channelUpdated(
    channel(guild, {}, [overwrite('r1', [])]),
    channel(guild, {}, [overwrite('r1', [PermissionFlagsBits.SendMessages])]),
  );
  const [customId] = read(posts[0]).buttons;
  await new LogsModule().onGuildRemove(guild.id);
  const rows = await db
    .select()
    .from(schema.logDetails)
    .where(eq(schema.logDetails.guildId, guild.id));
  assert.equal(rows.length, 0, 'leaving the server deletes its details');
  const answer = await press(guild, customId as string);
  assert.equal(answer.payload.content, t('en-US', 'logs.details.expired'));
});

test('the daily cleanup deletes details older than 30 days and keeps fresh ones', async () => {
  const { guild } = await guildIn();
  const store = inject(LogDetailsService);
  const old = await store.store(guild.id, 'old', [{ heading: 'h', lines: ['l'] }]);
  const fresh = await store.store(guild.id, 'fresh', [{ heading: 'h', lines: ['l'] }]);
  await db
    .update(schema.logDetails)
    .set({ createdAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) })
    .where(eq(schema.logDetails.id, old));
  const [last] = await db
    .select({ id: sql<number>`coalesce(max(${schema.scheduledJobs.id}), 0)` })
    .from(schema.scheduledJobs);
  try {
    await new PurgeLogDetailsJob().execute({});
    assert.equal(await store.get(guild.id, old), null, 'the old row is gone');
    assert.ok(await store.get(guild.id, fresh), 'the fresh row stays');
  } finally {
    // The job schedules its next run; remove only the one this test caused.
    await db
      .delete(schema.scheduledJobs)
      .where(
        and(
          eq(schema.scheduledJobs.name, 'logs.purgeDetails'),
          gt(schema.scheduledJobs.id, last?.id ?? 0),
        ),
      );
  }
});

test('a role gaining many permissions is summed up in the line and listed behind the button', async () => {
  const { guild, posts } = await guildIn();
  const P = PermissionFlagsBits;
  const gained = [P.KickMembers, P.BanMembers, P.ManageChannels, P.ManageRoles, P.ManageMessages];
  const base = {
    guild,
    id: 'r1',
    name: 'Staff',
    color: 0,
    hoist: false,
    mentionable: false,
    toString: () => '<@&r1>',
  };
  await service.roleUpdated(
    { ...base, permissions: new PermissionsBitField([P.SendMessages]) } as any,
    { ...base, permissions: new PermissionsBitField(gained) } as any,
  );
  const { text, buttons } = read(posts[0]);
  const name = (flag: string) => t('en-US', `logs.permissions.${flag}` as any);
  assert.ok(!text.includes(name('BanMembers')), 'six changes are too many for the line');
  assert.equal(buttons.length, 1);
  const details = read((await press(guild, buttons[0] as string)).payload).text;
  for (const flag of [
    'KickMembers',
    'BanMembers',
    'ManageChannels',
    'ManageRoles',
    'SendMessages',
  ]) {
    assert.ok(details.includes(name(flag)), `${flag} is listed`);
  }
});

test("erasing a member's data drops the details that name them, and only those", async () => {
  const member = (id: string, allow: bigint[]) => ({
    ...overwrite(id, allow),
    type: OverwriteType.Member,
  });
  const rows = (guildId: string) =>
    db.select().from(schema.logDetails).where(eq(schema.logDetails.guildId, guildId));

  const { guild } = await guildIn();
  const other = (await guildIn()).guild;
  for (const where of [guild, other]) {
    await service.channelUpdated(
      channel(where, {}, [member('900000000000000001', [])]),
      channel(where, {}, [member('900000000000000001', [PermissionFlagsBits.SendMessages])]),
    );
  }
  // A role can have the same id; its mention is <@&id>, which is not the member.
  await service.channelUpdated(
    channel(guild, {}, [overwrite('900000000000000001', [])]),
    channel(guild, {}, [overwrite('900000000000000001', [PermissionFlagsBits.SendMessages])]),
  );
  assert.equal((await rows(guild.id)).length, 2);

  await new LogsModule().onUserErase('900000000000000001', guild.id);
  const left = await rows(guild.id);
  assert.equal(left.length, 1, 'the member entry is gone');
  assert.ok(
    JSON.stringify(left[0]?.sections).includes('<@&900000000000000001>'),
    'the role entry stays',
  );
  assert.equal((await rows(other.id)).length, 1, '/privacy forget is limited to its server');

  await new LogsModule().onUserErase('900000000000000001');
  assert.equal((await rows(other.id)).length, 0, '/privacy delete reaches every server');
});

test('a very long title and a line longer than a page still render pages under 4000 characters', async () => {
  const { guild } = await guildIn();
  const title = 'word '.repeat(780);
  const sections = [
    { heading: '<@&r1>', lines: ['short line', `start ${'x'.repeat(5000)}`, 'after'] },
    { heading: '<@&r2>', lines: Array.from({ length: 40 }, (_, i) => `${i} ${'y'.repeat(120)}`) },
  ];
  const stored = await inject(LogDetailsService).store(guild.id, title, sections);
  // A row written before titles were capped.
  const [legacy] = await db
    .insert(schema.logDetails)
    .values({ guildId: guild.id, title, sections })
    .returning({ id: schema.logDetails.id });
  for (const id of [stored, legacy?.id as number]) {
    const pages = await allPages(guild, customId(LogDetailsButton, id));
    assert.ok(pages.length > 1);
    for (const page of pages) {
      assert.ok(size(page).characters <= 4000, `${size(page).characters} characters`);
    }
    const text = pages.map((page) => read(page).text).join('\n');
    assert.ok(text.includes('start x'), 'the long line is cut, not dropped');
    assert.ok(text.includes('after') && text.includes('39 y'), 'nothing after it is lost');
  }
});

test('Manage Expressions, which discord.js names twice, is listed and counted once', async () => {
  const { guild, posts } = await guildIn();
  const P = PermissionFlagsBits;
  await service.channelUpdated(
    channel(guild, {}, [overwrite('r1', [])]),
    channel(guild, {}, [overwrite('r1', [P.ManageGuildExpressions])]),
  );
  const { text, buttons } = read(posts[0]);
  assert.ok(
    text.includes(t('en-US', 'logs.log.changeOverwrites', { count: 1, targets: '<@&r1>' })),
    'one change',
  );
  const details = read((await press(guild, buttons[0] as string)).payload).text;
  const name = t('en-US', 'logs.permissions.ManageGuildExpressions');
  assert.equal(details.split(name).length - 1, 1, 'named once in the details');

  const base = {
    guild,
    id: 'r2',
    name: 'Mods',
    color: 0,
    hoist: false,
    mentionable: false,
    toString: () => '<@&r2>',
  };
  await service.roleUpdated(
    { ...base, permissions: new PermissionsBitField([]) } as any,
    { ...base, permissions: new PermissionsBitField([P.ManageGuildExpressions]) } as any,
  );
  const line = read(posts[1]).text;
  assert.equal(line.split(name).length - 1, 1, 'named once in the role line');
});

test('the entry still posts, without the button, when its details cannot be stored', async () => {
  const { guild, posts } = await guildIn();
  const store = inject(LogDetailsService);
  const original = store.store;
  store.store = async () => {
    throw new Error('database down');
  };
  try {
    await service.channelUpdated(
      channel(guild, {}, [overwrite('r1', [])]),
      channel(guild, {}, [overwrite('r1', [PermissionFlagsBits.SendMessages])]),
    );
  } finally {
    store.store = original;
  }
  assert.equal(posts.length, 1, 'the entry is posted');
  const { text, buttons } = read(posts[0]);
  assert.ok(text.includes('<#c1>'));
  assert.deepEqual(buttons, [], 'no button that would lead nowhere');
});

test('details are deleted when the entry they belong to could not be posted', async () => {
  const { guild, channel: log } = await guildIn();
  log.send = async () => {
    throw new Error('Missing Access');
  };
  await service.channelUpdated(
    channel(guild, {}, [overwrite('r1', [])]),
    channel(guild, {}, [overwrite('r1', [PermissionFlagsBits.SendMessages])]),
  );
  const rows = await db
    .select()
    .from(schema.logDetails)
    .where(eq(schema.logDetails.guildId, guild.id));
  assert.equal(rows.length, 0);
});

test("another server's member pressing a copied details button sees nothing of the first server", async () => {
  const { guild, posts } = await guildIn();
  await service.channelUpdated(
    channel(guild, {}, [overwrite('secretrole0000001', [])]),
    channel(guild, {}, [overwrite('secretrole0000001', [PermissionFlagsBits.SendMessages])]),
  );
  const [customId] = read(posts[0]).buttons;
  const other = (await guildIn()).guild;
  const answer = await press(other, customId as string);
  assert.equal(answer.payload.content, t('en-US', 'logs.details.expired'));
  assert.equal(answer.payload.components, undefined);
  assert.ok(!JSON.stringify(answer.payload).includes('secretrole0000001'));
  const own = await press(guild, customId as string);
  assert.ok(read(own.payload).text.includes('secretrole0000001'), 'its own server still sees it');
});

test('every details page fits one message: 40 components and 4000 characters', async () => {
  const { guild, posts } = await guildIn();
  const roles = Array.from({ length: 60 }, (_, i) => `role${String(i).padStart(3, '0')}`);
  const P = PermissionFlagsBits;
  const many = Object.values(P).slice(0, 40);
  await service.channelUpdated(
    channel(
      guild,
      {},
      roles.map((id) => overwrite(id, [])),
    ),
    channel(
      guild,
      {},
      roles.map((id, i) => overwrite(id, i % 10 === 0 ? many : [P.SendMessages])),
    ),
  );
  const pages = await allPages(guild, read(posts[0]).buttons[0] as string);
  assert.ok(pages.length > 2);
  for (const [index, page] of pages.entries()) {
    const { components, characters } = size(page);
    assert.ok(components <= 40, `page ${index + 1} has ${components} components`);
    assert.ok(characters <= 4000, `page ${index + 1} has ${characters} characters`);
  }
  const text = pages.map((page) => read(page).text).join('\n');
  for (const role of roles) assert.ok(text.includes(`<@&${role}>`), `${role} is on a page`);
});

test('a role that only gained permissions does not mention zero removed', async () => {
  for (const locale of ['en-US', 'pt-BR']) {
    const { guild, posts } = await guildIn(locale);
    const P = PermissionFlagsBits;
    const gained = [P.KickMembers, P.BanMembers, P.ManageChannels, P.ManageRoles, P.ManageMessages];
    const base = {
      guild,
      id: 'r1',
      name: 'Staff',
      color: 0,
      hoist: false,
      mentionable: false,
      toString: () => '<@&r1>',
    };
    await service.roleUpdated(
      { ...base, permissions: new PermissionsBitField([]) } as any,
      { ...base, permissions: new PermissionsBitField([...gained, P.SendMessages]) } as any,
    );
    const { text } = read(posts[0]);
    assert.ok(text.includes(t(locale, 'logs.log.permissionsAddedCount', { count: 6 })), locale);
    assert.doesNotMatch(text, /\b0\b/, `${locale}: no zero count`);
  }
});
