import { ChannelType, type Client, type Guild, PermissionFlagsBits } from 'discord.js';
import { and, count, eq, gte, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '@/config';
import { Injectable, inject } from '@/core';
import { db, getGuildSettings, schema, updateGuildSettings } from '@/db';
import { logger } from '@/logger';
import { PanelCatalogService } from './panel-catalog.service';

const dayMs = 24 * 60 * 60 * 1000;

export type ModuleGroup = 'protection' | 'moderation' | 'members' | 'talk';
export interface ModuleProblem {
  code:
    | 'missing_channel'
    | 'no_access'
    | 'missing_role'
    | 'role_above'
    | 'missing_permission'
    | 'missing_intent';
  /** The channel, role or permission it is about, when it still has a name. */
  detail: string | null;
}

interface Definition {
  id: string;
  group: ModuleGroup;
  /** The module class that owns the commands, to count their use. */
  owner: string;
  /** The en-US path of the command that sets it up. */
  command: string;
  on: boolean;
  /** Works without being set up, so it cannot be off. */
  always?: boolean;
  /** Channels the bot writes in. */
  writes?: (string | null | undefined)[];
  /** Channels that only have to exist and be visible. */
  reads?: (string | null | undefined)[];
  /** Roles the bot hands out, so they must be below its own. */
  gives?: (string | null | undefined)[];
  /** Roles that only have to exist. */
  roles?: (string | null | undefined)[];
  needs?: (keyof typeof PermissionFlagsBits)[];
  /** Discord tells the bot who joins only with the members intent. */
  needsJoins?: boolean;
}

/** The modules one setting turns on. The rest need choices only their command asks for. */
const switches = { safety: 'safetyEnabled', embeds: 'embedsEnabled' } as const;
const channelChoices = {
  logs: 'serverLogChannelId',
  reports: 'reportsChannelId',
  welcome: 'welcomeChannelId',
  suggestions: 'suggestionsChannelId',
  starboard: 'starboardChannelId',
} as const;
const isSwitch = (id: string): id is keyof typeof switches => Object.hasOwn(switches, id);
const isChannelChoice = (id: string): id is keyof typeof channelChoices =>
  Object.hasOwn(channelChoices, id);

export const moduleChangeSchema = z.union([
  z.strictObject({ id: z.string(), on: z.boolean() }),
  z.strictObject({ id: z.string(), channel: z.string().min(1).nullable() }),
]);

const textChannels = (guild: Guild | undefined) =>
  [...(guild?.channels.cache.values() ?? [])]
    .filter((channel) => channel.type === ChannelType.GuildText)
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

const ids = (list: Definition['writes']) => (list ?? []).filter((id): id is string => Boolean(id));

/** The first thing that stops a module from working, or null. */
export function problemOf(guild: Guild, module: Definition): ModuleProblem | null {
  if (!module.on) return null;
  const me = guild.members.me;
  const writes = ids(module.writes);
  for (const id of [...writes, ...ids(module.reads)]) {
    const channel = guild.channels.cache.get(id);
    if (!channel) return { code: 'missing_channel', detail: null };
    const needed = writes.includes(id)
      ? [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]
      : [PermissionFlagsBits.ViewChannel];
    if (me && !channel.permissionsFor(me)?.has(needed))
      return { code: 'no_access', detail: channel.name };
  }
  const gives = ids(module.gives);
  for (const id of [...gives, ...ids(module.roles)]) {
    const role = guild.roles.cache.get(id);
    if (!role) return { code: 'missing_role', detail: null };
    if (me && gives.includes(id) && role.position >= me.roles.highest.position)
      return { code: 'role_above', detail: role.name };
  }
  const needs = gives.length > 0 ? [...(module.needs ?? []), 'ManageRoles' as const] : module.needs;
  const missing = me && needs?.find((name) => !me.permissions.has(PermissionFlagsBits[name]));
  if (missing) return { code: 'missing_permission', detail: missing };
  return module.needsJoins && !config.privilegedIntents
    ? { code: 'missing_intent', detail: null }
    : null;
}

/** What each feature is doing in one server, and the simple ones turned on and off. */
@Injectable()
export class PanelModulesService {
  private readonly catalog = inject(PanelCatalogService);

  /** Returns the code of the refusal, or null when the change was saved. */
  async change(guild: Guild, change: z.infer<typeof moduleChangeSchema>): Promise<string | null> {
    const save = (changes: Parameters<typeof updateGuildSettings>[2]) =>
      updateGuildSettings(guild.id, guild.preferredLocale, changes);
    if ('on' in change) {
      if (!isSwitch(change.id)) return 'not_changeable';
      await save({ [switches[change.id]]: change.on });
    } else {
      if (!isChannelChoice(change.id)) return 'not_changeable';
      if (change.channel && !textChannels(guild).some(({ id }) => id === change.channel))
        return 'unknown_channel';
      await save({ [channelChoices[change.id]]: change.channel });
    }
    logger.info({ guild: guild.id, ...change }, 'Panel changed a module');
    return null;
  }

  async report(
    client: Client,
    guildId: string,
    locale: string,
    editable = false,
    now = Date.now(),
  ) {
    const s = schema;
    const week = new Date(now - 7 * dayMs);
    const twoWeeks = new Date(now - 14 * dayMs);
    const used = eq(s.commandUsage.guildId, guildId);
    const inWeek = gte(s.commandUsage.usedAt, week);
    const before = and(gte(s.commandUsage.usedAt, twoWeeks), lt(s.commandUsage.usedAt, week));
    const total = (
      table:
        | typeof s.feeds
        | typeof s.selfRoles
        | typeof s.reactionRoles
        | typeof s.tickets
        | typeof s.tempVoiceHubs,
    ) => db.select({ total: count() }).from(table).where(eq(table.guildId, guildId));

    const [
      set,
      feeds,
      counting,
      drops,
      hubs,
      [selfRoles],
      [reactionRoles],
      [tickets],
      byCommand,
      [people],
    ] = await Promise.all([
      getGuildSettings(guildId),
      db.select({ id: s.feeds.channelId }).from(s.feeds).where(eq(s.feeds.guildId, guildId)),
      db
        .select({ id: s.countingChannels.channelId })
        .from(s.countingChannels)
        .where(eq(s.countingChannels.guildId, guildId)),
      db
        .select({ id: s.dropChannels.channelId })
        .from(s.dropChannels)
        .where(eq(s.dropChannels.guildId, guildId)),
      db
        .select({ id: s.tempVoiceHubs.channelId })
        .from(s.tempVoiceHubs)
        .where(eq(s.tempVoiceHubs.guildId, guildId)),
      total(s.selfRoles),
      total(s.reactionRoles),
      total(s.tickets),
      db
        .select({
          command: s.commandUsage.command,
          week: sql`count(*) filter (where ${inWeek})`.mapWith(Number),
          previousWeek: sql`count(*) filter (where ${before})`.mapWith(Number),
        })
        .from(s.commandUsage)
        .where(and(used, gte(s.commandUsage.usedAt, twoWeeks)))
        .groupBy(s.commandUsage.command),
      db
        .select({
          week: sql`count(distinct ${s.commandUsage.userId}) filter (where ${inWeek})`.mapWith(
            Number,
          ),
          previousWeek:
            sql`count(distinct ${s.commandUsage.userId}) filter (where ${before})`.mapWith(Number),
        })
        .from(s.commandUsage)
        .where(and(used, gte(s.commandUsage.usedAt, twoWeeks))),
    ]);

    const channels = (rows: { id: string }[]) => rows.map((row) => row.id);
    const welcome = [set?.welcomeChannelId, set?.welcomeRoleId];
    const definitions: Definition[] = [
      {
        id: 'safety',
        group: 'protection',
        owner: 'SafetyModule',
        command: 'safety toggle',
        on: set?.safetyEnabled ?? false,
        needs: ['ManageMessages'],
      },
      {
        id: 'antiraid',
        group: 'protection',
        owner: 'AntiraidModule',
        command: 'antiraid config',
        on: Boolean(set?.antiraidJoins),
        needsJoins: true,
        needs: ['ManageGuild'],
      },
      {
        id: 'verification',
        group: 'protection',
        owner: 'VerificationModule',
        command: 'verification setup',
        on: Boolean(set?.verificationRoleId),
        gives: [set?.verificationRoleId],
      },
      {
        id: 'honeypot',
        group: 'protection',
        owner: 'HoneypotModule',
        command: 'honeypot set',
        on: Boolean(set?.honeypotChannelId),
        reads: [set?.honeypotChannelId],
        needs: ['BanMembers'],
      },
      {
        id: 'moderation',
        group: 'moderation',
        owner: 'ModerationModule',
        command: 'moderation log cases',
        on: true,
        always: true,
        writes: [set?.moderationLogChannelId],
      },
      {
        id: 'logs',
        group: 'moderation',
        owner: 'LogsModule',
        command: 'moderation log server',
        on: Boolean(set?.serverLogChannelId),
        writes: [set?.serverLogChannelId],
      },
      {
        id: 'reports',
        group: 'moderation',
        owner: 'ReportsModule',
        command: 'reports channel',
        on: Boolean(set?.reportsChannelId),
        writes: [set?.reportsChannelId],
      },
      {
        id: 'tickets',
        group: 'moderation',
        owner: 'TicketsModule',
        command: 'tickets panel',
        on: Boolean(set?.ticketsStaffRoleId) || (tickets?.total ?? 0) > 0,
        roles: [set?.ticketsStaffRoleId],
      },
      {
        id: 'welcome',
        group: 'members',
        owner: 'WelcomeModule',
        command: 'welcome channel',
        on: welcome.some(Boolean),
        needsJoins: true,
        writes: [set?.welcomeChannelId],
        gives: [set?.welcomeRoleId],
      },
      {
        id: 'roles',
        group: 'members',
        owner: 'RolesModule',
        command: 'roles panel',
        on: (selfRoles?.total ?? 0) + (reactionRoles?.total ?? 0) > 0,
        reads: [set?.rolePanelChannelId],
        needs: ['ManageRoles'],
      },
      {
        id: 'levels',
        group: 'members',
        owner: 'LevelsModule',
        command: 'levels announce',
        on: true,
        always: true,
      },
      {
        id: 'birthdays',
        group: 'members',
        owner: 'BirthdaysModule',
        command: 'birthday setup',
        on: Boolean(set?.birthdayChannelId),
        writes: [set?.birthdayChannelId],
        gives: [set?.birthdayRoleId],
      },
      {
        id: 'embeds',
        group: 'talk',
        owner: 'EmbedsModule',
        command: 'embeds toggle',
        on: set?.embedsEnabled ?? false,
        needs: ['ManageMessages', 'ManageWebhooks'],
      },
      {
        id: 'suggestions',
        group: 'talk',
        owner: 'SuggestionsModule',
        command: 'suggestions channel',
        on: Boolean(set?.suggestionsChannelId),
        writes: [set?.suggestionsChannelId],
      },
      {
        id: 'starboard',
        group: 'talk',
        owner: 'StarboardModule',
        command: 'starboard channel',
        on: Boolean(set?.starboardChannelId),
        writes: [set?.starboardChannelId],
      },
      {
        id: 'counting',
        group: 'talk',
        owner: 'CountingModule',
        command: 'counting channel',
        on: counting.length > 0,
        writes: channels(counting),
      },
      {
        id: 'feeds',
        group: 'talk',
        owner: 'FeedsModule',
        command: 'feeds add',
        on: feeds.length > 0,
        writes: channels(feeds),
      },
      {
        id: 'drops',
        group: 'talk',
        owner: 'DropsModule',
        command: 'drops setup',
        on: drops.length > 0,
        writes: channels(drops),
      },
      {
        id: 'tempVoice',
        group: 'talk',
        owner: 'TempVoiceModule',
        command: 'tempvoice setup',
        on: hubs.length > 0,
        reads: channels(hubs),
        needs: ['ManageChannels', 'MoveMembers'],
      },
    ];

    const uses = new Map<string, number>();
    for (const row of byCommand) {
      const owner = this.catalog.ownerOf(row.command);
      if (owner) uses.set(owner, (uses.get(owner) ?? 0) + row.week);
    }
    const guild = client.guilds.cache.get(guildId);
    const sum = (key: 'week' | 'previousWeek') =>
      byCommand.reduce((amount, row) => amount + row[key], 0);

    return {
      guild: guildId,
      editable,
      textChannels: editable ? textChannels(guild) : [],
      modules: definitions.map((module) => ({
        id: module.id,
        group: module.group,
        on: module.on,
        always: module.always ?? false,
        problem: guild ? problemOf(guild, module) : null,
        channels: [...new Set([...ids(module.writes), ...ids(module.reads)])]
          .map((id) => guild?.channels.cache.get(id)?.name)
          .filter((name) => name !== undefined),
        control: isSwitch(module.id)
          ? { kind: 'switch' as const }
          : isChannelChoice(module.id)
            ? { kind: 'channel' as const, channel: set?.[channelChoices[module.id]] ?? null }
            : null,
        command: this.localized(module.command, locale),
        uses: uses.get(module.owner) ?? 0,
      })),
      commands: { week: sum('week'), previousWeek: sum('previousWeek') },
      people: people ?? { week: 0, previousWeek: 0 },
    };
  }

  /** `safety toggle` as the reader sees it in Discord, in their language. */
  private localized(path: string, locale: string): string {
    type Node = { name: string; name_localizations?: unknown; options?: unknown };
    let nodes = this.catalog.commands() as unknown as Node[];
    const names = path.split(' ').map((name) => {
      const node = nodes.find((n) => n.name === name);
      nodes = (node?.options as Node[] | undefined) ?? [];
      const names = node?.name_localizations as Record<string, string> | undefined;
      return names?.[locale] ?? name;
    });
    return `/${names.join(' ')}`;
  }
}
