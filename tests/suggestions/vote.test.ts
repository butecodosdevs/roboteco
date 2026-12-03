import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { ComponentType } from 'discord.js';
import '@/app.module';
import { closeCache } from '@/cache';
import { inject } from '@/core';
import { closeDb } from '@/db';
import { VoteButton } from '@/modules/suggestions/components/vote.button';
import { SuggestionsService } from '@/modules/suggestions/suggestions.service';
import { isComponentsV2 } from '../card-text';
import { uniqueGuildId } from '../plugins/fakes';

const guildId = uniqueGuildId();
const suggestions = inject(SuggestionsService);

after(async () => {
  await suggestions.purgeGuild(guildId);
  await closeDb();
  await closeCache();
});

/**
 * A click on a suggestion posted before cards were Components V2. Like Discord, the message
 * refuses an edit that turns it into Components V2 without clearing its content and embeds.
 */
function click(userId: string) {
  const updates: any[] = [];
  const interaction: any = {
    guildId,
    guild: {
      id: guildId,
      preferredLocale: 'en-US',
      client: { users: { fetch: async () => null } },
    },
    user: { id: userId },
    update: async (payload: any) => {
      if (isComponentsV2(payload) && (payload.content !== null || payload.embeds?.length !== 0)) {
        throw new Error('Components V2 edit must clear content and embeds');
      }
      updates.push(payload);
    },
    deferUpdate: async () => updates.push('deferUpdate'),
  };
  return { interaction, updates };
}

const labels = (payload: any): string[] => {
  const found: string[] = [];
  const walk = (node: any) => {
    if (node.type === ComponentType.Button) found.push(node.label);
    for (const child of node.components ?? []) walk(child);
  };
  for (const component of payload.components) walk(component.toJSON());
  return found;
};

test('a vote updates an older classic suggestion message into a card with the new count', async () => {
  const suggestion = await suggestions.create(guildId, '200000000000000500', 'More emojis');
  const { interaction, updates } = click('200000000000000501');
  await new VoteButton().execute(interaction, [String(suggestion.id), 'up']);
  assert.equal(updates.length, 1);
  assert.deepEqual(labels(updates[0]), ['1', '0']);
  assert.deepEqual(await suggestions.votes(suggestion.id), { up: 1, down: 0 });
});
