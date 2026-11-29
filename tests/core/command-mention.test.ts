import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { inArray } from 'drizzle-orm';
import { AppModule } from '@/app.module';
import { closeCache } from '@/cache';
import { publishCommands, resolveApp } from '@/core';
import { commandMention, registerCommandTree } from '@/core/command-mention';
import { closeDb, db, schema } from '@/db';
import { setCommandRenderer, t } from '@/i18n';
import { uniqueGuildId } from '../plugins/fakes';

const scopes: string[] = [];
after(async () => {
  await db.delete(schema.commandPublishes).where(inArray(schema.commandPublishes.scope, scopes));
  await closeDb();
  await closeCache();
});

// What `bootstrap` does before logging in.
const app = resolveApp(AppModule);
const commands = app.commands.map((command) => command.toJSON());
registerCommandTree(commands);
setCommandRenderer(commandMention);

function ptBR(...path: string[]): string {
  let nodes = commands as { name: string; name_localizations?: any; options?: any[] }[];
  const names: string[] = [];
  for (const name of path) {
    const node = nodes.find((n) => n.name === name);
    assert.ok(node, `${name} exists`);
    names.push(node.name_localizations?.['pt-BR'] ?? node.name);
    nodes = node.options ?? [];
  }
  return `/${names.join(' ')}`;
}

test('before Discord gave ids, a message names the command as its own language types it', () => {
  assert.ok(t('en-US', 'antiraid.replies.locked').includes('/antiraid unlock'));
  assert.ok(t('pt-BR', 'antiraid.replies.locked').includes(ptBR('antiraid', 'unlock')));
  assert.ok(
    t('pt-BR', 'logs.replies.ignoreFull', { max: 50 }).includes(
      ptBR('moderation', 'log', 'unignore'),
    ),
    'a grouped subcommand uses every level of the translation',
  );
  assert.ok(
    t('es-ES', 'antiraid.replies.locked').includes('/antiraid unlock'),
    'a locale without translations falls back to en-US for the name too',
  );
});

test('after a publish, every language gets the same clickable mention with its id', async () => {
  const guildId = uniqueGuildId();
  scopes.push(guildId);
  const given = new Map<string, string>();
  const rest = {
    put: async (_route: string, options?: { body?: unknown }) =>
      ((options?.body ?? []) as { name: string }[]).map((command, index) => {
        given.set(command.name, `9000${index}`);
        return { id: `9000${index}`, name: command.name };
      }),
  } as any;
  await publishCommands(app, { guildId, rest });
  const mention = `</antiraid unlock:${given.get('antiraid')}>`;

  assert.ok(t('en-US', 'antiraid.replies.locked').includes(mention));
  assert.ok(t('pt-BR', 'antiraid.replies.locked').includes(mention));
  assert.ok(!t('pt-BR', 'antiraid.replies.locked').includes(ptBR('antiraid', 'unlock')));
  const welcome = t('pt-BR', 'tempVoice.welcome', { user: '<@1>' });
  assert.equal(welcome.match(/<\/voice [a-z]+:\d+>/g)?.length, 7, 'all seven voice shortcuts');
});
