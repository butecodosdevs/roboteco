import { Client, Events, type GatewayIntentBits, type Interaction, MessageFlags } from 'discord.js';
import { cache, closeCache } from '@/cache';
import { config } from '@/config';
import { closeDb } from '@/db';
import { setCommandRenderer, t } from '@/i18n';
import { flushErrors, logger, reportError } from '@/logger';
import { commandMention, registerCommandTree, rememberCommandIds } from './command-mention';
import { publishCommands } from './command-publish';
import { isDelegatedComponent, kindOf, parseCustomId } from './component';
import { contextMenuKey } from './context-menu';
import { startHttpServer } from './http';
import { JobRunner } from './job';
import { registerCommandNames, registerModules } from './lifecycle';
import {
  eventDuration,
  eventsTotal,
  gatewayReconnects,
  interactionDuration,
  interactionsTotal,
  watchClient,
} from './metrics';
import { privilegedIntents, type ResolvedApp, resolveApp } from './module';
import { panelGateway } from './panel-gateway';
import type { Type } from './types';

export interface BootstrapOptions {
  token: string;
  privilegedIntents: boolean;
  healthPort?: number;
}

function selectIntents(app: ResolvedApp, allowPrivileged: boolean): GatewayIntentBits[] {
  if (allowPrivileged) return app.intents;
  const skipped = app.modules.filter((m) => m.intents.some((i) => privilegedIntents.includes(i)));
  if (skipped.length > 0) {
    logger.warn(
      { modules: skipped.map((m) => m.name) },
      'Privileged intents are disabled, so these modules will miss events. Enable them in the Developer Portal and set DISCORD_PRIVILEGED_INTENTS=true.',
    );
  }
  return app.intents.filter((i) => !privilegedIntents.includes(i));
}

async function route(app: ResolvedApp, interaction: Interaction): Promise<unknown> {
  const panel = panelGateway();
  if (interaction.isChatInputCommand()) {
    const handler = app.commands.get(interaction.commandName);
    if (handler && interaction.inGuild()) {
      panel?.recordUsage(interaction.guildId, handler.name, interaction.user.id, 'builtin');
    }
    return handler?.handle(interaction);
  }
  if (interaction.isAutocomplete()) {
    return app.commands.get(interaction.commandName)?.autocomplete(interaction);
  }
  if (interaction.isContextMenuCommand()) {
    const key = contextMenuKey(interaction.commandType, interaction.commandName);
    const handler = app.contextMenus.get(key);
    if (handler && interaction.inGuild()) {
      panel?.recordUsage(interaction.guildId, handler.name, interaction.user.id, 'builtin');
    }
    return handler?.handle(interaction);
  }
  if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
    if (isDelegatedComponent(interaction.customId)) return undefined;
    const { id, args } = parseCustomId(interaction.customId);
    const handler = app.components.get(id);
    if (!handler || handler.kind !== kindOf(interaction) || !interaction.inCachedGuild()) {
      return interaction.reply({
        content: t(interaction.locale, 'errors.componentExpired'),
        flags: MessageFlags.Ephemeral,
      });
    }
    return handler.handle(interaction, args);
  }
  return undefined;
}

type InteractionLabels = { kind: string; name: string };

/** Labels for an interaction the core routes itself; null for ones plugins and modules answer. */
function describe(app: ResolvedApp, interaction: Interaction): InteractionLabels | null {
  if (interaction.isChatInputCommand()) {
    if (!app.commands.has(interaction.commandName)) return null;
    const name = [
      interaction.commandName,
      interaction.options.getSubcommandGroup(false),
      interaction.options.getSubcommand(false),
    ];
    return { kind: 'command', name: name.filter(Boolean).join(' ') };
  }
  if (interaction.isAutocomplete()) {
    if (!app.commands.has(interaction.commandName)) return null;
    return { kind: 'autocomplete', name: interaction.commandName };
  }
  if (interaction.isContextMenuCommand()) {
    const key = contextMenuKey(interaction.commandType, interaction.commandName);
    return app.contextMenus.has(key)
      ? { kind: 'context_menu', name: interaction.commandName }
      : null;
  }
  if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
    if (isDelegatedComponent(interaction.customId)) return null;
    return {
      kind: interaction.isModalSubmit() ? 'modal' : 'component',
      name: parseCustomId(interaction.customId).id,
    };
  }
  return null;
}

