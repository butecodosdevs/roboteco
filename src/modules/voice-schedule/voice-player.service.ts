import { Readable } from 'node:stream';
import {
  AudioPlayerStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  generateDependencyReport,
  getVoiceConnection,
  joinVoiceChannel,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
} from '@discordjs/voice';
import {
  ChannelType,
  type Client,
  type GuildMember,
  PermissionFlagsBits,
  type VoiceChannel,
} from 'discord.js';
import { Injectable } from '@/core';
import { logger, reportError } from '@/logger';
import { getObject } from '@/storage';
import { maxAudioSeconds, pickBusiestChannel, type VoiceSchedule } from './voice-schedule.service';

const readyTimeoutMs = 20_000;
const playbackGraceSeconds = 10;
const playbackWatchdogMs = (maxAudioSeconds + playbackGraceSeconds) * 1_000;

export const voiceApi = {
  createAudioPlayer,
  createAudioResource,
  joinVoiceChannel,
};

export type PlayOutcome =
  | 'started'
  | 'no-guild'
  | 'no-channel'
  | 'no-permission'
  | 'empty'
  | 'busy'
  | 'no-audio';

export interface PlayResult {
  outcome: PlayOutcome;
  channelId?: string;
}

export function canSpeak(channel: VoiceChannel, me: GuildMember): boolean {
  return !!channel
    .permissionsFor(me)
    ?.has([PermissionFlagsBits.Connect, PermissionFlagsBits.Speak]);
}

@Injectable()
export class VoicePlayerService {
  private dependencyReportLogged = false;
  private readonly activeGuilds = new Set<string>();

  async play(client: Client<true>, schedule: VoiceSchedule): Promise<PlayResult> {
    const guild = client.guilds.cache.get(schedule.guildId);
    if (!guild) return { outcome: 'no-guild' };

    const fixed = schedule.channelId ? guild.channels.cache.get(schedule.channelId) : undefined;
    const fixedVoice = fixed?.type === ChannelType.GuildVoice ? fixed : undefined;
    if (schedule.channelId && !fixedVoice) {
      return { outcome: 'no-channel' };
    }

    const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (!me) return { outcome: 'no-permission' };

    const channel = fixedVoice ?? pickBusiestChannel(guild);
    if (!channel) return { outcome: 'empty' };

    if (schedule.channelId) {
      if (
        !channel
          .permissionsFor(me)
          ?.has([
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.Connect,
            PermissionFlagsBits.Speak,
          ])
      ) {
        return { outcome: 'no-permission', channelId: channel.id };
      }
    }

    if (!channel.members.some((member) => !member.user.bot))
      return { outcome: 'empty', channelId: channel.id };

    const existing = getVoiceConnection(schedule.guildId);
    if (
      this.activeGuilds.has(schedule.guildId) ||
      (existing && existing.state.status !== VoiceConnectionStatus.Destroyed)
    ) {
      return { outcome: 'busy', channelId: channel.id };
    }
    this.activeGuilds.add(schedule.guildId);

    let body: Uint8Array;
    try {
      ({ body } = await getObject(schedule.storageKey));
    } catch (error) {
      logger.warn({ err: error, schedule: schedule.id }, 'Voice schedule audio is unavailable');
      this.activeGuilds.delete(schedule.guildId);
      return { outcome: 'no-audio', channelId: channel.id };
    }

    if (!this.dependencyReportLogged) {
      this.dependencyReportLogged = true;
      logger.debug({ report: generateDependencyReport() }, 'Voice playback dependencies');
    }

    const connection = voiceApi.joinVoiceChannel({
      channelId: channel.id,
      guildId: schedule.guildId,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false,
    });
    const player = voiceApi.createAudioPlayer({
      behaviors: { noSubscriber: NoSubscriberBehavior.Stop },
    });
    const resource = voiceApi.createAudioResource(
      Readable.from([Buffer.from(body)], { objectMode: false }),
      { inputType: StreamType.Arbitrary },
    );

    let finished = false;
    let hasPlayed = false;
    let watchdog: AbortSignal | undefined;
    let cutoffTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: unknown, stopPlayer = false) => {
      if (finished) return;
      finished = true;
      watchdog?.removeEventListener('abort', onWatchdog);
      clearTimeout(cutoffTimer);
      if (error) {
        reportError(
          error,
          { schedule: schedule.id, guildId: schedule.guildId },
          'Voice schedule playback failed',
        );
      }
      if (stopPlayer && hasPlayed) player.stop(true);
      connection.destroy();
      this.activeGuilds.delete(schedule.guildId);
    };
    const onWatchdog = () => finish(undefined, true);

    connection.on('stateChange', (previous, next) => {
      logger.debug(
        { scheduleId: schedule.id, previous: previous.status, next: next.status },
        'Voice connection state changed',
      );
      if (next.status === VoiceConnectionStatus.Disconnected) finish(undefined, true);
    });
    player.on('stateChange', (previous, next) => {
      logger.debug(
        { scheduleId: schedule.id, previous: previous.status, next: next.status },
        'Voice player state changed',
      );
      if (next.status === AudioPlayerStatus.Playing && !hasPlayed) {
        hasPlayed = true;
        cutoffTimer = setTimeout(() => player.stop(true), maxAudioSeconds * 1_000);
      }
      if (next.status === AudioPlayerStatus.Idle && hasPlayed) finish();
    });
    player.on('error', (error) => finish(error, true));
    resource.playStream.on('error', (error) => finish(error, true));

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, readyTimeoutMs);
      watchdog = AbortSignal.timeout(playbackWatchdogMs);
      watchdog.addEventListener('abort', onWatchdog, { once: true });
      connection.subscribe(player);
      player.play(resource);
    } catch (error) {
      finish(error, true);
      throw error;
    }
    return { outcome: 'started', channelId: channel.id };
  }
}
