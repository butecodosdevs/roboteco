import { Card, CardHead, PageHead } from '../components';
import { nf } from '../format';
import type { Dict, Lang } from '../i18n';
import type { Meta, Plugin } from '../types';

interface Props {
  lang: Lang;
  meta: Meta | null;
  plugins: Plugin[];
  t: (key: keyof Dict, vars?: Record<string, string | number>) => string;
}

export function AboutPage({ lang, meta, plugins, t }: Props) {
  const steps: [string, string][] = [1, 2, 3, 4, 5, 6].map((n) => [
    t(`ab.s${n}.t` as keyof Dict),
    t(`ab.s${n}.d` as keyof Dict),
  ]);

  return (
    <>
      <PageHead title={t('ab.title')} lede={t('ab.lede')} />

      <div className="cols">
        <div className="stack">
          <Card>
            <CardHead title={t('ab.steps.title')} />
            <div className="rows">
              {steps.map(([title, desc], i) => (
                <div className="row-item" style={{ alignItems: 'flex-start' }} key={title}>
                  <div className="tile">{i + 1}</div>
                  <div className="row-main">
                    <div className="name">{title}</div>
                    <div className="desc wrap">{desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="stack">
          <Card className="pad">
            <div className="sec-title">{t('ab.env.title')}</div>
            <dl className="dl">
              <dt>{t('ab.env.bot')}</dt>
              <dd>{meta?.bot?.tag ?? '—'}</dd>
              <dt>{t('ab.env.gateway')}</dt>
              <dd>{meta?.ping == null ? '—' : `${meta.ping} ms`}</dd>
              <dt>{t('ab.env.guilds')}</dt>
              <dd>{nf(meta?.guilds?.length ?? 0, lang)}</dd>
              <dt>{t('ab.env.plugins')}</dt>
              <dd>
                {nf(plugins.filter((p) => p.loaded).length, lang)} /{' '}
                {nf(plugins.length || (meta?.plugins?.length ?? 0), lang)}
              </dd>
              <dt>{t('ab.env.session')}</dt>
              <dd>
                {meta?.session === 'discord'
                  ? t('ab.env.sessionDiscord')
                  : t('ab.env.sessionToken')}
              </dd>
            </dl>
          </Card>

          <Card className="pad">
            <div className="sec-title">{t('ab.write.title')}</div>
            <div className="callout">{t('ab.write.body')}</div>
          </Card>
        </div>
      </div>
    </>
  );
}
