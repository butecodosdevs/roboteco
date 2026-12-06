import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { eq } from 'drizzle-orm';
import '@/app.module';
import { closeCache } from '@/cache';
import { CommandHandler } from '@/core/command';
import { closeDb, db, schema } from '@/db';
import { VoiceScheduleCommand } from '@/modules/voice-schedule/commands/voiceschedule/voiceschedule.command';
import { maxAudioBytes } from '@/modules/voice-schedule/voice-schedule.service';
import { cardText } from '../card-text';
import { fakeServer } from '../plugins/fakes';

const created: string[] = [];
const handler = new CommandHandler(VoiceScheduleCommand);

after(async () => {
  for (const guildId of created) {
    await db.delete(schema.voiceSchedules).where(eq(schema.voiceSchedules.guildId, guildId));
  }
  await closeDb();
  await closeCache();
});

function call(
  s: ReturnType<typeof fakeServer>,
  subcommand: string,
  values: Record<string, unknown>,
) {
  const replies: { content?: string; components?: unknown[] }[] = [];
  const state = { deferred: false };
  const interaction = {
    inCachedGuild: () => true,
    guildId: s.guild.id,
    guild: s.guild,
    client: s.guild.client,
    user: { id: '200000000000000400' },
    locale: 'en-US',
    memberPermissions: new PermissionsBitField([PermissionFlagsBits.ManageGuild]),
    options: {
      getSubcommandGroup: () => null,
      getSubcommand: () => subcommand,
      getString: (name: string) => values[name] ?? null,
      getChannel: (name: string) => values[name] ?? null,
      getAttachment: (name: string) => values[name] ?? null,
      getInteger: (name: string) => values[name] ?? null,
    },
    reply: async (payload: { content?: string; components?: unknown[] }) => {
      replies.push(payload);
      return payload;
    },
    deferReply: async () => {
      state.deferred = true;
    },
    editReply: async (payload: { content?: string; components?: unknown[] }) => {
      replies.push(payload);
      return payload;
    },
  };
  return { interaction: interaction as never, replies, state };
}

function voiceChannel(s: ReturnType<typeof fakeServer>) {
  const channel = s.channel('400000000000000400');
  channel.toString = () => `<#${channel.id}>`;
  return channel;
}

test('add refuses a non-audio attachment before downloading or saving anything', async () => {
  const s = fakeServer();
  created.push(s.guild.id);
  const { interaction, replies, state } = call(s, 'add', {
    channel: voiceChannel(s),
    time: '08:30',
    audio: {
      contentType: 'application/pdf',
      name: 'rules.pdf',
      size: 2048,
      url: 'http://127.0.0.1:1/rules.pdf',
    },
  });

  await handler.handle(interaction);

  assert.equal(state.deferred, false);
  assert.equal(replies.length, 1);
  const reply = replies[0];
  assert.ok(reply);
  assert.ok(reply.components?.length);
  const rows = await db
    .select()
    .from(schema.voiceSchedules)
    .where(eq(schema.voiceSchedules.guildId, s.guild.id));
  assert.equal(rows.length, 0);
});

test('add refuses when the bot cannot speak in the chosen channel', async () => {
  const s = fakeServer();
  created.push(s.guild.id);
  const channel = voiceChannel(s);
  const { interaction, replies, state } = call(s, 'add', {
    channel,
    time: '08:30',
    audio: {
      contentType: 'audio/mpeg',
      name: 'intro.mp3',
      size: 1024,
      url: 'http://127.0.0.1:1/intro.mp3',
    },
  });

  await handler.handle(interaction);

  assert.equal(state.deferred, false);
  assert.equal(replies.length, 1);
  const reply = replies[0];
  assert.ok(reply);
  assert.ok(reply.components?.length);
  const rows = await db
    .select()
    .from(schema.voiceSchedules)
    .where(eq(schema.voiceSchedules.guildId, s.guild.id));
  assert.equal(rows.length, 0);
});

test('add refuses an attachment over the size limit before downloading or creating a row', async () => {
  const s = fakeServer();
  created.push(s.guild.id);
  const { interaction, replies, state } = call(s, 'add', {
    channel: voiceChannel(s),
    time: '08:30',
    audio: {
      contentType: 'audio/mpeg',
      name: 'too-large.mp3',
      size: maxAudioBytes + 1,
      url: 'http://127.0.0.1:1/too-large.mp3',
    },
  });

  await handler.handle(interaction);

  assert.equal(state.deferred, false);
  const reply = replies[0];
  assert.ok(reply);
  const text = cardText(reply);
  assert.match(text, new RegExp(String(maxAudioBytes)));
  assert.match(text, new RegExp(String(maxAudioBytes + 1)));
  const rows = await db
    .select()
    .from(schema.voiceSchedules)
    .where(eq(schema.voiceSchedules.guildId, s.guild.id));
  assert.equal(rows.length, 0);
});
