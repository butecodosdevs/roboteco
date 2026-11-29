import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { after, test } from 'node:test';
import { closeCache } from '@/cache';
import { commandSet, inject } from '@/core';
import { closeDb } from '@/db';
import '@/app.module';
import { PluginRegistryService } from '@/modules/plugins/plugin-registry.service';
import { PluginsModule } from '@/modules/plugins/plugins.module';

const registry = inject(PluginRegistryService);
const example = resolve('plugins/registry.example.json');

after(async () => {
  await registry.unloadAll();
  await closeDb();
  await closeCache();
});

const app = (plugins: PluginsModule) =>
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
