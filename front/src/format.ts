import type { Lang } from './i18n';

export const LANGS: readonly [Lang, string][] = [
  ['pt', 'Português'],
  ['en', 'English'],
  ['zh', '中文'],
];

export const locale = (lang: Lang): string =>
  lang === 'pt' ? 'pt-BR' : lang === 'zh' ? 'zh-CN' : 'en-US';

export const nf = (value: unknown, lang: Lang): string =>
  Number(value ?? 0).toLocaleString(locale(lang));

/** `1234` → `1.234 membros`, singular and plural taken from the dictionary. */
export const pl = (
  value: number,
  lang: Lang,
  one: string,
  many: string,
  t: (key: never) => string,
): string => `${nf(value, lang)} ${t((value === 1 ? one : many) as never)}`;

export const initials = (name: string | undefined): string => {
  const words = (name || '?')
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0] ?? '?';
  return (words.length > 1 ? words.slice(0, 2).map((w) => w[0] ?? '') : [first.slice(0, 2)])
    .join('')
    .toUpperCase();
};

/** `2024-03-09T14:05:00Z` → `09/03 14:05`, in the browser's timezone. */
export const when = (iso: string): string => {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm} ${d.toTimeString().slice(0, 5)}`;
};

/** How long, in the largest unit that fits: `8 min`, `3 h`, `2 d`. */
export const ago = (ms: number, lang: Lang): string => {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const [value, unit] =
    minutes < 60
      ? [minutes, 'minute']
      : minutes < 1440
        ? [Math.floor(minutes / 60), 'hour']
        : [Math.floor(minutes / 1440), 'day'];
  return value.toLocaleString(locale(lang), { style: 'unit', unit, unitDisplay: 'short' });
};

/** `+3`, `-2` or `0`. */
export const change = (value: number, lang: Lang): string =>
  value.toLocaleString(locale(lang), { signDisplay: 'exceptZero' });

export const storedLang = (): Lang | null => {
  try {
    const raw = localStorage.getItem('lang');
    return raw === 'pt' || raw === 'en' || raw === 'zh' ? raw : null;
  } catch {
    return null;
  }
};

export const browserLang = (): Lang => {
  const l = (navigator.language || 'pt').toLowerCase();
  if (l.startsWith('pt')) return 'pt';
  if (l.startsWith('zh')) return 'zh';
  return 'en';
};

export const storedTheme = (): 'dark' | 'light' | null => {
  try {
    const raw = localStorage.getItem('theme');
    return raw === 'dark' || raw === 'light' ? raw : null;
  } catch {
    return null;
  }
};
