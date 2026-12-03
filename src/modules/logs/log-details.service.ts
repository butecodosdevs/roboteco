import { and, eq, lt, or, sql } from 'drizzle-orm';
import { Injectable } from '@/core';
import { db, schema } from '@/db';

export interface DetailSection {
  heading: string;
  lines: string[];
}

export interface LogDetails {
  id: number;
  guildId: string;
  title: string;
  sections: DetailSection[];
}

export const detailsRetentionDays = 30;

/** Longest title kept, so a details page always has room for the changes themselves. */
export const maxTitleLength = 1000;

/**
 * Cuts `text` to `max` characters, at a space when one is near the end, so a mention is never left
 * half written.
 */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.search(/\s\S{0,40}$/);
  return `${space > 0 ? cut.slice(0, space) : cut}…`;
}

const table = schema.logDetails;

@Injectable()
export class LogDetailsService {
  async store(guildId: string, title: string, sections: DetailSection[]): Promise<number> {
    const [row] = await db
      .insert(table)
      .values({ guildId, title: clip(title, maxTitleLength), sections })
      .returning({ id: table.id });
    if (!row) throw new Error('log_details insert returned nothing');
    return row.id;
  }

  /** Null when the row expired, was purged with the server, or belongs to another server. */
  async get(guildId: string, id: number): Promise<LogDetails | null> {
    const [row] = await db
      .select()
      .from(table)
      .where(and(eq(table.id, id), eq(table.guildId, guildId)));
    return row ?? null;
  }

  async remove(guildId: string, id: number): Promise<void> {
    await db.delete(table).where(and(eq(table.id, id), eq(table.guildId, guildId)));
  }

  async purgeGuild(guildId: string): Promise<void> {
    await db.delete(table).where(eq(table.guildId, guildId));
  }

  /** Details that name the member, as a member overwrite does, are dropped whole. */
  async purgeUser(userId: string, guildId?: string): Promise<void> {
    // `<@id>` never matches a role's `<@&id>`, and a snowflake has no LIKE wildcards.
    const mention = `%<@${userId}>%`;
    const names = or(
      sql`${table.title} like ${mention}`,
      sql`${table.sections}::text like ${mention}`,
    );
    await db.delete(table).where(guildId ? and(names, eq(table.guildId, guildId)) : names);
  }

  async purgeExpired(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - detailsRetentionDays * 24 * 60 * 60 * 1000);
    const removed = await db
      .delete(table)
      .where(lt(table.createdAt, cutoff))
      .returning({ id: table.id });
    return removed.length;
  }
}
