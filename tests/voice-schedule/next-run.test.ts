import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  allDays,
  isValidTimezone,
  nextRunAt,
  parseDays,
  parseTime,
  parseTimes,
} from '@/modules/voice-schedule/voice-schedule.service';

const base = {
  times: [18 * 60],
  daysOfWeek: allDays,
  timezone: 'America/Sao_Paulo',
};
const at = (iso: string) => new Date(iso);

test('the next run is later today when the time has not passed yet', () => {
  assert.equal(
    nextRunAt(base, at('2026-01-05T12:00:00Z')).toISOString(),
    '2026-01-05T21:00:00.000Z',
  );
});

test('a time that already passed rolls over to tomorrow', () => {
  assert.equal(
    nextRunAt(base, at('2026-01-05T22:00:00Z')).toISOString(),
    '2026-01-06T21:00:00.000Z',
  );
});

test('a run is always strictly after the starting instant', () => {
  assert.equal(
    nextRunAt(base, at('2026-01-05T21:00:00Z')).toISOString(),
    '2026-01-06T21:00:00.000Z',
  );
});

test('only the configured weekdays match, and a missed weekday waits a week', () => {
  const weekdays = { ...base, times: [9 * 60], daysOfWeek: [3, 5] };
  assert.equal(
    nextRunAt(weekdays, at('2026-01-06T12:00:00Z')).toISOString(),
    '2026-01-07T12:00:00.000Z',
  );

  const mondays = { ...base, daysOfWeek: [1] };
  assert.equal(
    nextRunAt(mondays, at('2026-01-05T22:00:00Z')).toISOString(),
    '2026-01-12T21:00:00.000Z',
  );
});

test('the wall clock follows the schedule time zone, not the server time zone', () => {
  const tokyo = { ...base, times: [8 * 60], timezone: 'Asia/Tokyo' };
  assert.equal(
    nextRunAt(tokyo, at('2026-01-05T12:00:00Z')).toISOString(),
    '2026-01-05T23:00:00.000Z',
  );
});

test('summer time uses the offset in force on that day', () => {
  const newYork = { ...base, times: [9 * 60], timezone: 'America/New_York' };
  assert.equal(
    nextRunAt(newYork, at('2026-03-08T00:00:00Z')).toISOString(),
    '2026-03-08T13:00:00.000Z',
  );
});

test('a time skipped by the spring forward moves to the next matching day', () => {
  const gap = { ...base, times: [2 * 60 + 30], timezone: 'America/New_York' };
  assert.equal(
    nextRunAt(gap, at('2026-03-08T00:00:00Z')).toISOString(),
    '2026-03-09T06:30:00.000Z',
  );
});

test('a time that happens twice in the fall back uses the first occurrence', () => {
  const overlap = { ...base, times: [1 * 60 + 30], timezone: 'America/New_York' };
  assert.equal(
    nextRunAt(overlap, at('2026-11-01T00:00:00Z')).toISOString(),
    '2026-11-01T05:30:00.000Z',
  );
});

test('time parsing accepts 24-hour values and rejects anything else', () => {
  assert.equal(parseTime('00:00'), 0);
  assert.equal(parseTime('23:59'), 23 * 60 + 59);
  for (const input of ['24:00', '8:30', '08:60', '0830', '']) {
    assert.equal(parseTime(input), undefined, input);
  }
});

test('multiple times are sorted, deduplicated and limited to 24 entries', () => {
  assert.deepEqual(parseTimes('18:00,08:00,12:00,08:00'), [8 * 60, 12 * 60, 18 * 60]);
  assert.equal(
    parseTimes(
      Array.from({ length: 25 }, (_, index) => `${String(index % 24).padStart(2, '0')}:00`).join(
        ',',
      ),
    ),
    undefined,
  );
  assert.equal(parseTimes('08:00,invalid'), undefined);
});

test('the next run chooses the next time on the same day', () => {
  assert.equal(
    nextRunAt(
      { ...base, times: [8 * 60, 12 * 60, 18 * 60] },
      at('2026-01-05T14:00:00Z'),
    ).toISOString(),
    '2026-01-05T15:00:00.000Z',
  );
});

test('day parsing accepts ISO weekdays, a comma list and the every-day star', () => {
  assert.deepEqual(parseDays('*'), allDays);
  assert.deepEqual(parseDays(null), allDays);
  assert.deepEqual(parseDays('5,1,3'), [1, 3, 5]);
  for (const input of ['0', '8', '1,0', 'monday']) {
    assert.equal(parseDays(input), undefined, input);
  }
});

test('time zone names are checked against the runtime database', () => {
  assert.equal(isValidTimezone('America/Sao_Paulo'), true);
  assert.equal(isValidTimezone('UTC'), true);
  assert.equal(isValidTimezone('Mars/Olympus'), false);
  assert.equal(isValidTimezone(''), false);
});
