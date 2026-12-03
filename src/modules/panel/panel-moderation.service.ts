import type { Client } from 'discord.js';
import { and, asc, count, desc, eq, gte, inArray, lt, lte, ne, sql } from 'drizzle-orm';
import { Injectable } from '@/core';
import { db, schema } from '@/db';

const hourMs = 60 * 60 * 1000;
const dayMs = 24 * hourMs;
const queueLimit = 100;
const historyLimit = 50;
const channelLimit = 5;
/** The rest of the actions undo one of these, so they do not count as punishing someone. */
const punishments = ['warn', 'timeout', 'kick', 'ban'] as const;

const { reports, moderationCases: cases } = schema;

/** Reads what the Discord commands wrote. The panel decides nothing here. */
@Injectable()
export class PanelModerationService {
  async report(client: Client, guildId: string, now = Date.now()) {
    const hour = new Date(now - hourMs);
    const week = new Date(now - 7 * dayMs);
    const twoWeeks = new Date(now - 14 * dayMs);
    const month = new Date(now - 30 * dayMs);
    const ofGuild = eq(reports.guildId, guildId);
    const open = and(ofGuild, eq(reports.status, 'open'));
    const punished = and(eq(cases.guildId, guildId), inArray(cases.action, [...punishments]));

    const [queue, [reportTotals], history, [caseTotals], byAction, byChannel] = await Promise.all([
      db
        .select()
        .from(reports)
        .where(open)
        .orderBy(asc(reports.createdAt), asc(reports.id))
        .limit(queueLimit),
      db
        .select({
          open: sql`count(*) filter (where ${eq(reports.status, 'open')})`.mapWith(Number),
          late: sql`count(*) filter (where ${and(eq(reports.status, 'open'), lte(reports.createdAt, hour))})`.mapWith(
            Number,
          ),
          week: sql`count(*) filter (where ${gte(reports.createdAt, week)})`.mapWith(Number),
          weekAnswered:
            sql`count(*) filter (where ${and(gte(reports.createdAt, week), ne(reports.status, 'open'))})`.mapWith(
              Number,
            ),
          previousWeek:
            sql`count(*) filter (where ${and(gte(reports.createdAt, twoWeeks), lt(reports.createdAt, week))})`.mapWith(
              Number,
            ),
        })
        .from(reports)
        .where(ofGuild),
      db
        .select({
          number: cases.number,
          action: cases.action,
          targetId: cases.targetId,
          moderatorId: cases.moderatorId,
          reason: cases.reason,
          durationSeconds: cases.durationSeconds,
          createdAt: cases.createdAt,
        })
        .from(cases)
        .where(eq(cases.guildId, guildId))
        .orderBy(desc(cases.number))
        .limit(historyLimit),
      db
        .select({
          all: sql`count(*)`.mapWith(Number),
          week: sql`count(*) filter (where ${and(punished, gte(cases.createdAt, week))})`.mapWith(
            Number,
          ),
          previousWeek:
            sql`count(*) filter (where ${and(punished, gte(cases.createdAt, twoWeeks), lt(cases.createdAt, week))})`.mapWith(
              Number,
            ),
        })
        .from(cases)
        .where(eq(cases.guildId, guildId)),
      db
        .select({ action: cases.action, total: count() })
        .from(cases)
        .where(and(punished, gte(cases.createdAt, month)))
        .groupBy(cases.action)
        .orderBy(desc(count()), cases.action),
      db
        .select({ channelId: reports.channelId, total: count() })
        .from(reports)
        .where(and(ofGuild, gte(reports.createdAt, month), sql`${reports.channelId} is not null`))
        .groupBy(reports.channelId)
        .orderBy(desc(count()), reports.channelId)
        .limit(channelLimit),
    ]);

    const guild = client.guilds.cache.get(guildId);
    const person = (id: string) =>
      guild?.members.cache.get(id)?.displayName ?? client.users.cache.get(id)?.username ?? null;
    const channel = (id: string | null) =>
      id === null ? null : (guild?.channels.cache.get(id)?.name ?? null);

    return {
      guild: guildId,
      reports: reportTotals ?? { open: 0, late: 0, week: 0, weekAnswered: 0, previousWeek: 0 },
      punishments: {
        week: caseTotals?.week ?? 0,
        previousWeek: caseTotals?.previousWeek ?? 0,
      },
      queue: queue.map((row) => ({
        id: row.id,
        targetId: row.targetId,
        targetName: person(row.targetId),
        reporterId: row.reporterId,
        reporterName: person(row.reporterId),
        channelId: row.channelId,
        channelName: channel(row.channelId),
        messageUrl:
          row.channelId && row.messageId
            ? `https://discord.com/channels/${guildId}/${row.channelId}/${row.messageId}`
            : null,
        excerpt: row.excerpt,
        reason: row.reason,
        createdAt: row.createdAt,
      })),
      casesTotal: caseTotals?.all ?? 0,
      cases: history.map((row) => ({
        ...row,
        targetName: person(row.targetId),
        moderatorName: person(row.moderatorId),
      })),
      byAction,
      byChannel: byChannel.map((row) => ({ ...row, channelName: channel(row.channelId) })),
    };
  }
}
