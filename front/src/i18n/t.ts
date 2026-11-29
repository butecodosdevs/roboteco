import { DICT, type Dict, FALLBACK, type Lang } from './index';

export type Vars = Record<string, string | number>;

export interface I18n {
  readonly lang: Lang;
  t: (key: keyof Dict, vars?: Vars) => string;
}

/**
 * `{name}` interpolation, same placeholder syntax the single-file panel used so the
 * existing locale strings keep working untouched.
 */
export function createI18n(lang: Lang): I18n {
  const own = DICT[lang];
  const fallback = DICT[FALLBACK];
  return {
    lang,
    t(key, vars) {
      const raw = own[key] ?? fallback[key] ?? String(key);
      if (!vars) return raw;
      return raw.replace(/\{(\w+)\}/g, (whole: string, name: string) => {
        const value = vars[name];
        return value === undefined ? whole : String(value);
      });
    },
  };
}
