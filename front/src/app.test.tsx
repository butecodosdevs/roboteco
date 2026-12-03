import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeServer } from '../test/server';
import { App } from './app';
import { DICT, type Lang } from './i18n';

const pt = DICT.pt;
let server: ReturnType<typeof fakeServer>;

beforeEach(() => {
  localStorage.setItem('lang', 'pt');
  delete document.documentElement.dataset.theme;
});
afterEach(() => {
  cleanup();
  mock.timers.reset();
  localStorage.clear();
});

async function open(options?: Parameters<typeof fakeServer>[0]) {
  server = fakeServer(options);
  globalThis.fetch = server.fetchImpl;
  render(<App />);
  // The topbar shows the bot only after the session and the server list arrived.
  if (options?.authenticated !== false && options?.guilds?.length !== 0)
    await screen.findByText(/leader of g0/);
}
const nav = (view: 'overview' | 'plugins' | 'commands' | 'settings' | 'about') =>
  fireEvent.click(
    within(screen.getByRole('navigation')).getByRole('link', {
      name: new RegExp(`^${pt[`nav.${view}`]}`),
    }),
  );
const setLang = (lang: Lang) =>
  fireEvent.change(screen.getByDisplayValue(/Português|English|中文/), { target: { value: lang } });
const picker = () => screen.getByLabelText<HTMLSelectElement>(pt['guild.pick']);
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const later = (ms = 30) => act(() => new Promise<void>((done) => setTimeout(done, ms)));

// ---- pages -----------------------------------------------------------------

test('overview shows the case, and a reason with markup stays text', async () => {
  await open();
  const row = screen.getByText('<img src=x>').closest('tr');
  assert.ok(row);
  assert.ok(!row.querySelector('img'));
  assert.ok(within(row).getByText('300000000000000001'), 'an unknown user is shown by id');
});

test('plugins, commands, settings and about each render their data', async () => {
  await open();
  nav('plugins');
  assert.ok(await screen.findByText('plugins/dist/hello.wasm'));
  nav('commands');
  assert.ok(await screen.findByRole('switch', { name: 'ping' }));
  nav('settings');
  assert.ok(await screen.findByDisplayValue('info'));
  assert.ok(await screen.findByText('owner@example.com'));
  nav('about');
  assert.ok(await screen.findByText('42 ms', { selector: 'dd' }));
});

test('a plugin list that fails to load shows the reason', async () => {
  await open();
  server.on('GET /api/panel/plugins', () => server.json(400, { error: 'brand_new_code' }));
  nav('plugins');
  assert.ok(await screen.findByText(/brand_new_code/));
});

// ---- toggles ---------------------------------------------------------------

test('turning a plugin on asks the server and shows the new state', async () => {
  await open();
  nav('plugins');
  fireEvent.click(await screen.findByRole('button', { name: pt['plug.activate'] }));
  assert.ok(await screen.findByRole('button', { name: pt['plug.deactivate'] }));
  const [call] = server.sent('PUT', '/api/panel/plugins/hello');
  assert.deepEqual(call?.body, { enabled: true });
  assert.equal(call?.query.get('guild'), 'g0');
});

test('a refused plugin toggle keeps the old state and can be tried again', async () => {
  await open();
  server.on('PUT /api/panel/plugins/hello', () =>
    server.json(400, { error: 'wasm_missing: hello.wasm' }),
  );
  nav('plugins');
  fireEvent.click(await screen.findByRole('button', { name: pt['plug.activate'] }));
  const toast = await screen.findByText(/hello\.wasm/, { selector: '.toast' });
  assert.ok(!toast.textContent?.includes('wasm_missing'), 'the code must be translated');
  await waitFor(() => assert.equal(button(pt['plug.activate']).disabled, false));
});

