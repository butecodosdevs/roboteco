import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SeparatorBuilder,
  TextDisplayBuilder,
} from 'discord.js';
import { Button, customId, type GuildButtonInteraction, inject } from '@/core';
import { translator } from '@/i18n';
import {
  clip,
  type DetailSection,
  type LogDetails,
  LogDetailsService,
  maxTitleLength,
} from '../log-details.service';

// One Components V2 message holds 40 components and 4000 characters of text. A page spends 6
// components on the container, header, page line, button row and its two buttons, and 2 per section.
const maxSections = 17;
const maxCharacters = 3800;
const maxHeadingLength = 200;

const sectionText = (section: DetailSection) =>
  `**${section.heading}**\n${section.lines.join('\n')}`;

/**
 * Splits the details into pages that each fit one message. A section too long for the rest of a
 * page continues on the next one under the same heading, so every line lands on some page.
 */
export function paginate(title: string, sections: DetailSection[]): DetailSection[][] {
  const budget = maxCharacters - clip(title, maxTitleLength).length;
  const pages: DetailSection[][] = [[]];
  let used = 0;
  for (const { heading: long, lines } of sections) {
    const section = { heading: clip(long, maxHeadingLength), lines };
    // A line that fills a page on its own is cut, or it would overflow whichever page it lands on.
    const maxLine = budget - (section.heading.length + 6) - 1;
    let piece: DetailSection | null = null;
    for (const line of section.lines.map((l) => clip(l, maxLine))) {
      const page = pages[pages.length - 1] as DetailSection[];
      const opening = piece ? 0 : section.heading.length + 6;
      const full =
        used + opening + line.length + 1 > budget || (!piece && page.length >= maxSections);
      if (full && page.length > 0) {
        pages.push([]);
        used = 0;
        piece = null;
      }
      if (!piece) {
        piece = { heading: section.heading, lines: [] };
        (pages[pages.length - 1] as DetailSection[]).push(piece);
        used += section.heading.length + 6;
      }
      piece.lines.push(line);
      used += line.length + 1;
    }
  }
  return pages;
}

export function renderDetailsPage(locale: string, details: LogDetails, index: number) {
  const tr = translator(locale);
  const pages = paginate(details.title, details.sections);
  const page = Math.min(Math.max(index, 0), pages.length - 1);
  const container = new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(clip(details.title, maxTitleLength)),
  );
  for (const section of pages[page] ?? []) {
    container
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(sectionText(section)));
  }
  if (pages.length > 1) {
    container
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `-# ${tr('logs.details.page', { page: page + 1, pages: pages.length })}`,
        ),
      )
      .addActionRowComponents(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(customId(LogDetailsButton, details.id, page - 1))
            .setStyle(ButtonStyle.Secondary)
            .setLabel(tr('logs.details.previous'))
            .setDisabled(page === 0),
          new ButtonBuilder()
            .setCustomId(customId(LogDetailsButton, details.id, page + 1))
            .setStyle(ButtonStyle.Secondary)
            .setLabel(tr('logs.details.next'))
            .setDisabled(page === pages.length - 1),
        ),
      );
  }
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: { parse: [] },
  };
}

/** The button under a log entry; its id carries only the stored row's id. */
export function detailsButton(locale: string, id: number): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId(customId(LogDetailsButton, id))
    .setStyle(ButtonStyle.Secondary)
    .setLabel(translator(locale)('logs.details.button'));
}

@Button('logs.details')
export class LogDetailsButton {
  private readonly details = inject(LogDetailsService);

  async execute(interaction: GuildButtonInteraction, [id, page]: string[]) {
    const tr = translator(interaction.locale);
    const refuse = (content: string) =>
      interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    // Anyone who can see the log channel can press the button; the details are for staff.
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ViewAuditLog)) {
      return refuse(tr('logs.details.noPermission'));
    }
    const details = await this.details.get(interaction.guildId, Number(id));
    if (!details) return refuse(tr('logs.details.expired'));
    if (page === undefined) {
      const first = renderDetailsPage(interaction.locale, details, 0);
      return interaction.reply({ ...first, flags: first.flags | MessageFlags.Ephemeral });
    }
    return interaction.update(renderDetailsPage(interaction.locale, details, Number(page)));
  }
}
