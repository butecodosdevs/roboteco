/**
 * The member's page: notice, statements, result.
 *
 * One file, no framework, no build step — 62 radio groups do not need a bundler, and
 * the panel already proved this size works. The only state that matters is the
 * server's; every render starts from the payload it just returned.
 */

const API = 'api';

/** pt-BR copy lives here because the page is pt-BR only. The bot's i18n covers the
 * command; inventing a second translation layer for two files is not worth it. */
const T = {
  noticeTitle: 'Antes de começar',
  noticeLede:
    'São 62 afirmações em 6 páginas. Nada é salvo até você aceitar, e você pode parar a qualquer momento.',
  noticePoints: [
    ['O que fica guardado', 'suas respostas, o resultado e a qual servidor e membro o teste pertence.'],
    [
      'Compartilhar é opcional e você pode parar',
      'ninguém vê nada até você apertar o botão de compartilhamento, e apertar de novo encerra. O resultado nunca é publicado sozinho.',
    ],
    [
      'Ao ativar, seu nome e um link vão para o canal',
      'onde você rodou o comando, e quem abrir o link vê suas respostas e quanto tempo você levou em cada afirmação.',
    ],
    ['Nada sai daqui', 'nenhuma resposta é enviada para fora do bot e do banco dele.'],
    ['Dá para apagar', 'o /privacy delete apaga o teste e mata qualquer link que ainda exista.'],
  ],
  accept: 'Aceitar e começar',
  resume: 'Continuar',
  page: 'Página',
  of: 'de',
  next: 'Salvar e continuar',
  back: 'Voltar',
  legend: 'Sua posição',
  options: ['Concordo totalmente', 'Concordo', 'Discordo', 'Discordo totalmente'],
  finishedTitle: 'Seu resultado',
  again: 'Refazer',
  shareOn: 'Compartilhamento ativo',
  shareOff: 'Compartilhamento desativado',
  shareEnable: 'Ativar compartilhamento',
  shareDisable: 'Parar',
  shareOnStatus: 'Compartilhamento ativo. Quem tem o link vê seu progresso em tempo real.',
  shareOffStatus: 'Só você está vendo. Ativar publica seu nome e um link no canal do comando.',
  shareEndedStatus: 'Compartilhamento encerrado. O link deixou de funcionar.',
  loading: 'Carregando…',
  errorTitle: 'Não foi possível abrir o teste',
  errors: {
    not_found: 'Este link não existe. Rode /compasso-politico de novo no Discord.',
    not_your_token: 'Este link já foi usado por outra pessoa. Rode /compasso-politico para pegar um novo.',
    invite_expired: 'Este link expirou. Rode /compasso-politico para pegar um novo.',
    finished: 'Este teste já foi concluído.',
    network: 'Falha de conexão. Verifique sua internet e tente de novo.',
  },
  quadrants: {
    auth_left: 'Autoritário de esquerda',
    auth_right: 'Autoritário de direita',
    lib_left: 'Libertário de esquerda',
    lib_right: 'Libertário de direita',
  },
};

const view = document.getElementById('view');
const sharebar = document.getElementById('sharebar');
const shareLabel = document.getElementById('sharebar-label');
const shareToggle = document.getElementById('share-toggle');
const shareStatus = document.getElementById('share-status');

/** The private link carries the signed invite in `?t=`. */
const editToken = new URLSearchParams(location.search).get('t') ?? '';

/** The statement texts arrive once; answers are the only thing the server keeps. */
let catalogue = null;
/** Answers picked in this session but not yet saved; the server is the truth. */
let draft = null;
let state = null;
/** When the current statement appeared, so the duration is measured here. */
let shownAt = performance.now();
/** True once the member stops sharing in this session, so the bar can say so. */
let shareStopped = false;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value !== null && value !== undefined) node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    credentials: 'same-origin',
    headers: options.body ? { 'content-type': 'application/json' } : {},
    ...options,
  });
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = typeof payload.detail === 'string' ? payload.detail : 'network';
    const error = new Error(code);
    error.code = code;
    throw error;
  }
  return payload;
}

function describe(error) {
  return T.errors[error.code] ?? T.errors.network;
}

function showError(error) {
  view.replaceChildren(
    el('section', { class: 'card error' }, el('h1', { text: T.errorTitle }), el('p', { text: describe(error) })),
  );
}

/* ---- the sharing bar ---- */

function renderSharebar() {
  if (!state || !state.test_id) {
    sharebar.hidden = true;
    return;
  }
  sharebar.hidden = false;
  const on = state.sharing;
  sharebar.dataset.state = on ? 'on' : 'off';
  shareLabel.textContent = on ? T.shareOn : T.shareOff;
  shareToggle.textContent = on ? T.shareDisable : T.shareEnable;
  shareToggle.setAttribute('aria-pressed', String(on));
  shareStatus.textContent = on
    ? T.shareOnStatus
    : shareStopped
      ? T.shareEndedStatus
      : T.shareOffStatus;
}

