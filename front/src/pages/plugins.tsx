import { Card, Empty, Metric, PageHead, SkCardHead, Stat } from '../components';
import { nf, pl } from '../format';
import type { Dict, Lang } from '../i18n';
import type { BuiltinGroup, CommandRow, Plugin, Usage } from '../types';

interface Props {
  lang: Lang;
  plugins: Plugin[];
  usage: Usage | null;
  error: string | null;
  busy: Record<string, boolean>;
  /** Moderators see the page, administrators change it. */
  canEdit: boolean;
  onToggle: (id: string, next: boolean) => void;
  onRefresh: () => void;
  onToggleCommand: (scope: string, code: string, next: boolean) => void;
  t: (key: keyof Dict, vars?: Record<string, string | number>) => string;
}

const PERMISSIONS: [string, keyof Dict][] = [
  ['kv', 'perm.kv'],
  ['xp.grant', 'perm.xp.grant'],
  ['http', 'perm.http'],
];

function PermTag({ name, t }: { name: string; t: Props['t'] }) {
  const key = PERMISSIONS.find(([n]) => n === name)?.[1];
  return (
    <span className="tag code" title={key ? t(key) : ''}>
      {name}
    </span>
  );
}

function PluginStatus({ p, t }: { p: Plugin; t: Props['t'] }) {
  if (!p.enabled) return <Stat>{t('ps.inactive')}</Stat>;
  if (!p.present) return <Stat kind="warn">{t('ps.nowasm')}</Stat>;
  if (p.failure) return <Stat kind="err">{t('ps.failed')}</Stat>;
  if (p.loaded) return <Stat kind="ok">{t('ps.loaded')}</Stat>;
  return <Stat kind="warn">{t('ps.notLoaded')}</Stat>;
}

export function CommandToggle({
  cmd,
  scope,
  busy,
  onToggle,
  t,
}: {
  cmd: CommandRow;
  scope: string;
  busy: boolean;
  onToggle: Props['onToggleCommand'];
  t: Props['t'];
}) {
  const on = !cmd.disabled;
  return (
    <button
      type="button"
      className={`sw${on ? ' on' : ''}`}
      role="switch"
      aria-checked={on}
      aria-label={cmd.name}
      disabled={busy}
      title={on ? t('cmd.on') : t('cmd.off')}
      onClick={() => onToggle(scope, cmd.code, !on)}
    >
      <i />
    </button>
  );
}

export function CommandRowItem({
  cmd,
  scope,
  busy,
  onToggle,
  t,
}: {
  cmd: CommandRow;
  scope: string;
  busy: boolean;
  onToggle: Props['onToggleCommand'];
  t: Props['t'];
}) {
  return (
    <li className={cmd.disabled ? 'off' : ''}>
      <span className="mono name">/{cmd.name}</span>
      <span className="desc" title={cmd.description}>
        {cmd.description}
      </span>
      <span className="uses" title={t('cmd.usesTitle')}>
        {cmd.uses}
      </span>
      <CommandToggle cmd={cmd} scope={scope} busy={busy} onToggle={onToggle} t={t} />
    </li>
  );
}

function Sparkline({ series, t }: { series: Usage['series']; t: Props['t'] }) {
  if (!series.length) return null;
  const max = Math.max(1, ...series.map((d) => d.total));
  const w = 100 / series.length;
  return (
    <div className="spark" style={{ height: 44 }} role="img" aria-label={t('usage.aria')}>
      {series.map((d, i) => (
        <i
          key={d.day}
          className={d.total === max ? 'hl' : ''}
          style={{
            left: `${(i * w).toFixed(3)}%`,
            width: `${w.toFixed(3)}%`,
            height: `${Math.max(2, (d.total / max) * 100).toFixed(1)}%`,
          }}
          title={`${d.day}: ${d.total}`}
        >
          <span>{d.total}</span>
        </i>
      ))}
    </div>
  );
}

