import { type Client, DiscordAPIError, PermissionFlagsBits, RESTJSONErrorCodes } from 'discord.js';
import { and, eq } from 'drizzle-orm';
import { cache } from '@/cache';
import { Injectable } from '@/core';
import { authSchema, db } from '@/db';

/** Administrators pass every check, and so does the server owner. */
const staffPermissions = [
  PermissionFlagsBits.ManageGuild,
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

export type StaffAnswer = 'staff' | 'not_staff' | 'starting';

/** Whether a signed-in account is an administrator or moderator of a server the bot is in. */
@Injectable()
export class PanelStaffService {
  private client: Client | undefined;

  attach(client: Client): void {
    this.client = client;
  }

  async check(userId: string): Promise<StaffAnswer> {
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

    const key = `panel:staff:${account.discordId}`;
    const known = await cache.get(key).catch(() => null);
    if (known !== null) return known === '1' ? 'staff' : 'not_staff';

    const staff = await this.ask(this.client, account.discordId);
    await cache
      .set(key, staff ? '1' : '0', 'EX', staff ? staffTtlSeconds : refusedTtlSeconds)
      .catch(() => undefined);
    return staff ? 'staff' : 'not_staff';
  }

  private async ask(client: Client, discordId: string): Promise<boolean> {
    for (const guild of client.guilds.cache.values()) {
      if (guild.ownerId === discordId) return true;
      // Asked fresh: without the members intent, a cached member keeps the roles it lost.
      const member = await guild.members
        .fetch({ user: discordId, force: true })
        .catch((error: unknown) => {
          if (error instanceof DiscordAPIError && unknown.has(error.code)) return null;
          throw error;
        });
      if (member && staffPermissions.some((flag) => member.permissions.has(flag))) return true;
    }
    return false;
  }
}
