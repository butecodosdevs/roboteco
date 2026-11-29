import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

process.env.DATABASE_URL ??= 'postgres://roboteco:roboteco@localhost:5432/roboteco';
process.env.S3_ENDPOINT ??= 'http://localhost:3900';
process.env.S3_ACCESS_KEY_ID ??= 'x';
process.env.S3_SECRET_ACCESS_KEY ??= 'x';
process.env.S3_BUCKET ??= 'roboteco';
process.env.DISCORD_TOKEN ??= 'x';
process.env.DISCORD_CLIENT_ID ??= 'x';

// Both files are throwaway: this check writes activations on purpose, and the registry has to be
// the one under test instead of the shipped one. Set before any import, because `registryPath` and
// the config are resolved at module load.
const statePath = join(tmpdir(), `roboteco-plugin-state-${process.pid}.json`);
const registryPath = join(tmpdir(), `roboteco-registry-${process.pid}.json`);
process.env.ROBOTECO_PLUGIN_STATE_PATH = statePath;
process.env.PLUGIN_REGISTRY = registryPath;

// `hello` is installed with the permissions it asks for; `ghost` is an entry whose `.wasm` is not
// there, which is what a plugin added to the registry before its first build looks like.
const wasm = join(process.cwd(), 'plugins/dist/hello.wasm');
writeFileSync(
  registryPath,
  `${JSON.stringify(
    {
      plugins: [
        { id: 'hello', wasm, permissions: ['kv', 'levels.read'] },
        { id: 'ghost', wasm: join(tmpdir(), 'not-built.wasm'), permissions: [] },
      ],
    },
    null,
    2,
  )}\n`,
);

const { inject } = await import('@/core');
// Registers the capabilities `kv` and `levels.read`: the plugin declares them, and the engine
// refuses a permission nobody provides.
await import('@/app.module');
const { PluginPanelService } = await import('@/modules/plugins/plugin-panel.service');
const { PluginRegistryService } = await import('@/modules/plugins/plugin-registry.service');
const { PluginStateService } = await import('@/modules/plugins/plugin-state.service');

const registry = inject(PluginRegistryService);
const state = inject(PluginStateService);

after(async () => {
  await registry.unloadAll();
  rmSync(statePath, { force: true });
  rmSync(registryPath, { force: true });
});

test('a plugin that arrives with a deploy stays off until someone turns it on', async () => {
  await registry.loadAll();
  assert.equal(registry.get('hello'), undefined, 'installed is not the same as enabled');
  assert.equal(registry.command('hello'), undefined, 'its commands are not registered');

  const listed = await registry.definitions();
  assert.deepEqual(
    listed.map((plugin) => [plugin.id, plugin.enabled]),
    [
      ['hello', false],
      ['ghost', false],
    ],
    'the panel is told both are off',
  );

  state.set('hello', true);
  await registry.loadAll();
  assert.ok(registry.get('hello'), 'turning it on loads it');
  assert.ok(registry.command('hello'), 'and registers its command');

  state.set('hello', false);
  await registry.reload();
  assert.equal(registry.get('hello'), undefined, 'turning it off unloads it');
  assert.equal(registry.command('hello'), undefined, 'and takes its command away');

  assert.equal((await registry.definitions())[0]?.enabled, false);
});

test('enabling a plugin that does not load leaves it off instead of lying', async () => {
  // `ghost` has no `.wasm`: the panel used to save `enabled: true` first, then fail the publish with
  // `not_loaded`, so the card said "enabled" forever while nothing ran.
  const panel = inject(PluginPanelService);
  await assert.rejects(panel.update('ghost', { enabled: true }), /^Error: not_loaded: ghost$/);

  assert.equal(state.enabled('ghost'), false, 'the flag is rolled back');
  assert.equal(
    (await registry.definitions()).find((plugin) => plugin.id === 'ghost')?.enabled,
    false,
    'so the card reads it as off',
  );
});
