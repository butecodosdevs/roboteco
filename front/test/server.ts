import type { BuiltinGroup, Moderation, ModuleRow, Modules, Overview, Plugin } from '../src/types';

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const overview = (leader: string): Overview => ({
  counters: {
    cases: 1,
    openTickets: 0,
    openReports: 0,
    pendingSuggestions: 0,
    liveGiveaways: 0,
    feeds: 0,
    failingFeeds: 0,
    leveledMembers: 1,
    commands: 0,
    selfRoles: 0,
    birthdays: 0,
    invites: 0,
    scheduledPosts: 0,
    starboardEntries: 0,
  },
  cases: [
    {
      number: 7,
      action: 'ban',
      targetId: '300000000000000001',
      targetName: null,
      moderatorId: '300000000000000002',
      moderatorName: 'mod',
      reason: '<img src=x>',
      createdAt: '2026-01-02T03:04:00Z',
    },
  ],
  leaders: [{ userId: '1', name: leader, xp: 10, level: 1 }],
  byAction: [{ action: 'ban', total: 1 }],
  feeds: [],
  drops: [],
  hubs: [],
  counting: null,
});

export const moderation = (guild: string, over: Partial<Moderation> = {}): Moderation => ({
  guild,
  reports: { open: 2, late: 1, week: 5, weekAnswered: 3, previousWeek: 2 },
  punishments: { week: 1, previousWeek: 4 },
  queue: [
    {
      id: 1,
      targetId: '300000000000000001',
      targetName: `target of ${guild}`,
      reporterId: '300000000000000003',
      reporterName: null,
      channelId: '400000000000000001',
      channelName: 'general',
      messageUrl: `https://discord.com/channels/${guild}/400000000000000001/9`,
      excerpt: '<img src=x>',
      reason: 'phishing',
      createdAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    },
    {
      id: 2,
      targetId: '300000000000000004',
      targetName: 'bia',
      reporterId: '300000000000000005',
      reporterName: 'tom',
      channelId: null,
      channelName: null,
      messageUrl: null,
      excerpt: null,
      reason: 'rude profile',
      createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    },
  ],
  casesTotal: 60,
  cases: [
    {
      number: 60,
      action: 'ban',
      targetId: '300000000000000001',
      targetName: 'leo',
      moderatorId: '300000000000000002',
      moderatorName: 'mod',
      reason: 'scam account',
      createdAt: '2026-01-02T03:04:00Z',
    },
  ],
  byAction: [{ action: 'ban', total: 3 }],
  byChannel: [{ channelId: '400000000000000001', channelName: 'general', total: 4 }],
  ...over,
});

const row = (id: string, over: Partial<ModuleRow> = {}): ModuleRow => ({
  id,
  group: 'protection',
  on: true,
  always: false,
  problem: null,
  channels: [],
  command: `/${id} setup`,
  uses: 0,
  control: null,
  ...over,
});

export const modulesOf = (guild: string, over: Partial<Modules> = {}): Modules => ({
  guild,
  editable: true,
  textChannels: [
    { id: 'c1', name: 'geral' },
    { id: 'c2', name: 'equipe' },
  ],
  modules: [
    row('safety', { uses: 2, control: { kind: 'switch' } }),
    row('reports', {
      group: 'moderation',
      on: false,
      control: { kind: 'channel', channel: null },
    }),
    row('honeypot', { on: false }),
    row('embeds', {
      group: 'talk',
      channels: [`room-of-${guild}`],
      problem: { code: 'missing_permission', detail: 'ManageWebhooks' },
    }),
  ],
  commands: { week: 9, previousWeek: 4 },
  people: { week: 3, previousWeek: 5 },
  ...over,
});

