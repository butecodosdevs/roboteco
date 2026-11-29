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
// Never touch the real decision log: this check writes activations on purpose.
const statePath = join(tmpdir(), `roboteco-plugin-state-${process.pid}.json`);
process.env.ROBOTECO_PLUGIN_STATE_PATH = statePath;

const { inject } = await import('@/core');
// Registers the capabilities `kv` and `levels.read`: the plugin declares them, and the engine
// refuses a permission nobody provides.
await import('@/app.module');
const { PluginRegistryService } = await import('@/modules/plugins/plugin-registry.service');
const { PluginStateService } = await import('@/modules/plugins/plugin-state.service');

// The registry the image ships: installed, with the permissions it asks for.
const registryPath = join(tmpdir(), `roboteco-registry-${process.pid}.json`);
writeFileSync(
  registryPath,
  `${JSON.stringify(
    {
      plugins: [
        // Absolute: the registry resolves `wasm` relative to its own directory, and this one
        // lives in tmp.
        {
          id: 'hello',
          wasm: join(process.cwd(), 'plugins/dist/hello.wasm'),
          permissions: ['kv', 'levels.read'],
        },
      ],
    },
    null,
    2,
  )}\n`,
);

const registry = inject(PluginRegistryService);
const state = inject(PluginStateService);

after(async () => {
  await registry.unloadAll();
  rmSync(statePath, { force: true });
  rmSync(registryPath, { force: true });
});

test('a plugin that arrives with a deploy stays off until someone turns it on', async () => {
  // The whole point: the registry is a file in the image, so a deploy rewrote it — and with it any
  // activation written into it, which is why a freshly deployed plugin used to be running.
  await registry.loadAll(registryPath, () => false);
  assert.equal(registry.get('hello'), undefined, 'installed is not the same as enabled');
  assert.equal(registry.command('hello'), undefined, 'its commands are not registered');

  const listed = await registry.definitions(registryPath);
  assert.deepEqual(
    listed.map((plugin) => [plugin.id, plugin.enabled]),
    [['hello', false]],
    'the panel is told it is off',
  );

  state.set('hello', true);
  await registry.loadAll(registryPath, () => false);
  assert.ok(registry.get('hello'), 'turning it on loads it');
  assert.ok(registry.command('hello'), 'and registers its command');

  state.set('hello', false);
  await registry.reload(registryPath, () => false);
  assert.equal(registry.get('hello'), undefined, 'turning it off unloads it');
  assert.equal(registry.command('hello'), undefined, 'and takes its command away');

  assert.equal((await registry.definitions(registryPath))[0]?.enabled, false);
});
