import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { ApplicationIntegrationType, InteractionContextType } from 'discord.js';
import { eq } from 'drizzle-orm';
import '@/app.module';
import { closeCache } from '@/cache';
import { inject } from '@/core';
import { CommandHandler } from '@/core/command';
import { ContextMenuHandler } from '@/core/context-menu';
import { closeDb, db, getGuildSettings, schema } from '@/db';
import { GuildsModule } from '@/modules/guilds/guilds.module';
import { GuildsService } from '@/modules/guilds/guilds.service';
import { TimeoutContextMenu } from '@/modules/moderation/context-menus/timeout.context-menu';
import { PingCommand } from '@/modules/ping/commands/ping/ping.command';
import { PrivacyCommand } from '@/modules/privacy/commands/privacy/privacy.command';
import { uniqueGuildId } from '../plugins/fakes';

const created: string[] = [];

after(async () => {
  for (const id of created) {
    await db.delete(schema.guilds).where(eq(schema.guilds.id, id));
  }
  await closeDb();
  await closeCache();
});

// A user-installed app is offered in servers the bot isn't in: the interaction has a guildId but
// no guild, and handlers that read `interaction.guild` would throw.
function interactionFrom(guildId: string | null) {
  const replies: { content: string }[] = [];
  let ran = false;
  const interaction = {
    inGuild: () => guildId !== null,
    inCachedGuild: () => false,
    guildId,
    guild: null,
    user: { id: '200000000000000400' },
    locale: 'en-US',
    memberPermissions: { has: () => true },
    options: {
      getSubcommand: () => {
        ran = true;
        return 'info';
      },
      getSubcommandGroup: () => null,
    },
    reply: async (payload: { content: string }) => replies.push(payload),
    showModal: async () => {
      ran = true;
    },
  };
  return { interaction: interaction as never, replies, ran: () => ran };
}

test('a guild command from a server the bot is not in is refused before any handler runs', async () => {
  for (const guildId of ['100000000000000999', null]) {
    const call = interactionFrom(guildId);
    await new CommandHandler(PrivacyCommand).handle(call.interaction);
    assert.equal(call.ran(), false, `no handler ran for guildId=${guildId}`);
    assert.match(call.replies[0]?.content ?? '', /only works inside a server/);
  }
});

test('a context menu from a server the bot is not in is refused before its form opens', async () => {
  const call = interactionFrom('100000000000000999');
  await new ContextMenuHandler(TimeoutContextMenu).handle(call.interaction);
  assert.equal(call.ran(), false);
  assert.match(call.replies[0]?.content ?? '', /only works inside a server/);
});

test('commands and menus are published for guild installs only', () => {
  for (const json of [
    new CommandHandler(PrivacyCommand).toJSON(),
    new CommandHandler(PingCommand).toJSON(),
    new ContextMenuHandler(TimeoutContextMenu).toJSON(),
  ]) {
    assert.deepEqual(json.integration_types, [ApplicationIntegrationType.GuildInstall], json.name);
  }
  assert.deepEqual(new CommandHandler(PrivacyCommand).toJSON().contexts, [
    InteractionContextType.Guild,
  ]);
});

test('on ready, servers joined while offline get their row and lose a pending purge', async () => {
  const fresh = { id: uniqueGuildId(), preferredLocale: 'en-US' };
  const rejoined = { id: uniqueGuildId(), preferredLocale: 'en-US' };
  created.push(fresh.id, rejoined.id);
  const guilds = inject(GuildsService);
  await guilds.joined(rejoined as never);
  await guilds.left(rejoined as never);
  const purgeJobId = (await getGuildSettings(rejoined.id))?.purgeJobId;
  assert.ok(purgeJobId, 'leaving scheduled a purge');

  const cache = new Map([
    [fresh.id, fresh],
    [rejoined.id, rejoined],
  ]);
  await new GuildsModule().onReady({ guilds: { cache } } as never);

  assert.ok(await getGuildSettings(fresh.id), 'the server joined while offline has a row');
  assert.equal((await getGuildSettings(rejoined.id))?.purgeJobId ?? null, null);
  const job = await db
    .select()
    .from(schema.scheduledJobs)
    .where(eq(schema.scheduledJobs.id, purgeJobId));
  assert.equal(job.length, 0, 'the purge job is gone');
});
