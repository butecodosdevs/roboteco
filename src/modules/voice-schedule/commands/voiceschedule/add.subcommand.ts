import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandSubcommandBuilder,
} from 'discord.js';
import { cancelJob, type GuildInteraction, inject, Subcommand, schedule } from '@/core';
import { localize, translator } from '@/i18n';
import { cardMessage } from '@/lib/card';
import { reportError } from '@/logger';
import { PlayVoiceJob } from '../../jobs/play-voice.job';
import { canSpeak } from '../../voice-player.service';
import {
  audioExtension,
  defaultTimezone,
  formatAudioDuration,
  formatAudioName,
  formatTimes,
  isValidTimezone,
  maxAudioBytes,
  maxAudioSeconds,
  maxVoiceSchedules,
  nextRunAt,
  parseDays,
  parseTimes,
  type StoredAudio,
  type VoiceSchedule,
  VoiceScheduleService,
} from '../../voice-schedule.service';

@Subcommand(
  localize(new SlashCommandSubcommandBuilder(), 'voiceSchedule.add')
    .addStringOption((opt) =>
      localize(opt, 'voiceSchedule.options.time').setRequired(true).setMaxLength(119),
    )
    .addAttachmentOption((opt) =>
      localize(opt, 'voiceSchedule.options.audio', { maxAudioSeconds }).setRequired(true),
    )
    .addChannelOption((opt) =>
      localize(opt, 'voiceSchedule.options.channel')
        .addChannelTypes(ChannelType.GuildVoice)
        .setRequired(false),
    )
    .addStringOption((opt) => localize(opt, 'voiceSchedule.options.days').setMaxLength(20))
    .addStringOption((opt) => localize(opt, 'voiceSchedule.options.timezone').setMaxLength(64)),
)
export class AddSubcommand {
  private readonly schedules = inject(VoiceScheduleService);

  async execute(interaction: GuildInteraction) {
    const tr = translator(interaction.locale);
    const card = (description: string) => ({
      ...cardMessage({ description }, { ephemeral: true }),
      allowedMentions: { parse: [] as never[] },
    });
    const reply = (description: string) => interaction.reply(card(description));

    const times = parseTimes(interaction.options.getString('time', true));
    if (!times) return reply(tr('voiceSchedule.replies.invalidTime'));
    const days = parseDays(interaction.options.getString('days'));
    if (!days) return reply(tr('voiceSchedule.replies.invalidDays'));
    const timezone = interaction.options.getString('timezone') ?? defaultTimezone;
    if (!isValidTimezone(timezone)) return reply(tr('voiceSchedule.replies.invalidTimezone'));

    const channel = interaction.options.getChannel('channel', false, [ChannelType.GuildVoice]);
    const audio = interaction.options.getAttachment('audio', true);
    if (!audioExtension(audio.contentType, audio.name))
      return reply(tr('voiceSchedule.replies.invalidAudio'));
    if (audio.size > maxAudioBytes) {
      return reply(
        tr('voiceSchedule.replies.audioTooLarge', { max: maxAudioBytes, size: audio.size }),
      );
    }

    if (channel) {
      const me = interaction.guild.members.me;
      if (
        !me ||
        !channel.permissionsFor(me)?.has(PermissionFlagsBits.ViewChannel) ||
        !canSpeak(channel, me)
      ) {
        return reply(tr('voiceSchedule.replies.noPermission', { channel: channel.toString() }));
      }
    }
    if ((await this.schedules.count(interaction.guildId)) >= maxVoiceSchedules) {
      return reply(tr('voiceSchedule.replies.tooMany', { max: maxVoiceSchedules }));
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    let stored: StoredAudio | undefined;
    let created: VoiceSchedule | undefined;
    let jobId: number | undefined;
    try {
      const result = await this.schedules.storeAudio(interaction.guildId, audio);
      if (result.kind === 'too-long') {
        return interaction.editReply(
          card(
            tr('voiceSchedule.replies.audioTooLong', {
              duration: formatAudioDuration(result.durationSeconds, interaction.locale),
              max: maxAudioSeconds,
            }),
          ),
        );
      }
      if (result.kind === 'unknown-duration') {
        return interaction.editReply(card(tr('voiceSchedule.replies.audioDurationUnknown')));
      }
      if (result.kind !== 'stored') {
        return interaction.editReply(card(tr('voiceSchedule.replies.invalidAudio')));
      }
      stored = result.audio;

      const next = nextRunAt({ times, daysOfWeek: days, timezone }, new Date());
      created = await this.schedules.create({
        guildId: interaction.guildId,
        channelId: channel?.id ?? null,
        times,
        daysOfWeek: days,
        timezone,
        nextRunAt: next,
        createdBy: interaction.user.id,
        ...stored,
      });
      jobId = await schedule(PlayVoiceJob, next, { scheduleId: created.id });
      await this.schedules.update(created.id, { jobId });
    } catch (error) {
      if (jobId) await cancelJob(jobId).catch(() => undefined);
      if (created) {
        await this.schedules.remove(interaction.guildId, created.id).catch(() => undefined);
      } else if (stored) {
        await this.schedules.deleteAudio(stored.storageKey);
      }
      reportError(error, { guildId: interaction.guildId }, 'Could not schedule voice audio');
      return interaction.editReply(card(tr('voiceSchedule.replies.failed')));
    }

    if (!created) return interaction.editReply(card(tr('voiceSchedule.replies.failed')));
    return interaction.editReply(
      card(
        tr('voiceSchedule.replies.scheduled', {
          id: created.id,
          channel: channel?.toString() ?? tr('voiceSchedule.replies.automaticChannel'),
          times: formatTimes(times),
          timezone,
          file: formatAudioName(created.originalName),
        }),
      ),
    );
  }
}
