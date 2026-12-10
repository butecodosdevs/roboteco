import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  maxAudioProbeSeconds,
  parseFfprobeDuration,
} from '@/modules/voice-schedule/voice-schedule.service';

test('interprets a normal ffprobe duration', () => {
  assert.equal(parseFfprobeDuration('10.030000\n'), 10.03);
});

test('interprets the accepted probe-duration boundary without rounding it away', () => {
  assert.equal(parseFfprobeDuration(`${maxAudioProbeSeconds.toFixed(6)}\n`), maxAudioProbeSeconds);
});

test('rejects an empty ffprobe response', () => {
  assert.equal(parseFfprobeDuration(''), undefined);
});

test('rejects an unavailable ffprobe duration', () => {
  assert.equal(parseFfprobeDuration('N/A\n'), undefined);
});

test('rejects an invalid ffprobe response', () => {
  assert.equal(parseFfprobeDuration('not-a-duration\n'), undefined);
});
