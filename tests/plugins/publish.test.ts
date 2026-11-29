import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';

// A throwaway on/off file, set before the imports read it: never the real panel/plugins.json.
const statePath = join(tmpdir(), `roboteco-publish-state-${process.pid}.json`);
process.env.ROBOTECO_PLUGIN_STATE_PATH = statePath;

const { closeCache } = await import('@/cache');
const { commandSet, inject } = await import('@/core');
const { closeDb } = await import('@/db');
await import('@/app.module');
const { PluginRegistryService } = await import('@/modules/plugins/plugin-registry.service');
const { PluginStateService } = await import('@/modules/plugins/plugin-state.service');
const { PluginsModule } = await import('@/modules/plugins/plugins.module');

const registry = inject(PluginRegistryService);
const example = resolve('plugins/registry.example.json');
inject(PluginStateService).set('hello', true);

after(async () => {
  await registry.unloadAll();
  rmSync(statePath, { force: true });
  await closeDb();
  await closeCache();
});

const app = (plugins: InstanceType<typeof PluginsModule>) =>
  ({
    commands: { keys: () => [], map: () => [] },
    contextMenus: { map: () => [] },
    modules: [{ instance: plugins }],
  }) as any;

test('publishing from the running bot lists its plugins and leaves them loaded', async () => {
  await registry.loadAll(example);
  const hello = registry.get('hello');
  assert.ok(hello, 'the example registry loads hello');

  const names = (await commandSet(app(new PluginsModule()), null)).map((c) => c.name);
  assert.ok(names.includes('hello'), "a loaded plugin's commands are in the list");
  assert.equal(registry.get('hello'), hello, 'the live instance was not reloaded or unloaded');
  assert.ok(registry.command('hello'), 'and still answers its command');
});

test('publishing from the CLI loads plugins for the list, then unloads them', async () => {
  await registry.unloadAll();
  const plugins = new PluginsModule();
  // The CLI reads the default registry; this file can only point it at the example one.
  const original = registry.loadAll.bind(registry);
  registry.loadAll = (_path, reserved) => original(example, reserved);
  try {
    const names = (await commandSet(app(plugins), null)).map((c) => c.name);
    assert.ok(names.includes('hello'));
  } finally {
    registry.loadAll = original;
  }
  assert.equal(registry.get('hello'), undefined, 'nothing stays loaded in a one-shot process');
});
