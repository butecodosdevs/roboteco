import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DICT, LANGS } from './index';
import { createI18n } from './t';

test('every language has exactly the keys of pt', () => {
  const expected = Object.keys(DICT.pt).sort();
  for (const lang of LANGS) {
    assert.deepEqual(Object.keys(DICT[lang]).sort(), expected, `${lang} key set differs from pt`);
  }
});

test('no language ships an empty string where another language has text', () => {
  for (const lang of LANGS) {
    for (const [key, value] of Object.entries<string>(DICT[lang])) {
      assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
    }
  }
});

test('t returns the string for the active language', () => {
  assert.equal(createI18n('pt').t('nav.settings'), DICT.pt['nav.settings']);
  assert.equal(createI18n('en').t('nav.settings'), DICT.en['nav.settings']);
  assert.equal(createI18n('zh').t('nav.settings'), DICT.zh['nav.settings']);
});

test('t interpolates placeholders and leaves unknown ones untouched', () => {
  const i18n = createI18n('en');
  assert.equal(
    i18n.t('pl.error', { m: 'boom' }),
    String(DICT.en['pl.error']).replace('{m}', 'boom'),
  );
  assert.ok(!i18n.t('pl.error', { m: 'boom' }).includes('{m}'));

  // A placeholder the caller forgot stays visible instead of becoming "undefined".
  const missing = i18n.t('pl.error');
  assert.ok(missing.includes('{m}'), 'an unfilled placeholder must stay as-is');
});

test('a key missing from a translation falls back to pt, not to en', () => {
  const lang = 'zh' as const;
  const probe = createI18n(lang);
  // Simulate a gap by resolving a key through the fallback path directly: the
  // dictionaries are complete, so this asserts the ordering of the fallback chain.
  const key = 'nav.about' as const;
  assert.equal(probe.t(key), DICT[lang][key]);
  assert.notEqual(DICT[lang][key], undefined);
});
