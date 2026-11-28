import type { Client } from 'discord.js';
import { inject, Module } from '@/core';
import { logger, reportError } from '@/logger';
import { GuildCreateEvent } from './events/guild-create.event';
import { GuildDeleteEvent } from './events/guild-delete.event';
import { GuildsService } from './guilds.service';
import { GuildPurgeJob } from './jobs/guild-purge.job';

@Module({ events: [GuildCreateEvent, GuildDeleteEvent], jobs: [GuildPurgeJob] })
export class GuildsModule {
  private readonly guilds = inject(GuildsService);

  /**
   * Discord.js doesn't emit `GuildCreate` for servers that arrive with the initial ready, so a bot
   * added (or re-added) while offline would never get its row, or keep a pending purge.
   */
  async onReady(client: Client<true>): Promise<void> {
    let reconciled = 0;
    let failed = 0;
    for (const guild of client.guilds.cache.values()) {
      try {
        await this.guilds.joined(guild);
        reconciled += 1;
      } catch (error) {
        failed += 1;
        reportError(error, { guild: guild.id }, 'Could not reconcile guild on ready');
      }
    }
    if (failed > 0 || reconciled > 0) {
      logger.info({ guilds: reconciled, failed }, 'Reconciled guilds with the database');
    }
  }
}
