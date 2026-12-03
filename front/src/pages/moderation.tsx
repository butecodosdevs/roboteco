import { useState } from 'react';
import { Card, CardHead, Empty, Metric, PageHead } from '../components';
import { ago, change, nf, pl } from '../format';
import type { Dict, Lang } from '../i18n';
import type { Moderation, Report } from '../types';
import { CaseTable } from './cases';

interface Props {
  lang: Lang;
  data: Moderation;
  t: (key: keyof Dict, vars?: Record<string, string | number>) => string;
}

const HOUR = 3_600_000;
const waited = (report: Report) => Date.now() - Date.parse(report.createdAt);

function Queue({ rows, lang, t }: { rows: Report[]; lang: Lang; t: Props['t'] }) {
  if (!rows.length) return <Empty>{t('mod.queue.empty')}</Empty>;
  return (
    <div className="tblwrap stacked">
      <table>
        <thead>
          <tr>
            <th>{t('mod.col.report')}</th>
            <th>{t('mod.col.channel')}</th>
            <th className="r">{t('mod.col.waiting')}</th>
            <th>
              <span className="sr-only">{t('mod.open')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <b className="rep-reason">{r.reason}</b>
                {r.messageUrl ? (
                  <blockquote className="quote">{r.excerpt || t('mod.noText')}</blockquote>
                ) : null}
                <span className="rep-who">
                  {t('mod.who', {
                    target: r.targetName ?? r.targetId,
                    reporter: r.reporterName ?? r.reporterId,
                  })}
                </span>
              </td>
              <td className="muted">
                {r.channelId ? `#${r.channelName ?? r.channelId}` : t('mod.noChannel')}
              </td>
              <td className="r">
                <span className={waited(r) >= HOUR ? 'wait late' : 'wait'}>
                  {ago(waited(r), lang)}
                </span>
              </td>
              <td className="r">
                {r.messageUrl ? (
                  <a className="btn sm" href={r.messageUrl} target="_blank" rel="noreferrer">
                    {t('mod.open')}
                  </a>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({
  items,
  lang,
}: {
  items: { key: string; name: string; total: number }[];
  lang: Lang;
}) {
  const max = Math.max(1, ...items.map((i) => i.total));
  return (
    <div className="bars-list">
      {items.map((i) => (
        <div className={i.total === max ? 'b hl' : 'b'} key={i.key}>
          <span className="nm">{i.name}</span>
          <span className="v">{nf(i.total, lang)}</span>
          <div className="track">
            <i style={{ width: `${((i.total / max) * 100).toFixed(1)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ModerationPage({ lang, data, t }: Props) {
  const [tab, setTab] = useState<'queue' | 'cases'>('queue');
  const { queue, reports, punishments } = data;
  const first = queue[0];
  const { late } = reports;
  const overLimit = reports.open > queue.length;

  const versus = (now: number, before: number) =>
    t('mod.versus', { d: change(now - before, lang), n: nf(before, lang) });

  const channels = data.byChannel.map((c) => ({
    key: c.channelId,
    name: `#${c.channelName ?? c.channelId}`,
    total: c.total,
  }));
  const actions = data.byAction.map((a) => ({
    key: a.action,
    name: t(`action.${a.action}` as keyof Dict),
    total: a.total,
  }));
  // A card names the leader only when there is one; a tie is said as a tie.
  const leads = (items: { total: number }[]) =>
    items.length > 0 && items[0]?.total !== items[1]?.total;

  const queueTitle = !queue.length
    ? t('mod.queue.none')
    : late
      ? pl(late, lang, 'mod.late1', 'mod.lateN', t)
      : t('mod.queue.onTime');

  return (
    <>
      <PageHead
        title={
          first
            ? t('mod.title', {
                n: pl(reports.open, lang, 'mod.waiting1', 'mod.waitingN', t),
                age: ago(waited(first), lang),
              })
            : t('mod.titleEmpty')
        }
        lede={t('mod.lede')}
        actions={
          <fieldset className="seg" aria-label={t('mod.show')}>
            <button type="button" aria-pressed={tab === 'queue'} onClick={() => setTab('queue')}>
              {t('mod.tab.queue', { n: nf(reports.open, lang) })}
            </button>
            <button type="button" aria-pressed={tab === 'cases'} onClick={() => setTab('cases')}>
              {t('mod.tab.cases')}
            </button>
          </fieldset>
        }
      />

      <div className="metrics">
        <Metric
          label={t('mod.m.open')}
          value={nf(reports.open, lang)}
          delta={late ? pl(late, lang, 'mod.late1', 'mod.lateN', t) : t('mod.m.onTime')}
        />
        <Metric
          label={t('mod.m.received')}
          value={nf(reports.week, lang)}
          delta={versus(reports.week, reports.previousWeek)}
        />
        <Metric
          label={t('mod.m.answered')}
          value={
            <>
              {nf(reports.weekAnswered, lang)}
              <small>
                {' '}
                {t('ov.m.of')} {nf(reports.week, lang)}
              </small>
            </>
          }
          delta={t('mod.m.answeredHint')}
        />
        <Metric
          label={t('mod.m.punishments')}
          value={nf(punishments.week, lang)}
          delta={versus(punishments.week, punishments.previousWeek)}
        />
      </div>

      <div className="cols">
        {tab === 'queue' ? (
          <Card>
            <CardHead
              title={queueTitle}
              sub={
                overLimit
                  ? t('mod.queue.part', {
                      n: nf(queue.length, lang),
                      total: nf(reports.open, lang),
                    })
                  : t('mod.queue.sub')
              }
            />
            <Queue rows={queue} lang={lang} t={t} />
          </Card>
        ) : (
          <Card>
            <CardHead
              title={t('mod.cases.title')}
              sub={t('mod.cases.sub', {
                n: nf(data.cases.length, lang),
                total: nf(data.casesTotal, lang),
              })}
            />
            <CaseTable rows={data.cases} t={t} stacked />
          </Card>
        )}

        <div className="stack">
          <Card>
            <CardHead
              title={
                leads(channels)
                  ? t('mod.channels.lead', { ch: channels[0]?.name ?? '' })
                  : t('mod.channels.title')
              }
              sub={t('mod.days30')}
            />
            <div className="pad">
              {channels.length ? (
                <Bars items={channels} lang={lang} />
              ) : (
                <div className="hint">{t('mod.channels.empty')}</div>
              )}
            </div>
          </Card>
          <Card>
            <CardHead
              title={
                leads(actions)
                  ? t('mod.actions.lead', { a: actions[0]?.name ?? '' })
                  : t('mod.actions.title')
              }
              sub={t('mod.days30')}
            />
            <div className="pad">
              {actions.length ? (
                <Bars items={actions} lang={lang} />
              ) : (
                <div className="hint">{t('mod.actions.empty')}</div>
              )}
            </div>
          </Card>
        </div>
      </div>

      <p className="hint">{t('mod.readonly')}</p>
    </>
  );
}
