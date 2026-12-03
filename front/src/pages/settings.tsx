import { useState } from 'react';
import { Card, CardHead, Empty, PageHead, Sk, Stat } from '../components';
import { pl } from '../format';
import type { Dict, Lang } from '../i18n';
import type { SettingsPayload } from '../types';

interface Props {
  lang: Lang;
  settings: SettingsPayload | null;
  access: string[] | null;
  me: string;
  saving: boolean;
  onSave: (changes: Record<string, string>) => void;
  onRestart: () => void;
  onAccessAdd: (email: string) => void;
  onAccessRemove: (email: string) => void;
  t: (key: keyof Dict, vars?: Record<string, string | number>) => string;
}

function AccessCard({
  lang,
  access,
  me,
  onAdd,
  onRemove,
  t,
}: {
  lang: Lang;
  access: string[] | null;
  me: string;
  onAdd: Props['onAccessAdd'];
  onRemove: Props['onAccessRemove'];
  t: Props['t'];
}) {
  const [email, setEmail] = useState('');

  if (access === null) {
    return (
      <section className="card pad" style={{ marginTop: 16 }}>
        <Sk width="220px" height={11} />
      </section>
    );
  }

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <CardHead
        title={t('access.title')}
        sub={pl(access.length, lang, 'unit.person1', 'unit.personN', t)}
      />
      <div className="rows">
        {access.length ? (
          access.map((entry) => (
            <div className="row-item" key={entry}>
              <div className="row-main">
                <div className="name mono">
                  {entry}
                  {entry === me ? <span className="tag acc">{t('access.you')}</span> : null}
                </div>
              </div>
              <div className="row-end">
                <button
                  type="button"
                  className="btn sm"
                  disabled={access.length <= 1}
                  title={access.length <= 1 ? t('access.only') : undefined}
                  onClick={() => onRemove(entry)}
                >
                  {t('access.remove')}
                </button>
              </div>
            </div>
          ))
        ) : (
          <Empty>{t('access.empty')}</Empty>
        )}
      </div>
      <div
        className="pad"
        style={{
          borderTop: '1px solid var(--line)',
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <input
          className="grow"
          type="email"
          autoComplete="off"
          spellCheck={false}
          placeholder={t('access.placeholder')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <button
          type="button"
          className="btn pri"
          onClick={() => {
            onAdd(email);
            setEmail('');
          }}
        >
          {t('access.add')}
        </button>
      </div>
      <div className="pad" style={{ paddingTop: 0 }}>
        <div className="hint" style={{ margin: 0 }}>
          {t('access.hint')}
        </div>
      </div>
    </section>
  );
}

export function SettingsPage({
  lang,
  settings,
  access,
  me,
  saving,
  onSave,
  onRestart,
  onAccessAdd,
  onAccessRemove,
  t,
}: Props) {
  // Only what the operator touched is sent: a masked secret left alone must not be
  // erased by sending "" back.
  const [draft, setDraft] = useState<Record<string, string>>({});

  const head = <PageHead title={t('set.title')} lede={t('set.lede')} />;

  if (!settings || settings.error) {
    return (
      <>
        {head}
        <Card>
          <Empty>{settings?.error ?? t('set.loading')}</Empty>
        </Card>
      </>
    );
  }

  const changed = Object.fromEntries(
    Object.entries(draft)
      .map(([key, value]) => [key, value.trim()] as const)
      .filter(([key, value]) => {
        const field = settings.fields.find((f) => f.key === key);
        return field && value !== (field.value ?? '');
      }),
  );

  return (
    <>
      {head}
      <section className="card">
        {settings.fields.map((f) => {
          const label = f.writable
            ? f.value === null
              ? t('set.empty')
              : f.active
                ? t('set.active')
                : t('set.saved')
            : t('set.readOnly');
          const cls = f.writable ? (f.value === null ? '' : f.active ? 'ok' : 'warn') : '';
          return (
            <div className="set-row" key={f.key}>
              <div className="set-label">
                <div className="nm">{t(`set.k.${f.key}` as keyof Dict)}</div>
                <div className="hint">{t(`set.h.${f.key}` as keyof Dict)}</div>
              </div>
              <div className="set-input">
                <input
                  type={f.secret ? 'password' : 'text'}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={t(`set.k.${f.key}` as keyof Dict)}
                  value={draft[f.key] ?? f.value ?? ''}
                  placeholder={f.secret ? t('set.notSet') : ''}
                  disabled={!f.writable}
                  onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                />
                <Stat
                  kind={cls as '' | 'ok' | 'warn'}
                  title={
                    !f.writable
                      ? t('set.readOnlyHint')
                      : f.restart && f.value !== null
                        ? t('set.restartTitle')
                        : undefined
                  }
                >
                  {label}
                </Stat>
              </div>
            </div>
          );
        })}
      </section>

      <AccessCard
        lang={lang}
        access={access}
        me={me}
        onAdd={onAccessAdd}
        onRemove={onAccessRemove}
        t={t}
      />

      <section className="card pad" style={{ marginTop: 16 }}>
        <div className="sec-title">{t('set.apply.title')}</div>
        <div className="hint" style={{ marginBottom: 10 }}>
          {t('set.apply.hint')}
        </div>
        <div className="actions">
          <button
            type="button"
            className="btn pri"
            disabled={saving}
            onClick={() => {
              onSave(changed);
              setDraft({});
            }}
          >
            {t('btn.save')}
          </button>
          <button type="button" className="btn" disabled={saving} onClick={onRestart}>
            {t('btn.restart')}
          </button>
        </div>
      </section>
    </>
  );
}
