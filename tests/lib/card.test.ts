import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
} from 'discord.js';
import { CardError, cardEdit, cardMessage, cardTextLimit } from '@/lib/card';
import { cardText, containers, textLength } from '../card-text';

const button = (id: string) =>
  new ButtonBuilder().setCustomId(id).setStyle(ButtonStyle.Primary).setLabel(id);

test('a card reads as title, text, labelled fields and a small footer, inside one container', () => {
  const sent = cardMessage({
    author: 'pedroosz',
    title: 'Case #7',
    url: 'https://discord.com/channels/1/2/3',
    description: 'Spam in #general',
    fields: [
      { name: 'User', value: '<@1>' },
      { name: 'Reason', value: 'line one\nline two' },
    ],
    footer: 'Suggestion #3',
    timestamp: new Date(1_000_000),
  });
  const text = cardText(sent);
  for (const part of [
    '-# pedroosz',
    '### [Case #7](https://discord.com/channels/1/2/3)',
    'Spam in #general',
    '**User**: <@1>',
    '**Reason**\nline one\nline two',
    '-# Suggestion #3, <t:1000:f>',
  ]) {
    assert.ok(text.includes(part), `has ${JSON.stringify(part)}`);
  }
  assert.equal(containers(sent).length, 1);
});

test('a thumbnail or author icon sits beside the title, and an image below the text', () => {
  const [box] = containers(
    cardMessage({ title: 'x', authorIcon: 'https://a/icon.png', image: 'https://a/big.png' }),
  );
  const kinds = (box?.components ?? []).map((c) => c.type);
  assert.deepEqual(kinds, [ComponentType.Section, ComponentType.MediaGallery]);
  const section = box?.components?.[0] as { accessory?: { media?: { url: string } } };
  assert.equal(section.accessory?.media?.url, 'https://a/icon.png');
});

test('buttons go inside the card; message-level rows and text go around the cards', () => {
  const sent = cardMessage(
    { title: 'Giveaway', rows: [new ActionRowBuilder<ButtonBuilder>().addComponents(button('a'))] },
    {
      text: 'hello',
      rows: [new ActionRowBuilder<ButtonBuilder>().addComponents(button('b'))],
    },
  );
  const top = sent.components.map((c) => c.toJSON().type);
  assert.deepEqual(top, [
    ComponentType.TextDisplay,
    ComponentType.Container,
    ComponentType.ActionRow,
  ]);
  const inside = containers(sent)[0]?.components?.map((c) => c.type);
  assert.ok(inside?.includes(ComponentType.ActionRow), 'the card keeps its own button');
});

test("text over Discord's limit is cut, longest first, and every card keeps its title", () => {
  const sent = cardMessage([
    // Footers give each card a body, which is joined to the head with a blank line.
    { title: 'first', description: 'a'.repeat(3000), footer: 'one' },
    { title: 'second', description: 'b'.repeat(3000), footer: 'two' },
    { title: 'third', description: 'short', footer: 'three' },
  ]);
  const text = cardText(sent);
  assert.ok(textLength(sent) <= cardTextLimit, `${textLength(sent)} characters`);
  assert.ok(textLength(sent) > cardTextLimit - 10, 'cut to the limit, not far below it');
  for (const title of ['first', 'second', 'third']) assert.ok(text.includes(`### ${title}`));
  assert.ok(text.includes('short'), 'the short one is untouched');
  assert.ok(text.includes('…'), 'a cut is visible');
});

test('more components than Discord allows is refused before sending', () => {
  const rows = Array.from({ length: 5 }, (_, r) =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      Array.from({ length: 5 }, (_, b) => button(`${r}-${b}`)),
    ),
  );
  assert.doesNotThrow(() => cardMessage({ title: 'ok', rows }), '1 + 1 + 5 rows of 5 fits');
  assert.throws(
    () =>
      cardMessage([
        { title: 'one', rows },
        { title: 'two', rows: rows.slice(0, 2) },
      ]),
    (error) => error instanceof CardError && error.reason === 'too_large',
  );
});

test('a thumbnail counts toward the 40 components: exactly 40 is sent, 41 is refused', () => {
  const rows = Array.from({ length: 6 }, (_, r) =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      Array.from({ length: 5 }, (_, b) => button(`${r}-${b}`)),
    ),
  );
  // Container, section, title, thumbnail, then 6 rows of a row and 5 buttons: 4 + 36.
  const card = { title: 'x', thumbnail: 'https://a/t.png', rows };
  assert.doesNotThrow(() => cardMessage(card));
  assert.throws(
    () => cardMessage(card, { text: 'one more' }),
    (error) => error instanceof CardError && error.reason === 'too_large',
  );
});

test('with no title or description, the thumbnail sits beside the fields', () => {
  const [box] = containers(
    cardMessage({ thumbnail: 'https://a/t.png', fields: [{ name: 'Count', value: '3' }] }),
  );
  const [section, ...rest] = box?.components ?? [];
  assert.equal(section?.type, ComponentType.Section);
  assert.equal(rest.length, 0, 'the fields are not repeated below');
  assert.equal(cardText({ components: [section] }), '**Count**: 3');
  assert.equal((section as any).accessory?.media?.url, 'https://a/t.png');
});

test('a card with only a picture shows it, and a card with nothing adds no empty box', () => {
  const [box] = containers(cardMessage({ thumbnail: 'https://a/t.png' }));
  const gallery = box?.components?.[0] as any;
  assert.equal(gallery?.type, ComponentType.MediaGallery);
  assert.deepEqual(
    gallery.items.map((item: any) => item.media.url),
    ['https://a/t.png'],
  );

  const textOnly = cardMessage([{}, { title: 'kept' }], { text: 'hello' });
  assert.equal(containers(textOnly).length, 1, 'the empty card is skipped');
  assert.throws(
    () => cardMessage({}),
    (error) => error instanceof CardError && error.reason === 'empty',
  );
});

test('a cut never splits an emoji, a mention or a link', () => {
  // Each text is just over the limit, and the cut point lands inside the last element.
  const cases = [
    { text: `${'a'.repeat(3998)}${'😀'.repeat(5)}`, kept: 'a'.repeat(3998) },
    { text: `${'a'.repeat(3995)}<@123456789012345678>${'b'.repeat(10)}`, kept: 'a'.repeat(3995) },
    { text: `${'a'.repeat(3990)}[label](https://a.b/c)${'b'.repeat(10)}`, kept: 'a'.repeat(3990) },
  ];
  for (const { text, kept } of cases) {
    const shown = cardText(cardMessage({ description: text }));
    assert.doesNotMatch(shown, /[\uD800-\uDFFF]/u, 'no half of a surrogate pair');
    assert.equal(shown, `${kept}…`);
  }
});

test('flags: always Components V2, ephemeral only when asked, and an edit clears the old format', () => {
  assert.equal(cardMessage({ title: 'x' }).flags, MessageFlags.IsComponentsV2);
  assert.equal(
    cardMessage({ title: 'x' }, { ephemeral: true }).flags,
    MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
  );
  const edit = cardEdit({ title: 'x' });
  assert.equal(edit.content, null);
  assert.deepEqual(edit.embeds, []);
});
