import { useState } from 'react';
import { Card, CardHead, Empty, Metric, PageHead, Stat } from '../components';
import { change, nf, pl } from '../format';
import type { Dict, Lang } from '../i18n';
import { Icon } from '../icons';
import type { ModuleChange, ModuleRow, Modules } from '../types';

interface Props {
  lang: Lang;
  data: Modules;
  busy: Record<string, boolean>;
  onChange: (change: ModuleChange) => void;
  t: (key: keyof Dict, vars?: Record<string, string | number>) => string;
}

const GROUPS = ['protection', 'moderation', 'members', 'talk'] as const;
const FILTERS = ['all', 'on', 'off', 'fix'] as const;
type Filter = (typeof FILTERS)[number];

const nameOf = (m: ModuleRow, t: Props['t']) => t(`mo.${m.id}` as keyof Dict);
const aboutOf = (m: ModuleRow, t: Props['t']) => t(`mo.${m.id}.d` as keyof Dict);
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function problemText(m: ModuleRow, t: Props['t']): string {
  if (!m.problem) return '';
  const { code, detail } = m.problem;
  const name =
    code === 'missing_permission' ? t(`perm.discord.${detail}` as keyof Dict) : (detail ?? '');
  return t(`mo.problem.${code}` as keyof Dict, { name });
}

function State({ m, t }: { m: ModuleRow; t: Props['t'] }) {
  if (m.problem) return <Stat kind="warn">{t('mo.state.fix')}</Stat>;
  if (!m.on) return <Stat>{t('mo.state.off')}</Stat>;
  return <Stat kind="ok">{m.always ? t('mo.state.always') : t('mo.state.on')}</Stat>;
}

function Control({ m, data, busy, onChange, t }: { m: ModuleRow } & Omit<Props, 'lang'>) {
  if (!data.editable || !m.control) return null;
  const name = nameOf(m, t);
  const waiting = busy[`module:${m.id}`] ?? false;
  if (m.control.kind === 'switch') {
    return (
      <button
        type="button"
        className={m.on ? 'sw on' : 'sw'}
        role="switch"
        aria-checked={m.on}
        aria-label={name}
        disabled={waiting}
        onClick={() => onChange({ id: m.id, on: !m.on })}
      >
        <i />
      </button>
    );
  }
  const chosen = m.control.channel;
  const gone = chosen && !data.textChannels.some((c) => c.id === chosen);
  return (
    <select
      className="mo-channel"
      aria-label={t('mo.channelOf', { name })}
      value={chosen ?? ''}
      disabled={waiting}
      onChange={(e) => onChange({ id: m.id, channel: e.target.value || null })}
    >
      <option value="">{t('mo.noChannel')}</option>
      {gone ? <option value={chosen}>{t('mo.goneChannel')}</option> : null}
      {data.textChannels.map((c) => (
        <option value={c.id} key={c.id}>
          #{c.name}
        </option>
      ))}
    </select>
  );
}

function Row({ m, ...props }: { m: ModuleRow } & Props) {
  const { lang, t } = props;
  return (
    <div className={m.on ? 'row-item module' : 'row-item module off'}>
      <div className="row-main">
        <div className="name">{nameOf(m, t)}</div>
        <div className={m.problem ? 'meta late' : 'meta'}>
          {m.problem ? problemText(m, t) : aboutOf(m, t)}
        </div>
        <div className="meta">
          {m.channels.map((name) => (
            <span key={name}>#{name}</span>
          ))}
          <code className="mono">{m.command}</code>
          {m.uses ? <span>{pl(m.uses, lang, 'unit.use1', 'unit.useN', t)}</span> : null}
        </div>
      </div>
      <div className="row-end">
        <State m={m} t={t} />
        <Control m={m} {...props} />
      </div>
    </div>
  );
}