test('a built-in command and a plugin command go to different endpoints', async () => {
  await open();
  nav('commands');
  fireEvent.click(await screen.findByRole('switch', { name: 'ping' }));
  await waitFor(() =>
    assert.equal(
      screen.getByRole('switch', { name: 'ping' }).getAttribute('aria-checked'),
      'false',
    ),
  );
  nav('plugins');
  fireEvent.click(await screen.findByRole('switch', { name: 'hello' }));
  await waitFor(() =>
    assert.equal(
      screen.getByRole('switch', { name: 'hello' }).getAttribute('aria-checked'),
      'false',
    ),
  );
  assert.deepEqual(
    server.calls.filter((c) => c.method === 'PUT').map((c) => [c.path, c.body]),
    [
      ['/api/panel/commands', { commands: ['ping'], enabled: false }],
      ['/api/panel/plugins/hello/commands', { commands: ['hello'], enabled: false }],
    ],
  );
});

// ---- session ---------------------------------------------------------------

test('a 401 from any call shows the login screen with the expired message', async () => {
  await open();
  server.on('GET /api/panel/commands', () => server.json(401, { error: 'unauthorized' }));
  nav('commands');
  assert.ok(await screen.findByText(new RegExp(pt['login.expired'])));
  assert.ok(!screen.queryByRole('navigation'));
});

test('without a session the login screen asks for no server data', async () => {
  await open({ authenticated: false });
  assert.ok(await screen.findByRole('button', { name: pt['login.discord'] }));
  assert.deepEqual(
    server.calls.map((c) => c.path),
    ['/api/panel/auth/status'],
  );
});

// ---- language --------------------------------------------------------------

test('switching language asks for the command names again in that language', async () => {
  await open();
  nav('commands');
  await screen.findByRole('switch', { name: 'ping' });
  setLang('zh');
  await waitFor(() =>
    assert.deepEqual(
      server.sent('GET', '/api/panel/commands').map((c) => c.query.get('locale')),
      ['pt', 'zh'],
    ),
  );
  assert.ok(await screen.findByRole('heading', { name: DICT.zh['cm.title'] }));
});

// ---- servers ---------------------------------------------------------------

test('one server is a label and two are a picker', async () => {
  await open({ guilds: ['Alpha'] });
  assert.ok(!screen.queryByLabelText(pt['guild.pick']));
  assert.ok(screen.getByText('Alpha'));
  cleanup();
  await open();
  assert.equal(picker().options.length, 2);
});

test('switching server loads that server and drops the old one', async () => {
  await open();
  nav('commands');
  await screen.findByRole('switch', { name: 'ping' });
  fireEvent.change(picker(), { target: { value: 'g1' } });
  await waitFor(() =>
    assert.deepEqual(
      server.sent('GET', '/api/panel/commands').map((c) => c.query.get('guild')),
      ['g0', 'g1'],
    ),
  );
  nav('overview');
  assert.ok(await screen.findByText('leader of g1'));
  assert.ok(!screen.queryByText('leader of g0'));
});

// ---- settings --------------------------------------------------------------

test('saving settings sends only the edited field, never the masked secret', async () => {
  await open();
  nav('settings');
  const secret = await screen.findByDisplayValue('••••');
  fireEvent.change(secret, { target: { value: 'oops' } });
  fireEvent.change(secret, { target: { value: '••••' } });
  fireEvent.change(await screen.findByDisplayValue('info'), { target: { value: 'debug' } });
  fireEvent.click(button(pt['btn.save']));
  await waitFor(() =>
    assert.deepEqual(
      server.sent('PUT', '/api/panel/settings').map((c) => c.body),
      [{ LOG_LEVEL: 'debug' }],
    ),
  );
});

test('the last person with access cannot be removed, and a bad address is refused', async () => {
  await open();
  nav('settings');
  assert.equal(
    (await screen.findByRole<HTMLButtonElement>('button', { name: pt['access.remove'] })).disabled,
    true,
  );
  fireEvent.change(screen.getByPlaceholderText(pt['access.placeholder']), {
    target: { value: 'nope' },
  });
  fireEvent.click(button(pt['access.add']));
  await screen.findByText(/nope/, { selector: '.toast' });
  assert.equal(server.sent('PUT', '/api/panel/auth/access').length, 0);
});

