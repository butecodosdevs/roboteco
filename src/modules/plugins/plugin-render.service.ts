import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  LabelBuilder,
  type MessageActionRowComponentBuilder,
  ModalBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} from 'discord.js';
import { CapabilityError, Injectable } from '@/core';
import { type Card, CardError, cardEdit, cardMessage } from '@/lib/card';
import type { MessageBody, PluginAction } from './plugin-manifest.service';

/** Custom ids of plugin components start with this; the core router leaves them to plugins. */
export const pluginComponentPrefix = 'plg';

const buttonStyles = {
  primary: ButtonStyle.Primary,
  secondary: ButtonStyle.Secondary,
  success: ButtonStyle.Success,
  danger: ButtonStyle.Danger,
  link: ButtonStyle.Link,
} as const;

type ModalAction = Extract<PluginAction, { type: 'modal' }>;
type Row = NonNullable<MessageBody['components']>[number];

@Injectable()
export class PluginRenderService {
  customId(pluginId: string, id: string): string {
    return `${pluginComponentPrefix}:${pluginId}:${id}`;
  }

  parseCustomId(customId: string): { pluginId: string; id: string } | null {
    const match = /^plg:([a-z0-9-]{1,32}):(.+)$/.exec(customId);
    return match?.[1] && match[2] ? { pluginId: match[1], id: match[2] } : null;
  }

  /**
   * Every plugin message is Components V2, plain text included, because Discord never lets a
   * message go back to the classic format: a plugin that answered with a card and later updates the
   * message with plain text would otherwise be refused. `edit` clears what the classic format had.
   * Throws a `CapabilityError` when Discord would refuse the message, which the schema can't see.
   */
  message(pluginId: string, body: MessageBody, options: { edit?: boolean } = {}) {
    const cards = (body.embeds ?? []).map(
      (e): Card => ({
        title: e.title,
        url: e.url,
        description: e.description,
        fields: e.fields?.map(({ name, value }) => ({ name, value })),
        author: e.author?.name,
        authorIcon: e.author?.iconUrl,
        footer: e.footer?.text,
        image: e.image,
        thumbnail: e.thumbnail,
        timestamp: e.timestamp ? new Date(e.timestamp) : undefined,
      }),
    );
    const layout = {
      text: body.content || undefined,
      rows: (body.components ?? []).map((row) => this.row(pluginId, row)),
    };
    try {
      return {
        ...(options.edit ? cardEdit(cards, layout) : cardMessage(cards, layout)),
        // The bot posts plugin text on members' behalf; it never pings anyone.
        allowedMentions: { parse: [] },
      };
    } catch (error) {
      if (!(error instanceof CardError)) throw error;
      throw new CapabilityError(error.reason, error.message);
    }
  }

  modal(pluginId: string, modal: ModalAction): ModalBuilder {
    return new ModalBuilder()
      .setCustomId(this.customId(pluginId, modal.id))
      .setTitle(modal.title)
      .addLabelComponents(
        ...modal.fields.map((field) => {
          const input = new TextInputBuilder()
            .setCustomId(field.id)
            .setStyle(field.style === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
            .setRequired(field.required);
          if (field.placeholder) input.setPlaceholder(field.placeholder);
          if (field.value) input.setValue(field.value);
          if (field.minLength !== undefined) input.setMinLength(field.minLength);
          if (field.maxLength !== undefined) input.setMaxLength(field.maxLength);
          return new LabelBuilder().setLabel(field.label).setTextInputComponent(input);
        }),
      );
  }

  private row(pluginId: string, row: Row): ActionRowBuilder<MessageActionRowComponentBuilder> {
    const components = row.map((c): MessageActionRowComponentBuilder => {
      if (c.type === 'button') {
        const button = new ButtonBuilder().setStyle(buttonStyles[c.style]);
        if (c.label) button.setLabel(c.label);
        if (c.emoji) button.setEmoji(c.emoji);
        if (c.disabled) button.setDisabled(true);
        if (c.url) button.setURL(c.url);
        else if (c.id) button.setCustomId(this.customId(pluginId, c.id));
        return button;
      }
      const id = this.customId(pluginId, c.id);
      const menu =
        c.menu === 'user'
          ? new UserSelectMenuBuilder()
          : c.menu === 'role'
            ? new RoleSelectMenuBuilder()
            : c.menu === 'channel'
              ? new ChannelSelectMenuBuilder()
              : new StringSelectMenuBuilder().addOptions(
                  (c.options ?? []).map((o) => ({
                    label: o.label,
                    value: o.value,
                    description: o.description,
                    emoji: o.emoji,
                    default: o.default,
                  })),
                );
      menu.setCustomId(id);
      if (c.placeholder) menu.setPlaceholder(c.placeholder);
      if (c.min !== undefined) menu.setMinValues(c.min);
      if (c.max !== undefined) menu.setMaxValues(c.max);
      if (c.disabled) menu.setDisabled(true);
      return menu;
    });
    return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(components);
  }
}
