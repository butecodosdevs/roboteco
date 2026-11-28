// A command run inside a server must never answer "only works inside a server".
//
// ## The outage this exists for
//
// `Command.handle` and `ContextMenuHandler.handle` used `interaction.inCachedGuild()`
// as the guild guard. That method is not "am I in a server?", it is "is the guild
// object of this interaction in THIS process's cache?":
//
//   inCachedGuild() { return Boolean(this.guild && this.member); }
//
// A bot invited while the pod is restarting — or one that boots into a guild it
// never saw a `GuildCreate` for, because Discord does not replay that event — is
// in the server with an empty guild cache. Every command then replied "This
// command only works inside a server" to a member staring at the server.
//
// The measurement that pinned it: `command_usage` had rows for guild
// `1100513930423570584` while the bot was only in `1446642653826514996`. The row
// is written by `route()` behind `interaction.inGuild()`, so `inGuild()` was true
// and `inCachedGuild()` was false in the same interaction.
//
// `inGuild()` reads `guildId`, which the interaction always carries, so it is the
// guard that answers the question actually being asked.
//
// The handlers here are real `guildOnly` commands rather than fixtures: the
// structure lint requires `@Command()` to live in a `*.command.ts` file, and using
// the shipped ones also keeps the test honest about what is actually decorated.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApplicationIntegrationType, InteractionContextType } from 'discord.js';
import { CommandHandler } from '@/core/command';
import { ContextMenuHandler } from '@/core/context-menu';
import { CountingCommand } from '@/modules/counting/commands/counting/counting.command';
import { TimeoutContextMenu } from '@/modules/moderation/context-menus/timeout.context-menu';
import { PingCommand } from '@/modules/ping/commands/ping/ping.command';
import { PrivacyCommand } from '@/modules/privacy/commands/privacy/privacy.command';

/** A guild interaction whose guild is NOT in the cache — the production case. */
function uncachedGuildInteraction() {
  const replies: { content: string }[] = [];
  return {
    replies,
    interaction: {
      inGuild: () => true,
      // The whole point: the guild object is absent, so the old guard said `false`.
      inCachedGuild: () => false,
      guildId: '1100513930423570584',
      user: { id: '336692698389938177' },
      locale: 'en-US',
      memberPermissions: { has: () => true },
      options: {
        // `/privacy info`: a real subcommand, so the request reaches a handler
        // instead of dying on "No handler for /privacy".
        getSubcommand: () => 'info',
        getSubcommandGroup: () => null,
      },
      reply: async (payload: { content: string }) => replies.push(payload),
    } as never,
  };
}

test('a guild command runs for a guild that is not in the cache', async () => {
  const { interaction, replies } = uncachedGuildInteraction();
  await new CommandHandler(PrivacyCommand).handle(interaction);

  const denied = replies.some((r) => r.content.includes('only works inside a server'));
  assert.equal(
    denied,
    false,
    'guild-cached state must not decide whether the member is in a server',
  );
  assert.equal(replies.length, 1, 'the subcommand itself must have run');
});

test('a command used outside a guild is still refused', async () => {
  const replies: { content: string }[] = [];
  await new CommandHandler(CountingCommand).handle({
    inGuild: () => false,
    inCachedGuild: () => false,
    guildId: null,
    user: { id: '336692698389938177' },
    locale: 'en-US',
    reply: async (payload: { content: string }) => replies.push(payload),
  } as never);

  assert.equal(replies.length, 1);
  assert.match(replies[0]?.content ?? '', /only works inside a server/);
});

test('a context menu used outside a guild is refused', async () => {
  const refused: { content: string }[] = [];
  await new ContextMenuHandler(TimeoutContextMenu).handle({
    inGuild: () => false,
    inCachedGuild: () => false,
    guildId: null,
    user: { id: '1' },
    locale: 'en-US',
    reply: async (payload: { content: string }) => refused.push(payload),
  } as never);

  assert.match(refused[0]?.content ?? '', /only works inside a server/);
});

test('commands are published as guild-install only', () => {
  // Without this the app's global commands are listed in DMs whenever the app
  // offers user-install, where the handler has no guild and refuses — the same
  // confusing message, but from a place the command was never meant to run.
  const json = new CommandHandler(PrivacyCommand).toJSON();
  assert.deepEqual(json.integration_types, [ApplicationIntegrationType.GuildInstall]);
  assert.deepEqual(json.contexts, [InteractionContextType.Guild]);

  const menuJson = new ContextMenuHandler(TimeoutContextMenu).toJSON();
  assert.deepEqual(menuJson.integration_types, [ApplicationIntegrationType.GuildInstall]);
  assert.deepEqual(menuJson.contexts, [InteractionContextType.Guild]);
});

test('a command that is not guildOnly still declares guild-install', () => {
  // `PingCommand` has no `guildOnly`, so it carries no `contexts`; the install type
  // is a property of the bot, not of the command: nothing here runs in a DM.
  const json = new CommandHandler(PingCommand).toJSON();
  assert.deepEqual(json.integration_types, [ApplicationIntegrationType.GuildInstall]);
  assert.equal(json.contexts, undefined);
});
