/**
 * Rules for text the bot sends, checked on every string literal in `src/` by `lint-text.ts`.
 *
 * Command names: Discord shows every user the command names in their own language, so a typed
 * `/antiraid desbloquear` is only runnable for some readers; messages carry `{/antiraid unlock}`
 * instead, which `t()` renders as a mention.
 *
 * Layout symbols: lines, arrows, bullets, middle dots and dashes fake a layout that Components V2
 * gives for real (separators, sections, new lines), and read badly in other fonts.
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
    const children = (node.options ?? []).filter(
      (option) => option.type === subcommand || option.type === group,
    );
    // Only a command that runs is clickable: `{/moderation log}` would render as raw text.
    if (children.length === 0) paths.canonical.add(en.join(' '));
    for (const path of [[...canonical, node.name], ...here]) {
      paths.typed.set(path.join(' '), en.join(' '));
      if (path.length === 1 && path[0]) paths.roots.add(path[0]);
    }
    for (const option of children) walk(option, here, en);
  };
  for (const command of commands)
    walk(
      command,
      locales.map(() => []),
      [],
    );
  return paths;
}

// After these words a `/` starts a regex literal; after any other word it divides.
const regexKeywords = new Set([
  'return',
  'typeof',
  'case',
  'do',
  'else',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'instanceof',
  'yield',
  'await',
]);
const escapes: Record<string, string> = { n: '\n', t: '\t', r: '\r' };

export function stringLiterals(source: string): { text: string; line: number }[] {
  const found: { text: string; line: number }[] = [];
  let line = 1;
  let i = 0;

  const escaped = () => {
    const c = source[i + 1] ?? '';
    // `'\u2192'` is an arrow on screen, so it is decoded before the rules see it.
    const code =
      c === 'x' ? /^x([\da-f]{2})/i : c === 'u' ? /^u(?:\{([\da-f]+)\}|([\da-f]{4}))/i : null;
    const hit = code?.exec(source.slice(i + 1, i + 12));
    if (hit) {
      i += 1 + hit[0].length;
      return String.fromCodePoint(Number.parseInt((hit[1] ?? hit[2]) as string, 16));
    }
    i += 2;
    if (c === '\n') line++;
    return escapes[c] ?? c;
  };

  const quoted = (quote: string) => {
    const start = line;
    let text = '';
    for (i++; i < source.length && source[i] !== quote && source[i] !== '\n'; ) {
      if (source[i] === '\\') text += escaped();
      else text += source[i++];
    }
    if (source[i] === quote) i++;
    found.push({ text, line: start });
  };

  const template = () => {
    const start = line;
    let text = '';
    for (i++; i < source.length && source[i] !== '`'; ) {
      const c = source[i] as string;
      if (c === '\\') text += escaped();
      else if (c === '$' && source[i + 1] === '{') {
        i += 2;
        code(true);
        // The value is unknown: a letter keeps it from reading as the start of a `/command`.
        text += 'x';
      } else {
        if (c === '\n') line++;
        text += c;
        i++;
      }
    }
    i++;
    found.push({ text, line: start });
  };

  const regex = () => {
    let inClass = false;
    for (i++; i < source.length && source[i] !== '\n'; i++) {
      const r = source[i];
      if (r === '\\') i++;
      else if (r === '[') inClass = true;
      else if (r === ']') inClass = false;
      else if (r === '/' && !inClass) break;
    }
    i++;
    while (i < source.length && /[a-z]/.test(source[i] as string)) i++;
  };

  /** Code until the end, or until the `}` closing a template's `${`. */
  const code = (insideTemplate: boolean) => {
    let depth = 0;
    let regexAllowed = true;
    let word = '';
    while (i < source.length) {
      const c = source[i] as string;
      const next = source[i + 1];
      if (/[\p{L}\d_$]/u.test(c)) {
        word += c;
        i++;
        continue;
      }
      if (word) {
        regexAllowed = regexKeywords.has(word);
        word = '';
      }
      if (c === '\n') {
        line++;
        i++;
      } else if (c === '/' && next === '/') {
        while (i < source.length && source[i] !== '\n') i++;
      } else if (c === '/' && next === '*') {
        const end = source.indexOf('*/', i + 2);
        const stop = end === -1 ? source.length : end + 2;
        for (; i < stop; i++) if (source[i] === '\n') line++;
      } else if (c === '/' && regexAllowed) {
        regex();
        regexAllowed = false;
      } else if (c === "'" || c === '"') {
        quoted(c);
        regexAllowed = false;
      } else if (c === '`') {
        template();
        regexAllowed = false;
      } else {
        if (c === '{') depth++;
        if (c === '}') {
          if (depth === 0 && insideTemplate) {
            i++;
            return;
          }
          depth--;
        }
        if ((c === '+' || c === '-') && next === c) {
          // `i++ / 2` divides; a prefix `++x` is followed by a word, which resets this anyway.
          regexAllowed = false;
          i += 2;
          continue;
        }
        if (!/\s/.test(c)) regexAllowed = /[(,=:[!&|?{};+\-*%<>~^]/.test(c);
        i++;
      }
    }
  };

  code(false);
  return found;
}

/** `/name` typed out, where `name` is a command in any locale; `{/path}` is the allowed form. */
const typedReference =
  /(?<![\p{L}\d_:/.{-])\/([\p{L}\d_-]+)(?![\p{L}\d_/-])((?: [\p{L}\d_-]+){0,2})/gu;
const placeholder = /\{\/([^}]*)\}/g;

export function findCommandNames(text: string, paths: CommandPaths): string[] {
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
    const path = match[1] ?? '';
    if (!paths.canonical.has(path)) {
      problems.push(
        `{/${path}} is not a command that runs. Use the full en-US path, e.g. {/antiraid unlock}.`,
      );
    }
  }
  return problems;
}

const layoutSymbols: { pattern: RegExp; what: string; instead: string }[] = [
  {
    pattern: /[\u2500-\u257F]/gu,
    what: 'a box-drawing line',
    instead: 'a Separator component or a new line',
  },
  {
    // Followed by U+FE0F the same code point is an emoji (➡️ ↩️), which is allowed.
    pattern:
      /[\u2190-\u21FF\u27F0-\u27FF\u2900-\u297F\u2794\u2798-\u27AF\u27B1-\u27BE](?!\uFE0F)/gu,
    what: 'an arrow',
    instead: 'wording such as "from X to Y"',
  },
  {
    pattern: /[\u2022\u2023\u2043\u25AA\u25AB\u25E6](?!\uFE0F)/gu,
    what: 'a bullet',
    instead: 'a Markdown list ("- item") or one line each',
  },
  {
    pattern: /[\u00B7\u0387\u2219\u22C5\u30FB]/gu,
    what: 'a middle dot',
    instead: 'a comma, a colon or a new line',
  },
  {
    pattern: /[\u2012-\u2015]/gu,
    what: 'a dash',
    instead: 'a comma, a colon or parentheses',
  },
];

export function findLayoutSymbols(text: string): string[] {
  const problems: string[] = [];
  for (const { pattern, what, instead } of layoutSymbols) {
    for (const [symbol] of text.matchAll(pattern)) {
      problems.push(`"${symbol}" is ${what}, which fakes layout in bot text. Use ${instead}.`);
    }
  }
  return problems;
}
