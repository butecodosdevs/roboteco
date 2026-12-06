import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { count, eq, inArray } from 'drizzle-orm';
import '@/app.module';
import { closeCache } from '@/cache';
import { cancelJob, schedule } from '@/core';
import { closeDb, db, schema } from '@/db';
import { PlayVoiceJob } from '@/modules/voice-schedule/jobs/play-voice.job';
import { VoicePlayerService } from '@/modules/voice-schedule/voice-player.service';
import { VoiceScheduleService } from '@/modules/voice-schedule/voice-schedule.service';
import { uniqueGuildId } from '../plugins/fakes';

const schedules = new VoiceScheduleService();
const created: string[] = [];
const extraJobs: number[] = [];
const client = { guilds: { cache: new Map() } } as never;
const jobs = schema.scheduledJobs;
const jobName = 'voice-schedule.play';

after(async () => {
  for (const guildId of created) {
    const rows = await db
      .delete(schema.voiceSchedules)
      .where(eq(schema.voiceSchedules.guildId, guildId))
      .returning();
    for (const row of rows) if (row.jobId) await cancelJob(row.jobId).catch(() => undefined);
  }
  for (const id of extraJobs) await cancelJob(id).catch(() => undefined);
  await closeDb();
  await closeCache();
});

async function createSchedule(guildId: string, overrides: Partial<{ nextRunAt: Date }> = {}) {
  return schedules.create({
    guildId,
    channelId: '400000000000000500',
    times: [4 * 60 + 5],
    daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
    timezone: 'UTC',
    storageKey: `voice-schedule/${guildId}/missing.mp3`,
    originalName: 'missing.mp3',
    sizeBytes: 1024,
    nextRunAt: overrides.nextRunAt ?? new Date(Date.now() + 3_600_000),
    createdBy: '200000000000000500',
  });
}

test('remove deletes the row and cancels its job, leaving other schedules alone', async () => {
  const guildId = uniqueGuildId();
  created.push(guildId);
  const removed = await createSchedule(guildId);
  const removedJob = await schedule(PlayVoiceJob, new Date(Date.now() + 3_600_000), {
    scheduleId: removed.id,
  });
  await schedules.update(removed.id, { jobId: removedJob });
  const kept = await createSchedule(guildId);
  const keptJob = await schedule(PlayVoiceJob, new Date(Date.now() + 3_600_000), {
    scheduleId: kept.id,
  });
  await schedules.update(kept.id, { jobId: keptJob });

  await schedules.remove(guildId, removed.id);

  assert.equal(await schedules.get(guildId, removed.id), undefined);
  const remaining = await db
    .select()
    .from(jobs)
    .where(inArray(jobs.id, [removedJob, keptJob]));
  assert.deepEqual(
    remaining.map((job) => job.id),
    [keptJob],
  );
  assert.notEqual(await schedules.get(guildId, kept.id), undefined);
});

test('remove cannot reach a schedule that belongs to another guild', async () => {
  const owner = uniqueGuildId();
  const other = uniqueGuildId();
  created.push(owner, other);
  const row = await createSchedule(owner);

  assert.equal(await schedules.remove(other, row.id), undefined);
  assert.notEqual(await schedules.getById(row.id), undefined);
});

test('a job whose schedule was deleted does not schedule anything', async () => {
  const scheduleId = 2_000_000_001;
  const jobId = await schedule(PlayVoiceJob, new Date(), { scheduleId });
  extraJobs.push(jobId);
  const [before] = await db.select({ total: count() }).from(jobs).where(eq(jobs.name, jobName));

  await new PlayVoiceJob().execute({ scheduleId }, client);

  const [after] = await db.select({ total: count() }).from(jobs).where(eq(jobs.name, jobName));
  assert.equal(await schedules.getById(scheduleId), undefined);
  assert.equal(after?.total, before?.total);
});

test('a due job brings the row forward and schedules exactly the next run', async () => {
  const guildId = uniqueGuildId();
  created.push(guildId);
  const row = await createSchedule(guildId, { nextRunAt: new Date(Date.now() - 60_000) });

  await new PlayVoiceJob().execute({ scheduleId: row.id }, client);

  const updated = await schedules.getById(row.id);
  assert.ok(updated?.jobId);
  assert.ok(updated.nextRunAt.getTime() > Date.now());
  const [job] = await db.select().from(jobs).where(eq(jobs.id, updated.jobId));
  assert.ok(job);
  assert.equal(job.runAt.getTime(), updated.nextRunAt.getTime());
  assert.deepEqual(job.payload, { scheduleId: row.id });
});

test('a job that runs early leaves the existing schedule untouched', async () => {
  const guildId = uniqueGuildId();
  created.push(guildId);
  const nextRunAt = new Date(Date.now() + 10 * 60_000);
  const row = await createSchedule(guildId, { nextRunAt });

  await new PlayVoiceJob().execute({ scheduleId: row.id }, client);

  const unchanged = await schedules.getById(row.id);
  assert.equal(unchanged?.jobId, null);
  assert.equal(unchanged?.nextRunAt.getTime(), nextRunAt.getTime());
});

test('a deleted fixed channel still advances the next scheduled run', async () => {
  const guildId = uniqueGuildId();
  created.push(guildId);
  const row = await createSchedule(guildId, { nextRunAt: new Date(Date.now() - 60_000) });

  const client = {
    guilds: {
      cache: new Map([[guildId, { channels: { cache: new Map() } }]]),
    },
  } as never;
  const result = await new VoicePlayerService().play(client, row);
  assert.equal(result.outcome, 'no-channel');

  await new PlayVoiceJob().execute({ scheduleId: row.id }, {
    guilds: {
      cache: new Map([[guildId, { channels: { cache: new Map() } }]]),
    },
  } as never);

  const updated = await schedules.getById(row.id);
  assert.ok(updated);
  assert.ok(updated.nextRunAt.getTime() > Date.now());
  assert.notEqual(updated.nextRunAt.getTime(), row.nextRunAt.getTime());
});

test('a schedule with no members keeps its next run after being skipped', async () => {
  const guildId = uniqueGuildId();
  created.push(guildId);
  const row = await createSchedule(guildId, { nextRunAt: new Date(Date.now() - 60_000) });
  const channel = {
    id: row.channelId,
    type: 2,
    members: { some: () => false },
    permissionsFor: () => ({ has: () => true }),
  };

  await new PlayVoiceJob().execute({ scheduleId: row.id }, {
    guilds: {
      cache: new Map([
        [
          guildId,
          {
            channels: { cache: new Map([[row.channelId, channel]]) },
            members: { me: {} },
          },
        ],
      ]),
    },
  } as never);

  const updated = await schedules.getById(row.id);
  assert.ok(updated);
  assert.ok(updated.nextRunAt.getTime() > Date.now());
  assert.notEqual(updated.nextRunAt.getTime(), row.nextRunAt.getTime());
});
