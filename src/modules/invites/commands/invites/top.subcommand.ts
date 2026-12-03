import { MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';
import { type GuildInteraction, inject, Subcommand } from '@/core';
import { localize, translator } from '@/i18n';
import { type Card, cardMessage } from '@/lib/card';
import { InvitesService } from '../../invites.service';

@Subcommand(localize(new SlashCommandSubcommandBuilder(), 'invites.top'))
export class TopSubcommand {
  private readonly invites = inject(InvitesService);

  async execute(interaction: GuildInteraction) {
    const tr = translator(interaction.locale);
    const top = await this.invites.top(interaction.guildId);
    if (top.length === 0)
      return interaction.reply({
        content: tr('invites.replies.none'),
        flags: MessageFlags.Ephemeral,
      });
    const lines = top.map((row, index) =>
      tr('invites.replies.line', {
        position: index + 1,
        user: `<@${row.inviterId}>`,
        active: row.active,
        total: row.total,
      }),
    );
    const card: Card = { title: tr('invites.replies.topTitle'), description: lines.join('\n') };
    return interaction.reply({ ...cardMessage(card), allowedMentions: { parse: [] } });
  }
}
