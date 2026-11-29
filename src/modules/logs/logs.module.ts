import { GatewayIntentBits, Partials } from 'discord.js';
import {
  ensureScheduled,
  inject,
  Module,
  type OnGuildRemove,
  type OnReady,
  type OnUserErase,
} from '@/core';
import { LogDetailsButton } from './components/log-details.button';
import { ChannelCreateEvent } from './events/channel-create.event';
import { ChannelDeleteEvent } from './events/channel-delete.event';
import { ChannelUpdateEvent } from './events/channel-update.event';
import { GuildBanAddEvent } from './events/guild-ban-add.event';
import { GuildBanRemoveEvent } from './events/guild-ban-remove.event';
import { GuildMemberAddEvent } from './events/guild-member-add.event';
import { GuildMemberRemoveEvent } from './events/guild-member-remove.event';
import { GuildMemberUpdateEvent } from './events/guild-member-update.event';
import { MessageDeleteEvent } from './events/message-delete.event';
import { MessageBulkDeleteEvent } from './events/message-delete-bulk.event';
import { MessageUpdateEvent } from './events/message-update.event';
import { RoleCreateEvent } from './events/role-create.event';
import { RoleDeleteEvent } from './events/role-delete.event';
import { RoleUpdateEvent } from './events/role-update.event';
import { VoiceStateUpdateEvent } from './events/voice-state-update.event';
import { PurgeLogDetailsJob, purgeIntervalMs } from './jobs/purge-log-details.job';
import { LogDetailsService } from './log-details.service';

@Module({
  intents: [
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildVoiceStates,
  ],
  partials: [Partials.Message, Partials.Channel, Partials.GuildMember],
  components: [LogDetailsButton],
  jobs: [PurgeLogDetailsJob],
  events: [
    MessageUpdateEvent,
    MessageDeleteEvent,
    MessageBulkDeleteEvent,
    GuildMemberAddEvent,
    GuildMemberRemoveEvent,
    GuildMemberUpdateEvent,
    GuildBanAddEvent,
    GuildBanRemoveEvent,
    ChannelCreateEvent,
    ChannelDeleteEvent,
    ChannelUpdateEvent,
    RoleCreateEvent,
    RoleDeleteEvent,
    RoleUpdateEvent,
    VoiceStateUpdateEvent,
  ],
})
export class LogsModule implements OnReady, OnGuildRemove, OnUserErase {
  private readonly details = inject(LogDetailsService);

  onReady() {
    return ensureScheduled(PurgeLogDetailsJob, new Date(Date.now() + purgeIntervalMs), {});
  }

  onGuildRemove(guildId: string) {
    return this.details.purgeGuild(guildId);
  }

  onUserErase(userId: string, guildId?: string) {
    return this.details.purgeUser(userId, guildId);
  }
}
