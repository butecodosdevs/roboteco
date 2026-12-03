import { MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';
import { type GuildInteraction, inject, Subcommand } from '@/core';
import { localize, translator } from '@/i18n';
import { type Card, cardMessage } from '@/lib/card';
import { TagsService } from '../../tags.service';

@Subcommand(localize(new SlashCommandSubcommandBuilder(), 'tags.list'))
export class ListSubcommand {
  private readonly tags = inject(TagsService);

  async execute(interaction: GuildInteraction) {
    const tr = translator(interaction.locale);
    const names = await this.tags.names(interaction.guildId);
    if (names.length === 0) {
      return interaction.reply({
        content: tr('tags.replies.empty'),
        flags: MessageFlags.Ephemeral,
      });
    }
    const card: Card = {
      title: tr('tags.replies.listTitle', { count: names.length }),
      description: names
        .map((name) => `\`${name}\``)
        .join(', ')
        .slice(0, 4096),
    };
    return interaction.reply(cardMessage(card, { ephemeral: true }));
  }
}
