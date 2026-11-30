import {
  type ActionRowBuilder,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  type MessageActionRowComponentBuilder,
  MessageFlags,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from 'discord.js';

export interface CardField {
  name: string;
  value: string;
}

/** What the bot shows in a box: every card in the bot looks the same because it goes through here. */
export interface Card {
  /** A small line above the title, e.g. who posted a suggestion. */
  author?: string;
  /** Shown on the right; `thumbnail` wins when both are set. */
  authorIcon?: string;
  title?: string;
  url?: string;
  description?: string;
  fields?: CardField[];
  thumbnail?: string;
  image?: string;
  footer?: string;
  timestamp?: Date;
  rows?: ActionRowBuilder<MessageActionRowComponentBuilder>[];
}

// Discord's limits for a Components V2 message.
export const cardTextLimit = 4000;
export const cardComponentLimit = 40;

/** A message Discord would refuse: too many components, or nothing to show. */
export class CardError extends Error {
  constructor(
    readonly reason: 'too_large' | 'empty',
    message: string,
  ) {
    super(message);
  }
}

interface Texts {
  head: string;
  body: string;
}

function texts(card: Card): Texts {
  const title = card.title && (card.url ? `### [${card.title}](${card.url})` : `### ${card.title}`);
  const head = [card.author && `-# ${card.author}`, title, card.description]
    .filter(Boolean)
    .join('\n');
  const fields = (card.fields ?? []).map(({ name, value }) =>
    value.includes('\n') ? `**${name}**\n${value}` : `**${name}**: ${value}`,
  );
  const when = card.timestamp && `<t:${Math.floor(card.timestamp.getTime() / 1000)}:f>`;
  const footer = [card.footer, when].filter(Boolean).join(', ');
  const body = [fields.join('\n'), footer && `-# ${footer}`].filter(Boolean).join('\n\n');
  return { head, body };
}

/** Characters Discord counts: `container` joins a card's head and body with a blank line. */
const length = ({ head, body }: Texts) => head.length + body.length + (head && body ? 2 : 0);

// A cut inside one of these would leave raw markup: a mention, timestamp or link, or a [label](url).
const atoms = [
  { open: '<', whole: /^<[^<>\n]+>/ },
  { open: '[', whole: /^\[[^\]\n]*\]\([^)\s]*\)/ },
];

/** The longest start of `text` within `max` UTF-16 units that splits no character and no atom. */
function cut(text: string, max: number): string {
  let end = 0;
  for (const point of text) {
    if (end + point.length > max) break;
    end += point.length;
  }
  for (;;) {
    const before = end;
    for (const { open, whole } of atoms) {
      const start = end > 0 ? text.lastIndexOf(open, end - 1) : -1;
      const match = start >= 0 ? whole.exec(text.slice(start)) : null;
      if (match && start + match[0].length > end) end = start;
    }
    if (end === before) return text.slice(0, end);
  }
}

/** Cuts the longest text until the whole message fits Discord's text limit. */
function fit(all: Texts[]): void {
  const keys = ['head', 'body'] as const;
  for (;;) {
    const total = all.reduce((sum, t) => sum + length(t), 0);
    if (total <= cardTextLimit) return;
    let longest = { t: all[0] as Texts, key: keys[0] as (typeof keys)[number] };
    for (const t of all)
      for (const key of keys)
        if (t[key].length > longest.t[longest.key].length) longest = { t, key };
    const keep = Math.max(0, longest.t[longest.key].length - (total - cardTextLimit) - 1);
    longest.t[longest.key] = `${cut(longest.t[longest.key], keep)}…`;
  }
}

/** Null when the card has nothing to show: Discord refuses an empty container. */
function container(card: Card, { head, body }: Texts): ContainerBuilder | null {
  const box = new ContainerBuilder();
  const picture = card.thumbnail ?? card.authorIcon;
  const [beside, below] = head ? [head, body] : [body, ''];
  if (picture && beside) {
    box.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(beside))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(picture)),
    );
    if (below) box.addTextDisplayComponents(new TextDisplayBuilder().setContent(below));
  } else {
    const text = [head, body].filter(Boolean).join('\n\n');
    if (text) box.addTextDisplayComponents(new TextDisplayBuilder().setContent(text));
  }
  // With no text to sit beside, the thumbnail is shown as a picture of its own.
  const gallery = [picture && !beside ? picture : undefined, card.image].filter(
    (url): url is string => !!url,
  );
  if (gallery.length) {
    box.addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        gallery.map((url) => new MediaGalleryItemBuilder().setURL(url)),
      ),
    );
  }
  if (card.rows?.length) box.addActionRowComponents(card.rows);
  return box.components.length ? box : null;
}

const countComponents = (node: unknown): number => {
  if (!node || typeof node !== 'object') return 0;
  const { components, accessory } = node as { components?: unknown[]; accessory?: unknown };
  return (
    1 +
    (components ?? []).reduce<number>((sum, child) => sum + countComponents(child), 0) +
    countComponents(accessory)
  );
};

export interface CardMessageOptions {
  ephemeral?: boolean;
  /** Plain text above the cards, outside any box. */
  text?: string;
  /** Rows that belong to the whole message rather than to one card, placed after the cards. */
  rows?: ActionRowBuilder<MessageActionRowComponentBuilder>[];
}

/** A Components V2 message: pass to `reply`, `send` or `followUp`. */
export function cardMessage(input: Card | Card[], options: CardMessageOptions = {}) {
  const cards = Array.isArray(input) ? input : [input];
  const all = cards.map(texts);
  const lead: Texts = { head: options.text ?? '', body: '' };
  fit([lead, ...all]);
  const components: (
    | ContainerBuilder
    | TextDisplayBuilder
    | ActionRowBuilder<MessageActionRowComponentBuilder>
  )[] = [
    ...(lead.head ? [new TextDisplayBuilder().setContent(lead.head)] : []),
    ...cards.flatMap((card, i) => container(card, all[i] as Texts) ?? []),
    ...(options.rows ?? []),
  ];
  const count = components.reduce((sum, c) => sum + countComponents(c.toJSON()), 0);
  if (count > cardComponentLimit) {
    throw new CardError(
      'too_large',
      `the message has ${count} components; Discord allows ${cardComponentLimit}`,
    );
  }
  if (!components.length) throw new CardError('empty', 'the message has nothing to show');
  const flags = options.ephemeral
    ? MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
    : MessageFlags.IsComponentsV2;
  return { components, flags };
}

/**
 * For `edit` and `update`. Discord lets an edit turn a message into Components V2, never back, and
 * only when the same edit clears its content and embeds.
 */
export function cardEdit(
  input: Card | Card[],
  options: Omit<CardMessageOptions, 'ephemeral'> = {},
) {
  return { ...cardMessage(input, options), content: null, embeds: [] };
}