/** Routes one interaction, records its metrics and answers with a generic error if it throws. */
export async function handleInteraction(app: ResolvedApp, interaction: Interaction): Promise<void> {
  const labels = describe(app, interaction);
  const stop = labels ? interactionDuration.startTimer(labels) : undefined;
  try {
    await route(app, interaction);
    if (labels) interactionsTotal.inc({ ...labels, outcome: 'ok' });
  } catch (error) {
    if (labels) interactionsTotal.inc({ ...labels, outcome: 'error' });
    reportError(
      error,
      {
        interaction: interaction.id,
        type: interaction.type,
        guild: interaction.guildId,
        user: interaction.user.id,
      },
      'Interaction failed',
    );
    if (!interaction.isRepliable()) return;
    const reply = {
      content: t(interaction.locale, 'errors.commandFailed'),
      flags: MessageFlags.Ephemeral,
    } as const;
    if (interaction.replied || interaction.deferred) await interaction.followUp(reply);
    else await interaction.reply(reply);
  } finally {
    stop?.();
  }
}

export async function bootstrap(root: Type, options: BootstrapOptions): Promise<Client> {
  const app = resolveApp(root);
  registerModules(app.modules);
  registerCommandNames([...app.commands.keys(), ...app.contextMenus.map((m) => m.name)]);
  registerCommandTree(app.commands.map((command) => command.toJSON()));
  setCommandRenderer(commandMention);
  // Handed straight to the panel, which is the only reader: keeping a copy here would be the
  // module-level state the structure rules forbid.
  panelGateway()?.describe({
    catalog: [
      ...[...app.commands.values()].map((command) => command.toJSON()),
      ...[...app.contextMenus.values()].map((menu) => menu.toJSON()),
    ],
    builtIn: [...app.commands.keys(), ...app.contextMenus.map((menu) => menu.name)],
    owners: Object.fromEntries(
      app.modules.flatMap((module) => module.commands.map((name) => [name, module.name])),
    ),
    publish: () => publishCommands(app),
  });
  const client = new Client({
    intents: selectIntents(app, options.privilegedIntents),
    partials: app.partials,
  });
  const jobs = new JobRunner();
  for (const job of app.jobs) jobs.register(job);

  for (const event of app.events) {
    const labels = { event: event.name, handler: event.handler };
    const listener = async (...args: unknown[]) => {
      const stop = eventDuration.startTimer(labels);
      try {
        await event.execute(...args);
        eventsTotal.inc({ ...labels, outcome: 'ok' });
      } catch (error) {
        eventsTotal.inc({ ...labels, outcome: 'error' });
        reportError(error, { event: event.name }, 'Event handler failed');
      } finally {
        stop();
      }
    };
    if (event.once) client.once(event.name, listener);
    else client.on(event.name, listener);
  }

  client.once(Events.ClientReady, async (ready) => {
    // The cache connects lazily, so until something used it /health and /metrics reported it as
    // down. The bot uses it anyway; connect now. A failure is logged by the cache's error handler.
    if (cache.status === 'wait') await cache.connect().catch(() => undefined);
    for (const { name, instance } of app.modules) {
      try {
        await instance.onReady?.(ready);
      } catch (error) {
        reportError(error, { module: name }, 'onReady failed');
      }
    }
    jobs.start(ready);
    // After onReady, so plugins the panel turned on are loaded and part of the list.
    await publishCommands(app, { onlyIfChanged: true })
      .then(async (result) => {
        logger.info(result, result.published ? 'Commands published' : 'Commands unchanged');
        // A publish hands back the ids; an unchanged list needs one read for command mentions.
        if (result.published) return;
        const registered = await (config.guildId
          ? ready.application.commands.fetch({ guildId: config.guildId })
          : ready.application.commands.fetch()
        ).catch((error) => {
          // Mentions fall back to typed names; the list itself is fine.
          reportError(error, {}, 'Fetching command ids failed');
          return null;
        });
        if (registered) rememberCommandIds([...registered.values()]);
      })
      .catch((error) => reportError(error, {}, 'Command sync failed'));
    logger.info(
      { user: ready.user.tag, modules: app.modules.length, guilds: ready.guilds.cache.size },
      'Logged in',
    );
  });

  client.on(Events.InteractionCreate, (interaction) => handleInteraction(app, interaction));

  watchClient(client);
  const health = options.healthPort ? startHttpServer(client, options.healthPort) : undefined;

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    jobs.stop();
    health?.close();
    await client.destroy();
    await closeDb();
    await closeCache();
    await flushErrors();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (reason) => {
    reportError(reason, {}, 'Unhandled promise rejection');
  });
  process.on('uncaughtException', async (error) => {
    reportError(error, {}, 'Uncaught exception');
    await flushErrors();
    process.exit(1);
  });
  client.on(Events.Error, (error) => reportError(error, {}, 'Discord client error'));
  client.on(Events.Warn, (message) => logger.warn(message));
  client.on(Events.ShardDisconnect, (_event, shard) => {
    gatewayReconnects.inc({ kind: 'disconnect' });
    logger.warn({ shard }, 'Gateway disconnected');
  });
  client.on(Events.ShardResume, (shard) => {
    gatewayReconnects.inc({ kind: 'resume' });
    logger.info({ shard }, 'Gateway resumed');
  });

  await client.login(options.token);
  return client;
}
