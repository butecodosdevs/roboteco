import type { Client } from 'discord.js';
import { cache } from '@/cache';
import { inject, Module, type OnGuildRemove, type OnUserErase, registerRawRoute } from '@/core';
import { getGuildSettings } from '@/db';
import { t } from '@/i18n';
import { logger, reportError } from '@/logger';
import { CompassCommand } from './commands/compass/compass.command';
import { CompassService, verifyWebhook, webhookSecret } from './compass.service';

/** Where the posted watch message lives, as `channelId:messageId`. */
const watchKey = (testId: string) => `compass:watch:${testId}`;
/** A day is far longer than a test lasts; the key must outlive its message only. */
const watchTtlMs = 24 * 60 * 60 * 1000;

interface SharingPayload {
  test_id: string;
  guild_id?: string;
  user_id?: string;
  channel_id?: string;
  share_token?: string;
}

/**
 * The bot's side of the political compass. Two things, and only two:
 *
 * - `/compasso-politico` (`CompassCommand`) hands the member a private link;
 * - the service tells the bot when sharing starts and stops, so the bot posts or
 *   deletes the watch message in the channel where the command was run.
 *
 * The webhook is checked over the raw body — see `core/raw-route.ts` for why the
 * parsed one cannot be used — and an unverified request is a 401 with no side effect.
 */
@Module({ commands: [CompassCommand] })
export class CompassModule implements OnUserErase, OnGuildRemove {
  private readonly service = inject(CompassService);

  constructor() {
    registerRawRoute({
      method: 'POST',
      path: '/api/compass/webhook',
      handle: (client, request, response, raw) => this.webhook(client, request, response, raw),
    });
  }

  /** `/privacy delete`: the member's tests and every link into them, in the service. */
  async onUserErase(userId: string, guildId?: string): Promise<void> {
    await this.service.erase(guildId, userId);
  }

  /** The service holds per-server rows, so leaving the server has to reach them too. */
  async onGuildRemove(guildId: string): Promise<void> {
    await this.service.eraseGuild(guildId);
  }

  private async webhook(
    client: Client,
    request: { headers: Record<string, string | string[] | undefined> },
    response: { writeHead(status: number): { end(body?: string): void } },
    raw: string,
  ) {
    const secret = webhookSecret();
    const header = (name: string) => {
      const value = request.headers[name];
      return typeof value === 'string' ? value : undefined;
    };
    if (
      !secret ||
      !verifyWebhook(
        secret,
        { signature: header('x-compass-signature'), timestamp: header('x-compass-timestamp') },
        raw,
      )
    ) {
      // No reason on the wire: a verifier that explains itself helps the wrong side.
      response.writeHead(401).end();
      return;
    }

    let body: { event?: string; payload?: SharingPayload };
    try {
      body = JSON.parse(raw) as typeof body;
    } catch {
      response.writeHead(400).end();
      return;
    }

    const payload = body.payload;
    if (body.event === 'SharingEnabled' && payload) await this.post(client, payload);
    if (body.event === 'SharingDisabled' && payload) await this.remove(client, payload);
    // 204 either way once the signature holds: the service retries a non-2xx, and a
    // channel the bot cannot see is not something a retry will fix.
    response.writeHead(204).end();
  }

  private async post(client: Client, payload: SharingPayload): Promise<void> {
    const { guild_id: guildId, channel_id: channelId, user_id: userId } = payload;
    const link = this.service.watchLink(payload.share_token);
    if (!guildId || !channelId || !link) return;

    // An outbox retry after a lost response arrives with the same event: posting
    // again would leave a second message that `SharingDisabled` never deletes.
    const key = watchKey(payload.test_id);
    if (await cache.exists(key)) return;

    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isSendable()) return;

    const locale = (await getGuildSettings(guildId).catch(() => undefined))?.locale;
    const message = await channel
      .send({
        content: t(locale ?? 'en-US', 'compass.watchShared', {
          name: userId ? `<@${userId}>` : t(locale ?? 'en-US', 'compass.someone'),
          link,
        }),
        // Published on the member's behalf: the mention is a label, not a ping.
        allowedMentions: { parse: [] },
      })
      .catch(() => null);
    if (!message) return;
    await cache.set(key, `${channelId}:${message.id}`, 'PX', watchTtlMs);
  }

  private async remove(client: Client, payload: SharingPayload): Promise<void> {
    const key = watchKey(payload.test_id);
    const stored = await cache.getdel(key);
    if (!stored) return;

    const [channelId, messageId] = stored.split(':');
    if (!channelId || !messageId) return;
    const channel = await client.channels.fetch(channelId).catch(() => null);
    if (!channel?.isSendable()) return;
    try {
      await channel.messages.delete(messageId);
    } catch (error) {
      // Already gone is the common case and needs no alarm; anything else means the
      // watch message outlived the sharing it advertised.
      reportError(error, { test: payload.test_id, messageId }, 'Compass watch message');
    }
  }
}
