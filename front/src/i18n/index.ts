// Generated from web/index.html by scripts/extract-i18n.mjs. Edit here from now on.
// biome-ignore-all lint: one key per line keeps a diff readable and a missing key obvious.

import { en } from './en';
import { pt } from './pt';
import type { Dict, Lang } from './types';
import { zh } from './zh';

export { LANGS } from './types';
export type { Dict, Lang };

// `pt` and not `en`: a key missing from a translation falls back to the original
// language of the panel, which is what the single-file version did.
export const DICT: Record<Lang, Dict> = { pt, en, zh };
export const FALLBACK: Lang = 'pt';
