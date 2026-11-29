import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  type Client,
  type InteractionReplyOptions,
  MessageFlags,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  type RESTPostAPIContextMenuApplicationCommandsJSONBody,
} from 'discord.js';
import { t } from '@/i18n';
import type { PublishResult } from './command-publish';

/** A slash command or a context menu, as Discord needs it to be registered. */
export type RegisteredCommand =
  | RESTPostAPIChatInputApplicationCommandsJSONBody
  | RESTPostAPIContextMenuApplicationCommandsJSONBody;

/**
 * The single seam between core and the panel feature.
 *
 * `core` must never import a feature module, and the panel both serves HTTP and knows which
 * built-in commands exist. So core owns the shape of the seam, the panel module registers an
 * implementation of it, and everything core needs — the request handler, the session check, the
 * disabled-command gate, the usage counter — goes through here instead of through an import.
 */
export interface PanelGateway {
  /** Answers `/api/panel/*`. Writes the response; returns false when the panel is off. */
  handle(
    client: Client,
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
    body: unknown,
  ): Promise<boolean>;
  /** Answers `/api/auth/*` (Better Auth owns those paths) and reports whether it did. */
  handleAuth(request: IncomingMessage, response: ServerResponse): Promise<boolean>;
  /** True when the panel's toggle list turns this command off. */
  isDisabled(command: string): boolean;
  /** Counts one command run for the panel's charts. Fire-and-forget by contract. */
  recordUsage(guildId: string, command: string, userId: string, source: 'builtin' | 'plugin'): void;
  /** What the bot publishes, so the panel can group and translate it. */
  describe(input: {
    catalog: RegisteredCommand[];
    builtIn: string[];
    owners: Record<string, string>;
    /** Publishes the full command list to Discord, the same way the boot sync does. */
    publish: () => Promise<PublishResult>;
  }): void;
}

// A framework registry like the injector's: core can't import the panel, so the panel registers
// itself here when its module loads.
let gateway: PanelGateway | undefined;

export function registerPanelGateway(next: PanelGateway): void {
  gateway = next;
}

/** Undefined when the panel module isn't loaded. */
export const panelGateway = (): PanelGateway | undefined => gateway;

/** The reply for a command the panel turned off, or null when it is on. */
export function refuseDisabled(
  name: string,
  interaction: { locale: string; reply(options: InteractionReplyOptions): Promise<unknown> },
): Promise<unknown> | null {
  if (!panelGateway()?.isDisabled(name)) return null;
  return interaction.reply({
    content: t(interaction.locale, 'errors.commandDisabled'),
    flags: MessageFlags.Ephemeral,
  });
}
