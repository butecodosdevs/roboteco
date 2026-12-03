import { createHash } from 'node:crypto';
import { REST, type RESTPostAPIApplicationCommandsJSONBody, Routes } from 'discord.js';
import { eq } from 'drizzle-orm';
import { config } from '@/config';
import { db, schema } from '@/db';
import { rememberCommandIds } from './command-mention';
import type { PublishedCommand, ResolvedApp } from './module';

export interface PublishResult {
  /** False when the list matched the last publish and nothing was sent. */
  published: boolean;
  commands: number;
  /** `global`, or the id of the server a guild-scoped publish replaced. */
  scope: string;
}

export interface PublishOptions {
  /** Skip the request when the list is the one Discord already has. */
  onlyIfChanged?: boolean;
  /** Defaults to `DISCORD_GUILD_ID`; null publishes globally. */
  guildId?: string | null;
  /** Stands in for Discord in tests. */
  rest?: Pick<REST, 'put'>;
}

const publishes = schema.commandPublishes;

/** Every command the bot registers: decorated ones plus what each module adds at deploy time. */
export async function commandSet(
  app: ResolvedApp,
  guildId: string | null,
): Promise<RESTPostAPIApplicationCommandsJSONBody[]> {
  const builtIn = new Set([...app.commands.keys(), ...app.contextMenus.map((menu) => menu.name)]);
  const body: RESTPostAPIApplicationCommandsJSONBody[] = [
    ...app.commands.map((command) => command.toJSON()),
    ...app.contextMenus.map((menu) => menu.toJSON()),
  ];
  for (const { instance } of app.modules) {
    body.push(...((await instance.deployCommands?.(builtIn, guildId)) ?? []));
  }
  // Discord ignores the order, so sorting keeps the hash from depending on module load order.
  return body.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

const key = (command: RESTPostAPIApplicationCommandsJSONBody) =>
  `${command.type ?? 1}:${command.name}`;

/** JSON with sorted keys and no undefined values, so equal lists always hash the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, inner]) => inner !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, inner]) => [name, canonical(inner)]),
  );
}

export function hashCommands(body: RESTPostAPIApplicationCommandsJSONBody[]): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(body)))
    .digest('hex');
}

/**
 * Replaces the command list in Discord with `commandSet`. The boot, the panel and
 * `pnpm deploy-commands` all publish through here, and each records the hash, so a boot only
 * sends a request when the list differs from the last one any of them sent.
 */
export async function publishCommands(
  app: ResolvedApp,
  options: PublishOptions = {},
): Promise<PublishResult> {
  const guildId = options.guildId === undefined ? (config.guildId ?? null) : options.guildId;
  const scope = guildId ?? 'global';
  // Per bot too: two applications sharing a database and a test server each need their own list.
  const row = `${config.clientId}:${scope}`;
  const body = await commandSet(app, guildId);
  const hash = hashCommands(body);

  if (options.onlyIfChanged) {
    const [last] = await db
      .select({ hash: publishes.hash })
      .from(publishes)
      .where(eq(publishes.scope, row));
    if (last?.hash === hash) return { published: false, commands: body.length, scope };
  }

  const rest = options.rest ?? new REST().setToken(config.token);
  const route = guildId
    ? Routes.applicationGuildCommands(config.clientId, guildId)
    : Routes.applicationCommands(config.clientId);
  const registered = (await rest.put(route, { body })) as PublishedCommand[];
  rememberCommandIds(registered);
  for (const { instance } of app.modules) {
    await instance.onCommandsPublished?.(registered, guildId);
  }

  // Recorded last: if the request or a hook failed, the next boot tries again.
  const publishedAt = new Date();
  await db
    .insert(publishes)
    .values({ scope: row, hash, commands: body.length, publishedAt })
    .onConflictDoUpdate({
      target: publishes.scope,
      set: { hash, commands: body.length, publishedAt },
    });
  return { published: true, commands: body.length, scope };
}