// ---- behaviour the single-file panel had -----------------------------------

test('switching language keeps the chosen server', async () => {
  await open();
  fireEvent.change(picker(), { target: { value: 'g1' } });
  await screen.findByText('leader of g1');
  setLang('en');
  await later();
  assert.equal(screen.getByLabelText<HTMLSelectElement>(DICT.en['guild.pick']).value, 'g1');
});

test('the automatic refresh keeps saying how the person signed in', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  await open();
  nav('about');
  assert.ok(screen.getByText(pt['ab.env.sessionDiscord']));
  await act(async () => mock.timers.tick(15_000));
  await later();
  assert.ok(server.sent('GET', '/api/panel/guilds').length > 1, 'the refresh must have run');
  assert.ok(screen.queryByText(pt['ab.env.sessionDiscord']));
});

test('after signing out the panel stops asking for server data', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  await open();
  fireEvent.click(button(pt['foot.logout']));
  await screen.findByText(new RegExp(pt['login.leaving']));
  // React stops the timer just after the login screen appears.
  await later();
  const before = server.calls.length;
  await act(async () => mock.timers.tick(15_000));
  await later();
  assert.equal(server.calls.length, before);
});

test('a refresh already in flight when the person signs out asks for nothing more', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  await open();
  let release: (r: Response) => void = () => {};
  server.on(
    'GET /api/panel/guilds',
    () =>
      new Promise<Response>((done) => {
        release = done;
      }),
  );
  await act(async () => mock.timers.tick(15_000));
  fireEvent.click(button(pt['foot.logout']));
  await screen.findByText(new RegExp(pt['login.leaving']));
  await later();
  const before = server.calls.length;
  release(server.json(200, { guilds: [] }));
  await later();
  assert.equal(server.calls.length, before);
});

test('a plugin command cannot be clicked twice while the first click is in flight', async () => {
  await open();
  let release: (r: Response) => void = () => {};
  server.on(
    'PUT /api/panel/plugins/hello/commands',
    () =>
      new Promise<Response>((done) => {
        release = done;
      }),
  );
  nav('plugins');
  const toggle = await screen.findByRole('switch', { name: 'hello' });
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('switch', { name: 'hello' }));
  const sent = server.sent('PUT', '/api/panel/plugins/hello/commands').length;
  release(server.json(400, { error: 'x' }));
  await later();
  assert.equal(sent, 1);
});

test('the plugins page does not say it is empty while it is loading', async () => {
  await open();
  server.on('GET /api/panel/plugins', () => new Promise<Response>(() => {}));
  nav('plugins');
  await later();
  assert.ok(!screen.queryByText(pt['pl.empty']));
});

test('the panel does not say there are no servers before it has asked', async () => {
  server = fakeServer();
  globalThis.fetch = () => new Promise<Response>(() => {});
  render(<App />);
  await later();
  assert.ok(!screen.queryByText(pt['nogs.lede']));
});

test('spaces around a setting are not saved', async () => {
  await open();
  nav('settings');
  fireEvent.change(await screen.findByDisplayValue('info'), { target: { value: ' debug ' } });
  fireEvent.click(button(pt['btn.save']));
  await waitFor(() => assert.equal(server.sent('PUT', '/api/panel/settings').length, 1));
  assert.deepEqual(server.sent('PUT', '/api/panel/settings')[0]?.body, { LOG_LEVEL: 'debug' });
});

test('the toast after turning a plugin on says how many commands, with the noun', async () => {
  await open();
  nav('plugins');
  fireEvent.click(await screen.findByRole('button', { name: pt['plug.activate'] }));
  const toast = await screen.findByText(/hello/, { selector: '.toast' });
  assert.ok(toast.textContent?.includes(pt['unit.publishedN']), toast.textContent ?? '');
});
