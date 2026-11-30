import type { ResolvedModule } from './module';

let registered: ResolvedModule[] = [];
let commandNames = new Set<string>();

export function registerModules(modules: ResolvedModule[]): void {
  registered = modules;
}

export async function purgeGuildData(guildId: string): Promise<void> {
  for (const { instance } of registered) await instance.onGuildRemove?.(guildId);
}

export async function eraseUserData(userId: string, guildId?: string): Promise<void> {
  const failures: unknown[] = [];
  for (const { instance } of registered) {
    // Every module gets its turn even after one fails; the member asked for all of
    // it, and a half-erase reported as success is worse than an error.
    try {
      await instance.onUserErase?.(userId, guildId);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) throw new AggregateError(failures, 'User erase failed');
}

export function registerCommandNames(names: Iterable<string>): void {
  commandNames = new Set(names);
}

export function isBuiltInCommand(name: string): boolean {
  return commandNames.has(name);
}
