import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createApi, ERROR_KEYS } from './api';
import { PageHead, Skeleton } from './components';
import { browserLang, initials, LANGS, nf, pl, storedLang } from './format';
import type { Dict, Lang } from './i18n';
import { createI18n } from './i18n/t';
import { DiscordMark, Icon } from './icons';
import { AboutPage } from './pages/about';
import { ModerationPage } from './pages/moderation';
import { ModulesPage } from './pages/modules';
import { OverviewPage } from './pages/overview';
import { CommandsPage, PluginsPage } from './pages/plugins';
import { SettingsPage } from './pages/settings';
import type {
  AuthStatus,
  BuiltinGroup,
  BuiltinsPayload,
  Meta,
  Moderation,
  ModuleChange,
  Modules,
  Overview,
  Plugin,
  PluginsPayload,
  SettingsPayload,
  Usage,
} from './types';

type View = 'overview' | 'moderation' | 'modules' | 'plugins' | 'commands' | 'settings' | 'about';

const NAV: { view: View; group?: 'server' | 'platform' }[] = [
  { view: 'overview', group: 'server' },
  { view: 'moderation', group: 'server' },
  { view: 'modules', group: 'server' },
  { view: 'plugins', group: 'platform' },
  { view: 'commands', group: 'platform' },
  { view: 'settings', group: 'platform' },
  { view: 'about' },
];

const viewOfAddress = (): View =>
  NAV.find((item) => location.hash === `#${item.view}`)?.view ?? 'overview';

