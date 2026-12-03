import { PermissionFlagsBits, SlashCommandSubcommandBuilder } from 'discord.js';
import { type GuildInteraction, Subcommand } from '@/core';
import { getGuildSettings } from '@/db';
import { localize, translator } from '@/i18n';
import { type Card, cardMessage } from '@/lib/card';
import { logEvents } from '@/modules/logs/logs.service';

@Subcommand(localize(new SlashCommandSubcommandBuilder(), 'logs.status'))
export class LogStatusSubcommand {
  async execute(interaction: GuildInteraction) {
    const tr = translator(interaction.locale);
    const settings = await getGuildSettings(interaction.guildId);
    const disabled = new Set(settings?.serverLogDisabledEvents ?? []);
    const ignored = settings?.serverLogIgnoredChannels ?? [];

    const canReadAudit = interaction.guild.members.me?.permissions.has(
      PermissionFlagsBits.ViewAuditLog,
    );
    const card: Card = {
      title: tr('logs.replies.statusTitle'),
      fields: [
        {
          name: tr('logs.replies.statusChannel'),
          value: settings?.serverLogChannelId
            ? `<#${settings.serverLogChannelId}>`
            : tr('logs.replies.statusNoChannel'),
        },
        {
          name: tr('logs.replies.statusEvents'),
          value: logEvents
            .map((event) =>
              tr(disabled.has(event) ? 'logs.replies.eventOff' : 'logs.replies.eventOn', {
                event: tr(`logs.events.${event}`),
              }),
            )
            .join('\n'),
        },
        {
          name: tr('logs.replies.statusAuditLog'),
          value: tr(
            canReadAudit ? 'logs.replies.auditLogReadable' : 'logs.replies.auditLogMissing',
          ),
        },
        ...(ignored.length > 0
          ? [
              {
                name: tr('logs.replies.statusIgnored'),
                value: ignored.map((id) => `<#${id}>`).join(' '),
              },
            ]
          : []),
      ],
    };
    return interaction.reply({
      ...cardMessage(card, { ephemeral: true }),
      allowedMentions: { parse: [] },
    });
  }
}
