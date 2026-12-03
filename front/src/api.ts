export type Lang = 'pt' | 'en' | 'zh';

export interface ApiInit {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
}

/**
 * The panel's error codes, translated. The server sends a code instead of prose so
 * the three languages can read the same response, and an unknown code passes the
 * raw text through rather than disappearing.
 */
export const ERROR_KEYS: Record<string, string> = {
  unknown_route: 'err.unknownRoute',
  unknown_guild: 'err.unknownGuild',
  no_guild: 'err.noGuild',
  method_not_allowed: 'err.method',
  unauthorized: 'err.unauthorized',
  disabled: 'err.disabled',
  body_too_large: 'err.tooLarge',
  wasm_missing: 'err.wasmMissing',
  unknown_command: 'err.unknownCommand',
  not_in_registry: 'err.notInRegistry',
  not_loaded: 'err.notLoaded',
  not_owned_by: 'err.notOwned',
  missing_plugin: 'err.missingPlugin',
  plugin_removal_is_a_repository_edit: 'err.removeInRepo',
  internal: 'err.internal',
  not_admin_here: 'err.notAdminHere',
  not_changeable: 'err.notChangeable',
  unknown_channel: 'err.unknownChannel',
  admin_only: 'err.adminOnly',
  read_only_setting: 'err.readOnlySetting',
  invalid_body: 'err.invalidBody',
};

export interface ApiDeps {
  /** Called with the translated message when the session is gone. */
  onUnauthorized: (message: string) => void;
  /** `describeError` needs the translator, which lives with the UI. */
  describeError: (raw: string) => string;
  /** Translations for the two non-code failures. */
  messages: { expired: string; off: string };
  fetchImpl?: typeof fetch;
}

export type Api = <T>(path: string, init?: ApiInit) => Promise<T>;

/**
 * The one fetch wrapper. `credentials: 'same-origin'` is what carries the session
 * cookie, and the 401 branch is the behaviour a rewrite most reliably loses, so it
 * lives here and not in each call site.
 */
export function createApi(deps: ApiDeps): Api {
  const doFetch = deps.fetchImpl ?? globalThis.fetch;
  return async function api<T>(path: string, init?: ApiInit): Promise<T> {
    const hasBody = init?.body !== undefined;
    const response = await doFetch(path, {
      method: init?.method ?? 'GET',
      credentials: 'same-origin',
      ...(hasBody && { headers: { 'content-type': 'application/json' } }),
      ...(hasBody && { body: JSON.stringify(init?.body) }),
    });
    const payload = (await response.json().catch(() => null)) as {
      error?: string;
      message?: string;
    } | null;
    if (response.status === 401) {
      deps.onUnauthorized(deps.messages.expired);
      throw new Error(deps.messages.expired);
    }
    if (!response.ok) {
      const raw = payload?.error;
      throw new Error(
        raw
          ? deps.describeError(raw)
          : response.status === 503
            ? deps.messages.off
            : `HTTP ${response.status}`,
      );
    }
    return payload as T;
  };
}
