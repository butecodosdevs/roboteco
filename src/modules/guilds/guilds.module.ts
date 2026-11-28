import type { Client } from 'discord.js';
import { inject, Module } from '@/core';
import { logger } from '@/logger';
import { GuildCreateEvent } from './events/guild-create.event';
import { GuildDeleteEvent } from './events/guild-delete.event';
import { GuildsService } from './guilds.service';
import { GuildPurgeJob } from './jobs/guild-purge.job';

@Module({ events: [GuildCreateEvent, GuildDeleteEvent], jobs: [GuildPurgeJob] })
export class GuildsModule {
  // Modules are built with `new target()`, so dependencies come from `inject()` and
  // not from constructor arguments. `GuildsService` is resolved from the same
  // container the event handlers use, which is what keeps `GuildCreate` and this
  // reconciliation writing through one instance.
  private readonly guilds = inject(GuildsService);

  /**
   * Reconcile the `guilds` table with the servers the bot is actually in.
   *
   * `GuildCreate` only fires when the bot is added while it is connected. A bot
   * invited during a deploy, a restart, or an outage is in the guild but the
   * event never arrives again — Discord does not replay it — so the row is
   * missing forever and every feature that reads guild settings sees nothing.
   *
   * `ClientReady` carries the full guild list, which makes boot the right moment
   * to close that gap. `joined` is `onConflictDoNothing`, so this is a no-op for
   * the guilds that already have a row and must stay cheap enough to run on every
   * start.
   */
  async onReady(client: Client<true>): Promise<void> {
    let reconciled = 0;
    let failed = 0;
    for (const guild of client.guilds.cache.values()) {
      try {
        await this.guilds.joined(guild);
        reconciled += 1;
      } catch (error) {
        // One guild that cannot be written must not stop the rest from being
        // reconciled; the boot continues and the error is reported per guild.
        failed += 1;
        logger.error({ err: error, guild: guild.id }, 'Could not reconcile guild on ready');
      }
    }
    if (failed > 0 || reconciled > 0) {
      logger.info({ guilds: reconciled, failed }, 'Reconciled guilds with the database');
    }
  }
}
