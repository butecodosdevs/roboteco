import type { PublishResult, RegisteredCommand } from '@/core';
import { Injectable } from '@/core';

/**
 * What the bot publishes, as the panel needs it: the full catalog to list commands, the built-in
 * names to tell them from plugin ones, and which module decorated each one so the panel can group.
 *
 * `core` computes this at boot (it already resolves the module graph) and hands it over through the
 * gateway; the panel keeps no module-level copy.
 */
@Injectable()
export class PanelCatalogService {
  private catalog: RegisteredCommand[] = [];
  private builtIn = new Set<string>();
  private owners: Record<string, string> = {};
  private publisher: (() => Promise<PublishResult>) | null = null;

  describe(input: {
    catalog: RegisteredCommand[];
    builtIn: string[];
    owners: Record<string, string>;
    publish: () => Promise<PublishResult>;
  }): void {
    this.catalog = input.catalog;
    this.builtIn = new Set(input.builtIn);
    this.owners = input.owners;
    this.publisher = input.publish;
  }

  /** Publishes through core, so the panel and the boot sync send the same list. */
  publish(): Promise<PublishResult> {
    if (!this.publisher) throw new Error('not_booted');
    return this.publisher();
  }

  commands(): RegisteredCommand[] {
    return this.catalog;
  }

  names(): string[] {
    return [...this.builtIn];
  }

  isBuiltIn(name: string): boolean {
    return this.builtIn.has(name);
  }

  ownerOf(name: string): string | undefined {
    return this.owners[name];
  }
}
