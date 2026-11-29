import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Injectable } from '@/core';

/**
 * Which plugins the operator turned on or off.
 *
 * `plugins/registry.json` is in the image, so a deploy replaces it: what is installed and what a
 * plugin may do lives there, and the decision to run it lives here, on the volume.
 */
@Injectable()
export class PluginStateService {
  private cache: Map<string, boolean> | null = null;

  // Overridable so tests write to a throwaway file instead of the real decision log.
  private readonly path = process.env.ROBOTECO_PLUGIN_STATE_PATH ?? 'panel/plugins.json';

  /** Undefined when the panel never touched this plugin, which counts as off. */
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
