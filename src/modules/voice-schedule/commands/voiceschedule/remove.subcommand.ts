import { SlashCommandSubcommandBuilder } from 'discord.js';
import { type GuildInteraction, inject, Subcommand } from '@/core';
import { localize, translator } from '@/i18n';
import { cardMessage } from '@/lib/card';
import { formatAudioName, VoiceScheduleService } from '../../voice-schedule.service';

@Subcommand(
  localize(new SlashCommandSubcommandBuilder(), 'voiceSchedule.remove').addIntegerOption((opt) =>
    localize(opt, 'voiceSchedule.options.id').setRequired(true).setMinValue(1),
  ),
)
export class RemoveSubcommand {
  private readonly schedules = inject(VoiceScheduleService);

  async execute(interaction: GuildInteraction) {
    const tr = translator(interaction.locale);
    const id = interaction.options.getInteger('id', true);
    const schedule = await this.schedules.get(interaction.guildId, id);
    const removed = await this.schedules.remove(interaction.guildId, id);
    const content = tr(
      removed ? 'voiceSchedule.replies.removed' : 'voiceSchedule.replies.notFound',
      {
        id,
        file: removed
          ? formatAudioName(removed.originalName)
          : schedule
            ? formatAudioName(schedule.originalName)
            : '',
      },
    );
    return interaction.reply({
      ...cardMessage({ description: content }, { ephemeral: true }),
      allowedMentions: { parse: [] },
    });
  }
}
