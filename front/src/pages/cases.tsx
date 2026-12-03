import { Empty } from '../components';
import { when } from '../format';
import type { Dict } from '../i18n';
import type { CaseRow } from '../types';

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

export function CaseTable({
  rows,
  t,
  stacked = false,
}: {
  rows: CaseRow[];
  t: (key: keyof Dict, vars?: Record<string, string | number>) => string;
  stacked?: boolean;
}) {
  if (!rows.length) return <Empty>{t('ov.cases.empty')}</Empty>;
  return (
    <div className={stacked ? 'tblwrap stacked' : 'tblwrap'}>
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
