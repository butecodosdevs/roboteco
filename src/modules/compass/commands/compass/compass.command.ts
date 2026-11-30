import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { Command, inject } from '@/core';
import { localize, translator } from '@/i18n';
import { reportError } from '@/logger';
import { CompassService } from '../../compass.service';

/**
 * `/compasso-politico` — one command, one answer: a private link.
 *
 * Ephemeral on purpose. The link *is* the claim — whoever opens it first owns that test
 * — so posting it in the channel would hand the test to somebody else. The invite is
 * signed and deterministic, so running the command again returns the same link and the
 * same test continues from where it stopped.
 *
 * Nothing is stored here. The row is born on the page, when the member accepts the
 * notice; that ordering is the consent rule, and it is why this command cannot forget it.
 */
@Command({ data: localize(new SlashCommandBuilder(), 'compass.command'), guildOnly: true })
export class CompassCommand {
  private readonly service = inject(CompassService);

  async execute(interaction: ChatInputCommandInteraction<'cached'>) {
    const tr = translator(interaction.locale);
    if (!this.service.available || !interaction.guildId) {
      return interaction.reply({
        content: tr('compass.unavailable'),
        flags: MessageFlags.Ephemeral,
      });
    }

    const url = this.service.link({
      guildId: interaction.guildId,
      userId: interaction.user.id,
      channelId: interaction.channelId,
    });
    if (!url) {
      return interaction.reply({
        content: tr('compass.unavailable'),
        flags: MessageFlags.Ephemeral,
      });
    }

    // Discord has just proved who is asking, so this is the one place that can undo
    // an expired or lost claim. Failing to reach the service is not fatal here: the
    // link still works for a browser that still holds its cookie.
    await this.service
      .reclaim({
        guildId: interaction.guildId,
        userId: interaction.user.id,
        channelId: interaction.channelId,
      })
      .catch((error) => reportError(error, { user: interaction.user.id }, 'Compass claim reclaim'));

    return interaction.reply({
      content: [tr('compass.linkIntro'), url, '', tr('compass.linkNotice')].join('\n'),
      flags: MessageFlags.Ephemeral,
    });
  }
}
