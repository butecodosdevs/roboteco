import { Card, CardHead, Empty, Metric, PageHead } from '../components';
import { nf, pl, when } from '../format';
import type { Dict, Lang } from '../i18n';
import type { CaseRow, Overview } from '../types';

interface Props {
  lang: Lang;
  data: Overview;
  t: (key: keyof Dict, vars?: Record<string, string | number>) => string;
}

const ACTION_CLASS: Record<string, string> = {
  warn: 'warn',
  timeout: 'warn',
  kick: 'err',
  ban: 'err',
};

function userCell(name: string | null, id: string) {
  if (!name) return <span className="mono dim">{id}</span>;
  return (
    <>
      {name}
      <span className="mono dim" style={{ marginLeft: 6 }}>
        {id.slice(-4)}
      </span>
    </>
  );
}

function CaseTable({ rows, t }: { rows: CaseRow[]; t: Props['t'] }) {
  if (!rows.length) return <Empty>{t('ov.cases.empty')}</Empty>;
  return (
    <div className="tblwrap">
      <table>
        <thead>
          <tr>
            <th>{t('col.n')}</th>
            <th>{t('col.action')}</th>
            <th>{t('col.target')}</th>
            <th>{t('col.moderator')}</th>
            <th>{t('col.reason')}</th>
            <th className="r">{t('col.when')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.number}>
              <td className="mono dim">{r.number}</td>
              <td>
                <span className={`tag ${ACTION_CLASS[r.action] ?? ''}`.trim()}>
                  {t(`action.${r.action}` as keyof Dict)}
                </span>
              </td>
              <td>{userCell(r.targetName, r.targetId)}</td>
              <td className="dim">{userCell(r.moderatorName, r.moderatorId)}</td>
              <td className="muted cell-clip" title={r.reason ?? ''}>
                {r.reason ?? t('reason.none')}
              </td>
              <td className="r dim num">{when(r.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function OverviewPage({ lang, data, t }: Props) {
  const k = data.counters;
  const cases = data.cases.slice(0, 6);

  const byAction = data.byAction.map((r) => ({ action: r.action, total: Number(r.total) }));
  const byMax = Math.max(1, ...byAction.map((r) => r.total));

  const stored: [keyof Dict, number][] = (
    [
      ['ov.stored.commands', k.commands],
      ['ov.stored.selfRoles', k.selfRoles],
      ['ov.stored.birthdays', k.birthdays],
      ['ov.stored.invites', k.invites],
      ['ov.stored.scheduled', k.scheduledPosts],
      ['ov.stored.starboard', k.starboardEntries],
    ] as [keyof Dict, number][]
  ).filter(([, value]) => Number(value) > 0);

  const channels: { k: string; name: string; v: string }[] = [
    ...data.drops.map((d) => ({
      k: t('ov.channels.drop'),
      name: t('ov.channels.dropDesc', { n: nf(d.every, lang), ch: d.channelId }),
      v: `${nf(d.xp, lang)} XP`,
    })),
    ...data.hubs.map((h) => ({
      k: t('ov.channels.voice'),
      name:
        t('ov.channels.voiceDesc', {
          ch: h.channelId,
          limit: h.userLimit || t('ov.channels.voiceLimitFree'),
        }) +
        (h.emptyTimeoutSeconds ? t('ov.channels.voiceTimeout', { n: h.emptyTimeoutSeconds }) : ''),
      v: '',
    })),
    ...(data.counting
      ? [
          {
            k: t('ov.channels.counting'),
            name: t('ov.channels.countingDesc', {
              ch: data.counting.channelId,
              n: nf(data.counting.record, lang),
            }),
            v: t('ov.channels.current', { n: nf(data.counting.current, lang) }),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHead title={t('ov.title')} lede={t('ov.lede')} />

      <div className="metrics">
        <Metric label={t('ov.m.cases')} value={nf(k.cases, lang)} delta={t('ov.m.casesHint')} />
        <Metric
          label={t('ov.m.tickets')}
          value={nf(k.openTickets, lang)}
          delta={pl(k.openReports, lang, 'unit.report1', 'unit.reportN', t)}
        />
        <Metric
          label={t('ov.m.suggestions')}
          value={nf(k.pendingSuggestions, lang)}
          delta={pl(k.liveGiveaways, lang, 'unit.giveaway1', 'unit.giveawayN', t)}
        />
        <Metric
          label={t('ov.m.feeds')}
          value={
            <>
              {nf(k.failingFeeds, lang)}
              <small>
                {' '}
                {t('ov.m.of')} {nf(k.feeds, lang)}
              </small>
            </>
          }
          delta={
            k.feeds ? (k.failingFeeds ? t('ov.feedsFail') : t('ov.feedsOk')) : t('ov.feedsNone')
          }
        />
      </div>

      <div className="cols">
        <div className="stack">
          <Card className="tblwrap">
            <CardHead
              title={t('ov.cases.title')}
              sub={pl(k.cases, lang, 'unit.case1', 'unit.caseN', t)}
            />
            <CaseTable rows={cases} t={t} />
          </Card>

          <Card className="pad">
            <div className="sec-title">{t('ov.split.title')}</div>
            <div className="bars-list">
              {byAction.length ? (
                byAction.map((r) => (
                  <div className={r.total === byMax ? 'b hl' : 'b'} key={r.action}>
                    <span className="nm">{t(`action.${r.action}` as keyof Dict)}</span>
                    <span className="v">{nf(r.total, lang)}</span>
                    <div className="track">
                      <i style={{ width: `${((r.total / byMax) * 100).toFixed(1)}%` }} />
                    </div>
                  </div>
                ))
              ) : (
                <div className="hint">{t('ov.split.empty')}</div>
              )}
            </div>
          </Card>
        </div>

        <div className="stack">
          <Card>
            <CardHead
              title={t('ov.leaders.title')}
              sub={pl(k.leveledMembers, lang, 'unit.memberXp1', 'unit.memberXpN', t)}
            />
            <div className="rows">
              {data.leaders.length ? (
                data.leaders.map((l, i) => (
                  <div className="row-item" key={l.userId}>
                    <div className="tile">{i + 1}</div>
                    <div className="row-main">
                      <div className="name">{l.name ?? l.userId}</div>
                      <div className="meta">{t('ov.leaders.level', { n: nf(l.level, lang) })}</div>
                    </div>
                    <div className="row-end">
                      <span className="num">
                        {nf(l.xp, lang)}
                        <span> XP</span>
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <Empty>{t('ov.leaders.empty')}</Empty>
              )}
            </div>
          </Card>

          <Card>
            <CardHead
              title={t('ov.stored.title')}
              sub={pl(stored.length, lang, 'unit.moduleData1', 'unit.moduleDataN', t)}
            />
            <div className="rows">
              {stored.length ? (
                stored.map(([key, value]) => (
                  <div className="row-item" key={key}>
                    <div className="row-main">
                      <div className="name">{t(key)}</div>
                    </div>
                    <div className="row-end">
                      <span className="num">{nf(value, lang)}</span>
                    </div>
                  </div>
                ))
              ) : (
                <Empty>{t('ov.stored.empty')}</Empty>
              )}
            </div>
          </Card>

          <Card>
            <CardHead title={t('ov.feeds.title')} sub={t('ov.feeds.failing')} />
            <div className="rows">
              {data.feeds.length ? (
                data.feeds.map((f) => (
                  <div className="row-item" key={f.url}>
                    <div className="row-main">
                      <div className="name">{f.title}</div>
                      <div className="meta cell-clip" title={f.url}>
                        {f.url}
                      </div>
                    </div>
                    <div className="row-end">
                      <span
                        className="num"
                        style={{ color: f.failures ? 'var(--red)' : 'var(--text-3)' }}
                      >
                        {nf(f.failures, lang)}
                        <span> {t('ov.feeds.count')}</span>
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <Empty>{t('ov.feeds.empty')}</Empty>
              )}
            </div>
          </Card>

          <Card>
            <CardHead title={t('ov.channels.title')} />
            <div className="rows">
              {channels.length ? (
                channels.map((ch) => (
                  <div className="row-item" key={`${ch.k}:${ch.name}`}>
                    <div className="row-main">
                      <div className="name">{ch.k}</div>
                      <div className="meta">{ch.name}</div>
                    </div>
                    {ch.v ? (
                      <div className="row-end">
                        <span className="num">{ch.v}</span>
                      </div>
                    ) : null}
                  </div>
                ))
              ) : (
                <Empty>{t('ov.channels.empty')}</Empty>
              )}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
