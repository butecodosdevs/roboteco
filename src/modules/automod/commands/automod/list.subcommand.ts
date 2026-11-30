import { MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';
import { type GuildInteraction, Subcommand } from '@/core';
import { localize, translator } from '@/i18n';
import { type Card, cardMessage } from '@/lib/card';

@Subcommand(localize(new SlashCommandSubcommandBuilder(), 'automod.list'))
export class ListSubcommand {
  async execute(interaction: GuildInteraction) {
    const tr = translator(interaction.locale);
    const rules = await interaction.guild.autoModerationRules.fetch();
    if (rules.size === 0)
      return interaction.reply({
        content: tr('automod.replies.none'),
        flags: MessageFlags.Ephemeral,
      });
    const card: Card = {
      title: tr('automod.replies.listTitle'),
      description: rules
        .map((rule) =>
          tr(rule.enabled ? 'automod.replies.ruleOn' : 'automod.replies.ruleOff', {
            name: rule.name,
          }),
        )
        .join('\n'),
    };
    return interaction.reply(cardMessage(card, { ephemeral: true }));
  }
}