shareToggle.addEventListener('click', async () => {
  shareToggle.disabled = true;
  try {
    if (state.sharing) {
      await api(`/share/${encodeURIComponent(editToken)}`, { method: 'DELETE' });
      state.sharing = false;
      shareStopped = true;
    } else {
      const payload = await api(`/share/${encodeURIComponent(editToken)}`, { method: 'POST' });
      state.sharing = true;
      state.watchUrl = payload.watch_url;
    }
    // Re-render from the server's answer, never from the local guess.
    await refresh();
  } catch (error) {
    showError(error);
  } finally {
    shareToggle.disabled = false;
  }
});

/* ---- notice ---- */

function renderNotice() {
  const card = el('section', { class: 'card notice' });
  card.append(el('p', { class: 'eyebrow', text: 'Compasso político' }));
  card.append(el('h2', { text: T.noticeTitle }));
  card.append(el('p', { class: 'lede', text: T.noticeLede }));
  const list = el('ul');
  for (const [strong, rest] of T.noticePoints) {
    list.append(el('li', {}, el('strong', { text: `${strong}: ` }), rest));
  }
  card.append(list);
  card.append(
    el(
      'button',
      {
        class: 'btn primary',
        type: 'button',
        onclick: async (event) => {
          event.currentTarget.disabled = true;
          try {
            state = await api(`/start/${encodeURIComponent(editToken)}`, { method: 'POST' });
            render();
          } catch (error) {
            showError(error);
          }
        },
      },
      T.accept,
    ),
  );
  view.replaceChildren(card);
  sharebar.hidden = true;
}

/* ---- the test ---- */

function currentStatement() {
  const id = state.current?.id;
  if (!id) return null;
  return catalogue.statements.find((statement) => statement.id === id) ?? null;
}

function renderProgress() {
  const percent = state.total ? Math.round((state.answered / state.total) * 100) : 0;
  return el(
    'div',
    { class: 'progress' },
    el('span', { text: `${state.answered}/${state.total}` }),
    el('div', { class: 'track', role: 'progressbar', 'aria-valuenow': String(state.answered), 'aria-valuemin': '0', 'aria-valuemax': String(state.total) }, el('span', { style: `width:${percent}%` })),
    el('span', { text: `${T.page} ${state.page} ${T.of} ${state.page_count}` }),
  );
}

function renderTest() {
  const statement = currentStatement();
  if (!statement) {
    renderResult();
    return;
  }

  const saved = state.answers?.[String(statement.id)] ?? draft?.[statement.id] ?? null;
  let picked = saved;

  const fieldset = el('fieldset', { class: 'options' });
  fieldset.append(el('legend', { text: T.legend }));
  T.options.forEach((label, index) => {
    const value = index + 1;
    const input = el('input', {
      type: 'radio',
      name: 'answer',
      value: String(value),
      id: `answer-${value}`,
    });
    if (saved === value) input.checked = true;
    input.addEventListener('change', () => {
      picked = value;
      next.disabled = false;
    });
    fieldset.append(el('label', { class: 'opt', for: `answer-${value}` }, input, el('span', { text: label })));
  });

  const next = el(
    'button',
    {
      class: 'btn primary',
      type: 'button',
      disabled: saved === null ? '' : null,
      onclick: async () => {
        if (picked === null) return;
        next.disabled = true;
        const duration_ms = Math.round(performance.now() - shownAt);
        try {
          state = await api(`/test/${encodeURIComponent(editToken)}`, {
            method: 'POST',
            body: JSON.stringify({ statement_id: statement.id, answer: picked, duration_ms }),
          });
          draft = null;
          shownAt = performance.now();
          render();
        } catch (error) {
          showError(error);
        }
      },
    },
    T.next,
  );

  const back = el(
    'button',
    {
      class: 'btn quiet',
      type: 'button',
      onclick: () => {
        const previous = previousUnanswered();
        if (previous !== null) {
          state.current = { id: previous, page: pageOf(previous) };
          shownAt = performance.now();
          render();
        }
      },
    },
    `← ${T.back}`,
  );

  const card = el('section', { class: 'card' });
  card.append(
    el('p', { class: 'eyebrow', text: `Afirmação ${statement.id}` }),
    el('p', { class: 'statement', id: 'statement-text', text: statement.text }),
    fieldset,
    el('div', { class: 'actions' }, back, el('span', { class: 'spacer' }), next),
  );

  view.replaceChildren(renderProgress(), card);
  renderSharebar();
}

