import { SlashCommandSubcommandBuilder } from 'discord.js';
import { type GuildInteraction, Subcommand } from '@/core';
import { getGuildSettings } from '@/db';
import { localize, translator } from '@/i18n';
import { type Card, cardMessage } from '@/lib/card';
import { embedSites } from '../../embeds.service';

@Subcommand(localize(new SlashCommandSubcommandBuilder(), 'embeds.status'))
export class StatusSubcommand {
  async execute(interaction: GuildInteraction) {
    const tr = translator(interaction.locale);
    const settings = await getGuildSettings(interaction.guildId);

    const card: Card = {
      title: tr('embeds.replies.statusTitle'),
      fields: [
        {
          name: tr('embeds.replies.statusState'),
          value: settings?.embedsEnabled
            ? tr('embeds.replies.statusOn')
            : tr('embeds.replies.statusOff'),
        },
        {
          name: tr('embeds.replies.statusSites'),
          value: embedSites.map((site) => tr(`embeds.sites.${site}`)).join(', '),
        },
      ],
    };
    return interaction.reply({
      ...cardMessage(card, { ephemeral: true }),
      allowedMentions: { parse: [] },
    });
  }
}
