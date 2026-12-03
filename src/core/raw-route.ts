import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Client } from 'discord.js';

/**
 * The seam for a feature that needs the *raw* request body.
 *
 * Everything else goes through `panelGateway`, which gets the parsed JSON. A
 * signature check cannot use a parsed body: `JSON.parse` then `JSON.stringify` is
 * not byte-identical to what was sent, so the HMAC would never match. A feature that
 * verifies a signature registers here and reads the bytes it was given.
 */
export interface RawRoute {
  method: 'POST' | 'PUT' | 'DELETE';
  path: string;
  handle(
    client: Client,
    request: IncomingMessage,
    response: ServerResponse,
    raw: string,
  ): Promise<void>;
}

const routes = new Map<string, RawRoute>();

export function registerRawRoute(route: RawRoute): void {
  routes.set(route.path, route);
}

export const rawRoute = (method: string, path: string): RawRoute | undefined =>
  [...routes.values()].find((route) => route.method === method && route.path === path);