export function UsageCard({ usage, lang, t }: { usage: Usage; lang: Lang; t: Props['t'] }) {
  const top = usage.commands.slice(0, 8);
  const max = Math.max(1, ...top.map((r) => r.total));
  return (
    <section className="card pad" style={{ marginBottom: 16 }}>
      <div className="usage-head">
        <div>
          <div className="sec-title" style={{ marginBottom: 2 }}>
            {t('usage.title')}
          </div>
          <div className="hint" style={{ margin: 0 }}>
            {t('usage.line', {
              runs: pl(usage.total, lang, 'unit.run1', 'unit.runN', t),
              members: pl(usage.members, lang, 'unit.member1', 'unit.memberN', t),
            })}
          </div>
        </div>
        <Sparkline series={usage.series} t={t} />
      </div>
      {top.length ? (
        <div className="bars-list" style={{ marginTop: 14 }}>
          {top.map((r, i) => (
            <div className={i === 0 ? 'b hl' : 'b'} key={r.command}>
              <span className="nm mono">/{r.command}</span>
              <span className="v">{nf(r.total, lang)}</span>
              <div className="track">
                <i style={{ width: `${((r.total / max) * 100).toFixed(1)}%` }} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="hint" style={{ marginTop: 10 }}>
          {t('usage.empty')}
        </div>
      )}
    </section>
  );
}

function PluginCard({
  p,
  lang,
  busy,
  canEdit,
  onToggle,
  onToggleCommand,
  t,
}: {
  p: Plugin;
  lang: Lang;
  busy: Record<string, boolean>;
  canEdit: boolean;
  onToggle: Props['onToggle'];
  onToggleCommand: Props['onToggleCommand'];
  t: Props['t'];
}) {
  const missing = p.required.filter((r) => !p.permissions.includes(r));
  const off = p.commands.filter((c) => c.disabled).length;
  const initialsOf = p.id
    .replace(/-/g, ' ')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();

  return (
    <section className="card plug" data-plugin={p.id}>
      <div className="plug-head">
        <div className="tile">{initialsOf}</div>
        <div className="plug-title">
          <div className="nm">
            {p.id}
            {p.version ? <span className="ver">{p.version}</span> : null}
          </div>
          <div className="path mono">
            {p.wasm}
            {p.source ? ` · ${t('plug.source', { dir: p.source.dir })}` : ''}
          </div>
        </div>
        <PluginStatus p={p} t={t} />
        <div className="plug-actions">
          <span className="tag code" title={t('plug.usesTitle')}>
            {pl(p.uses, lang, 'unit.use1', 'unit.useN', t)}
          </span>
          {off ? <span className="tag">{t('plug.offN', { n: off })}</span> : null}
          {canEdit ? (
            <button
              type="button"
              className="btn sm"
              disabled={Boolean(busy[p.id])}
              onClick={() => onToggle(p.id, !p.enabled)}
            >
              {p.enabled ? t('plug.deactivate') : t('plug.activate')}
            </button>
          ) : null}
        </div>
      </div>

      {p.failure && p.enabled ? (
        <div className="attn">
          <Stat kind="err">{t('plug.error')}</Stat>
          <div className="txt mono">{p.failure}</div>
        </div>
      ) : null}

      <div className="plug-sec">
        <div className="sec">
          {t('cmd.commands')}
          {p.autocompletes ? <span className="tag">{t('plug.autocomplete')}</span> : null}
        </div>
        {p.commands.length ? (
          <ul className="cmds">
            {p.commands.map((cmd) => (
              <CommandRowItem
                key={cmd.code}
                cmd={cmd}
                scope={p.id}
                busy={!canEdit || Boolean(busy[`${p.id}:${cmd.code}`])}
                onToggle={onToggleCommand}
                t={t}
              />
            ))}
          </ul>
        ) : (
          <div className="hint">{p.enabled ? t('cmd.noneLoaded') : t('cmd.noneInactive')}</div>
        )}
      </div>

      <div className="plug-sec">
        <div className="sec">{t('perm.title')}</div>
        <div className="chips">
          {p.permissions.length ? (
            p.permissions.map((name) => <PermTag key={name} name={name} t={t} />)
          ) : (
            <span className="hint">{t('perm.base')}</span>
          )}
        </div>
        {missing.length ? (
          <div className="callout amber">{t('perm.missing', { list: missing.join(' ') })}</div>
        ) : null}
        {p.allowedHosts.length ? (
          <div className="hint mono">
            {t('perm.hosts')}: {p.allowedHosts.join(', ')}
          </div>
        ) : null}
        <div className="hint">{t('perm.reviewed')}</div>
      </div>
    </section>
  );
}

export function PluginsPage({
  lang,
  plugins,
  usage,
  error,
  busy,
  canEdit,
  onToggle,
  onRefresh,
  onToggleCommand,
  t,
}: Props) {
  const head = (
    <PageHead
      title={t('pl.title')}
      lede={canEdit ? t('pl.lede') : t('role.readonly')}
      actions={
        canEdit ? (
          <button type="button" className="btn" onClick={onRefresh}>
            {t('btn.reload')}
          </button>
        ) : undefined
      }
    />
  );

  if (error) {
    return (
      <>
        {head}
        <Card className="pad">
          <Stat kind="err">{error}</Stat>
        </Card>
      </>
    );
  }

  return (
    <>
      {head}
      {usage ? <UsageCard usage={usage} lang={lang} t={t} /> : null}
      {plugins.length ? (
        <div className="plug-list">
          {plugins.map((p) => (
            <PluginCard
              key={p.id}
              p={p}
              lang={lang}
              busy={busy}
              canEdit={canEdit}
              onToggle={onToggle}
              onToggleCommand={onToggleCommand}
              t={t}
            />
          ))}
        </div>
      ) : (
        <Card>
          <Empty>{t('pl.empty')}</Empty>
        </Card>
      )}
      <section className="card pad" style={{ marginTop: 16 }}>
        <div className="sec-title">{t('pl.install.title')}</div>
        <div className="hint" style={{ margin: 0 }}>
          {t('pl.install.body')}
        </div>
      </section>
    </>
  );
}

const MODULE_LABEL: Record<string, [string, string, string, string, string, string]> = {
  ModerationModule: [
    'Moderação',
    'Moderation',
    '管理',
    'advertências, banimentos, castigos e histórico',
    'warnings, bans, timeouts and history',
    '警告、封禁、禁言和历史',
  ],
  LevelsModule: [
    'Níveis',
    'Levels',
    '等级',
    'XP, ranking e quadro de líderes',
    'XP, ranking and leaderboard',
    '经验、排名和排行榜',
  ],
  RemindersModule: [
    'Lembretes',
    'Reminders',
    '提醒',
    'avisos agendados',
    'scheduled reminders',
    '定时提醒',
  ],
  SuggestionsModule: [
    'Sugestões',
    'Suggestions',
    '建议',
    'caixa de sugestões do servidor',
    'server suggestion box',
    '服务器建议箱',
  ],
  TempVoiceModule: [
    'Voz temporária',
    'Temp voice',
    '临时语音',
    'canais que nascem e morrem sozinhos',
    'channels that create and delete themselves',
    '自动创建和删除的频道',
  ],
  AntiraidModule: [
    'Antiraid',
    'Antiraid',
    '反突袭',
    'freia entrada em massa',
    'slows mass joins',
    '阻止大量加入',
  ],
  AutomodModule: [
    'Automod',
    'Automod',
    '自动管理',
    'filtra spam e palavras proibidas',
    'filters spam and banned words',
    '过滤垃圾信息和违禁词',
  ],
  BirthdaysModule: [
    'Aniversários',
    'Birthdays',
    '生日',
    'aniversário de cada membro',
    "each member's birthday",
    '每位成员的生日',
  ],
  CountingModule: [
    'Contagem',
    'Counting',
    '计数',
    'canal de contar em ordem',
    'count-in-order channel',
    '按顺序计数频道',
  ],
  CustomCommandsModule: [
    'Comandos próprios',
    'Custom commands',
    '自定义命令',
    'comandos que você cria',
    'commands you write',
    '自建命令',
  ],
  DropsModule: [
    'Drops',
    'Drops',
    '掉落',
    'sorteios rápidos de itens',
    'quick item drops',
    '快速掉落',
  ],
  FeedsModule: [
    'Feeds',
    'Feeds',
    '订阅源',
    'avisos de RSS no canal',
    'RSS posts in a channel',
    '频道内的 RSS 推送',
  ],
  GiveawaysModule: [
    'Sorteios',
    'Giveaways',
    '抽奖',
    'sorteios com entrada por botão',
    'giveaways with button entry',
    '按钮参与的抽奖',
  ],
  HoneypotModule: [
    'Honeypot',
    'Honeypot',
    '蜜罐',
    'canal armadilha contra bots',
    'trap channel for bots',
    '捕获机器人的陷阱频道',
  ],
  InvitesModule: [
    'Convites',
    'Invites',
    '邀请',
    'quem convidou quem',
    'who invited whom',
    '谁邀请了谁',
  ],
  PingModule: ['Ping', 'Ping', '延迟', 'latência do bot', 'bot latency', '机器人延迟'],
  PluginsModule: [
    'Plugins',
    'Plugins',
    '插件',
    'comandos para instalar e listar',
    'install and list plugins',
    '安装与列出插件',
  ],
  PrivacyModule: [
    'Privacidade',
    'Privacy',
    '隐私',
    'apagar e exportar seus dados',
    'erase and export data',
    '删除与导出数据',
  ],
  ReportsModule: [
    'Denúncias',
    'Reports',
    '举报',
    'membros denunciam para a equipe',
    'members report to staff',
    '成员向管理员举报',
  ],
  RolesModule: [
    'Cargos',
    'Roles',
    '角色',
    'cargos por reação e por menu',
    'reaction and menu roles',
    '反应与菜单角色',
  ],
  ScheduledPostsModule: [
    'Posts agendados',
    'Scheduled posts',
    '定时帖子',
    'mensagens com hora marcada',
    'messages on a timer',
    '定时发布的消息',
  ],
  StarboardModule: [
    'Starboard',
    'Starboard',
    '加精',
    'destaques por estrelas',
    'star-based highlights',
    '星标精选',
  ],
  TagsModule: [
    'Tags',
    'Tags',
    '标签',
    'textos salvos por atalho',
    'saved text snippets',
    '快捷保存的文本',
  ],
  TicketsModule: [
    'Tickets',
    'Tickets',
    '工单',
    'atendimento por ticket',
    'ticket support',
    '工单支持',
  ],
  VerificationModule: [
    'Verificação',
    'Verification',
    '验证',
    'portão de entrada do servidor',
    'server entry gate',
    '服务器入口验证',
  ],
  WelcomeModule: [
    'Boas-vindas',
    'Welcome',
    '欢迎',
    'mensagem de entrada e saída',
    'join and leave messages',
    '进出入消息',
  ],
};

const moduleLabel = (name: string, lang: Lang): [string, string] => {
  const row = MODULE_LABEL[name];
  if (!row) return [name.replace(/Module$/, ''), ''];
  const i = lang === 'pt' ? 0 : lang === 'zh' ? 2 : 1;
  return [row[i] ?? name, row[i + 3] ?? ''];
};

function BuiltinCard({
  group,
  lang,
  busy,
  canEdit,
  onToggleCommand,
  t,
}: {
  group: BuiltinGroup;
  lang: Lang;
  busy: Record<string, boolean> | undefined;
  canEdit: boolean;
  onToggleCommand: Props['onToggleCommand'];
  t: Props['t'];
}) {
  const [label, hint] = moduleLabel(group.module, lang);
  const off = group.commands.filter((c) => c.disabled).length;
  const initialsOf = label
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();

  return (
    <section className="card plug">
      <div className="plug-head">
        <div className="tile">{initialsOf}</div>
        <div className="plug-title">
          <div className="nm">{label}</div>
          <div className="path">{hint}</div>
        </div>
        <Stat>{t('ps.builtin')}</Stat>
        <div className="plug-actions">
          <span className="tag code" title={t('plug.usesTitle')}>
            {pl(group.uses, lang, 'unit.use1', 'unit.useN', t)}
          </span>
          {off ? <span className="tag">{t('plug.offN', { n: off })}</span> : null}
        </div>
      </div>
      <div className="plug-sec">
        <div className="sec">{t('cmd.commands')}</div>
        <ul className="cmds">
          {group.commands.map((cmd) => (
            <CommandRowItem
              key={cmd.code}
              cmd={cmd}
              scope="builtin"
              busy={!canEdit || Boolean(busy?.[`builtin:${cmd.code}`])}
              onToggle={onToggleCommand}
              t={t}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}

export function CommandsPage({
  lang,
  builtins,
  usage,
  busy,
  canEdit,
  onToggleCommand,
  onRefresh,
  t,
}: {
  lang: Lang;
  builtins: BuiltinGroup[] | null;
  usage: Usage | null;
  busy: Record<string, boolean>;
  canEdit: boolean;
  onToggleCommand: Props['onToggleCommand'];
  onRefresh: () => void;
  t: Props['t'];
}) {
  const total = (builtins ?? []).reduce((n, g) => n + g.commands.length, 0);
  const off = (builtins ?? []).reduce((n, g) => n + g.commands.filter((c) => c.disabled).length, 0);

  return (
    <>
      <PageHead
        title={t('cm.title')}
        lede={canEdit ? t('cm.lede') : t('role.readonly')}
        actions={
          canEdit ? (
            <button type="button" className="btn" onClick={onRefresh}>
              {t('btn.reload')}
            </button>
          ) : undefined
        }
      />

      <div className="metrics two" style={{ marginBottom: 16 }}>
        <Metric
          label={t('cm.metric.commands')}
          value={nf(total, lang)}
          delta={t('cm.metric.in', {
            n: pl((builtins ?? []).length, lang, 'unit.module1', 'unit.moduleN', t),
          })}
        />
        <Metric
          label={t('cm.metric.off')}
          value={nf(off, lang)}
          delta={off ? t('cm.metric.leave') : t('cm.metric.allOn')}
        />
      </div>

      {usage ? <UsageCard usage={usage} lang={lang} t={t} /> : null}

      {builtins === null ? (
        <div className="plug-list">
          <Card>
            <SkCardHead width={220} />
          </Card>
          <Card>
            <SkCardHead width={180} />
          </Card>
        </div>
      ) : builtins.length ? (
        <div className="plug-list">
          {builtins.map((g) => (
            <BuiltinCard
              key={g.module}
              group={g}
              lang={lang}
              busy={busy}
              canEdit={canEdit}
              onToggleCommand={onToggleCommand}
              t={t}
            />
          ))}
        </div>
      ) : (
        <Card>
          <Empty>{t('cm.empty')}</Empty>
        </Card>
      )}
    </>
  );
}
