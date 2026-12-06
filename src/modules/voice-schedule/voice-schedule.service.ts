import { randomUUID } from 'node:crypto';
import {
  type Attachment,
  ChannelType,
  escapeMarkdown,
  type Guild,
  PermissionFlagsBits,
  type VoiceChannel,
} from 'discord.js';
import { and, asc, count, eq } from 'drizzle-orm';
import { cancelJob, Injectable } from '@/core';
import { db, schema } from '@/db';
import { logger } from '@/logger';
import { deleteObject, putObject } from '@/storage';

export type VoiceSchedule = typeof schema.voiceSchedules.$inferSelect;
export type NewVoiceSchedule = Pick<
  VoiceSchedule,
  | 'guildId'
  | 'channelId'
  | 'times'
  | 'daysOfWeek'
  | 'timezone'
  | 'storageKey'
  | 'originalName'
  | 'sizeBytes'
  | 'nextRunAt'
  | 'createdBy'
>;

export const maxVoiceSchedules = 10;
export const maxAudioBytes = 1_572_864;
export const defaultTimezone = 'America/Sao_Paulo';
export const allDays = [1, 2, 3, 4, 5, 6, 7];
const extensions = ['mp3', 'ogg', 'wav'] as const;
const contentTypeByExtension: Record<string, string> = {
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
};
const extensionByContentType: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/vnd.wave': 'wav',
  'audio/x-wav': 'wav',
};

const schedules = schema.voiceSchedules;

export interface StoredAudio {
  storageKey: string;
  originalName: string;
  sizeBytes: number;
}

interface LocalDate {
  year: number;
  month: number;
  day: number;
}

function localParts(date: Date, timeZone: string) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of format.formatToParts(date)) {
    const value = Number(part.value);
    switch (part.type) {
      case 'year':
        year = value;
        break;
      case 'month':
        month = value;
        break;
      case 'day':
        day = value;
        break;
      case 'hour':
        hour = value;
        break;
      case 'minute':
        minute = value;
        break;
      case 'second':
        second = value;
        break;
    }
  }
  return { year, month, day, hour, minute, second };
}

