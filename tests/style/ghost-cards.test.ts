import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import '@/app.module';
import { closeCache } from '@/cache';
import { inject } from '@/core';
import { closeDb } from '@/db';
import { t } from '@/i18n';
import { type Card, cardEdit, cardMessage } from '@/lib/card';
import { renderDrawnDrop, renderOpenDrop } from '@/modules/drops/jobs/draw-drop.job';
import { renderGiveaway } from '@/modules/giveaways/components/enter.button';
import type { CaseAction } from '@/modules/moderation/cases.service';
import { ModLogService } from '@/modules/moderation/mod-log.service';
import { renderReport } from '@/modules/reports/components/report-action.button';
import { renderSuggestion } from '@/modules/suggestions/components/vote.button';
import { cardText, containers, isComponentsV2 } from '../card-text';

// Cards are Components V2 containers with no accent color. Where a color used to tell states
// apart, each state has to be readable in the text instead, and no two states may read the same.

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

function assertStates(rendered: Map<string, Card>, word: (state: string) => string) {
  const texts = new Set<string>();
  for (const [state, card] of rendered) {
    const sent = cardMessage(card);
    assert.ok(isComponentsV2(sent), `${state} is sent as Components V2`);
    const [box, ...rest] = containers(sent);
    assert.ok(box && rest.length === 0, `${state} is one container`);
    assert.equal(box.accent_color ?? undefined, undefined, `${state} has no accent color`);
    const text = cardText(sent);
    assert.ok(text.includes(word(state)), `${state} says so in the text`);
    texts.add(text);

    // Editing an older classic message into this card has to clear what that format had.
    const edit = cardEdit(card);
    assert.ok(isComponentsV2(edit) && edit.content === null && edit.embeds.length === 0);
  }
  assert.equal(texts.size, rendered.size, 'no two states read the same');
}

for (const locale of locales) {
  test(`a moderation case names its action, in a card with no accent color (${locale})`, () => {
    const logs = inject(ModLogService);
    const actions: CaseAction[] = ['warn', 'timeout', 'untimeout', 'kick', 'ban', 'unban'];
    const rendered = new Map(
      actions.map((action) => [
        action,
        logs.caseCard(locale, {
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
  test(`a suggestion shows whether it is open, approved or denied, in a card with no accent color (${locale})`, async () => {
    const states = ['pending', 'approved', 'denied'] as const;
    const rendered = new Map<string, Card>();
    for (const status of states) {
      const card = await renderSuggestion(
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
      rendered.set(status, card);
    }
    assertStates(rendered, (status) =>
      t(locale, `suggestions.status.${status as (typeof states)[number]}`),
    );
  });
}

for (const locale of locales) {
  const guild = guildIn(locale);
  test(`a report shows whether it is open, resolved or dismissed, in a card with no accent color (${locale})`, () => {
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
        }),
      ]),
    );
    assertStates(rendered, (status) =>
      t(locale, `reports.status.${status as (typeof states)[number]}`),
    );
  });
}

for (const locale of locales) {
  const guild = guildIn(locale);
  test(`a giveaway reads differently once it ended, in a card with no accent color (${locale})`, () => {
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
      ['running', renderGiveaway(guild, { ...base, endedAt: null }, 3)],
      ['ended', renderGiveaway(guild, { ...base, endedAt: new Date(0) }, 3)],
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
  test(`an airdrop reads differently once it was drawn, in a card with no accent color (${locale})`, () => {
    const rendered = new Map([
      ['open', renderOpenDrop(locale, { xp: 50, winners: 1 }, new Date(0))],
      ['drawn', renderDrawnDrop(locale, { winnerIds: ['u1'], xp: 50, entrants: 2 })],
      ['empty', renderDrawnDrop(locale, { winnerIds: [], xp: 50, entrants: 0 })],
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
