import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApi, ERROR_KEYS } from './api';

const jsonResponse = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const deps = (calls: { unauthorized: string[] }) => ({
  onUnauthorized: (m: string) => calls.unauthorized.push(m),
  describeError: (raw: string) => (ERROR_KEYS[raw] ? `translated:${ERROR_KEYS[raw]}` : raw),
  messages: { expired: 'sessao expirada', off: 'bot desligado' },
});

test('a 401 reports the expired session and throws the same message', async () => {
  const calls = { unauthorized: [] as string[] };
  const api = createApi({
    ...deps(calls),
    fetchImpl: async () => jsonResponse(401, { error: 'unauthorized' }),
  });

  await assert.rejects(api('/api/panel'), { message: 'sessao expirada' });
  // The screen has to change before the caller reacts, or the throw swallows it.
  assert.deepEqual(calls.unauthorized, ['sessao expirada']);
});

test('a known error code is translated, not surfaced raw', async () => {
  const calls = { unauthorized: [] as string[] };
  const api = createApi({
    ...deps(calls),
    fetchImpl: async () => jsonResponse(400, { error: 'not_loaded' }),
  });

  await assert.rejects(api('/api/panel'), {
    message: 'translated:err.notLoaded',
  });
  assert.equal(calls.unauthorized.length, 0);
});

test('an unknown error code passes its raw text through', async () => {
  const calls = { unauthorized: [] as string[] };
  const api = createApi({
    ...deps(calls),
    fetchImpl: async () => jsonResponse(400, { error: 'brand_new_code' }),
  });

  await assert.rejects(api('/api/panel'), { message: 'brand_new_code' });
});

test('503 without a code reads as "bot is down", not as HTTP 503', async () => {
  const calls = { unauthorized: [] as string[] };
  const api = createApi({
    ...deps(calls),
    fetchImpl: async () => jsonResponse(503, null),
  });

  await assert.rejects(api('/api/panel'), { message: 'bot desligado' });
});

test('a body sends a JSON content-type and a GET sends neither', async () => {
  const calls = { unauthorized: [] as string[] };
  const seen: { method?: string; headers?: Record<string, string>; body?: unknown }[] = [];
  const api = createApi({
    ...deps(calls),
    fetchImpl: async (_input, init) => {
      seen.push({
        method: init?.method,
        headers: init?.headers as Record<string, string>,
        body: init?.body,
      });
      return jsonResponse(200, { ok: true });
    },
  });

  await api('/api/panel/plugins/x', { method: 'PUT', body: { enabled: true } });
  await api('/api/panel');

  assert.equal(seen[0]?.method, 'PUT');
  assert.deepEqual(seen[0]?.headers, { 'content-type': 'application/json' });
  assert.equal(seen[0]?.body, JSON.stringify({ enabled: true }));

  assert.equal(seen[1]?.method, 'GET');
  assert.equal(seen[1]?.headers, undefined);
  assert.equal(seen[1]?.body, undefined);
});
