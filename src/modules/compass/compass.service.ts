import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@/core';

/**
 * The bot's whole conversation with the Python service, and the invite it mints.
 *
 * Three things live here because they are one contract with
 * `services/political-compass`: the invite format, the HMAC envelope, and the
 * addresses of the two routes the bot calls.
 *
 * The invite is signed rather than random, in both directions:
 *
 * - **Signed** so the page cannot invent a guild. Without it the test would have to be
 *   told which server and member it belongs to in the request body, and anyone could
 *   file a test against anyone.
 * - **Deterministic** so `/compasso-politico` run twice returns the same link, and the
 *   same test row continues where it stopped. That is why there is no lookup route.
 */
@Injectable()
export class CompassService {
  /** Trailing slash off: the paths below start with one. */
  private readonly url = process.env.COMPASS_URL?.replace(/\/$/, '');
  private readonly inviteSecret = process.env.COMPASS_INVITE_SECRET;
  private readonly publicUrl = (process.env.COMPASS_PUBLIC_URL ?? '').replace(/\/$/, '');

  get available(): boolean {
    return Boolean(this.url && this.inviteSecret && this.publicUrl);
  }

  /** The page the member opens. `t` is the signed invite. */
  link(ids: { guildId: string; userId: string; channelId: string }): string | null {
    if (!this.inviteSecret) return null;
    return `${this.publicUrl}/?t=${encodeURIComponent(this.invite(this.inviteSecret, ids))}`;
  }

  /** The spectator page for a share token. `null` when the feature is unconfigured. */
  watchLink(token: string | undefined): string | null {
    if (!token || !this.publicUrl) return null;
    return `${this.publicUrl}/watch.html?t=${encodeURIComponent(token)}`;
  }

  /**
   * `base64url(guild_id:user_id:channel_id) . base64url(hmac_sha256(body))`, byte for
   * byte what `invite.py` verifies. `channel_id` is in the token because the sharing
   * message goes to the channel where the command was run, even if the member opens
   * the link somewhere else.
   */
  invite(secret: string, ids: { guildId: string; userId: string; channelId: string }): string {
    const body = Buffer.from(`${ids.guildId}:${ids.userId}:${ids.channelId}`, 'utf8').toString(
      'base64url',
    );
    const mac = createHmac('sha256', secret).update(body).digest('base64url');
    return `${body}.${mac}`;
  }

  /** What `/privacy delete` reaches: the member's tests, and any link into them. */
  async erase(guildId: string | undefined, userId: string): Promise<void> {
    if (!this.url || !this.inviteSecret) return;
    await this.post('/erase', { guild_id: guildId ?? null, user_id: userId });
  }

  /**
   * `/compasso-politico` calls this before handing the link over: the invite never
   * changes and the claim cookie expires, so without it a member who cleared cookies
   * could never get back into their own test.
   */
  async reclaim(ids: { guildId: string; userId: string; channelId: string }): Promise<void> {
    if (!this.url || !this.inviteSecret) return;
    await this.post('/reclaim', {
      edit_token: this.invite(this.inviteSecret, ids),
    });
  }

  /** `onGuildRemove`: every test filed in a server the bot no longer belongs to. */
  async eraseGuild(guildId: string): Promise<void> {
    if (!this.url || !this.inviteSecret) return;
    await this.post('/erase', { guild_id: guildId, user_id: null });
  }

  /** Signed with the invite secret: one shared key is enough, and less to rotate. */
  private async post(path: '/erase' | '/reclaim', payload: Record<string, unknown>) {
    const body = JSON.stringify(payload);
    const { signature, timestamp } = sign(this.inviteSecret as string, body);
    const response = await fetch(`${this.url}/political/api${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-compass-signature': signature,
        'x-compass-timestamp': timestamp,
      },
      body,
      signal: AbortSignal.timeout(5_000),
    });
    // Not swallowed: a delete that did not happen must not be reported as done.
    if (!response.ok) throw new Error(`compass ${path} answered ${response.status}`);
  }
}

/** Both sides must agree: the tolerance is what bounds a replayed request. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

const sign = (secret: string, body: string, timestamp = String(Math.floor(Date.now() / 1000))) => ({
  signature: createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex'),
  timestamp,
});

/**
 * The bot's half of the service→bot webhook. The timestamp is *inside* the signature,
 * which is what bounds replay without a nonce table to prune.
 */
export function verifyWebhook(
  secret: string,
  headers: { signature?: string | undefined; timestamp?: string | undefined },
  rawBody: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const { signature, timestamp } = headers;
  if (!signature || !timestamp) return false;
  const sent = Number(timestamp);
  if (!Number.isFinite(sent)) return false;
  // Absolute difference, so a clock slightly ahead of ours is refused the same way.
  if (Math.abs(nowSeconds - sent) > WEBHOOK_TOLERANCE_SECONDS) return false;

  const given = Buffer.from(signature, 'utf8');
  const expected = Buffer.from(sign(secret, rawBody, timestamp).signature, 'utf8');
  // Length first: `timingSafeEqual` throws on a mismatch instead of returning false.
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const webhookSecret = (): string | undefined => process.env.BOT_WEBHOOK_SECRET;