function UseCard({ modules, lang, t }: { modules: ModuleRow[]; lang: Lang; t: Props['t'] }) {
  const top = modules
    .filter((m) => m.uses > 0)
    .sort((a, b) => b.uses - a.uses)
    .slice(0, 5);
  const max = top[0]?.uses ?? 1;
  // A tie names no leader.
  const leader = top[0] && top[0].uses !== top[1]?.uses ? top[0] : null;
  return (
    <Card>
      <CardHead
        title={leader ? t('mo.lead', { name: nameOf(leader, t) }) : t('mo.use')}
        sub={t('mo.days7')}
      />
      <div className="pad">
        {top.length ? (
          <div className="bars-list">
            {top.map((m) => (
              <div className={m.uses === max ? 'b hl' : 'b'} key={m.id}>
                <span className="nm">{nameOf(m, t)}</span>
                <span className="v">{nf(m.uses, lang)}</span>
                <div className="track">
                  <i style={{ width: `${((m.uses / max) * 100).toFixed(1)}%` }} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="hint">{t('mo.useNone')}</div>
        )}
      </div>
    </Card>
  );
}

export function ModulesPage({ lang, data, busy, onChange, t }: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const { modules, commands, people } = data;

  const matches: Record<Filter, (m: ModuleRow) => boolean> = {
    all: () => true,
    on: (m) => m.on,
    off: (m) => !m.on,
    fix: (m) => m.problem !== null,
  };
  const found = (m: ModuleRow) =>
    plain(`${nameOf(m, t)} ${aboutOf(m, t)} ${m.command}`).includes(plain(query.trim()));

  const on = modules.filter(matches.on).length;
  const broken = modules.filter(matches.fix);
  const shown = modules.filter((m) => matches[filter](m) && found(m));
  const count = { n: nf(on, lang), total: nf(modules.length, lang) };
  const versus = (now: number, before: number) =>
    t('mod.versus', { d: change(now - before, lang), n: nf(before, lang) });

  return (
    <>
      <PageHead
        title={
          broken.length
            ? t('mo.titleFix', { ...count, fix: pl(broken.length, lang, 'mo.fix1', 'mo.fixN', t) })
            : t('mo.title', count)
        }
        lede={t('mo.lede')}
        actions={
          <fieldset className="seg" aria-label={t('mo.filter')}>
            {FILTERS.map((f) => (
              <button
                type="button"
                key={f}
                aria-pressed={f === filter}
                onClick={() => setFilter(f)}
              >
                {f === 'fix' ? `${t('mo.f.fix')} (${nf(broken.length, lang)})` : t(`mo.f.${f}`)}
              </button>
            ))}
          </fieldset>
        }
      />

      {broken.length ? (
        <section className="alerts" aria-label={t('mo.alerts')}>
          {broken.map((m) => (
            <div className="alert" key={m.id}>
              <span className="ic">
                <Icon name="alert" size={20} />
              </span>
              <div className="txt">
                <b>{nameOf(m, t)}</b>
                <span>{problemText(m, t)}</span>
              </div>
            </div>
          ))}
        </section>
      ) : null}

      <div className="metrics">
        <Metric
          label={t('mo.m.on')}
          value={
            <>
              {nf(on, lang)}
              <small>
                {' '}
                {t('ov.m.of')} {nf(modules.length, lang)}
              </small>
            </>
          }
          delta={t('mo.m.onHint')}
        />
        <Metric
          label={t('mo.m.fix')}
          value={nf(broken.length, lang)}
          delta={broken.length ? t('mo.m.fixHint') : t('mo.m.fixNone')}
        />
        <Metric
          label={t('mo.m.commands')}
          value={nf(commands.week, lang)}
          delta={versus(commands.week, commands.previousWeek)}
        />
        <Metric
          label={t('mo.m.people')}
          value={nf(people.week, lang)}
          delta={versus(people.week, people.previousWeek)}
        />
      </div>

      <div className="cols">
        <div className="stack">
          <input
            type="search"
            className="mo-search"
            value={query}
            placeholder={t('mo.search')}
            aria-label={t('mo.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
          {GROUPS.map((group) => {
            const rows = shown.filter((m) => m.group === group);
            if (!rows.length) return null;
            const whole = modules.filter((m) => m.group === group);
            return (
              <Card key={group}>
                <CardHead
                  title={t(`mo.g.${group}`)}
                  sub={t('mo.count', {
                    n: nf(whole.filter(matches.on).length, lang),
                    total: nf(whole.length, lang),
                  })}
                />
                <div className="rows">
                  {rows.map((m) => (
                    <Row
                      key={m.id}
                      m={m}
                      lang={lang}
                      data={data}
                      busy={busy}
                      onChange={onChange}
                      t={t}
                    />
                  ))}
                </div>
              </Card>
            );
          })}
          {shown.length ? null : (
            <Card>
              <Empty>{filter === 'fix' && !query ? t('mo.noFix') : t('mo.none')}</Empty>
            </Card>
          )}
        </div>
        <div className="stack">
          <UseCard modules={modules} lang={lang} t={t} />
        </div>
      </div>
      <p className="hint">{t(data.editable ? 'mo.editable' : 'mo.readonly')}</p>
    </>
  );
}
