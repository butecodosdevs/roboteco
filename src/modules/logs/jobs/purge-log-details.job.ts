import { inject, Job, schedule } from '@/core';
import { reportError } from '@/logger';
import { LogDetailsService } from '../log-details.service';

export const purgeIntervalMs = 24 * 60 * 60 * 1000;

@Job('logs.purgeDetails')
export class PurgeLogDetailsJob {
  async execute(_payload: Record<string, never>) {
    await schedule(PurgeLogDetailsJob, new Date(Date.now() + purgeIntervalMs), {});
    try {
      await inject(LogDetailsService).purgeExpired();
    } catch (error) {
      reportError(error, {}, 'Purging old log details failed');
    }
  }
}
