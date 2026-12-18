import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeServer, moderation, modulesOf } from '../test/server';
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
  history.replaceState(null, '', '/');
});

async function open(options?: Parameters<typeof fakeServer>[0]) {
  server = fakeServer(options);
  globalThis.fetch = server.fetchImpl;
  render(<App />);
  // The topbar shows the bot only after the session and the server list arrived.
  if (options?.authenticated !== false && options?.guilds?.length !== 0)
    await screen.findByText(/leader of g0/);
}
const nav = (
  view: 'overview' | 'moderation' | 'modules' | 'plugins' | 'commands' | 'settings' | 'about',
) =>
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

// ---- moderation ------------------------------------------------------------

test('the queue shows each report, and links only the ones about a message', async () => {
  await open();
  nav('moderation');
  const about = (await screen.findByText('phishing')).closest('tr');
  const profile = screen.getByText('rude profile').closest('tr');
  assert.ok(about && profile);
  assert.ok(within(about).getByText('<img src=x>'), 'the message stays text');
  assert.ok(within(about).getByText(/300000000000000003/), 'an unknown reporter is shown by id');
  assert.equal(
    within(about).getByRole('link').getAttribute('href'),
    'https://discord.com/channels/g0/400000000000000001/9',
  );
  assert.ok(!within(profile).queryByRole('link'));
  assert.ok(within(profile).getByText(pt['mod.noChannel']));
});

test('only a wait of an hour or more is marked late', async () => {
  await open();
  nav('moderation');
  const about = (await screen.findByText('phishing')).closest('tr');
  const profile = screen.getByText('rude profile').closest('tr');
  assert.ok(about?.querySelector('.wait.late'));
  assert.ok(profile?.querySelector('.wait') && !profile.querySelector('.late'));
});

test('the history tab swaps the queue for the cases', async () => {
  await open();
  nav('moderation');
  await screen.findByText('phishing');
  fireEvent.click(button(pt['mod.tab.cases']));
  assert.ok(screen.getByText('scam account'));
  assert.ok(!screen.queryByText('phishing'));
});

test('the numbers of the week are compared with the week before', async () => {
  await open();
  nav('moderation');
  await screen.findByText('phishing');
  assert.ok(screen.getByText(/^\+3 /), 'five reports after two');
  assert.ok(screen.getByText(/^-3 /), 'one punishment after four');
});

test('a tie names no leading channel', async () => {
  await open();
  server.on('GET /api/panel/moderation', () =>
    server.json(
      200,
      moderation('g0', {
        byChannel: [
          { channelId: '1', channelName: 'general', total: 4 },
          { channelId: '2', channelName: 'help', total: 4 },
        ],
      }),
    ),
  );
  nav('moderation');
  assert.ok(await screen.findByText(pt['mod.channels.title']));
});

test('an empty server says so instead of showing an empty table', async () => {
  await open();
  server.on('GET /api/panel/moderation', () =>
    server.json(
      200,
      moderation('g0', {
        reports: { open: 0, late: 0, week: 0, weekAnswered: 0, previousWeek: 0 },
        punishments: { week: 0, previousWeek: 0 },
        queue: [],
        cases: [],
        casesTotal: 0,
        byAction: [],
        byChannel: [],
      }),
    ),
  );
  nav('moderation');
  assert.ok(await screen.findByRole('heading', { name: pt['mod.titleEmpty'] }));
  assert.ok(!screen.queryByRole('table'));
});

test('a failed load says why, stops asking, and can be tried again', async () => {
  await open();
  server.on('GET /api/panel/moderation', () => server.json(400, { error: 'brand_new_code' }));
  nav('moderation');
  assert.ok(await screen.findByText(/brand_new_code/));
  await later();
  assert.equal(server.sent('GET', '/api/panel/moderation').length, 1);
  server.on('GET /api/panel/moderation', () => server.json(200, moderation('g0')));
  fireEvent.click(button(pt['btn.retry']));
  assert.ok(await screen.findByText('phishing'));
});