function offsetMs(date: Date, timeZone: string): number {
  const parts = localParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

function addDays(date: LocalDate, days: number): LocalDate {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

function isoWeekday({ year, month, day }: LocalDate): number {
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

function matchesLocal(
  instant: number,
  date: LocalDate,
  hour: number,
  minute: number,
  timeZone: string,
): boolean {
  const parts = localParts(new Date(instant), timeZone);
  return (
    parts.year === date.year &&
    parts.month === date.month &&
    parts.day === date.day &&
    parts.hour === hour &&
    parts.minute === minute
  );
}

// A wall time can be missing (the spring-forward gap) or happen twice (the fall-back overlap).
function wallInstants(date: LocalDate, hour: number, minute: number, timeZone: string): Date[] {
  const wall = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
  const found = new Set<number>();
  for (const probe of [wall - 36 * 3_600_000, wall, wall + 36 * 3_600_000]) {
    const instant = wall - offsetMs(new Date(probe), timeZone);
    if (matchesLocal(instant, date, hour, minute, timeZone)) found.add(instant);
  }
  return [...found].sort((a, b) => a - b).map((instant) => new Date(instant));
}

export function nextRunAt(
  schedule: Pick<VoiceSchedule, 'times' | 'daysOfWeek' | 'timezone'>,
  from: Date,
): Date {
  const days = schedule.daysOfWeek.length ? schedule.daysOfWeek : allDays;
  const start = localParts(from, schedule.timezone);
  for (let index = 0; index < 8; index++) {
    const date = addDays(start, index);
    if (!days.includes(isoWeekday(date))) continue;
    for (const time of schedule.times) {
      const hour = Math.floor(time / 60);
      const minute = time % 60;
      for (const instant of wallInstants(date, hour, minute, schedule.timezone)) {
        if (instant.getTime() > from.getTime()) return instant;
      }
    }
  }
  throw new Error(`No run time found for ${schedule.timezone}`);
}

export function parseTime(input: string): number | undefined {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(input.trim());
  if (!match) return undefined;
  const hour = match[1];
  const minute = match[2];
  if (hour === undefined || minute === undefined) return undefined;
  return Number(hour) * 60 + Number(minute);
}

export function parseTimes(input: string): number[] | undefined {
  const parts = input.split(',');
  if (parts.length === 0 || parts.length > 24) return undefined;
  const times = new Set<number>();
  for (const part of parts) {
    const parsed = parseTime(part);
    if (parsed === undefined) return undefined;
    times.add(parsed);
  }
  return [...times].sort((a, b) => a - b);
}

export function parseDays(input: string | null): number[] | undefined {
  const text = (input ?? '').trim();
  if (!text || text === '*') return [...allDays];
  const days = new Set<number>();
  for (const part of text.split(',')) {
    const value = Number(part.trim());
    if (!Number.isInteger(value) || value < 1 || value > 7) return undefined;
    days.add(value);
  }
  return [...days].sort((a, b) => a - b);
}

export function isValidTimezone(timeZone: string): boolean {
  if (!timeZone || timeZone.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function audioExtension(contentType: string | null, name: string): string | undefined {
  const type = (contentType ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  const byType = extensionByContentType[type];
  if (byType) return byType;
  const extension = name.toLowerCase().split('.').pop() ?? '';
  return extensions.includes(extension as (typeof extensions)[number]) ? extension : undefined;
}

export function formatWeekdays(days: number[], locale: string): string {
  const format = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  return days.map((day) => format.format(new Date(Date.UTC(2024, 0, day)))).join(', ');
}

export function formatTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function formatTimes(times: number[]): string {
  return times.map((time) => formatTime(Math.floor(time / 60), time % 60)).join(', ');
}

export function formatAudioName(name: string): string {
  return escapeMarkdown(name).slice(0, 60);
}

export function pickBusiestChannel(guild: Guild): VoiceChannel | undefined {
  const me = guild.members.me;
  if (!me) return undefined;

  return [...guild.channels.cache.values()]
    .filter(
      (channel): channel is VoiceChannel =>
        channel.type === ChannelType.GuildVoice &&
        channel.id !== guild.afkChannelId &&
        !!channel
          .permissionsFor(me)
          ?.has([
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.Connect,
            PermissionFlagsBits.Speak,
          ]) &&
        (channel.userLimit === 0 ||
          channel.members.size < channel.userLimit ||
          channel.permissionsFor(me)?.has(PermissionFlagsBits.MoveMembers)),
    )
    .map((channel) => ({
      channel,
      humans: channel.members.filter((member) => !member.user.bot).size,
    }))
    .filter(({ humans }) => humans > 0)
    .sort((a, b) => b.humans - a.humans || a.channel.rawPosition - b.channel.rawPosition)[0]
    ?.channel;
}

@Injectable()
export class VoiceScheduleService {
  async create(input: NewVoiceSchedule): Promise<VoiceSchedule> {
    const [created] = await db.insert(schedules).values(input).returning();
    if (!created) throw new Error('Could not create voice schedule');
    return created;
  }

  async get(guildId: string, id: number): Promise<VoiceSchedule | undefined> {
    const [found] = await db
      .select()
      .from(schedules)
      .where(and(eq(schedules.guildId, guildId), eq(schedules.id, id)));
    return found;
  }

  async getById(id: number): Promise<VoiceSchedule | undefined> {
    const [found] = await db.select().from(schedules).where(eq(schedules.id, id));
    return found;
  }

  async update(id: number, changes: Partial<VoiceSchedule>): Promise<boolean> {
    const updated = await db
      .update(schedules)
      .set(changes)
      .where(eq(schedules.id, id))
      .returning({ id: schedules.id });
    return updated.length > 0;
  }

  async count(guildId: string): Promise<number> {
    const [row] = await db
      .select({ total: count() })
      .from(schedules)
      .where(eq(schedules.guildId, guildId));
    return row?.total ?? 0;
  }

  async list(guildId: string): Promise<VoiceSchedule[]> {
    return db
      .select()
      .from(schedules)
      .where(eq(schedules.guildId, guildId))
      .orderBy(asc(schedules.nextRunAt));
  }

  async remove(guildId: string, id: number): Promise<VoiceSchedule | undefined> {
    const [removed] = await db
      .delete(schedules)
      .where(and(eq(schedules.guildId, guildId), eq(schedules.id, id)))
      .returning();
    if (!removed) return undefined;
    if (removed.jobId) await cancelJob(removed.jobId);
    await this.deleteAudio(removed.storageKey);
    return removed;
  }

  async purgeGuild(guildId: string): Promise<void> {
    const removed = await db.delete(schedules).where(eq(schedules.guildId, guildId)).returning();
    for (const schedule of removed) {
      if (schedule.jobId) await cancelJob(schedule.jobId);
      await this.deleteAudio(schedule.storageKey);
    }
  }

  async storeAudio(guildId: string, attachment: Attachment): Promise<StoredAudio | undefined> {
    const extension = audioExtension(attachment.contentType, attachment.name);
    if (!extension || attachment.size > maxAudioBytes) return undefined;

    const response = await fetch(attachment.url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`Audio download failed with ${response.status}`);
    const contentLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(contentLength) && contentLength > maxAudioBytes) return undefined;
    if (!response.body) return undefined;

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxAudioBytes) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    if (body.byteLength > maxAudioBytes) return undefined;

    const storageKey = `voice-schedule/${guildId}/${randomUUID()}.${extension}`;
    const contentType = contentTypeByExtension[extension] ?? 'application/octet-stream';
    await putObject(storageKey, body, contentType);
    return { storageKey, originalName: attachment.name, sizeBytes: body.byteLength };
  }

  async deleteAudio(storageKey: string): Promise<void> {
    try {
      await deleteObject(storageKey);
    } catch (error) {
      logger.warn({ err: error, storageKey }, 'Could not delete voice schedule audio');
    }
  }
}
