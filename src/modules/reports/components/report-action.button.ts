import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type Guild,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import { Button, customId, type GuildButtonInteraction, inject } from '@/core';
import { t, translator } from '@/i18n';
import { type Card, cardEdit } from '@/lib/card';
import { type Report, ReportsService } from '../reports.service';

// Shown next to the status word: cards carry no color to tell the states apart.
const statusEmojis = { open: '⏳', resolved: '✅', dismissed: '🚫' } as const;

export function renderReport(guild: Guild, report: Report): Card {
  const tr = translator(guild.preferredLocale);
  const status = `${statusEmojis[report.status]} ${tr(`reports.status.${report.status}`)}`;
  const card: Card = {
    title: tr('reports.embed.title', { id: report.id }),
    fields: [
      {
        name: tr('reports.embed.target'),
        value: `<@${report.targetId}> (${report.targetId})`,
      },
      { name: tr('reports.embed.reporter'), value: `<@${report.reporterId}>` },
      { name: tr('reports.embed.reason'), value: report.reason },
      ...(report.messageId
        ? [
            {
              name: tr('reports.embed.message'),
              value: report.excerpt || tr('reports.embed.noContent'),
            },
          ]
        : []),
      {
        name: tr('reports.embed.status'),
        value: report.handledBy
          ? tr('reports.embed.handledBy', { status, moderator: `<@${report.handledBy}>` })
          : status,
      },
    ],
    timestamp: report.createdAt,
  };

  const buttons: ButtonBuilder[] = [];
  if (report.status === 'open') {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(customId(ReportActionButton, report.id, 'resolved'))
        .setStyle(ButtonStyle.Success)
        .setLabel(tr('reports.buttons.resolve')),
      new ButtonBuilder()
        .setCustomId(customId(ReportActionButton, report.id, 'dismissed'))
        .setStyle(ButtonStyle.Secondary)
        .setLabel(tr('reports.buttons.dismiss')),
    );
  }
  if (report.channelId && report.messageId) {
    buttons.push(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel(tr('reports.embed.jump'))
        .setURL(`https://discord.com/channels/${guild.id}/${report.channelId}/${report.messageId}`),
    );
  }
  if (buttons.length > 0)
    card.rows = [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)];
  return card;
}

@Button('reports.action')
export class ReportActionButton {
  private readonly reports = inject(ReportsService);

  async execute(interaction: GuildButtonInteraction, [id, status]: string[]) {
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({
        content: t(interaction.locale, 'reports.replies.notAllowed'),
        flags: MessageFlags.Ephemeral,
      });
    }
    const updated = await this.reports.setStatus(
      interaction.guildId,
      Number(id),
      status === 'resolved' ? 'resolved' : 'dismissed',
      interaction.user.id,
    );
    if (!updated) return interaction.deferUpdate();
    return interaction.update({
      ...cardEdit(renderReport(interaction.guild, updated)),
      allowedMentions: { parse: [] },
    });
  }
}