test('a slow answer for the server just left never shows under the new one', async () => {
  await open();
  let release: () => void = () => undefined;
  const slow = new Promise<void>((done) => {
    release = done;
  });
  server.on('GET /api/panel/moderation', async (call) => {
    const id = call.query.get('guild') ?? '';
    if (id === 'g0') await slow;
    return server.json(200, moderation(id));
  });
  nav('moderation');
  await later();
  fireEvent.change(picker(), { target: { value: 'g1' } });
  assert.ok(await screen.findByText(/target of g1/));
  await act(async () => release());
  await later();
  assert.ok(await screen.findByText(/target of g1/));
  assert.ok(!screen.queryByText(/target of g0/));
});

test('the open page refreshes the queue, other pages do not ask for it', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  await open();
  await act(async () => mock.timers.tick(15_000));
  await later();
  assert.equal(server.sent('GET', '/api/panel/moderation').length, 0);
  nav('moderation');
  await screen.findByText('phishing');
  const before = server.sent('GET', '/api/panel/moderation').length;
  await act(async () => mock.timers.tick(15_000));
  await waitFor(() => assert.equal(server.sent('GET', '/api/panel/moderation').length, before + 1));
});

// ---- staff only ------------------------------------------------------------

for (const refusal of ['not_staff', 'starting', 'unreachable'] as const) {
  test(`a session refused as ${refusal} shows the reason and asks for nothing else`, async () => {
    server = fakeServer({ authenticated: false });
    server.on('GET /api/panel/auth/status', () =>
      server.json(200, { authenticated: false, ready: true, refusal, user: null }),
    );
    globalThis.fetch = server.fetchImpl;
    render(<App />);
    assert.ok(await screen.findByText(new RegExp(pt[`login.${refusal}`].slice(0, 30))));
    assert.deepEqual(
      server.calls.map((c) => c.path),
      ['/api/panel/auth/status'],
    );
  });
}

// ---- account ---------------------------------------------------------------

const account = () => document.querySelector('.topbar .me');
const signedInAs = (user: unknown) =>
  server.on('GET /api/panel/auth/status', () =>
    server.json(200, { authenticated: true, ready: true, user }),
  );
async function openAs(user: unknown) {
  server = fakeServer();
  signedInAs(user);
  globalThis.fetch = server.fetchImpl;
  render(<App />);
  await screen.findByText(/leader of g0/);
}

test('the topbar shows who is signed in, not the bot', async () => {
  await openAs({ email: 'a@example.com', name: 'Ana Dona', image: 'https://cdn.example/ana.png' });
  assert.equal(account()?.textContent, 'Ana Dona');
  assert.equal(account()?.querySelector('img')?.getAttribute('src'), 'https://cdn.example/ana.png');
});

test('an account without a photo shows its initials', async () => {
  await openAs({ email: 'a@example.com', name: 'Ana Dona', image: null });
  assert.ok(!account()?.querySelector('img'));
  assert.equal(account()?.querySelector('.av')?.textContent, 'AD');
});

test('a session with no person shows the bot', async () => {
  await openAs(null);
  assert.ok(account()?.textContent?.includes('bot#0001'));
});

// ---- moderators ------------------------------------------------------------

test('a moderator reads every page but settings, and can change none', async () => {
  await open({ level: 'moderator' });
  assert.ok(!within(screen.getByRole('navigation')).queryByText(pt['nav.settings']));
  nav('plugins');
  await screen.findByText('plugins/dist/hello.wasm');
  assert.ok(screen.getByText(pt['role.readonly']));
  assert.ok(!screen.queryByRole('button', { name: pt['plug.activate'] }));
  assert.ok(!screen.queryByRole('button', { name: pt['btn.reload'] }));
  fireEvent.click(screen.getByRole('switch', { name: 'hello' }));
  nav('commands');
  fireEvent.click(await screen.findByRole('switch', { name: 'ping' }));
  assert.ok(!screen.queryByRole('button', { name: pt['btn.reload'] }));
  nav('moderation');
  await screen.findByText('phishing');
  assert.deepEqual(
    server.calls.filter((c) => c.method !== 'GET'),
    [],
  );
});

test('someone demoted while the page is open is told why a change was refused', async () => {
  await open();
  server.on('PUT /api/panel/commands', () => server.json(403, { error: 'admin_only' }));
  nav('commands');
  fireEvent.click(await screen.findByRole('switch', { name: 'ping' }));
  const refused = await screen.findByText(new RegExp(pt['err.adminOnly']), { selector: '.toast' });
  assert.ok(!refused.textContent?.includes('admin_only'));
  assert.equal(screen.getByRole('switch', { name: 'ping' }).getAttribute('aria-checked'), 'true');
});

