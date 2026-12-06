import type { ReactNode } from 'react';

/** A skeleton block. `width` is a CSS length so callers keep the original shapes. */
export function Sk({
  width,
  height = 10,
  radius = 4,
}: {
  width: string;
  height?: number;
  radius?: number;
}) {
  return <span className="sk" style={{ width, height, borderRadius: radius }} />;
}

export function SkHead() {
  return (
    <div className="head">
      <div className="txt">
        <div style={{ marginBottom: 7 }}>
          <Sk width="64px" height={9} />
        </div>
        <Sk width="210px" height={21} radius={6} />
        <div style={{ marginTop: 10 }}>
          <Sk width="min(420px, 62%)" height={11} />
        </div>
      </div>
      <div className="actions">
        <Sk width="112px" height={28} radius={6} />
      </div>
    </div>
  );
}

export function SkMetrics({ count = 4 }: { count?: number }) {
  return (
    <div className="metrics">
      {/* Placeholder boxes: generated from a count, never reordered or diffed. */}
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static skeleton
        <div className="metric" key={i}>
          <Sk width="76px" height={9} />
          <div style={{ marginTop: 9 }}>
            <Sk width="88px" height={20} radius={5} />
          </div>
          <div style={{ marginTop: 8 }}>
            <Sk width="128px" height={9} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SkCardHead({ width = 118 }: { width?: number }) {
  return (
    <div className="sk-h">
      <Sk width={`${width}px`} height={11} />
      <Sk width="46px" height={9} />
    </div>
  );
}

export function SkList({ rows = 5 }: { rows?: number }) {
  return (
    <section className="card">
      <SkCardHead />
      <div>
        {Array.from({ length: rows }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static skeleton
          <div className="sk-row" key={i}>
            <span className="sk" style={{ width: 29, height: 29, borderRadius: 6 }} />
            <div className="sk-lines" style={{ flex: 1 }}>
              <Sk width="116px" height={11} />
              <Sk width="212px" height={9} />
            </div>
            <Sk width="64px" height={9} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function SkTable({ rows = 5 }: { rows?: number }) {
  return (
    <section className="card tblwrap">
      <div className="sk-row" style={{ padding: '9px 16px', borderTop: 0 }}>
        <Sk width="64px" height={9} />
        <Sk width="52px" height={9} />
        <Sk width="44px" height={9} />
        <div style={{ flex: 1 }} />
        <Sk width="40px" height={9} />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static skeleton
        <div className="sk-row" style={{ padding: '10px 16px' }} key={i}>
          <span className="sk" style={{ width: 27, height: 27, borderRadius: 5 }} />
          <div className="sk-lines" style={{ flex: 1 }}>
            <Sk width="108px" height={11} />
            <Sk width="154px" height={9} />
          </div>
          <Sk width="52px" height={9} />
          <Sk width="40px" height={9} />
        </div>
      ))}
    </section>
  );
}

export function PageHead({
  title,
  lede,
  actions,
  eyebrow,
}: {
  title: string;
  lede?: string;
  actions?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="head">
      <div className="txt">
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1>{title}</h1>
        {/* `lede` arrives already translated and may carry markup the caller built. */}
        {lede ? <p className="lede">{lede}</p> : null}
      </div>
      {actions ? <div className="actions">{actions}</div> : null}
    </div>
  );
}

export function Metric({
  label,
  value,
  delta,
}: {
  label: string;
  value: ReactNode;
  delta: ReactNode;
}) {
  return (
    <div className="metric">
      <div className="lbl">{label}</div>
      <div className="val">{value}</div>
      <div className="delta">{delta}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`.trim()}>{children}</section>;
}

export function CardHead({ title, sub }: { title: string; sub?: ReactNode }) {
  return (
    <div className="card-h">
      <h2>{title}</h2>
      {sub ? <span className="sub">{sub}</span> : null}
    </div>
  );
}

export function Stat({
  kind = '',
  children,
  title,
}: {
  kind?: '' | 'ok' | 'warn' | 'err';
  children: ReactNode;
  title?: string;
}) {
  return (
    <span className={`stat ${kind}`.trim()} title={title}>
      <i className="dot" />
      {children}
    </span>
  );
}

/** What each page shows until its data arrives. */
export function Skeleton({ view }: { view: string }) {
  if (view === 'plugins' || view === 'commands') {
    return (
      <>
        <SkHead />
        <div className="stack">
          <SkCardHead width={220} />
          <SkCardHead width={180} />
        </div>
      </>
    );
  }
  if (view === 'settings') {
    return (
      <>
        <SkHead />
        <div className="stack">
          <SkTable />
          <SkList rows={2} />
        </div>
      </>
    );
  }
  const overview = view === 'overview';
  const metrics = overview || view === 'moderation' || view === 'modules';
  return (
    <>
      <SkHead />
      {metrics ? <SkMetrics /> : null}
      <div className="cols">
        <div className="stack">
          <SkList rows={4} />
          {overview ? <SkList rows={3} /> : null}
        </div>
        <div className="stack">
          <SkList rows={3} />
          {overview ? (
            <>
              <SkList rows={2} />
              <SkList rows={2} />
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
