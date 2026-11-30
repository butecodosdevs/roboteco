import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type CommandNode,
  commandPaths,
  findCommandNames,
  findLayoutSymbols,
  stringLiterals,
} from '../../scripts/text-rules';

const subcommand = 1;
const group = 2;
// The shape `toJSON()` gives: a command with a subcommand, and one with a grouped subcommand.
const commands: CommandNode[] = [
  {
    name: 'tag',
    name_localizations: { 'pt-BR': 'tag' },
    options: [{ name: 'add', name_localizations: { 'pt-BR': 'adicionar' }, type: subcommand }],
  },
  {
    name: 'moderation',
    name_localizations: { 'pt-BR': 'moderacao' },
    options: [
      {
        name: 'log',
        type: group,
        options: [
          { name: 'unignore', name_localizations: { 'pt-BR': 'designorar' }, type: subcommand },
        ],
      },
    ],
  },
];
const paths = commandPaths(commands, ['pt-BR']);

test('a typed command name is reported in either language, with the placeholder to use', () => {
  const [en] = findCommandNames('No tags yet. Create one with /tag add.', paths);
  assert.match(en ?? '', /\{\/tag add\}/);
  const [pt] = findCommandNames('Remova um com /moderacao log designorar antes.', paths);
  assert.match(pt ?? '', /\{\/moderation log unignore\}/, 'the en-US path of the pt-BR names');
});

test('the placeholder passes, but only when it names a real command', () => {
  assert.deepEqual(findCommandNames('Create one with {/tag add}.', paths), []);
  assert.deepEqual(findCommandNames('Remove one with {/moderation log unignore}.', paths), []);
  assert.equal(findCommandNames('Create one with {/tag create}.', paths).length, 1);
  assert.equal(findCommandNames('Create one with {/tag adicionar}.', paths).length, 1, 'not pt-BR');
});

test('paths, URLs and words that are not commands are left alone', () => {
  for (const text of [
    'Recording into tests/fixtures/discord and plugins/dist/tag.wasm.',
    'See https://example.com/tag/add for more.',
    'Use /ban.',
    'Minutes everyone can be muted/deafened.',
  ]) {
    assert.deepEqual(findCommandNames(text, paths), [], text);
  }
});

test('only string literals are scanned, so comments and regexes cannot trip it', () => {
  const source = [
    '// Run /tag add in a comment',
    '/* and /tag add in a block */',
    'const re = /[\'"]\\/tag/;',
    "const reply = 'Create one with /tag add.';",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text handed to the scanner
    'const template = `Then ${"x"} /moderacao log designorar`;',
  ].join('\n');
  const flagged = stringLiterals(source)
    .filter((literal) => findCommandNames(literal.text, paths).length > 0)
    .map((literal) => literal.line);
  assert.deepEqual(flagged, [4, 5]);
});

test('a placeholder must name a command that runs, exactly', () => {
  assert.equal(
    findCommandNames('See {/moderation log}.', paths).length,
    1,
    'a group is not clickable',
  );
  assert.equal(
    findCommandNames('See {/moderation}.', paths).length,
    1,
    'nor a command with subcommands',
  );
  assert.equal(findCommandNames('See {/tag add }.', paths).length, 1, 'a trailing space breaks it');
});

test('a route that starts with a command word is not a command reference', () => {
  assert.deepEqual(findCommandNames("fetch('/tag/add')", paths), []);
});

test('escapes, regexes after keywords and nested templates do not hide a typed name', () => {
  const source = [
    "const a = 'Line one.\\n/tag add';",
    "function f(s) { return /'/.test(s); }",
    "const b = 'Use /tag add';",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: source text handed to the scanner
    'const c = `outer ${`inner ${1}`} /tag add`;',
    "const d = 'after the nesting, /tag add';",
  ].join('\n');
  const flagged = stringLiterals(source)
    .filter((literal) => findCommandNames(literal.text, paths).length > 0)
    .map((literal) => literal.line);
  assert.deepEqual(flagged, [1, 3, 4, 5]);
});

test('every kind of layout symbol is reported, with what to use instead', () => {
  for (const [text, kind] of [
    ['──────────', 'box-drawing line'],
    ['category MODERAÇÃO → FÓRUNS', 'arrow'],
    ['• Levels: your XP', 'bullet'],
    ['Suggestion #3 · Open', 'middle dot'],
    ['Deleted — by a moderator', 'dash'],
    ['How many messages (1–100)', 'dash'],
  ] as const) {
    const [problem] = findLayoutSymbols(text);
    assert.ok(problem?.includes(kind), `${text}: ${problem}`);
  }
  assert.equal(findLayoutSymbols('a → b → c').length, 2, 'each occurrence counts');
});

test('emoji, Markdown lists and ordinary punctuation are fine', () => {
  for (const text of [
    '✅ now allowed: Send Messages',
    '↩️ Back, ➡️ Next, ▪️ item',
    '❌ denied, ➖ back to default, ⏳ open, 🕊️ unban',
    '- Levels: your XP in each server.',
    'Suggestion #3: Open (by <@1>), 50% done; see {/tag add}.',
    'Ends <t:1:R>! Really?',
  ]) {
    assert.deepEqual(findLayoutSymbols(text), [], text);
  }
});

test('an escaped symbol is still the symbol on screen', () => {
  const source =
    "const a = 'old \\u2192 new';\nconst b = 'a \\u{00B7} b';\nconst c = 'a \\xB7 b';\nconst d = '\\u2705 ok';";
  const flagged = stringLiterals(source)
    .filter((literal) => findLayoutSymbols(literal.text).length > 0)
    .map((literal) => literal.line);
  assert.deepEqual(flagged, [1, 2, 3]);
});

test('a division after i++ does not hide the strings that follow it', () => {
  const source = "let n = i++ / 2; const b = 'a → b';";
  assert.equal(
    findLayoutSymbols(
      stringLiterals(source)
        .map((l) => l.text)
        .join(),
    ).length,
    1,
  );
});

test('a symbol in a comment is not bot text', () => {
  const source = "// old → new\nconst a = 'fine';\nconst b = 'old → new';";
  const flagged = stringLiterals(source)
    .filter((literal) => findLayoutSymbols(literal.text).length > 0)
    .map((literal) => literal.line);
  assert.deepEqual(flagged, [3]);
});
