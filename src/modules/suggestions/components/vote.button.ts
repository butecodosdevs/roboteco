import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type Guild } from 'discord.js';
import { Button, customId, type GuildButtonInteraction, inject } from '@/core';
import { translator } from '@/i18n';
import { type Card, cardEdit } from '@/lib/card';
import { type Suggestion, SuggestionsService, type Votes } from '../suggestions.service';

// Shown next to the status word: cards carry no color to tell the states apart.
const statusEmojis = { pending: '⏳', approved: '✅', denied: '❌' } as const;

export async function renderSuggestion(
  guild: Guild,
  suggestion: Suggestion,
  votes: Votes,
): Promise<Card> {
  const tr = translator(guild.preferredLocale);
  const author = await guild.client.users.fetch(suggestion.authorId).catch(() => null);
  const card: Card = {
    description: suggestion.content,
    footer: tr('suggestions.embed.footer', {
      id: suggestion.id,
      status: `${statusEmojis[suggestion.status]} ${tr(`suggestions.status.${suggestion.status}`)}`,
    }),
    timestamp: suggestion.createdAt,
  };
  if (author) Object.assign(card, { author: author.tag, authorIcon: author.displayAvatarURL() });
  if (suggestion.decidedBy) {
    card.fields = [
      {
        name: tr('suggestions.embed.decision', { moderator: `<@${suggestion.decidedBy}>` }),
        value: suggestion.decisionReason ?? tr('suggestions.embed.noReason'),
      },
    ];
  }

  const open = suggestion.status === 'pending';
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(customId(VoteButton, suggestion.id, 'up'))
      .setStyle(ButtonStyle.Success)
      .setEmoji('👍')
      .setLabel(String(votes.up))
      .setDisabled(!open),
    new ButtonBuilder()
      .setCustomId(customId(VoteButton, suggestion.id, 'down'))
      .setStyle(ButtonStyle.Danger)
      .setEmoji('👎')
      .setLabel(String(votes.down))
      .setDisabled(!open),
  );
  card.rows = [row];
  return card;
}

@Button('suggestions.vote')
export class VoteButton {
  private readonly suggestions = inject(SuggestionsService);

  async execute(interaction: GuildButtonInteraction, [id, direction]: string[]) {
    const suggestion = await this.suggestions.get(interaction.guildId, Number(id));
    if (suggestion?.status !== 'pending') {
      return interaction.deferUpdate();
    }
    const votes = await this.suggestions.vote(
      suggestion.id,
      interaction.user.id,
      direction === 'up' ? 1 : -1,
    );
    return interaction.update({
      ...cardEdit(await renderSuggestion(interaction.guild, suggestion, votes)),
      allowedMentions: { parse: [] },
    });
  }
}
