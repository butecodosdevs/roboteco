import { MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';
import { type GuildInteraction, inject, Subcommand } from '@/core';
import { localize, type MessageKey, translator } from '@/i18n';
import { cardMessage } from '@/lib/card';
import { reportError } from '@/logger';
import { type PlayOutcome, VoicePlayerService } from '../../voice-player.service';
import { formatAudioName, VoiceScheduleService } from '../../voice-schedule.service';

function outcomeKey(outcome: PlayOutcome): MessageKey {
  switch (outcome) {
    case 'started':
      return 'voiceSchedule.replies.played';
    case 'empty':
      return 'voiceSchedule.replies.empty';
    case 'busy':
      return 'voiceSchedule.replies.busy';
    case 'no-channel':
      return 'voiceSchedule.replies.noChannel';
    case 'no-permission':
      return 'voiceSchedule.replies.noPermission';
    case 'no-audio':
      return 'voiceSchedule.replies.noAudio';
    default:
      return 'voiceSchedule.replies.playFailed';
  }
}

@Subcommand(
  localize(new SlashCommandSubcommandBuilder(), 'voiceSchedule.play').addIntegerOption((opt) =>
    localize(opt, 'voiceSchedule.options.id').setRequired(true).setMinValue(1),
  ),
)
export class PlaySubcommand {
  private readonly schedules = inject(VoiceScheduleService);
  private readonly player = inject(VoicePlayerService);

  async execute(interaction: GuildInteraction) {
    const tr = translator(interaction.locale);
    const id = interaction.options.getInteger('id', true);
    const schedule = await this.schedules.get(interaction.guildId, id);
    if (!schedule) {
      return interaction.reply({
        ...cardMessage(
          { description: tr('voiceSchedule.replies.notFound', { id }) },
          { ephemeral: true },
        ),
        allowedMentions: { parse: [] },
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let outcome: PlayOutcome;
    let selectedChannelId: string | undefined;
    try {
      ({ outcome, channelId: selectedChannelId } = await this.player.play(
        interaction.client,
        schedule,
      ));
    } catch (error) {
      reportError(error, { scheduleId: id }, 'Voice schedule test failed');
      return interaction.editReply({
        ...cardMessage({ description: tr('voiceSchedule.replies.playFailed') }),
        allowedMentions: { parse: [] },
      });
    }

    const channel = selectedChannelId
      ? `<#${selectedChannelId}>`
      : tr('voiceSchedule.replies.automaticChannel');
    return interaction.editReply({
      ...cardMessage({
        description: tr(outcomeKey(outcome), {
          channel,
          file: formatAudioName(schedule.originalName),
          id,
        }),
      }),
      allowedMentions: { parse: [] },
    });
  }
}
