import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type Guild, MessageFlags } from 'discord.js';
import { Button, customId, type GuildButtonInteraction, inject } from '@/core';
import { t, translator } from '@/i18n';
import { type Card, cardEdit } from '@/lib/card';
import { relativeTime } from '@/lib/duration';
import { type Giveaway, GiveawaysService } from '../giveaways.service';

export function renderGiveaway(guild: Guild, giveaway: Giveaway, entries: number): Card {
  const tr = translator(guild.preferredLocale);
  const ended = giveaway.endedAt !== null;
  const card: Card = {
    title: tr('giveaways.embed.title', { prize: giveaway.prize }),
    description: [
      ended
        ? tr('giveaways.embed.ended', { when: relativeTime(giveaway.endedAt ?? giveaway.endsAt) })
        : tr('giveaways.embed.running', { when: relativeTime(giveaway.endsAt) }),
      tr('giveaways.embed.host', { host: `<@${giveaway.hostId}>` }),
      tr('giveaways.embed.entries', { count: entries }),
    ].join('\n'),
    footer: tr('giveaways.embed.footer', { id: giveaway.id, winners: giveaway.winnersCount }),
    timestamp: giveaway.endsAt,
  };
  if (ended) {
    card.fields = [
      {
        name: tr('giveaways.embed.winners'),
        value:
          giveaway.winnerIds.length > 0
            ? giveaway.winnerIds.map((id) => `<@${id}>`).join(', ')
            : tr('giveaways.embed.noWinners'),
      },
    ];
  }
  const button = new ButtonBuilder()
    .setCustomId(customId(EnterButton, giveaway.id))
    .setStyle(ButtonStyle.Primary)
    .setEmoji('🎉')
    .setLabel(t(guild.preferredLocale, 'giveaways.embed.enter'))
    .setDisabled(ended);
  card.rows = [new ActionRowBuilder<ButtonBuilder>().addComponents(button)];
  return card;
}

@Button('giveaways.enter')
export class EnterButton {
  private readonly giveaways = inject(GiveawaysService);

  async execute(interaction: GuildButtonInteraction, [id]: string[]) {
    const giveaway = await this.giveaways.get(interaction.guildId, Number(id));
    if (!giveaway || giveaway.endedAt) return interaction.deferUpdate();
    const entered = await this.giveaways.toggleEntry(giveaway.id, interaction.user.id);
    await interaction.update({
      ...cardEdit(
        renderGiveaway(interaction.guild, giveaway, await this.giveaways.entryCount(giveaway.id)),
      ),
      allowedMentions: { parse: [] },
    });
    return interaction.followUp({
      content: t(
        interaction.locale,
        entered ? 'giveaways.replies.entered' : 'giveaways.replies.left',
      ),
      flags: MessageFlags.Ephemeral,
    });
  }
}
