import {
  inject,
  Module,
  type OnCommandDeploy,
  type OnGuildRemove,
  type PublishedCommand,
} from '@/core';
import { CustomcommandCommand } from './commands/customcommand/customcommand.command';
import { CustomCommandsService } from './custom-commands.service';
import { InteractionCreateEvent } from './events/interaction-create.event';

@Module({ commands: [CustomcommandCommand], events: [InteractionCreateEvent] })
export class CustomCommandsModule implements OnGuildRemove, OnCommandDeploy {
  private readonly commands = inject(CustomCommandsService);

  onGuildRemove(guildId: string) {
    return this.commands.purgeGuild(guildId);
  }

  // A guild-scoped publish replaces every command in that server, these included.
  async deployCommands(_builtIn: ReadonlySet<string>, guildId: string | null) {
    if (!guildId) return [];
    const saved = await this.commands.list(guildId);
    return saved.map(({ name, description }) => ({ name, description }));
  }

  async onCommandsPublished(registered: PublishedCommand[], guildId: string | null) {
    if (guildId) await this.commands.rememberIds(guildId, registered);
  }
}
