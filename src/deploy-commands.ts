import { publishCommands, resolveApp } from '@/core';
import { closeDb } from '@/db';
import { AppModule } from './app.module';
import { logger } from './logger';

// The bot also publishes on boot when the list changed; this forces a publish without a restart.
const result = await publishCommands(resolveApp(AppModule));
await closeDb();
logger.info(result, 'Registered commands');
