/**
 * Finds command names typed into bot text. Discord shows every user the command names in their own
 * language, so a typed `/antiraid desbloquear` is only runnable for some readers; messages carry
 * `{/antiraid unlock}` instead, which `t()` renders as a mention. Used by `lint-command-refs.ts`.
 */

export interface CommandNode {
  name: string;
  name_localizations?: Partial<Record<string, string | null>> | null;
  type?: number;
  options?: readonly CommandNode[];
}

export interface CommandPaths {
  /** Every path as some locale types it, mapped to its `en-US` path. */
  typed: Map<string, string>;
  /** Top-level names in every locale: a typed reference starts with one of these. */
  roots: Set<string>;
  canonical: Set<string>;
}

export interface Problem {
  line: number;
  message: string;
}

const subcommand = 1;
const group = 2;

export function commandPaths(commands: readonly CommandNode[], locales: string[]): CommandPaths {
  const paths: CommandPaths = { typed: new Map(), roots: new Set(), canonical: new Set() };
  const nameIn = (node: CommandNode, locale: string) =>
    node.name_localizations?.[locale] ?? node.name;
  const walk = (node: CommandNode, typed: string[][], canonical: string[]) => {
    const here = typed.map((path, i) => [...path, nameIn(node, locales[i] ?? '')]);
    const en = [...canonical, node.name];
    paths.canonical.add(en.join(' '));
    for (const path of [[...canonical, node.name], ...here]) {
      paths.typed.set(path.join(' '), en.join(' '));
      if (path.length === 1 && path[0]) paths.roots.add(path[0]);
    }
    for (const option of node.options ?? []) {
      if (option.type === subcommand || option.type === group) walk(option, here, en);
    }
  };
  for (const command of commands)
    walk(
      command,
      locales.map(() => []),
      [],
    );
  return paths;
}

export function stringLiterals(source: string): { text: string; line: number }[] {
  const found: { text: string; line: number }[] = [];
  let line = 1;
  let i = 0;
  // A `/` after one of these (or at the start) opens a regex literal rather than dividing.
  let regexAllowed = true;
  while (i < source.length) {
    const c = source[i] as string;
    const next = source[i + 1];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      for (; i < stop; i++) if (source[i] === '\n') line++;
      continue;
    }
    if (c === '/' && regexAllowed) {
      let inClass = false;
      for (i++; i < source.length && source[i] !== '\n'; i++) {
        const r = source[i];
        if (r === '\\') i++;
        else if (r === '[') inClass = true;
        else if (r === ']') inClass = false;
        else if (r === '/' && !inClass) break;
      }
      i++;
      regexAllowed = false;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const start = line;
      let text = '';
      for (i++; i < source.length && source[i] !== c; i++) {
        if (source[i] === '\\') {
          text += source[i + 1] ?? '';
          i++;
          continue;
        }
        if (source[i] === '\n') line++;
        text += source[i];
      }
      i++;
      found.push({ text, line: start });
      regexAllowed = false;
      continue;
    }
    if (!/\s/.test(c)) regexAllowed = /[(,=:[!&|?{};+\-*%<>~^]/.test(c);
    i++;
  }
  return found;
}

/** `/name` typed out, where `name` is a command in any locale; `{/path}` is the allowed form. */
const typedReference = /(?<![\p{L}\d_:/.{-])\/([\p{L}\d_-]+)((?: [\p{L}\d_-]+){0,2})/gu;
const placeholder = /\{\/([^}]*)\}/g;

export function findProblems(text: string, paths: CommandPaths): string[] {
  const problems: string[] = [];
  for (const match of text.matchAll(typedReference)) {
    const root = match[1] as string;
    if (!paths.roots.has(root)) continue;
    const words = [root, ...(match[2] ?? '').trim().split(' ').filter(Boolean)];
    let en = paths.typed.get(root) as string;
    let typed = root;
    for (let n = words.length; n > 0; n--) {
      const candidate = words.slice(0, n).join(' ');
      const hit = paths.typed.get(candidate);
      if (hit) {
        en = hit;
        typed = candidate;
        break;
      }
    }
    problems.push(
      `"/${typed}" is a typed command name, which only works for readers whose Discord is in that language. Write {/${en}}.`,
    );
  }
  for (const match of text.matchAll(placeholder)) {
    const path = (match[1] ?? '').trim();
    if (!paths.canonical.has(path)) {
      problems.push(`{/${path}} is not a command. Use the en-US path, e.g. {/antiraid unlock}.`);
    }
  }
  return problems;
}
