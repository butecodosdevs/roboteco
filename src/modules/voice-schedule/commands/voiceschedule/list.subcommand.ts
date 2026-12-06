import { SlashCommandSubcommandBuilder } from 'discord.js';
import { type GuildInteraction, inject, Subcommand } from '@/core';
import { localize, translator } from '@/i18n';
import { type Card, cardMessage } from '@/lib/card';
import {
  formatAudioName,
  formatTimes,
  formatWeekdays,
  VoiceScheduleService,
} from '../../voice-schedule.service';

@Subcommand(localize(new SlashCommandSubcommandBuilder(), 'voiceSchedule.list'))
export class ListSubcommand {
  private readonly schedules = inject(VoiceScheduleService);

  async execute(interaction: GuildInteraction) {
    const tr = translator(interaction.locale);
    const schedules = await this.schedules.list(interaction.guildId);
    if (schedules.length === 0) {
      return interaction.reply({
        ...cardMessage({ description: tr('voiceSchedule.replies.none') }, { ephemeral: true }),
        allowedMentions: { parse: [] },
      });
    }
    const lines = schedules.map((schedule) =>
      tr('voiceSchedule.replies.line', {
        id: schedule.id,
        channel: schedule.channelId
          ? `<#${schedule.channelId}>`
          : tr('voiceSchedule.replies.automaticChannel'),
        times: formatTimes(schedule.times),
        timezone: schedule.timezone,
        days:
          schedule.daysOfWeek.length === 7
            ? tr('voiceSchedule.replies.everyDay')
            : formatWeekdays(schedule.daysOfWeek, interaction.locale),
        file: formatAudioName(schedule.originalName),
      }),
    );
    const card: Card = {
      title: tr('voiceSchedule.replies.listTitle'),
      description: lines.join('\n'),
    };
    return interaction.reply({
      ...cardMessage(card, { ephemeral: true }),
      allowedMentions: { parse: [] },
    });
  }
}