test('the login screen warns only when there is something to warn about', async () => {
  await open({ authenticated: false });
  await screen.findByRole('button', { name: pt['login.discord'] });
  assert.ok(!screen.queryByRole('status'));
});

// ---- modules ---------------------------------------------------------------

const moduleRow = (id: 'safety' | 'honeypot' | 'embeds') =>
  screen
    .queryByText(pt[`mo.${id}`], { selector: '.module .name' })
    ?.closest<HTMLElement>('.module') ?? null;

test('each module says whether it is on, off or broken, and why', async () => {
  await open();
  nav('modules');
  await screen.findByText(pt['mo.lede']);
  const [on, off, broken] = [moduleRow('safety'), moduleRow('honeypot'), moduleRow('embeds')];
  assert.ok(on && off && broken);
  assert.ok(within(on).getByText(pt['mo.state.on']));
  assert.ok(within(off).getByText(pt['mo.state.off']));
  assert.ok(within(broken).getByText(pt['mo.state.fix']));
  assert.ok(within(broken).getByText(new RegExp(pt['perm.discord.ManageWebhooks'])));
  assert.ok(within(broken).getByText('/embeds setup'));
});

test('filters and search narrow the list', async () => {
  await open();
  nav('modules');
  await screen.findByText(pt['mo.lede']);
  fireEvent.click(button(pt['mo.f.off']));
  assert.ok(moduleRow('honeypot') && !moduleRow('safety') && !moduleRow('embeds'));
  fireEvent.click(button(`${pt['mo.f.fix']} (1)`));
  assert.ok(moduleRow('embeds') && !moduleRow('honeypot'));
  fireEvent.click(button(pt['mo.f.all']));
  const search = screen.getByLabelText(pt['mo.search']);
  fireEvent.change(search, { target: { value: 'PREVIA' } });
  assert.ok(moduleRow('embeds') && !moduleRow('safety'), 'accents and case do not matter');
  fireEvent.change(search, { target: { value: 'zzz' } });
  assert.ok(screen.getByText(pt['mo.none']));
});

test('a server with nothing broken shows no alert', async () => {
  await open();
  const working = modulesOf('g0').modules.filter((m) => !m.problem);
  server.on('GET /api/panel/modules', () =>
    server.json(200, modulesOf('g0', { modules: working })),
  );
  nav('modules');
  await screen.findByText(pt['mo.lede']);
  assert.ok(!document.querySelector('.alerts'));
  fireEvent.click(button(`${pt['mo.f.fix']} (0)`));
  assert.ok(screen.getByText(pt['mo.noFix']));
});

test('switching server or language asks for the modules again', async () => {
  await open();
  nav('modules');
  await screen.findByText('#room-of-g0');
  fireEvent.change(picker(), { target: { value: 'g1' } });
  await screen.findByText('#room-of-g1');
  setLang('zh');
  await waitFor(() =>
    assert.deepEqual(
      server
        .sent('GET', '/api/panel/modules')
        .map((c) => [c.query.get('guild'), c.query.get('locale')]),
      [
        ['g0', 'pt'],
        ['g1', 'pt'],
        ['g1', 'zh'],
      ],
    ),
  );
});

test('modules that fail to load say why and can be tried again', async () => {
  await open();
  server.on('GET /api/panel/modules', () => server.json(400, { error: 'brand_new_code' }));
  nav('modules');
  await screen.findByText(/brand_new_code/);
  server.on('GET /api/panel/modules', () => server.json(200, modulesOf('g0')));
  fireEvent.click(button(pt['btn.retry']));
  assert.ok(await screen.findByText('#room-of-g0'));
});

// ---- the page in the address -------------------------------------------------

const currentPage = () =>
  within(screen.getByRole('navigation'))
    .getByRole('link', { current: 'page' })
    .getAttribute('href');

test('reloading opens the page the reader was on', async () => {
  await open();
  nav('modules');
  await screen.findByText('#room-of-g0');
  cleanup();
  render(<App />);
  assert.ok(await screen.findByText('#room-of-g0'));
  assert.equal(currentPage(), '#modules');
});