const isDark = () =>
  (document.documentElement.dataset.theme ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';

export function App() {
  const [lang, setLang] = useState<Lang>(() => storedLang() ?? browserLang());
  const [asked, setAsked] = useState<View>(viewOfAddress);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [data, setData] = useState<Overview | null>(null);
  const [moderation, setModeration] = useState<Moderation | null>(null);
  const [moderationError, setModerationError] = useState<string | null>(null);
  const [modules, setModules] = useState<Modules | null>(null);
  const [modulesError, setModulesError] = useState<string | null>(null);
  const [plugins, setPlugins] = useState<Plugin[] | null>(null);
  const [pluginError, setPluginError] = useState<string | null>(null);
  const [builtins, setBuiltins] = useState<BuiltinGroup[] | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [access, setAccess] = useState<string[] | null>(null);
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [login, setLogin] = useState<string | null>(null);
  const [guild, setGuild] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [dark, setDark] = useState(isDark);

  const admin = auth?.level === 'admin';
  // A typed address or a lost role can ask for a page only admins have.
  const view = auth && !admin && asked === 'settings' ? 'overview' : asked;

  const i18n = useMemo(() => createI18n(lang), [lang]);
  const t = i18n.t;

  const showToast = useCallback((text: string, bad = false) => {
    setToast({ text, bad });
  }, []);

  useEffect(() => {
    const follow = () => setAsked(viewOfAddress());
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  // Signing out drops everything that was read, so nothing keeps polling or stays on screen.
  const showLogin = useCallback((message: string) => {
    setLogin(message);
    setMeta(null);
    setGuild(null);
    setData(null);
    setModeration(null);
    setModerationError(null);
    setModules(null);
    setModulesError(null);
    setPlugins(null);
    setBuiltins(null);
    setUsage(null);
    setSettings(null);
    setAccess(null);
  }, []);

  // The server answers with a code (`not_loaded: hello`); the code becomes the
  // translated sentence and the detail is appended verbatim.
  const describeError = useCallback(
    (raw: string) => {
      const text = String(raw ?? '');
      const [code, ...rest] = text.split(': ');
      const key = code === undefined ? undefined : ERROR_KEYS[code];
      if (!key) return text;
      const detail = rest.join(': ');
      const sentence = t(key as keyof Dict);
      return detail ? `${sentence}: ${detail}` : sentence;
    },
    [t],
  );

  const api = useMemo(
    () =>
      createApi({
        onUnauthorized: showLogin,
        describeError,
        messages: { expired: t('login.expired'), off: t('login.off') },
      }),
    [describeError, showLogin, t],
  );

  // Boot runs once: depending on the language would boot again and reset the chosen server.
  const boot = useRef({ api, t });
  boot.current = { api, t };

  const guildQuery = useCallback(
    () => `?guild=${encodeURIComponent(guild ?? '')}&locale=${lang}`,
    [guild, lang],
  );

  const fail = useCallback(
    (err: unknown) => showToast(t('toast.fail', { m: (err as Error).message }), true),
    [showToast, t],
  );

  const loadGuild = useCallback(async () => {
    setData(await api<Overview>(`/api/panel?guild=${encodeURIComponent(guild ?? '')}`));
  }, [api, guild]);

  const loadModeration = useCallback(async () => {
    try {
      setModeration(
        await api<Moderation>(`/api/panel/moderation?guild=${encodeURIComponent(guild ?? '')}`),
      );
      setModerationError(null);
    } catch (err) {
      setModerationError((err as Error).message);
    }
  }, [api, guild]);

  const loadModules = useCallback(async () => {
    try {
      setModules(await api<Modules>(`/api/panel/modules${guildQuery()}`));
      setModulesError(null);
    } catch (err) {
      setModulesError((err as Error).message);
    }
  }, [api, guildQuery]);

  const loadPlugins = useCallback(async () => {
    try {
      const payload = await api<PluginsPayload>(`/api/panel/plugins${guildQuery()}`);
      setPlugins(payload.plugins);
      setUsage(payload.usage);
      setPluginError(null);
    } catch (err) {
      setPluginError(t('pl.error', { m: (err as Error).message }));
    }
  }, [api, guildQuery, t]);

  const loadBuiltins = useCallback(async () => {
    try {
      const payload = await api<BuiltinsPayload>(`/api/panel/commands${guildQuery()}`);
      setBuiltins(payload.modules ?? []);
      // The commands endpoint carries no usage report, so the first visit to the
      // page fetches it once; later visits reuse what the plugins page cached.
      if (usage === null) {
        setUsage(await api<Usage>(`/api/panel/usage${guildQuery()}`).catch(() => null));
      }
    } catch {
      setBuiltins([]);
    }
  }, [api, guildQuery, usage]);

  const loadSettings = useCallback(async () => {
    try {
      setSettings(await api<SettingsPayload>('/api/panel/settings'));
    } catch (err) {
      setSettings({ fields: [], error: (err as Error).message });
    }
    setAccess(
      await api<{ emails: string[] }>('/api/panel/auth/access')
        .then((r) => r.emails)
        .catch(() => []),
    );
  }, [api]);

  // Boot: session first, then the guild list. A failure in either is the login
  // screen with the reason, never a blank panel.
  useEffect(() => {
    const { api, t } = boot.current;
    let cancelled = false;
    (async () => {
      const params = new URLSearchParams(location.search);
      if (params.get('error')) history.replaceState(null, '', '/');
      let status: AuthStatus;
      try {
        status = await api<AuthStatus>('/api/panel/auth/status');
      } catch (err) {
        if (!cancelled) setLogin(t('login.error', { m: (err as Error).message }));
        return;
      }
      if (cancelled) return;
      setAuth(status);
      if (!status.authenticated) {
        setLogin(
          status.refusal
            ? t(`login.${status.refusal}`)
            : params.get('error')
              ? t('login.denied')
              : '',
        );
        return;
      }
      try {
        const loaded = await api<Meta>('/api/panel/guilds');
        if (cancelled) return;
        loaded.session = status.user ? 'discord' : 'token';
        setMeta(loaded);
        setGuild(loaded.guilds[0]?.id ?? null);
      } catch (err) {
        if (!cancelled) setLogin(t('login.error', { m: (err as Error).message }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch the first guild's data once a guild is known.
  useEffect(() => {
    if (!guild) return;
    loadGuild().catch(() => null);
  }, [guild, loadGuild]);

  // Lazy per view, the same shape the single-file panel had: the fetch happens on
  // the first visit and the cached value is reused afterwards.
  useEffect(() => {
    if (!guild) return;
    // An answer for the server just left must not stay under the new one's name.
    if (view === 'moderation' && moderation?.guild !== guild && !moderationError)
      void loadModeration();
    if (view === 'modules' && modules?.guild !== guild && !modulesError) void loadModules();
    if (view === 'plugins' && plugins === null) void loadPlugins();
    if (view === 'commands' && builtins === null) void loadBuiltins();
    if (view === 'settings' && settings === null) void loadSettings();
  }, [
    guild,
    view,
    moderation,
    moderationError,
    modules,
    modulesError,
    plugins,
    builtins,
    settings,
    loadModeration,
    loadModules,
    loadPlugins,
    loadBuiltins,
    loadSettings,
  ]);

  // The footer's ping and the guild list go stale; 15s and never on the settings
  // page, where a re-render would fight the inputs.
  useEffect(() => {
    if (!meta || !guild || view === 'settings') return;
    let stopped = false;
    const timer = setInterval(() => {
      api<Meta>('/api/panel/guilds')
        .then(async (next) => {
          if (stopped) return;
          setMeta((old) => old && { ...next, session: old.session });
          await Promise.all([
            loadGuild(),
            view === 'moderation' ? loadModeration() : null,
            view === 'modules' ? loadModules() : null,
          ]);
        })
        .catch(() => null);
    }, 15000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [meta, guild, view, api, loadGuild, loadModeration, loadModules]);

  const switchGuild = async (id: string) => {
    if (!id || id === guild) return;
    setGuild(id);
    setData(null);
    setModeration(null);
    setModerationError(null);
    setModules(null);
    setModulesError(null);
    setPlugins(null);
    setBuiltins(null);
    setUsage(null);
    setPluginError(null);
    setSettings(null);
    setAccess(null);
  };

  const switchLang = (next: Lang) => {
    if (next === lang) return;
    localStorage.setItem('lang', next);
    setLang(next);
    document.documentElement.lang = next === 'pt' ? 'pt-BR' : next === 'zh' ? 'zh-CN' : 'en';
    // Command names and descriptions arrive translated, so the caches are dropped.
    setModules(null);
    setModulesError(null);
    setBuiltins(null);
    setPlugins(null);
    setUsage(null);
  };

  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('theme', next);
    setDark(!dark);
  };

  const runAction = async (key: string, fn: () => Promise<void>) => {
    setBusy((b) => ({ ...b, [key]: true }));
    try {
      await fn();
    } catch (err) {
      fail(err);
    } finally {
      setBusy((b) => {
        const next = { ...b };
        delete next[key];
        return next;
      });
    }
  };

  const togglePlugin = (id: string, next: boolean) =>
    runAction(id, async () => {
      const payload = await api<PluginsPayload>(
        `/api/panel/plugins/${encodeURIComponent(id)}${guildQuery()}`,
        { method: 'PUT', body: { enabled: next } },
      );
      if (payload.plugins) setPlugins(payload.plugins);
      if (payload.usage !== undefined) setUsage(payload.usage);
      setPluginError(null);
      showToast(
        next
          ? t('toast.plugOn', {
              id,
              n: pl(payload.deployed?.plugin ?? 0, lang, 'unit.published1', 'unit.publishedN', t),
            })
          : t('toast.plugOff', { id }),
      );
    });

  const changeModule = (change: ModuleChange) =>
    runAction(`module:${change.id}`, async () => {
      setModules(
        await api<Modules>(`/api/panel/modules${guildQuery()}`, { method: 'PUT', body: change }),
      );
      showToast(t('toast.moduleSaved', { name: t(`mo.${change.id}` as keyof Dict) }));
    });

  const toggleCommand = (scope: string, code: string, next: boolean) =>
    runAction(`${scope}:${code}`, async () => {
      const path =
        scope === 'builtin'
          ? `/api/panel/commands${guildQuery()}`
          : `/api/panel/plugins/${encodeURIComponent(scope)}/commands${guildQuery()}`;
      const payload = await api<Partial<BuiltinsPayload> & Partial<PluginsPayload>>(path, {
        method: 'PUT',
        body: { commands: [code], enabled: next },
      });
      if (payload.modules) setBuiltins(payload.modules);
      if (payload.plugins) setPlugins(payload.plugins);
      if (payload.usage !== undefined) setUsage(payload.usage);
      showToast(next ? t('toast.cmdOn', { c: code }) : t('toast.cmdOff', { c: code }));
    });

  const reloadedToast = (list: Plugin[]) =>
    t('toast.reloaded', {
      n: pl(list.filter((p) => p.loaded).length, lang, 'unit.plugin1', 'unit.pluginN', t),
    });

  const refreshPlugins = () =>
    runAction('plugins-refresh', async () => {
      const payload = await api<PluginsPayload>(`/api/panel/plugins/refresh${guildQuery()}`, {
        method: 'POST',
        body: {},
      });
      setPlugins(payload.plugins);
      if (payload.usage) setUsage(payload.usage);
      if (builtins !== null) {
        const commands = await api<BuiltinsPayload>(`/api/panel/commands${guildQuery()}`);
        setBuiltins(commands.modules ?? builtins);
      }
      showToast(reloadedToast(payload.plugins));
    });

  const refreshCommands = () =>
    runAction('commands-refresh', async () => {
      const payload = await api<PluginsPayload>(`/api/panel/plugins/refresh${guildQuery()}`, {
        method: 'POST',
        body: {},
      });
      setPlugins(payload.plugins);
      if (payload.usage) setUsage(payload.usage);
      const commands = await api<BuiltinsPayload>(`/api/panel/commands${guildQuery()}`);
      setBuiltins(commands.modules ?? []);
      showToast(reloadedToast(payload.plugins));
    });

  const saveSettings = (changes: Record<string, string>) =>
    runAction('settings-save', async () => {
      setSaving(true);
      if (!Object.keys(changes).length) {
        showToast(t('toast.nothing'));
        return;
      }
      setSettings(
        await api<SettingsPayload>('/api/panel/settings', { method: 'PUT', body: changes }),
      );
      showToast(t('toast.saved'));
    }).finally(() => setSaving(false));

  const restart = () =>
    runAction('settings-restart', async () => {
      if (!confirm(t('confirm.restart'))) return;
      setSaving(true);
      const payload = await api<{ restarted: boolean }>('/api/panel/settings', {
        method: 'POST',
        body: { action: 'restart' },
      });
      showToast(
        payload.restarted ? t('toast.restarting') : t('toast.noRestart'),
        !payload.restarted,
      );
    }).finally(() => setSaving(false));

  const addAccess = (raw: string) => {
    const email = raw.trim().toLowerCase();
    if (!email) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return showToast(t('access.bad', { e: email }), true);
    if ((access ?? []).includes(email)) return showToast(t('access.dupe'), true);
    void runAction('access', async () => {
      const payload = await api<{ emails: string[] }>('/api/panel/auth/access', {
        method: 'PUT',
        body: { emails: [...(access ?? []), email] },
      });
      setAccess(payload.emails);
      showToast(t('toast.accessAdd', { e: email }));
    });
  };

  const removeAccess = (email: string) =>
    runAction('access', async () => {
      const payload = await api<{ emails: string[] }>('/api/panel/auth/access', {
        method: 'PUT',
        body: { emails: (access ?? []).filter((e) => e !== email) },
      });
      setAccess(payload.emails);
      showToast(t('toast.accessDel', { e: email }));
    });

  const signIn = async () => {
    try {
      const response = await fetch('/api/auth/sign-in/social', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider: 'discord',
          callbackURL: `${location.origin}/`,
          disableRedirect: true,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        url?: string;
        message?: string;
        error?: string;
      } | null;
      if (payload?.url) {
        location.href = payload.url;
        return;
      }
      throw new Error(payload?.message ?? payload?.error ?? `HTTP ${response.status}`);
    } catch (err) {
      showToast(t('login.failed', { m: (err as Error).message }), true);
    }
  };

  const logout = () => {
    api('/api/panel/auth/logout', { method: 'POST', body: {} })
      .catch(() => null)
      .then(() => showLogin(t('login.leaving')));
  };

  const langSelect = (
    <label className="lang" title={t('lang.label')}>
      <select
        value={lang}
        aria-label={t('lang.label')}
        onChange={(e) => switchLang(e.target.value as Lang)}
      >
        {LANGS.map(([code, name]) => (
          <option value={code} key={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );

  // ---- login screen -------------------------------------------------------
  if (login !== null) {
    const hint = !auth
      ? ''
      : !auth.secret
        ? t('login.nosecret')
        : !auth.discord
          ? t('login.unconfigured')
          : !auth.allowlist
            ? t('login.noallow')
            : '';
    return (
      <div className="auth">
        <div className="auth-card">
          <div className="auth-mark" />
          <h1>{t('login.title')}</h1>
          <p className="auth-sub">{t('login.sub')}</p>
          {login || hint ? (
            <p className="auth-note" role="status">
              <Icon name="alert" size={16} />
              <span>{[login, hint].filter(Boolean).join(' ')}</span>
            </p>
          ) : null}
          <button type="button" className="btn pri lg" disabled={!auth?.ready} onClick={signIn}>
            <DiscordMark />
            {t('login.discord')}
          </button>
          <p className="auth-who">{t('login.who')}</p>
        </div>
        {langSelect}
      </div>
    );
  }

  // ---- shell -------------------------------------------------------------
  const guilds = meta?.guilds ?? [];
  const current = guilds.find((g) => g.id === guild) ?? guilds[0];
  const loadedCount = (plugins ?? []).filter((p) => p.loaded).length;
  const commandCount = (builtins ?? []).reduce((n, g) => n + g.commands.length, 0);

  const guildPicker = !current ? (
    <div className="guild">
      <div className="av">?</div>
      {t('guild.none')}
    </div>
  ) : guilds.length < 2 ? (
    <div className="guild">
      <div className="av">
        {current.icon ? <img src={current.icon} alt="" /> : initials(current.name)}
      </div>
      {current.name}
      <em>{nf(current.members, lang)}</em>
    </div>
  ) : (
    <label className="guild" title={t('guild.pick')}>
      <div className="av">
        {current.icon ? <img src={current.icon} alt="" /> : initials(current.name)}
      </div>
      <select
        value={current.id}
        aria-label={t('guild.pick')}
        onChange={(e) => void switchGuild(e.target.value)}
      >
        {guilds.map((g) => (
          <option value={g.id} key={g.id}>
            {g.name} · {nf(g.members, lang)}
          </option>
        ))}
      </select>
    </label>
  );

  // A script's token has no person behind it, so the bot stands in.
  const me = auth?.user ?? (meta?.bot && { name: meta.bot.tag, image: meta.bot.avatar });
  const ofGuild = moderation && moderation.guild === guild ? moderation : null;
  const modulesOfGuild = modules && modules.guild === guild ? modules : null;
  let body: ReactNode;
  if (
    !meta ||
    (current &&
      ((view === 'overview' && !data) ||
        (view === 'moderation' && !ofGuild && !moderationError) ||
        (view === 'modules' && !modulesOfGuild && !modulesError) ||
        (view === 'plugins' && !plugins && !pluginError) ||
        (view === 'settings' && !settings)))
  ) {
    body = <Skeleton view={view} />;
  } else if (!current) {
    body = <PageHead title={t('nogs.title')} lede={t('nogs.lede')} />;
  } else {
    switch (view) {
      case 'moderation':
        body = ofGuild ? (
          <ModerationPage lang={lang} data={ofGuild} t={t} key={ofGuild.guild} />
        ) : (
          <PageHead
            title={t('mod.error')}
            lede={moderationError ?? ''}
            actions={
              <button type="button" className="btn" onClick={() => void loadModeration()}>
                {t('btn.retry')}
              </button>
            }
          />
        );
        break;
      case 'modules':
        body = modulesOfGuild ? (
          <ModulesPage
            lang={lang}
            data={modulesOfGuild}
            busy={busy}
            onChange={changeModule}
            t={t}
            key={modulesOfGuild.guild}
          />
        ) : (
          <PageHead
            title={t('mo.error')}
            lede={modulesError ?? ''}
            actions={
              <button type="button" className="btn" onClick={() => void loadModules()}>
                {t('btn.retry')}
              </button>
            }
          />
        );
        break;
      case 'plugins':
        body = (
          <PluginsPage
            lang={lang}
            plugins={plugins ?? []}
            usage={usage}
            error={pluginError}
            busy={busy}
            canEdit={admin}
            onToggle={togglePlugin}
            onRefresh={refreshPlugins}
            onToggleCommand={toggleCommand}
            t={t}
          />
        );
        break;
      case 'commands':
        body = (
          <CommandsPage
            lang={lang}
            builtins={builtins}
            usage={usage}
            busy={busy}
            canEdit={admin}
            onToggleCommand={toggleCommand}
            onRefresh={refreshCommands}
            t={t}
          />
        );
        break;
      case 'settings':
        body = (
          <SettingsPage
            lang={lang}
            settings={settings}
            access={access}
            me={auth?.user?.email?.toLowerCase() ?? ''}
            saving={saving}
            onSave={saveSettings}
            onRestart={restart}
            onAccessAdd={addAccess}
            onAccessRemove={removeAccess}
            t={t}
          />
        );
        break;
      case 'about':
        body = <AboutPage lang={lang} meta={meta} plugins={plugins ?? []} t={t} />;
        break;
      default:
        body = data ? <OverviewPage lang={lang} data={data} t={t} /> : null;
    }
  }

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <div className="mark" />
          <div className="txt">
            <b>roboteco</b>
            <span>{t('brand.tag')}</span>
          </div>
        </div>

        <nav className="nav">
          {NAV.filter((item) => admin || item.view !== 'settings').map((item, index, shown) => (
            <span key={item.view}>
              {item.group === 'server' && index === 0 ? <i>{t('nav.server')}</i> : null}
              {item.group === 'platform' && shown[index - 1]?.group === 'server' ? (
                <i>{t('nav.platform')}</i>
              ) : null}
              <a
                href={`#${item.view}`}
                className={view === item.view ? 'on' : ''}
                aria-current={view === item.view ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  if (view !== item.view) history.pushState(null, '', `#${item.view}`);
                  setAsked(item.view);
                }}
              >
                <span className="ic">
                  <Icon name={item.view} size={16} />
                </span>
                <span className="lbl">{t(`nav.${item.view}` as keyof Dict)}</span>
                {item.view === 'moderation' && data?.counters.openReports ? (
                  <span className="count">{nf(data.counters.openReports, lang)}</span>
                ) : null}
                {item.view === 'plugins' ? (
                  <span className="count">
                    {nf(plugins?.length ?? meta?.plugins?.length ?? 0, lang)}
                  </span>
                ) : null}
                {item.view === 'commands' ? (
                  <span className="count">{nf(commandCount, lang)}</span>
                ) : null}
              </a>
            </span>
          ))}
        </nav>

        <div className="foot">
          <div className="row">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <i className="dot" />
              <span>{t('foot.gateway')}</span>
            </span>
            <b>{meta?.ping == null ? '—' : `${meta.ping} ms`}</b>
          </div>
          <div className="row">
            <span>{t('foot.guilds')}</span>
            <b>{nf(meta?.guilds?.length ?? 0, lang)}</b>
          </div>
          <div className="row">
            <span>{t('foot.active')}</span>
            <b>{nf(loadedCount, lang)}</b>
          </div>
          <button type="button" className="foot-out" onClick={logout}>
            <span className="ic">
              <Icon name="out" size={16} />
            </span>
            <span>{t('foot.logout')}</span>
          </button>
        </div>
      </aside>

      <main>
        <header className="topbar">
          {guildPicker}
          <div className="sp" />
          {langSelect}
          <button
            type="button"
            className="iconbtn"
            title={t('topbar.theme')}
            aria-label={t('topbar.theme')}
            onClick={toggleTheme}
          >
            <Icon name={dark ? 'sun' : 'moon'} size={16} />
          </button>
          <div className="me">
            <div className="av">
              {me?.image ? <img src={me.image} alt="" /> : me?.name ? initials(me.name) : null}
            </div>
            <span>{me?.name ?? '—'}</span>
          </div>
        </header>
        <div className="wrap">
          <div className="fade">{body}</div>
        </div>
      </main>

      {toast ? (
        <div className={`toast on${toast.bad ? ' bad' : ''}`} role="status">
          <span className={toast.bad ? 'r' : 'g'}>
            <Icon name={toast.bad ? 'alert' : 'check'} size={16} />
          </span>
          {toast.text}
        </div>
      ) : null}
    </div>
  );
}
