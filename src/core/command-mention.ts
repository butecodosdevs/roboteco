import { ApplicationCommandOptionType, Locale } from 'discord.js';
import type { PublishedCommand } from './module';

interface CommandNode {
  name: string;
  name_localizations?: Partial<Record<string, string | null>> | null;
  type?: number;
  options?: readonly CommandNode[];
}

// Framework registries, like `lifecycle`: filled once at boot and after each publish.
let tree = new Map<string, CommandNode>();
let ids = new Map<string, string>();

export function registerCommandTree(commands: readonly CommandNode[]): void {
  tree = new Map(commands.map((command) => [command.name, command]));
}

export function rememberCommandIds(registered: readonly PublishedCommand[]): void {
  // Context menus may share a slash command's name, and only slash commands are mentionable.
  const slash = registered.filter((command) => (command.type ?? 1) === 1);
  ids = new Map(slash.map(({ name, id }) => [name, id]));
}

const nested = (node: CommandNode, name: string) =>
  node.options?.find(
    (option) =>
      option.name === name &&
      (option.type === ApplicationCommandOptionType.Subcommand ||
        option.type === ApplicationCommandOptionType.SubcommandGroup),
  );

/** The command, group and subcommand along an `en-US` path, or null when it doesn't exist. */
function walk(path: string): CommandNode[] | null {
  const [root, ...rest] = path.split(' ');
  let node = root ? tree.get(root) : undefined;
  if (!node) return null;
  const chain = [node];
  for (const name of rest) {
    node = nested(node, name);
    if (!node) return null;
    chain.push(node);
  }
  return chain;
}

/** `/antiraid desbloquear`: the path as typed by someone whose Discord is in `locale`. */
export function commandText(path: string, locale: string): string {
  const chain = walk(path);
  if (!chain) return `/${path}`;
  const names = chain.map((node) =>
    locale === Locale.EnglishUS ? node.name : (node.name_localizations?.[locale] ?? node.name),
  );
  return `/${names.join(' ')}`;
}

/**
 * A clickable mention that every reader's client shows in their own language. Until Discord's ids
 * are known (before the first publish, or in a process that never logged in), the typed name in
 * the message's language.
 */
export function commandMention(path: string, locale: string): string {
  const id = ids.get(path.split(' ')[0] ?? '');
  return id && walk(path) ? `</${path}:${id}>` : commandText(path, locale);
}
