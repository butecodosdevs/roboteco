import { type Client, DiscordAPIError, PermissionFlagsBits, RESTJSONErrorCodes } from 'discord.js';
import { and, eq } from 'drizzle-orm';
import { cache } from '@/cache';
import { Injectable } from '@/core';
import { authSchema, db } from '@/db';

/** Administrators pass every check, and the server owner is one. */
const moderatorPermissions = [
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
];

/** Someone demoted keeps the panel for at most this long. */
const staffTtlSeconds = 60;
/** Shorter, so someone just promoted does not wait. */
const refusedTtlSeconds = 10;

const unknown = new Set<number | string>([
  RESTJSONErrorCodes.UnknownMember,
  RESTJSONErrorCodes.UnknownUser,
]);

/** Moderators read; administrators also change what the panel controls. */
export type PanelLevel = 'admin' | 'moderator';
export type StaffAnswer = PanelLevel | 'not_staff' | 'starting';

const isAnswer = (value: string | null): value is PanelLevel | 'not_staff' =>
  value === 'admin' || value === 'moderator' || value === 'not_staff';

/** Whether a signed-in account is an administrator or moderator of a server the bot is in. */
@Injectable()
export class PanelStaffService {
  private client: Client | undefined;

  attach(client: Client): void {
    this.client = client;
  }

  /** In one server, or the highest level across all of them. */
  async check(userId: string, guildId?: string): Promise<StaffAnswer> {
    const [account] = await db
      .select({ discordId: authSchema.authAccounts.accountId })
      .from(authSchema.authAccounts)
      .where(
        and(
          eq(authSchema.authAccounts.userId, userId),
          eq(authSchema.authAccounts.providerId, 'discord'),
        ),
      )
      .limit(1);
    if (!account) return 'not_staff';
    if (!this.client) return 'starting';

    const key = `panel:staff:${account.discordId}${guildId ? `:${guildId}` : ''}`;
    const known = await cache.get(key).catch(() => null);
    if (isAnswer(known)) return known;

    const answer = await this.ask(this.client, account.discordId, guildId);
    await cache
      .set(key, answer, 'EX', answer === 'not_staff' ? refusedTtlSeconds : staffTtlSeconds)
      .catch(() => undefined);
    return answer;
  }

  private async ask(
    client: Client,
    discordId: string,
    guildId?: string,
  ): Promise<PanelLevel | 'not_staff'> {
    let moderates = false;
    for (const guild of client.guilds.cache.values()) {
      if (guildId && guild.id !== guildId) continue;
      if (guild.ownerId === discordId) return 'admin';
      // Asked fresh: without the members intent, a cached member keeps the roles it lost.
      const member = await guild.members
        .fetch({ user: discordId, force: true })
        .catch((error: unknown) => {
          if (error instanceof DiscordAPIError && unknown.has(error.code)) return null;
          throw error;
        });
      if (!member) continue;
      if (member.permissions.has(PermissionFlagsBits.ManageGuild)) return 'admin';
      moderates ||= moderatorPermissions.some((flag) => member.permissions.has(flag));
    }
    return moderates ? 'moderator' : 'not_staff';
  }
}
