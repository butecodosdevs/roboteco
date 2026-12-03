import { ComponentType, MessageFlags } from 'discord.js';

type Node = { type?: number; content?: string; components?: Node[]; accessory?: Node };

const json = (component: unknown): Node =>
  component && typeof component === 'object' && 'toJSON' in component
    ? (component as { toJSON(): Node }).toJSON()
    : (component as Node);

function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  for (const child of node.components ?? []) walk(json(child), visit);
  if (node.accessory) walk(json(node.accessory), visit);
}

/** Everything a member reads in a Components V2 message (or a classic one's `content`). */
export function cardText(payload: { content?: string | null; components?: unknown[] }): string {
  const parts: string[] = payload.content ? [payload.content] : [];
  for (const component of payload.components ?? []) {
    walk(json(component), (node) => {
      if (node.type === ComponentType.TextDisplay && node.content) parts.push(node.content);
    });
  }
  return parts.join('\n');
}

/** What Discord counts against its text limit: every text display's content. */
export function textLength(payload: { components?: unknown[] }): number {
  let total = 0;
  for (const component of payload.components ?? []) {
    walk(json(component), (node) => {
      if (node.type === ComponentType.TextDisplay) total += node.content?.length ?? 0;
    });
  }
  return total;
}

export function containers(payload: { components?: unknown[] }) {
  return (payload.components ?? [])
    .map(json)
    .filter((node) => node.type === ComponentType.Container) as (Node & {
    accent_color?: number | null;
  })[];
}

export function isComponentsV2(payload: { flags?: unknown }): boolean {
  return (Number(payload.flags ?? 0) & MessageFlags.IsComponentsV2) !== 0;
}
