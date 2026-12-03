import type { Guild, SendableChannels } from 'discord.js';
import { Injectable, inject } from '@/core';
import { translator } from '@/i18n';
import { type Card, cardEdit, cardMessage } from '@/lib/card';
import {
  type CaseAction,
  CasesService,
  formatDuration,
  type ModerationCase,
} from './cases.service';
import { ModerationSettingsService } from './moderation-settings.service';

// Embeds carry no color, so the case type is told apart at a glance here, next to its name.
// Ban, unban and kick match the server log's emojis.
const caseEmojis: Record<CaseAction, string> = {
  warn: '⚠️',
  timeout: '🔇',
  untimeout: '🔊',
  kick: '👢',
  ban: '🔨',
  unban: '🕊️',
};

export interface PurgeEntry {
  moderatorId: string;
  channelId: string;
  count: number;
  userId?: string;
}

@Injectable()
export class ModLogService {
  private readonly settings = inject(ModerationSettingsService);
  private readonly cases = inject(CasesService);

  caseCard(locale: string, entry: ModerationCase): Card {
    const tr = translator(locale);
    return {
      title: `${caseEmojis[entry.action]} ${tr('moderation.log.caseTitle', {
        case: entry.number,
        action: tr(`moderation.actions.${entry.action}`),
      })}`,
      fields: [
        { name: tr('moderation.log.user'), value: `<@${entry.targetId}> (${entry.targetId})` },
        { name: tr('moderation.log.moderator'), value: `<@${entry.moderatorId}>` },
        ...(entry.durationSeconds
          ? [
              {
                name: tr('moderation.log.duration'),
                value: formatDuration(locale, entry.durationSeconds),
              },
            ]
          : []),
        { name: tr('moderation.log.reason'), value: entry.reason ?? tr('moderation.log.noReason') },
      ],
      timestamp: entry.createdAt,
    };
  }

  async postCase(guild: Guild, entry: ModerationCase): Promise<void> {
    const channel = await this.channel(guild);
    if (!channel) return;
    const message = await channel
      .send({
        ...cardMessage(this.caseCard(guild.preferredLocale, entry)),
        allowedMentions: { parse: [] },
      })
      .catch(() => null);
    if (message) await this.cases.setLogMessage(entry.id, channel.id, message.id);
  }

  async updateCase(guild: Guild, entry: ModerationCase): Promise<void> {
    if (!entry.logChannelId || !entry.logMessageId) return;
    const channel = await guild.channels.fetch(entry.logChannelId).catch(() => null);
    if (!channel?.isTextBased()) return;
    const message = await channel.messages.fetch(entry.logMessageId).catch(() => null);
    await message
      ?.edit({
        ...cardEdit(this.caseCard(guild.preferredLocale, entry)),
        allowedMentions: { parse: [] },
      })
      .catch(() => undefined);
  }

  async postPurge(guild: Guild, entry: PurgeEntry): Promise<void> {
    const channel = await this.channel(guild);
    if (!channel) return;
    const tr = translator(guild.preferredLocale);
    const card: Card = {
      title: tr('moderation.log.purgeTitle'),
      fields: [
        { name: tr('moderation.log.channel'), value: `<#${entry.channelId}>` },
        { name: tr('moderation.log.count'), value: String(entry.count) },
        { name: tr('moderation.log.moderator'), value: `<@${entry.moderatorId}>` },
      ],
      timestamp: new Date(),
    };
    if (entry.userId) {
      card.fields?.push({
        name: tr('moderation.log.user'),
        value: `<@${entry.userId}> (${entry.userId})`,
      });
    }
    await channel
      .send({ ...cardMessage(card), allowedMentions: { parse: [] } })
      .catch(() => undefined);
  }

  async postAlert(guild: Guild, title: string, description: string): Promise<void> {
    const channel = await this.channel(guild);
    if (!channel) return;
    await channel
      .send({
        ...cardMessage({ title, description, timestamp: new Date() }),
        allowedMentions: { parse: [] },
      })
      .catch(() => undefined);
  }

  private async channel(guild: Guild): Promise<SendableChannels | null> {
    const { logChannelId } = await this.settings.get(guild.id);
    if (!logChannelId) return null;
    const channel = await guild.channels.fetch(logChannelId).catch(() => null);
    return channel?.isSendable() ? channel : null;
  }
}