test('the back button returns to the page before', async () => {
  await open();
  nav('modules');
  nav('about');
  await waitFor(() => assert.equal(currentPage(), '#about'));
  history.back();
  await waitFor(() => assert.equal(currentPage(), '#modules'));
});

test('an address that names no page opens the overview', async () => {
  history.replaceState(null, '', '/#nothing');
  await open();
  assert.equal(currentPage(), '#overview');
});

test('a moderator sent to the settings address gets the overview', async () => {
  history.replaceState(null, '', '/#settings');
  await open({ level: 'moderator' });
  assert.equal(currentPage(), '#overview');
  assert.ok(await screen.findByText('<img src=x>'));
  assert.deepEqual(server.sent('GET', '/api/panel/settings'), []);
});

// ---- changing modules --------------------------------------------------------

const safety = () => screen.getByRole('switch', { name: pt['mo.safety'] });
const reportsChannel = () =>
  screen.getByLabelText<HTMLSelectElement>(pt['mo.channelOf'].replace('{name}', pt['mo.reports']));

test('the switch asks this server for the opposite and shows its answer', async () => {
  await open();
  fireEvent.change(picker(), { target: { value: 'g1' } });
  nav('modules');
  await screen.findByText('#room-of-g1');
  server.on('PUT /api/panel/modules', () => {
    const next = modulesOf('g1');
    for (const m of next.modules) if (m.id === 'safety') m.on = false;
    return server.json(200, next);
  });
  fireEvent.click(safety());
  await waitFor(() => assert.equal(safety().getAttribute('aria-checked'), 'false'));
  const [call] = server.sent('PUT', '/api/panel/modules');
  assert.deepEqual(call?.body, { id: 'safety', on: false });
  assert.equal(call?.query.get('guild'), 'g1');
});

test('choosing a channel sends it, and the empty choice sends none', async () => {
  await open();
  nav('modules');
  await screen.findByText('#room-of-g0');
  server.on('PUT /api/panel/modules', ({ body }) => {
    const next = modulesOf('g0');
    const { channel } = body as { channel: string | null };
    for (const m of next.modules) if (m.id === 'reports') m.control = { kind: 'channel', channel };
    return server.json(200, next);
  });
  fireEvent.change(reportsChannel(), { target: { value: 'c2' } });
  await waitFor(() => assert.equal(reportsChannel().value, 'c2'));
  fireEvent.change(reportsChannel(), { target: { value: '' } });
  await waitFor(() => assert.equal(reportsChannel().value, ''));
  assert.deepEqual(
    server.sent('PUT', '/api/panel/modules').map((c) => c.body),
    [
      { id: 'reports', channel: 'c2' },
      { id: 'reports', channel: null },
    ],
  );
});

test('a refused change keeps the old state and says why', async () => {
  await open();
  nav('modules');
  await screen.findByText('#room-of-g0');
  server.on('PUT /api/panel/modules', () => server.json(403, { error: 'not_admin_here' }));
  fireEvent.click(safety());
  await screen.findByText(new RegExp(pt['err.notAdminHere']), { selector: '.toast' });
  assert.equal(safety().getAttribute('aria-checked'), 'true');
});

test('a deleted channel stays selected instead of looking like another one', async () => {
  await open();
  const data = modulesOf('g0');
  for (const m of data.modules)
    if (m.id === 'reports') m.control = { kind: 'channel', channel: 'gone' };
  server.on('GET /api/panel/modules', () => server.json(200, data));
  nav('modules');
  await screen.findByText('#room-of-g0');
  assert.equal(reportsChannel().selectedOptions[0]?.textContent, pt['mo.goneChannel']);
});

test('someone who does not administer the server sees no controls', async () => {
  await open();
  server.on('GET /api/panel/modules', () =>
    server.json(200, modulesOf('g0', { editable: false, textChannels: [] })),
  );
  nav('modules');
  await screen.findByText('#room-of-g0');
  const main = within(screen.getByRole('main'));
  assert.equal(main.queryByRole('switch'), null);
  assert.equal(main.queryByLabelText(pt['mo.channelOf'].replace('{name}', pt['mo.reports'])), null);
});
