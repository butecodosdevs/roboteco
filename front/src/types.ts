export interface Guild {
  id: string;
  name: string;
  icon: string | null;
  members: number;
}

export interface BotMeta {
  tag: string;
  avatar: string | null;
}

export interface Meta {
  guilds: Guild[];
  bot?: BotMeta;
  ping?: number | null;
  session?: 'discord' | 'token';
  plugins?: unknown[];
}

export interface AuthStatus {
  authenticated: boolean;
  level?: 'admin' | 'moderator' | null;
  refusal?: 'not_staff' | 'starting' | 'unreachable' | null;
  ready?: boolean;
  secret?: boolean;
  discord?: boolean;
  allowlist?: number;
  user?: { email?: string; name?: string; image?: string | null } | null;
}

export interface CaseRow {
  number: number;
  action: string;
  targetId: string;
  targetName: string | null;
  moderatorId: string;
  moderatorName: string | null;
  reason: string | null;
  createdAt: string;
}

export interface Report {
  id: number;
  targetId: string;
  targetName: string | null;
  reporterId: string;
  reporterName: string | null;
  channelId: string | null;
  channelName: string | null;
  messageUrl: string | null;
  excerpt: string | null;
  reason: string;
  createdAt: string;
}

export interface Moderation {
  guild: string;
  reports: { open: number; late: number; week: number; weekAnswered: number; previousWeek: number };
  punishments: { week: number; previousWeek: number };
  queue: Report[];
  casesTotal: number;
  cases: CaseRow[];
  byAction: { action: string; total: number }[];
  byChannel: { channelId: string; channelName: string | null; total: number }[];
}

export interface ModuleRow {
  id: string;
  group: 'protection' | 'moderation' | 'members' | 'talk';
  on: boolean;
  always: boolean;
  problem: { code: string; detail: string | null } | null;
  channels: string[];
  command: string;
  uses: number;
  /** How the panel changes it; null stays in Discord. */
  control: { kind: 'switch' } | { kind: 'channel'; channel: string | null } | null;
}

export type ModuleChange = { id: string; on: boolean } | { id: string; channel: string | null };

export interface Modules {
  guild: string;
  /** Whether this person administers this server. */
  editable: boolean;
  textChannels: { id: string; name: string }[];
  modules: ModuleRow[];
  commands: { week: number; previousWeek: number };
  people: { week: number; previousWeek: number };
}

export interface Leader {
  userId: string;
  name: string | null;
  xp: number;
  level: number;
}

export interface Feed {
  title: string;
  url: string;
  failures: number;
}

export interface Counters {
  cases: number;
  openTickets: number;
  openReports: number;
  pendingSuggestions: number;
  liveGiveaways: number;
  failsCount?: number;
  feeds: number;
  failingFeeds: number;
  leveledMembers: number;
  commands: number;
  selfRoles: number;
  birthdays: number;
  invites: number;
  scheduledPosts: number;
  starboardEntries: number;
}

export interface Overview {
  counters: Counters;
  cases: CaseRow[];
  leaders: Leader[];
  byAction: { action: string; total: number | string }[];
  feeds: Feed[];
  drops: { every: number; channelId: string; xp: number }[];
  hubs: { channelId: string; userLimit: number; emptyTimeoutSeconds: number }[];
  counting: { channelId: string; current: number; record: number } | null;
}

export interface CommandRow {
  code: string;
  name: string;
  description: string;
  uses: number;
  disabled: boolean;
}

export interface Plugin {
  id: string;
  version: string | null;
  wasm: string;
  source: { dir: string } | null;
  enabled: boolean;
  present: boolean;
  loaded: boolean;
  failure: string | null;
  uses: number;
  permissions: string[];
  required: string[];
  allowedHosts: string[];
  autocompletes: boolean;
  commands: CommandRow[];
}

export interface Usage {
  total: number;
  members: number;
  series: { day: string; total: number }[];
  commands: { command: string; total: number }[];
}

export interface PluginsPayload {
  plugins: Plugin[];
  usage: Usage | null;
  deployed?: { plugin?: number };
}

export interface BuiltinGroup {
  module: string;
  uses: number;
  commands: CommandRow[];
}

export interface BuiltinsPayload {
  modules: BuiltinGroup[];
}

export interface SettingField {
  key: string;
  value: string | null;
  secret: boolean;
  writable: boolean;
  active: boolean;
  restart: boolean;
}

export interface SettingsPayload {
  fields: SettingField[];
  error?: string;
}