function pageOf(statementId) {
  const found = catalogue.statements.find((statement) => statement.id === statementId);
  return found ? found.page : 1;
}

/** The statement before the current one, answered or not. */
function previousUnanswered() {
  const statements = catalogue.statements;
  const index = statements.findIndex((statement) => statement.id === state.current?.id);
  if (index <= 0) return null;
  return statements[index - 1].id;
}

/* ---- the result ---- */

function svgChart(economic, social) {
  // ±10 on both axes, right/authoritarian positive — the scoring formula's own scale.
  const NS = 'http://www.w3.org/2000/svg';
  const size = 320;
  const pad = 28;
  const span = size - pad * 2;
  const toX = (value) => pad + ((value + 10) / 20) * span;
  const toY = (value) => size - (pad + ((value + 10) / 20) * span);

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('class', 'chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute(
    'aria-label',
    `Gráfico: econômico ${economic.toFixed(2)}, social ${social.toFixed(2)}`,
  );

  const frame = document.createElementNS(NS, 'rect');
  for (const [key, value] of Object.entries({
    x: pad,
    y: pad,
    width: span,
    height: span,
    fill: 'none',
    stroke: 'currentColor',
    'stroke-opacity': '0.22',
    rx: 6,
  })) {
    frame.setAttribute(key, String(value));
  }
  svg.append(frame);

  for (const [x1, y1, x2, y2, opacity] of [
    [pad, size / 2, size - pad, size / 2, '0.28'],
    [size / 2, pad, size / 2, size - pad, '0.28'],
    [pad, size / 2, size / 2, pad, '0.1'],
    [size / 2, pad, size - pad, size / 2, '0.1'],
    [pad, size / 2, size / 2, size - pad, '0.1'],
    [size / 2, size - pad, size - pad, size / 2, '0.1'],
  ]) {
    const line = document.createElementNS(NS, 'line');
    for (const [key, value] of Object.entries({
      x1,
      y1,
      x2,
      y2,
      stroke: 'currentColor',
      'stroke-opacity': opacity,
      'stroke-width': '1',
    })) {
      line.setAttribute(key, String(value));
    }
    svg.append(line);
  }

  for (const [label, x, y, anchor] of [
    ['esquerda', pad, size / 2 - 7, 'start'],
    ['direita', size - pad, size / 2 - 7, 'end'],
    ['autoritário', size / 2 + 7, pad + 10, 'start'],
    ['libertário', size / 2 + 7, size - pad + 2, 'start'],
  ]) {
    const text = document.createElementNS(NS, 'text');
    for (const [key, value] of Object.entries({
      x,
      y,
      'text-anchor': anchor,
      'font-size': '10',
      fill: 'currentColor',
      'fill-opacity': '0.55',
    })) {
      text.setAttribute(key, String(value));
    }
    text.textContent = label;
    svg.append(text);
  }

  const point = document.createElementNS(NS, 'circle');
  for (const [key, value] of Object.entries({
    cx: toX(economic),
    cy: toY(social),
    r: 6,
    fill: 'var(--accent)',
  })) {
    point.setAttribute(key, String(value));
  }
  svg.append(point);
  return svg;
}

function renderResult() {
  const card = el('section', { class: 'card' });
  const quadrant = T.quadrants[state.quadrant] ?? state.quadrant ?? '';
  card.append(el('p', { class: 'eyebrow', text: T.finishedTitle }));
  card.append(
    el(
      'div',
      { class: 'result-head' },
      el('span', { class: 'quadrant', text: quadrant }),
      el('span', { class: 'coords', text: `econômico ${state.economic?.toFixed(2)} · social ${state.social?.toFixed(2)}` }),
    ),
  );
  if (typeof state.economic === 'number' && typeof state.social === 'number') {
    card.append(svgChart(state.economic, state.social));
  }
  view.replaceChildren(card);
  renderSharebar();
}

/* ---- boot ---- */

function render() {
  if (!state || !state.test_id) {
    renderNotice();
    return;
  }
  if (state.finished) {
    renderResult();
    return;
  }
  renderTest();
}

async function refresh() {
  state = await api(`/own/${encodeURIComponent(editToken)}`);
  render();
}

async function boot() {
  if (!editToken) {
    showError({ code: 'not_found' });
    return;
  }
  try {
    catalogue = await api('/catalogue');
  } catch (error) {
    showError(error);
    return;
  }
  try {
    await refresh();
  } catch (error) {
    // 404 is the normal first visit: the notice, and no row exists yet.
    if (error.code === 'not_found') renderNotice();
    else showError(error);
  }
}

boot();
