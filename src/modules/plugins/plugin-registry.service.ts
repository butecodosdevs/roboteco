import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { config } from '@/config';
import { Injectable, inject, isBuiltInCommand } from '@/core';
import { logger, reportError } from '@/logger';
import { type LoadedPlugin, PluginEngineService } from './plugin-engine.service';
import type {
  PluginCommandSpec,
  PluginContextMenuSpec,
  PluginEvent,
} from './plugin-manifest.service';
import { PluginStateService } from './plugin-state.service';

export interface PluginCommandEntry {
  plugin: LoadedPlugin;
  spec: PluginCommandSpec;
}

export interface PluginMenuEntry {
  plugin: LoadedPlugin;
  spec: PluginContextMenuSpec;
}

const menuKey = (type: 'user' | 'message', name: string) => `${type}:${name}`;

/**
 * What is installed, and with which permissions. Whether it *runs* is `PluginStateService`: this
 * file is in the image, so a decision written into it would not survive a deploy.
 */
const registrySchema = z.object({
  plugins: z.array(
    z.object({
      id: z.string().regex(/^[a-z0-9-]{1,32}$/),
      wasm: z.string(),
      permissions: z.array(z.string()).default([]),
      allowedHosts: z.array(z.string()).optional(),
    }),
  ),
});

export const registryPath = resolve(config.pluginRegistry);
export type PluginDefinitionEntry = z.infer<typeof registrySchema>['plugins'][number];
/** A definition plus the operator's decision; `enabled` defaults to off. */
export type PluginEntry = PluginDefinitionEntry & { enabled: boolean };

@Injectable()
export class PluginRegistryService {
  private readonly engine = inject(PluginEngineService);
  private readonly state = inject(PluginStateService);
  private readonly loaded = new Map<string, LoadedPlugin>();
  private readonly commands = new Map<string, PluginCommandEntry>();
  private readonly menus = new Map<string, PluginMenuEntry>();
  /** Why a definition that is on disk did not become a loaded plugin, for the panel card. */
  private readonly failed = new Map<string, string>();
  private live = false;

  async definitions(path = registryPath): Promise<PluginEntry[]> {
    const raw = await readFile(path, 'utf8').catch(() => null);
    if (!raw) return [];
    return registrySchema
      .parse(JSON.parse(raw))
      .plugins.map((plugin) => ({ ...plugin, enabled: this.state.enabled(plugin.id) ?? false }));
  }

  async loadAll(
    path = registryPath,
    reserved: (name: string) => boolean = isBuiltInCommand,
  ): Promise<void> {
    this.failed.clear();
    this.live = true;
    const raw = await readFile(path, 'utf8').catch(() => null);
    if (raw === null) {
      logger.warn({ registry: path }, 'Plugin registry not found; check PLUGIN_REGISTRY');
      return;
    }
    const { plugins } = registrySchema.parse(JSON.parse(raw));
    // An empty registry is a valid setup, so say so: otherwise plugin commands just never appear.
    if (plugins.length === 0) {
      logger.info({ registry: path }, 'No plugins installed in the registry');
      return;
    }
    for (const definition of plugins) {
      // Off unless the operator turned it on: a plugin arriving with a deploy starts stopped.
      if (this.state.enabled(definition.id) !== true) continue;
      const wasm = resolve(path, '../..', definition.wasm);
      try {
        this.add(await this.engine.load({ ...definition, wasm }), reserved);
      } catch (error) {
        // A missing build is a setup step, not a bug: point at the fix instead of reporting a stack.
        // The panel still gets the reason, which is what its card shows.
        this.failed.set(definition.id, error instanceof Error ? error.message : String(error));
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          logger.warn(
            { plugin: definition.id, wasm },
            'Plugin not built yet; run pnpm plugins:build',
          );
          continue;
        }
        reportError(error, { plugin: definition.id }, 'Plugin failed to load');
      }
    }
  }

  async reload(
    path = registryPath,
    reserved: (name: string) => boolean = isBuiltInCommand,
  ): Promise<void> {
    await this.unloadAll();
    await this.loadAll(path, reserved);
  }

  failure(id: string): string | undefined {
    return this.failed.get(id);
  }

  add(plugin: LoadedPlugin, reserved: (name: string) => boolean = isBuiltInCommand): void {
    const taken = [
      ...plugin.commands
        .map((spec) => spec.name)
        .filter((name) => reserved(name) || this.commands.has(name))
        .map((name) => `/${name}`),
      ...plugin.contextMenus
        .filter((m) => reserved(m.name) || this.menus.has(menuKey(m.type, m.name)))
        .map((m) => `${m.type} menu "${m.name}"`),
    ];
    if (taken.length > 0) {
      void plugin.instance.close().catch(() => undefined);
      throw new Error(`Plugin ${plugin.id} declares names that already exist: ${taken.join(', ')}`);
    }
    this.loaded.set(plugin.id, plugin);
    for (const spec of plugin.commands) this.commands.set(spec.name, { plugin, spec });
    for (const spec of plugin.contextMenus)
      this.menus.set(menuKey(spec.type, spec.name), { plugin, spec });
  }

  menu(type: 'user' | 'message', name: string): PluginMenuEntry | undefined {
    return this.menus.get(menuKey(type, name));
  }

  subscribers(event: PluginEvent): LoadedPlugin[] {
    return this.all().filter((plugin) => plugin.events.includes(event));
  }

  command(name: string): PluginCommandEntry | undefined {
    return this.commands.get(name);
  }

  get(id: string): LoadedPlugin | undefined {
    return this.loaded.get(id);
  }

  /** True between `loadAll` and `unloadAll`, so a publish knows whether to load plugins itself. */
  isLive(): boolean {
    return this.live;
  }

  all(): LoadedPlugin[] {
    return [...this.loaded.values()];
  }

  async unloadAll(): Promise<void> {
    for (const plugin of this.loaded.values()) await plugin.instance.close().catch(() => undefined);
    this.loaded.clear();
    this.commands.clear();
    this.menus.clear();
    this.live = false;
  }
}
