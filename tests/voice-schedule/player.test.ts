import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { mock, test } from 'node:test';
import { AudioPlayerStatus, VoiceConnectionStatus } from '@discordjs/voice';
import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { voiceApi } from '@/modules/voice-schedule/voice-player.service';
import { deleteObject, putObject } from '@/storage';
import { uniqueGuildId } from '../plugins/fakes';

test('the ten-second cutoff stops playback, then destroys the connection on Idle', async () => {
  const guildId = uniqueGuildId();
  const storageKey = `voice-schedule/${guildId}/long.wav`;
  const body = await readFile(new URL('../fixtures/voice-schedule/audio-11s.wav', import.meta.url));
  await putObject(storageKey, body, 'audio/wav');

  const connection = new EventEmitter() as EventEmitter & {
    state: { status: string };
    subscribe: (player: unknown) => void;
    destroy: () => void;
  };
  let destroyed = false;
  connection.state = { status: VoiceConnectionStatus.Ready };
  connection.subscribe = () => undefined;
  connection.destroy = () => {
    destroyed = true;
    connection.state = { status: VoiceConnectionStatus.Destroyed };
  };

  const player = new EventEmitter() as EventEmitter & {
    stopCalls: unknown[][];
    play: (resource: unknown) => void;
    stop: (...args: unknown[]) => void;
  };
  player.stopCalls = [];
  player.play = () => {
    player.emit(
      'stateChange',
      { status: AudioPlayerStatus.Buffering },
      { status: AudioPlayerStatus.Playing },
    );
  };
  player.stop = (...args: unknown[]) => {
    player.stopCalls.push(args);
  };

  mock.method(
    voiceApi,
    'joinVoiceChannel',
    mock.fn(() => connection as never),
  );
  mock.method(
    voiceApi,
    'createAudioPlayer',
    mock.fn(() => player as never),
  );
  mock.method(
    voiceApi,
    'createAudioResource',
    mock.fn(() => ({
      playStream: new EventEmitter(),
    })),
  );

  const channel = {
    id: '400000000000000901',
    type: 2,
    members: {
      some: (predicate: (member: { user: { bot: boolean } }) => boolean) =>
        predicate({ user: { bot: false } }),
    },
    permissionsFor: () =>
      new PermissionsBitField([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
      ]),
  };
  const guild = {
    id: guildId,
    channels: { cache: new Map([[channel.id, channel]]) },
    members: { me: {} },
    voiceAdapterCreator: () => ({
      sendPayload: () => true,
      destroy: () => undefined,
    }),
  };
  const client = { guilds: { cache: new Map([[guildId, guild]]) } };
  const schedule = {
    id: 901,
    guildId,
    channelId: channel.id,
    storageKey,
  };

  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { VoicePlayerService } = await import('@/modules/voice-schedule/voice-player.service');
    const result = await new VoicePlayerService().play(client as never, schedule as never);

    assert.equal(result.outcome, 'started');
    assert.ok(body.byteLength > 0);
    assert.equal(player.stopCalls.length, 0);
    assert.equal(destroyed, false);

    mock.timers.tick(10_000);
    await Promise.resolve();

    assert.deepEqual(player.stopCalls, [[true]]);
    assert.equal(destroyed, false);

    player.emit(
      'stateChange',
      { status: AudioPlayerStatus.Playing },
      { status: AudioPlayerStatus.Idle },
    );
    assert.equal(destroyed, true);
  } finally {
    mock.timers.reset();
    mock.restoreAll();
    await deleteObject(storageKey);
  }
});
