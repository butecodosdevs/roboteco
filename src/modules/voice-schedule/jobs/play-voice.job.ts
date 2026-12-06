import type { Client } from 'discord.js';
import { cancelJob, inject, Job, schedule } from '@/core';
import { logger, reportError } from '@/logger';
import { VoicePlayerService } from '../voice-player.service';
import { nextRunAt, VoiceScheduleService } from '../voice-schedule.service';

export interface PlayVoicePayload {
  scheduleId: number;
}

@Job('voice-schedule.play')
export class PlayVoiceJob {
  async execute({ scheduleId }: PlayVoicePayload, client: Client<true>) {
    const schedules = inject(VoiceScheduleService);
    const player = inject(VoicePlayerService);
    const scheduleRow = await schedules.getById(scheduleId);
    if (!scheduleRow) return;
    if (scheduleRow.nextRunAt.getTime() > Date.now() + 60_000) return;

    const next = nextRunAt(
      scheduleRow,
      new Date(Math.max(Date.now(), scheduleRow.nextRunAt.getTime())),
    );
    const jobId = await schedule(PlayVoiceJob, next, { scheduleId });
    try {
      if (!(await schedules.update(scheduleId, { nextRunAt: next, jobId }))) {
        await cancelJob(jobId);
        return;
      }
    } catch (error) {
      await cancelJob(jobId).catch(() => undefined);
      throw error;
    }

    try {
      const { outcome } = await player.play(client, scheduleRow);
      if (
        outcome === 'empty' ||
        outcome === 'busy' ||
        outcome === 'no-channel' ||
        outcome === 'no-permission'
      ) {
        logger.info({ scheduleId, outcome }, 'Voice schedule skipped');
      } else if (outcome === 'no-audio' || outcome === 'no-guild') {
        logger.warn({ scheduleId, outcome }, 'Voice schedule could not play');
      }
    } catch (error) {
      reportError(error, { scheduleId }, 'Voice schedule playback failed');
    }
  }
}