/** The panel API as the front sees it. Every answer can be replaced per test. */
export function fakeServer({
  guilds = ['Alpha', 'Beta'],
  authenticated = true,
  level = 'admin' as 'admin' | 'moderator',
} = {}) {
  const calls: Call[] = [];
  const plugin: Plugin = {
    id: 'hello',
    version: '1.0.0',
    wasm: 'plugins/dist/hello.wasm',
    source: null,
    enabled: false,
    present: true,
    loaded: false,
    failure: null,
    uses: 0,
    permissions: [],
    required: [],
    allowedHosts: [],
    autocompletes: false,
    commands: [{ code: 'hello', name: 'hello', description: 'says hi', uses: 0, disabled: false }],
  };
  const modules: BuiltinGroup[] = [
    {
      module: 'PingModule',
      uses: 0,
      commands: [{ code: 'ping', name: 'ping', description: 'latency', uses: 0, disabled: false }],
    },
  ];
  const usage = { total: 0, members: 0, series: [], commands: [] };
  const overrides = new Map<string, (call: Call) => Response | Promise<Response>>();

  const answer = (call: Call): Response => {
    const { method, path, query, body } = call;
    const enabled = (body as { enabled?: boolean } | undefined)?.enabled;
    switch (`${method} ${path}`) {
      case 'GET /api/panel/auth/status':
        return json(200, {
          authenticated,
          level: authenticated ? level : null,
          ready: true,
          secret: true,
          discord: true,
          allowlist: 1,
          user: authenticated
            ? { email: 'owner@example.com', name: 'Ana Dona', image: null }
            : null,
        });
      case 'GET /api/panel/guilds':
        return json(200, {
          bot: { tag: 'bot#0001', avatar: null },
          ping: 42,
          guilds: guilds.map((name, i) => ({ id: `g${i}`, name, icon: null, members: 5 })),
          plugins: [],
        });
      case 'GET /api/panel':
        return json(200, overview(`leader of ${query.get('guild')}`));
      case 'GET /api/panel/moderation':
        return json(200, moderation(query.get('guild') ?? ''));
      case 'GET /api/panel/modules':
        return json(200, modulesOf(query.get('guild') ?? ''));
      case 'GET /api/panel/plugins':
      case 'POST /api/panel/plugins/refresh':
        return json(200, { plugins: [plugin], usage });
      case 'PUT /api/panel/plugins/hello':
        return json(200, {
          plugins: [{ ...plugin, enabled, loaded: enabled }],
          usage,
          deployed: { plugin: 3 },
        });
      case 'PUT /api/panel/plugins/hello/commands':
        return json(200, {
          plugins: [
            { ...plugin, commands: plugin.commands.map((c) => ({ ...c, disabled: !enabled })) },
          ],
          usage,
        });
      case 'GET /api/panel/commands':
        return json(200, { modules });
      case 'PUT /api/panel/commands':
        return json(200, {
          modules: modules.map((m) => ({
            ...m,
            commands: m.commands.map((c) => ({ ...c, disabled: !enabled })),
          })),
        });
      case 'GET /api/panel/usage':
        return json(200, usage);
      case 'GET /api/panel/settings':
      case 'PUT /api/panel/settings':
        return json(200, {
          fields: [
            {
              key: 'DISCORD_TOKEN',
              value: '••••',
              secret: true,
              writable: true,
              active: true,
              restart: true,
            },
            {
              key: 'LOG_LEVEL',
              value: 'info',
              secret: false,
              writable: true,
              active: true,
              restart: true,
            },
          ],
        });
      case 'GET /api/panel/auth/access':
        return json(200, { emails: ['owner@example.com'] });
      case 'POST /api/panel/auth/logout':
        return json(200, {});
      default:
        return json(404, { error: 'unknown_route' });
    }
  };

  const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const call: Call = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: url.searchParams,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const override = overrides.get(`${call.method} ${call.path}`);
    return override ? override(call) : answer(call);
  };

  return {
    calls,
    fetchImpl: fetchImpl as typeof fetch,
    on: (route: string, reply: (call: Call) => Response | Promise<Response>) =>
      overrides.set(route, reply),
    sent: (method: string, path: string) =>
      calls.filter((c) => c.method === method && c.path === path),
    json,
  };
}
