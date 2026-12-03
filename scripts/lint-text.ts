import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  type CommandNode,
  commandPaths,
  findCommandNames,
  findLayoutSymbols,
  stringLiterals,
} from './text-rules';

// `src/config.ts` validates the environment at import. Nothing here connects to anything, so the
// same placeholders CI uses let `pnpm lint` run without a `.env`.
process.env.DISCORD_TOKEN ??= 'x';
process.env.DISCORD_CLIENT_ID ??= 'x';
process.env.DATABASE_URL ??= 'postgres://lint:lint@localhost:5432/lint';
process.env.S3_ENDPOINT ??= 'http://localhost:3900';
process.env.S3_ACCESS_KEY_ID ??= 'x';
process.env.S3_SECRET_ACCESS_KEY ??= 'x';
process.env.S3_BUCKET ??= 'x';

const { resolveApp } = await import('@/core');
const { AppModule } = await import('@/app.module');

const root = resolve(import.meta.dirname, '..');
const commands = resolveApp(AppModule).commands.map((command) => command.toJSON() as CommandNode);
const locales = [
  ...new Set(commands.flatMap((command) => Object.keys(command.name_localizations ?? {}))),
];
const paths = commandPaths(commands, locales);

function* files(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.name.endsWith('.ts')) yield path;
  }
}

let count = 0;
for (const file of files(join(root, 'src'))) {
  for (const literal of stringLiterals(readFileSync(file, 'utf8'))) {
    for (const message of [
      ...findCommandNames(literal.text, paths),
      ...findLayoutSymbols(literal.text),
    ]) {
      count++;
      console.error(`${relative(root, file)}:${literal.line}: ${message}`);
    }
  }
}
if (count > 0) {
  console.error(`\n${count} problem(s) in bot text. See docs/concepts/i18n.md#text-style.`);
  process.exit(1);
}
console.log(`Bot text OK (${paths.canonical.size} command paths checked).`);
process.exit(0);
