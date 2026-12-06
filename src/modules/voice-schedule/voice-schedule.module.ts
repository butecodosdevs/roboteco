import { GatewayIntentBits } from 'discord.js';
import { inject, Module, type OnGuildRemove } from '@/core';
import { VoiceScheduleCommand } from './commands/voiceschedule/voiceschedule.command';
import { PlayVoiceJob } from './jobs/play-voice.job';
import { VoiceScheduleService } from './voice-schedule.service';

@Module({
  intents: [GatewayIntentBits.GuildVoiceStates],
  commands: [VoiceScheduleCommand],
  jobs: [PlayVoiceJob],
})
export class VoiceScheduleModule implements OnGuildRemove {
  private readonly schedules = inject(VoiceScheduleService);

  onGuildRemove(guildId: string) {
    return this.schedules.purgeGuild(guildId);
  }
}
