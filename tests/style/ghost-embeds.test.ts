import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { EmbedBuilder } from 'discord.js';
import '@/app.module';
import { closeCache } from '@/cache';
import { inject } from '@/core';
import { closeDb } from '@/db';
import { t } from '@/i18n';
import { renderDrawnDrop, renderOpenDrop } from '@/modules/drops/jobs/draw-drop.job';
import { renderGiveaway } from '@/modules/giveaways/components/enter.button';
import type { CaseAction } from '@/modules/moderation/cases.service';
import { ModLogService } from '@/modules/moderation/mod-log.service';
import { renderReport } from '@/modules/reports/components/report-action.button';
import { renderSuggestion } from '@/modules/suggestions/components/vote.button';

// Embeds are ghost-themed: no color. Where the color used to tell states apart, each state has to
// be readable in the text instead, and no two states may read the same.

after(async () => {
  await closeDb();
  await closeCache();
});

// Both languages: a state can be distinct in one and collide in the other.
const locales = ['en-US', 'pt-BR'] as const;
const guildIn = (locale: string) =>
  ({
    id: 'g1',
    preferredLocale: locale,
    client: { users: { fetch: async () => null } },
  }) as any;

function text(embed: EmbedBuilder | { toJSON(): unknown }): string {
  const data = embed.toJSON() as Record<string, any>;
  return [
    data.title,
    data.description,
    data.footer?.text,
    ...(data.fields ?? []).flatMap((f: { name: string; value: string }) => [f.name, f.value]),
  ]
    .filter(Boolean)
    .join('\n');
}

function colorOf(embed: { toJSON(): unknown }): unknown {
  return (embed.toJSON() as { color?: number }).color;
}

function assertStates(
  rendered: Map<string, { toJSON(): unknown }>,
  word: (state: string) => string,
) {
  for (const [state, embed] of rendered) {
    assert.equal(colorOf(embed), undefined, `${state} has no color`);
    assert.ok(text(embed).includes(word(state)), `${state} says so in the text`);
  }
  const texts = new Set([...rendered.values()].map(text));
  assert.equal(texts.size, rendered.size, 'no two states read the same');
}

for (const locale of locales) {
  test(`a moderation case names its action, with no color (${locale})`, () => {
    const logs = inject(ModLogService);
    const actions: CaseAction[] = ['warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban'];
    const rendered = new Map(
      actions.map((action) => [
        action,
        logs.caseEmbed(locale, {
          id: 1,
          guildId: 'g1',
          number: 7,
          action,
          targetId: 'u1',
          moderatorId: 'm1',
          reason: null,
          durationSeconds: null,
          logChannelId: null,
          logMessageId: null,
          createdAt: new Date(0),
        } as any),
      ]),
    );
    assertStates(rendered, (action) => t(locale, `moderation.actions.${action as CaseAction}`));
  });
}

for (const locale of locales) {
  const guild = guildIn(locale);
  test(`a suggestion shows whether it is open, approved or denied, with no color (${locale})`, async () => {
    const states = ['pending', 'approved', 'denied'] as const;
    const rendered = new Map<string, EmbedBuilder>();
    for (const status of states) {
      const { embeds } = await renderSuggestion(
        guild,
        {
          id: 3,
          guildId: 'g1',
          authorId: 'u1',
          content: 'More emojis',
          status,
          channelId: null,
          messageId: null,
          decidedBy: status === 'pending' ? null : 'm1',
          decisionReason: null,
          createdAt: new Date(0),
        },
        { up: 1, down: 0 },
      );
      rendered.set(status, embeds?.[0] as EmbedBuilder);
    }
    assertStates(rendered, (status) =>
      t(locale, `suggestions.status.${status as (typeof states)[number]}`),
    );
  });
}

for (const locale of locales) {
  const guild = guildIn(locale);
  test(`a report shows whether it is open, resolved or dismissed, with no color (${locale})`, () => {
    const states = ['open', 'resolved', 'dismissed'] as const;
    const rendered = new Map(
      states.map((status) => [
        status,
        renderReport(guild, {
          id: 5,
          guildId: 'g1',
          reporterId: 'u1',
          targetId: 'u2',
          channelId: null,
          messageId: null,
          excerpt: null,
          reason: 'spam',
          status,
          handledBy: status === 'open' ? null : 'm1',
          createdAt: new Date(0),
        }).embeds?.[0] as EmbedBuilder,
      ]),
    );
    assertStates(rendered, (status) =>
      t(locale, `reports.status.${status as (typeof states)[number]}`),
    );
  });
}

for (const locale of locales) {
  const guild = guildIn(locale);
  test(`a giveaway reads differently once it ended, with no color (${locale})`, () => {
    const base = {
      id: 9,
      guildId: 'g1',
      channelId: 'c1',
      messageId: null,
      hostId: 'h1',
      prize: 'Nitro',
      winnersCount: 1,
      winnerIds: ['u1'],
      endsAt: new Date(0),
      jobId: null,
      createdAt: new Date(0),
    };
    const rendered = new Map([
      ['running', renderGiveaway(guild, { ...base, endedAt: null }, 3).embeds?.[0] as EmbedBuilder],
      [
        'ended',
        renderGiveaway(guild, { ...base, endedAt: new Date(0) }, 3).embeds?.[0] as EmbedBuilder,
      ],
    ]);
    // The running and ended lines carry a relative time, so match the text around `{when}`.
    assertStates(
      rendered,
      (state) =>
        t(locale, `giveaways.embed.${state as 'running' | 'ended'}`).split('{when}')[0] ?? '',
    );
  });
}

for (const locale of locales) {
  test(`an airdrop reads differently once it was drawn, with no color (${locale})`, () => {
    const open = renderOpenDrop(locale, { xp: 50, winners: 1 }, new Date(0)).embeds?.[0];
    const drawn = renderDrawnDrop(locale, { winnerIds: ['u1'], xp: 50, entrants: 2 }).embeds?.[0];
    const empty = renderDrawnDrop(locale, { winnerIds: [], xp: 50, entrants: 0 }).embeds?.[0];
    const rendered = new Map([
      ['open', open as EmbedBuilder],
      ['drawn', drawn as EmbedBuilder],
      ['empty', empty as EmbedBuilder],
    ]);
    assertStates(rendered, (state) =>
      state === 'drawn'
        ? '<@u1>'
        : state === 'empty'
          ? t(locale, 'drops.drop.noEntries')
          : (t(locale, 'drops.drop.description').split('{')[0] ?? ''),
    );
  });
}
