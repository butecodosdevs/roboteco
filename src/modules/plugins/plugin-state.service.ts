import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Injectable } from '@/core';

/**
 * Which plugins the operator turned on or off.
 *
 * `plugins/registry.json` comes from the image: it says what is *installed* and which permissions
 * it gets, and a deploy replaces it. The decision to run a plugin is not a file the image ships —
 * it is the operator's, so it lives in `panel/` on the volume. Without that split, activating a
 * plugin lasted until the next deploy, and a plugin arriving with a deploy arrived running.
 */
@Injectable()
export class PluginStateService {
  private cache: Map<string, boolean> | null = null;

  // Overridable so tests write to a throwaway file instead of the real decision log.
  private readonly path = process.env.ROBOTECO_PLUGIN_STATE_PATH ?? 'panel/plugins.json';

  /** Undefined when the panel never touched this plugin, so the registry's default applies. */
  enabled(id: string): boolean | undefined {
    return this.load().get(id);
  }

  set(id: string, enabled: boolean): void {
    const state = this.load();
    state.set(id, enabled);
    const body = `${JSON.stringify({ enabled: Object.fromEntries(state) }, null, 2)}\n`;
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.tmp`;
    writeFileSync(temporary, body, { mode: 0o600 });
    renameSync(temporary, this.path);
  }

  private load(): Map<string, boolean> {
    if (this.cache) return this.cache;
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.path, 'utf8'));
      const enabled = (parsed as { enabled?: unknown })?.enabled;
      const entries = enabled && typeof enabled === 'object' ? Object.entries(enabled) : [];
      this.cache = new Map(
        entries.filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'),
      );
    } catch {
      this.cache = new Map();
    }
    return this.cache;
  }
}
