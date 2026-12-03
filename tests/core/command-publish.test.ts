import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { SlashCommandBuilder } from 'discord.js';
import { eq, inArray } from 'drizzle-orm';
import { closeCache } from '@/cache';
import { config } from '@/config';
import { Command, Module, publishCommands, resolveApp } from '@/core';
import { closeDb, db, schema } from '@/db';
import { CustomCommandsModule } from '@/modules/custom-commands/custom-commands.module';
import { uniqueGuildId } from '../plugins/fakes';

const scopes: string[] = [];

after(async () => {
  const rows = scopes.map((id) => `${config.clientId}:${id}`);
  await db.delete(schema.commandPublishes).where(inArray(schema.commandPublishes.scope, rows));
  await db.delete(schema.customCommands).where(inArray(schema.customCommands.guildId, scopes));
  await closeDb();
  await closeCache();
});

function scope(): string {
  const id = uniqueGuildId();
  scopes.push(id);
  return id;
}

// Test-only commands and modules are applied as plain decorator calls, as in metrics.test.ts.
const context = {} as ClassDecoratorContext;
const decorate = <T>(
  decorator: (target: never, context: ClassDecoratorContext) => void,
  target: T,
) => {
  decorator(target as never, context);
  return target;
};

/** An app with one `/probe` command, whose description stands for "what this deploy ships". */
function appWith(description: string) {
  const ProbeCommand = decorate(
    Command({ data: new SlashCommandBuilder().setName('probe').setDescription(description) }),
    class {
      async execute() {}
    },
  );
  return resolveApp(decorate(Module({ commands: [ProbeCommand] }), class {}));
}

/** Discord's bulk overwrite: records each request and answers with ids, like the real endpoint. */
function fakeDiscord(fail = false) {
  const puts: { route: string; names: string[] }[] = [];
  return {
    puts,
    rest: {
      put: async (route: string, options?: { body?: unknown }) => {
        if (fail) throw new Error('503 Service Unavailable');
        const body = (options?.body ?? []) as { name: string }[];
        puts.push({ route, names: body.map((command) => command.name) });
        const registered = body.map((command, index) => ({
          id: `${route}:${index}`,
          name: command.name,
          type: 1,
        }));
        // Discord lets a context menu share a slash command's name; its id must not be taken.
        return [...registered, { id: `${route}:menu`, name: 'rules', type: 3 }];
      },
    } as any,
  };
}

test('a boot publishes once, and the next boot with the same commands sends nothing', async () => {
  const guildId = scope();
  const discord = fakeDiscord();
  const app = appWith('v1');

  const first = await publishCommands(app, { onlyIfChanged: true, guildId, rest: discord.rest });
  assert.equal(first.published, true);
  assert.equal(discord.puts.length, 1);
  assert.ok(discord.puts[0]?.route.endsWith(`/guilds/${guildId}/commands`));
  assert.deepEqual(discord.puts[0]?.names, ['probe']);

  const second = await publishCommands(appWith('v1'), {
    onlyIfChanged: true,
    guildId,
    rest: discord.rest,
  });
  assert.equal(second.published, false, 'an identical list is not sent again');
  assert.equal(discord.puts.length, 1);
});

test('a deploy that changes a command publishes on the next boot, once', async () => {
  const guildId = scope();
  const discord = fakeDiscord();
  await publishCommands(appWith('v1'), { onlyIfChanged: true, guildId, rest: discord.rest });

  const changed = await publishCommands(appWith('v2'), {
    onlyIfChanged: true,
    guildId,
    rest: discord.rest,
  });
  assert.equal(changed.published, true, 'a new description is a different list');
  assert.equal(discord.puts.length, 2);

  await publishCommands(appWith('v2'), { onlyIfChanged: true, guildId, rest: discord.rest });
  assert.equal(discord.puts.length, 2, 'and it is not sent again after that');
});

test('a failed publish is not recorded, so the next boot tries again', async () => {
  const guildId = scope();
  await assert.rejects(
    publishCommands(appWith('v1'), { onlyIfChanged: true, guildId, rest: fakeDiscord(true).rest }),
  );
  const [row] = await db
    .select()
    .from(schema.commandPublishes)
    .where(eq(schema.commandPublishes.scope, `${config.clientId}:${guildId}`));
  assert.equal(row, undefined, 'nothing claims the list reached Discord');

  const discord = fakeDiscord();
  const retry = await publishCommands(appWith('v1'), {
    onlyIfChanged: true,
    guildId,
    rest: discord.rest,
  });
  assert.equal(retry.published, true);
  assert.equal(discord.puts.length, 1);
});

test("a server's custom commands go out with its publish and keep the ids Discord gave them", async () => {
  const guildId = scope();
  await db.insert(schema.customCommands).values({
    guildId,
    name: 'rules',
    response: 'Be nice.',
    description: 'Server rules',
    commandId: 'stale',
    createdBy: 'u1',
  });
  const discord = fakeDiscord();
  await publishCommands(resolveApp(CustomCommandsModule), { guildId, rest: discord.rest });

  const sent = discord.puts[0]?.names ?? [];
  assert.ok(
    sent.includes('rules'),
    'a guild publish replaces every command, so it must carry this',
  );
  assert.ok(sent.includes('customcommand'), 'next to the built-in ones');
  const [saved] = await db
    .select()
    .from(schema.customCommands)
    .where(eq(schema.customCommands.guildId, guildId));
  const route = discord.puts[0]?.route ?? '';
  assert.equal(saved?.commandId, `${route}:${sent.indexOf('rules')}`);
});
