/**
 * The spectator page. Polls every 2 s — not SSE: the ingress in this cluster has a
 * documented history of breaking long-lived streams, so a poll is one less failure
 * mode to debug. `ponytail:` swap for SSE when the poll is the thing limiting.
 *
 * A 404 means sharing was turned off, and the page has to say that instead of
 * showing a blank screen or a stale view.
 */

const API = 'api';
const POLL_MS = 2000;

const T = {
  title: 'Acompanhando ao vivo',
  live: 'Ao vivo',
  endedTitle: 'Compartilhamento encerrado',
  ended: 'Quem estava fazendo o teste parou de compartilhar. Este link não mostra mais nada.',
  goneTitle: 'Link inválido',
  gone: 'Este link não existe. Ele pode ter sido desativado.',
  loading: 'Carregando…',
  current: 'Respondendo agora',
  finished: 'Terminou',
  answered: 'respondidas',
  result: 'Resultado',
  options: ['Concordo totalmente', 'Concordo', 'Discordo', 'Discordo totalmente'],
  quadrants: {
    auth_left: 'Autoritário de esquerda',
    auth_right: 'Autoritário de direita',
    lib_left: 'Libertário de esquerda',
    lib_right: 'Libertário de direita',
  },
};

const token = new URLSearchParams(location.search).get('t') ?? '';
const view = document.getElementById('view');

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (value !== null && value !== undefined) node.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function seconds(ms) {
  return Math.max(0, Math.round(ms / 1000));
}

function renderEnded(title, body) {
  view.replaceChildren(
    el('section', { class: 'card empty' }, el('h1', { text: title }), el('p', { text: body })),
  );
}

function render(view_) {
  const finished = view_.finished;
  const head = el(
    'div',
    { class: 'result-head' },
    el('h1', { text: finished ? T.result : T.title, style: 'margin:0' }),
    finished ? null : el('span', { class: 'live' }, el('span', { class: 'dot', 'aria-hidden': 'true' }), T.live),
  );

  const progress = el(
    'div',
    { class: 'progress' },
    el('span', { text: `${view_.answered}/${view_.total}` }),
    el(
      'div',
      {
        class: 'track',
        role: 'progressbar',
        'aria-valuenow': String(view_.answered),
        'aria-valuemin': '0',
        'aria-valuemax': String(view_.total),
      },
      el('span', { style: `width:${view_.total ? Math.round((view_.answered / view_.total) * 100) : 0}%` }),
    ),
    el('span', { text: `página ${view_.page} de ${view_.page_count}` }),
  );

  const card = el('section', { class: 'card' });
  card.append(head, progress);

  if (finished && typeof view_.economic === 'number' && typeof view_.social === 'number') {
    card.append(
      el(
        'div',
        { class: 'result-head' },
        el('span', { class: 'quadrant', text: T.quadrants[view_.quadrant] ?? '' }),
        el('span', { class: 'coords', text: `econômico ${view_.economic.toFixed(2)} · social ${view_.social.toFixed(2)}` }),
      ),
    );
  }

  if (!finished && view_.current) {
    card.append(
      el('p', { class: 'eyebrow', text: T.current, style: 'margin-top:18px' }),
      el('p', { class: 'statement', text: view_.current.text }),
    );
  }

  if (view_.answers.length > 0) {
    const list = el('ul', { class: 'answers' });
    // Newest first: a spectator wants to see the choice that just landed.
    for (const answer of [...view_.answers].reverse()) {
      list.append(
        el(
          'li',
          {},
          el('span', { class: 'text', text: answer.text }),
          el('span', { class: 'picked', text: T.options[answer.answer - 1] ?? '' }),
          el('span', { class: 'ms', text: `${seconds(answer.duration_ms)}s` }),
        ),
      );
    }
    card.append(el('p', { class: 'eyebrow', text: T.answered, style: 'margin-top:22px' }), list);
  }

  view.replaceChildren(card);
}

async function poll() {
  if (!token) {
    renderEnded(T.goneTitle, T.gone);
    return;
  }
  try {
    const response = await fetch(`${API}/watch/${encodeURIComponent(token)}`, {
      credentials: 'same-origin',
    });
    if (response.status === 404) {
      renderEnded(T.endedTitle, T.ended);
      return;
    }
    if (!response.ok) throw new Error(String(response.status));
    render(await response.json());
  } catch {
    // A transient network blip must not wipe a good view; the next tick retries.
    if (!view.childElementCount) renderEnded(T.goneTitle, T.gone);
  }
}

poll();
setInterval(poll, POLL_MS);
