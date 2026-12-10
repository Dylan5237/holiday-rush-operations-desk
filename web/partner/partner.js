const API_BASE = new URL('../api/holiday-rush', import.meta.url).pathname;
const STORAGE_KEY = 'holiday-rush-partner-v1';
const SCENARIO_DEFAULT = { pickDay: '2026-12-14', weatherMode: 'demo' };

const ICONS = {
  arrow: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>',
  check: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
  copy: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  download: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 21h16"/></svg>',
  truck: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h11v10H3zM14 10h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
  box: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></svg>',
  note: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/></svg>',
  users: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 6"/></svg>',
  gauge: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 18a8 8 0 1 1 16 0"/><path d="m12 14 4-5"/></svg>',
  dots: '<span class="typing" aria-label="Partner is preparing an answer"><i></i><i></i><i></i></span>',
};

const state = {
  pickDay: SCENARIO_DEFAULT.pickDay,
  weatherMode: SCENARIO_DEFAULT.weatherMode,
  today: null,
  agent: null,
  health: null,
  focus: null,
  sessionId: null,
  messages: [],
  reviewed: new Set(),
  openDecision: null,
  busy: false,
  firstRunDismissed: false,
  storedScenario: null,
  artifact: null,
  artifactTrigger: null,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function icon(name) {
  const span = el('span', 'icon', null);
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = ICONS[name] || '';
  return span;
}

function scenarioKey() {
  return `${state.pickDay}|${state.weatherMode}`;
}

function loadStore() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function saveStore() {
  const store = loadStore();
  store.pickDay = state.pickDay;
  store.weatherMode = state.weatherMode;
  store.firstRunDismissed = state.firstRunDismissed;
  store.openDecision = state.openDecision;
  store.scenarios = store.scenarios || {};
  store.scenarios[scenarioKey()] = {
    reviewed: [...state.reviewed],
    sessionId: state.sessionId,
    messages: state.messages.slice(-16),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* Storage can be unavailable; the session still works in memory. */
  }
}

function restoreStore() {
  const store = loadStore();
  state.pickDay = store.pickDay || SCENARIO_DEFAULT.pickDay;
  state.weatherMode = store.weatherMode || SCENARIO_DEFAULT.weatherMode;
  state.firstRunDismissed = Boolean(store.firstRunDismissed);
  state.openDecision = store.openDecision || null;
  const scenario = (store.scenarios || {})[scenarioKey()] || {};
  state.reviewed = new Set(scenario.reviewed || []);
  state.sessionId = scenario.sessionId || null;
  state.messages = Array.isArray(scenario.messages) ? scenario.messages : [];
  state.storedScenario = scenarioKey();
}

async function apiGet(path, params = {}) {
  const url = new URL(API_BASE + path, window.location.origin);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  });
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.error?.message || `Request failed (${response.status})`);
  }
  return payload;
}

async function apiPost(path, body = {}) {
  const response = await fetch(new URL(API_BASE + path, window.location.origin), {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.error?.message || `Request failed (${response.status})`);
  }
  return payload;
}

function todayParams() {
  return { pickDay: state.pickDay, weatherMode: state.weatherMode };
}

function setText(selector, text) {
  const node = $(selector);
  if (node) node.textContent = text;
}

function showToast(text) {
  const toast = $('#toast');
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => { toast.hidden = true; }, 1800);
}

function copyText(text, label = 'Copied') {
  const done = () => showToast(label);
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

function fallbackCopy(text, done) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try { document.execCommand('copy'); done(); } catch { showToast('Copy failed'); }
  area.remove();
}

function formatDay(value) {
  if (!value) return '';
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

function shortId(value) {
  return value ? value.slice(0, 8) : '';
}

/* ── Boot and refresh ─────────────────────────────────────── */

async function boot() {
  restoreStore();
  $('#pick-day').value = state.pickDay;
  $('#weather-mode').value = state.weatherMode;
  bindEvents();
  renderFirstRun();
  renderChat();
  renderSuggestions();
  await refresh();
}

async function refresh() {
  renderLoading();
  try {
    const [health, agent, today] = await Promise.all([
      apiGet('/health').catch(() => null),
      apiGet('/agent/status').catch(() => null),
      apiGet('/partner/today', todayParams()),
    ]);
    state.health = health;
    state.agent = agent;
    state.today = today;
    const scenario = (loadStore().scenarios || {})[scenarioKey()] || {};
    if (!state.messages.length && Array.isArray(scenario.messages)) {
      state.messages = scenario.messages;
      state.sessionId = scenario.sessionId || null;
    }
    renderAll();
    updatePartnerMode(agent?.mode === 'live' ? 'live' : 'deterministic');
  } catch (error) {
    renderError(error);
  }
}

function renderLoading() {
  setText('#health-text', 'Connecting…');
  const pill = $('#health-pill');
  pill.className = 'pill pill-quiet';
  $('#hero').innerHTML = `
    <div class="skeleton skeleton-line w-40"></div>
    <div class="skeleton skeleton-hero"></div>
    <div class="skeleton skeleton-line w-70"></div>
  `;
  $('#decisions').innerHTML = '<div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div>';
  $('#prepared').innerHTML = '';
  $('#watch').innerHTML = '';
  $('#morning-check').hidden = true;
}

function renderError(error) {
  setText('#health-text', 'Backend unavailable');
  $('#health-pill').className = 'pill is-error';
  $('#hero').innerHTML = '';
  const card = el('div', 'error-card');
  card.append(
    el('h2', null, 'The partner could not load the pinned snapshot.'),
    el('p', null, error?.message || 'Check that the preview server is running on this port.'),
  );
  const retry = el('button', 'btn btn-primary', 'Try again');
  retry.type = 'button';
  retry.addEventListener('click', refresh);
  card.append(retry);
  $('#hero').append(card);
  $('#decisions').innerHTML = '';
  $('#prepared').innerHTML = '';
  $('#watch').innerHTML = '';
}

function renderAll() {
  renderHeader();
  renderHero();
  renderDecisions();
  renderPrepared();
  renderWatch();
  renderMorningCheck();
  renderSuggestions();
  renderChat();
}

function renderHeader() {
  const today = state.today;
  if (!today) return;
  setText('#topbar-day', today.greeting?.dayLabel || formatDay(state.pickDay));
  setText('#snapshot-date', today.context?.snapshotDate || '—');
  setText('#footer-snapshot', today.context?.snapshotDate || '—');
  const healthOk = state.health?.status === 'ok';
  setText('#health-text', healthOk ? `API ok · ${state.health.source}` : 'API check unavailable');
  $('#health-pill').className = `pill ${healthOk ? 'is-ok' : 'is-warn'}`;
}

/* ── Hero ─────────────────────────────────────────────────── */

function renderHero() {
  const today = state.today;
  const hero = $('#hero');
  hero.innerHTML = '';
  if (!today) return;

  const eyebrow = el('p', 'eyebrow', `${today.greeting.dayLabel} · Morning check`);
  const headline = el('h1', null, null);
  const situation = today.situation.headline || '';
  const firstSentence = situation.split('. ')[0];
  const rest = situation.slice(firstSentence.length).replace(/^\.\s*/, '');
  headline.textContent = firstSentence.endsWith('.') ? firstSentence : `${firstSentence}.`;
  if (rest) {
    const sub = el('p', 'hero-sub');
    sub.append(strong(rest), document.createTextNode(' I prepared the supplier chase, the hold decision, and the standup note.'));
    hero.append(eyebrow, headline, sub);
  } else {
    const sub = el('p', 'hero-sub', 'I prepared the supplier chase, the hold decision, and the standup note.');
    hero.append(eyebrow, headline, sub);
  }

  const meta = el('div', 'hero-meta');
  meta.append(
    chip(`${today.situation.due} orders due`, 'pill pill-quiet'),
    chip(`${today.situation.pastEtaLines} overdue lines`, 'pill pill-quiet'),
    chip(today.scenario.humidityLabel, 'pill pill-quiet'),
  );
  hero.append(meta);

  const stats = el('div', 'stat-row');
  for (const item of today.situation.stats) {
    const stat = el('div', `stat tone-${item.tone || 'neutral'}`);
    stat.append(
      el('div', 'stat-label', item.label),
      el('div', 'stat-value', item.value),
    );
    if (item.label === 'Ready') stat.append(el('div', 'stat-detail', `of ${today.situation.due} due`));
    if (item.label === 'Blocked') stat.append(el('div', 'stat-detail', `${today.situation.bottleneck?.itemName || 'material'} shortage`));
    if (item.label === 'Units short') stat.append(el('div', 'stat-detail', `${today.situation.bottleneck?.eligibleOnHand ?? '—'} eligible vs ${today.situation.bottleneck?.demand ?? '—'} demand`));
    if (item.label === 'Supplier OTD') stat.append(el('div', 'stat-detail', 'committed-date basis'));
    stats.append(stat);
  }
  hero.append(stats);

  const queue = el('div', 'queue-strip');
  for (const decision of today.decisions) {
    const button = el('button', `queue-item queue-${decision.priority}`);
    button.type = 'button';
    button.append(
      el('span', 'queue-top', decision.eyebrow || decision.priority),
      el('span', 'queue-title', decision.title),
      el('span', 'queue-meta', decision.subtitle),
    );
    button.addEventListener('click', () => {
      state.openDecision = decision.id;
      setFocus(decision.focus);
      saveStore();
      renderDecisions();
      requestAnimationFrame(() => {
        document.querySelector(`[data-id="${decision.id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
    });
    queue.append(button);
  }
  hero.append(queue);
}

function chip(text, className) {
  return el('span', className, text);
}

function strong(text) {
  const node = el('strong', null, text);
  return node;
}

/* ── Decisions ────────────────────────────────────────────── */

function renderDecisions() {
  const container = $('#decisions');
  container.innerHTML = '';
  const today = state.today;
  if (!today) return;
  today.decisions.forEach((decision, index) => {
    container.append(renderDecision(decision, index));
  });
}

function renderDecision(decision, index) {
  const article = el('article', `decision priority-${decision.priority}`);
  article.dataset.id = decision.id;
  article.tabIndex = 0;
  const isOpen = state.openDecision === decision.id;
  if (isOpen) article.classList.add('is-open');

  const head = el('div', 'decision-head');
  const topline = el('div', 'decision-topline');
  const label = el('span', 'priority-label', decision.eyebrow || decision.priority);
  const reviewed = state.reviewed.has(decision.id);
  const reviewMark = el('button', 'mini-btn', reviewed ? 'Reviewed' : 'Mark reviewed');
  reviewMark.type = 'button';
  reviewMark.setAttribute('aria-pressed', String(reviewed));
  reviewMark.addEventListener('click', () => {
    if (state.reviewed.has(decision.id)) state.reviewed.delete(decision.id);
    else state.reviewed.add(decision.id);
    saveStore();
    renderDecisions();
    renderMorningCheck();
  });
  topline.append(label, reviewMark);

  const title = el('h3', 'decision-title', decision.title);
  const sub = el('p', 'decision-sub', decision.subtitle);
  const rec = el('div', 'recommendation');
  const recIcon = el('span', 'rec-icon', decision.priority === 'now' ? '!' : decision.priority === 'next' ? '→' : '•');
  const recCopy = el('div', 'rec-copy');
  recCopy.append(el('strong', null, decision.recommendation), el('span', null, decision.recommendationDetail));
  rec.append(recIcon, recCopy);

  const impacts = el('div', 'impact-row');
  for (const item of decision.impact || []) {
    const pill = el('span', 'impact');
    pill.append(el('b', null, item.value), document.createTextNode(item.label));
    impacts.append(pill);
  }

  const actions = el('div', 'decision-actions');
  const review = el('button', 'btn btn-ghost', isOpen ? 'Hide details' : 'Review decision');
  review.type = 'button';
  review.setAttribute('aria-expanded', String(isOpen));
  review.addEventListener('click', () => {
    state.openDecision = state.openDecision === decision.id ? null : decision.id;
    if (state.openDecision) setFocus(decision.focus);
    saveStore();
    renderDecisions();
    if (state.openDecision) {
      requestAnimationFrame(() => {
        document.querySelector(`[data-id="${decision.id}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
    }
  });
  const ask = el('button', 'btn btn-ghost', 'Ask about this');
  ask.type = 'button';
  ask.addEventListener('click', () => {
    setFocus(decision.focus);
    openChat();
    $('#ask-input').focus();
  });
  actions.append(review, ask);

  const primary = primaryArtifact(decision);
  if (primary) {
    const prepare = el('button', 'btn btn-primary', primary.label);
    prepare.type = 'button';
    prepare.addEventListener('click', () => openArtifact(primary.kind));
    actions.append(prepare);
  }

  head.append(topline, title, sub, rec, impacts, actions);
  article.append(head);

  const body = el('div', 'decision-body');
  body.append(renderWhy(decision));
  if (decision.id === 'candy-canes') {
    body.append(renderChaseOptions(decision));
    body.append(renderReceipt(decision));
  } else if (decision.id === 'policy') {
    body.append(renderPolicyOptions(decision));
  }
  body.append(renderEvidence(decision));
  article.append(body);

  article.addEventListener('keydown', (event) => {
    if (event.target.closest('button, a, input, select, textarea')) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      state.openDecision = state.openDecision === decision.id ? null : decision.id;
      if (state.openDecision) setFocus(decision.focus);
      saveStore();
      renderDecisions();
    }
  });
  return article;
}

function primaryArtifact(decision) {
  if (decision.id === 'candy-canes') return { kind: 'chase-message', label: 'Prepare supplier message' };
  if (decision.id === 'gingerbread-hold') return { kind: 'hold-notice', label: 'Prepare hold notice' };
  if (decision.id === 'policy') return { kind: 'policy-memo', label: 'Prepare policy memo' };
  return null;
}

function renderWhy(decision) {
  const block = el('div', 'detail-block');
  block.append(el('h3', null, 'Why this recommendation'));
  const list = el('ul', 'why-list');
  for (const item of decision.why || []) list.append(el('li', null, item));
  block.append(list);
  return block;
}

function renderChaseOptions(decision) {
  const block = el('div', 'detail-block');
  block.append(el('h3', null, `Compare the ${decision.options.length} candidate lines`));
  const wrap = el('div', 'table-wrap');  const table = el('table');
  const thead = el('thead');
  const header = el('tr');
  for (const label of ['Supplier', 'Qty', 'ETA', 'OTD', 'Unlocks', '']) header.append(el('th', null, label));
  thead.append(header);
  const tbody = el('tbody');
  for (const row of decision.options) {
    const tr = el('tr', row.recommended ? 'is-recommended' : '');
    const supplier = el('td');
    const title = el('div', 'row-title');
    const name = el('strong');
    name.append(document.createTextNode(row.supplierName));
    if (row.recommended) {
      const badge = el('span', 'rec-badge', 'Recommended');
      name.append(document.createTextNode(' '), badge);
    }
    title.append(name, el('span', null, `${shortId(row.shipmentLineId)} · ${row.carrierName || 'carrier n/a'}`));
    supplier.append(title);
    const eta = el('td', 'mono', row.eta || '—');
    const otd = el('td', 'mono', `${row.otdRate}%`);
    const unlock = el('td', 'mono', row.unlockableOrders);
    const action = el('td');
    const ask = el('button', 'mini-btn', 'Ask');
    ask.type = 'button';
    ask.addEventListener('click', () => {
      setFocus({ type: 'shipment', id: row.shipmentLineId, label: `${row.supplierName} · ${row.quantity} units · ETA ${row.eta}` });
      openChat();
      sendQuestion('Why this line?');
    });
    action.append(ask);
    tr.append(supplier, el('td', 'mono', row.quantity), eta, otd, unlock, action);
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrap.append(table);
  block.append(wrap);
  if (decision.options.length > 6) {
    const hint = el('p', 'section-note', `Scroll inside the table to see all ${decision.options.length} candidate lines.`);
    hint.style.textAlign = 'left';
    hint.style.marginTop = '6px';
    block.append(hint);
  }
  return block;
}

function renderPolicyOptions(decision) {
  const block = el('div', 'detail-block');
  block.append(el('h3', null, 'Plan comparison'));
  const wrap = el('div', 'table-wrap');
  const table = el('table');
  const thead = el('thead');
  const header = el('tr');
  for (const label of ['Plan', 'Ready', 'Net ready', 'Entered', 'Displaced', 'Overdue']) header.append(el('th', null, label));
  thead.append(header);
  const tbody = el('tbody');
  for (const row of decision.options) {
    const tr = el('tr', row.recommended ? 'is-recommended' : '');
    const name = el('td');
    const title = el('div', 'row-title');
    const label = el('strong');
    label.append(document.createTextNode(row.name));
    if (row.recommended) label.append(document.createTextNode(' '), el('span', 'rec-badge', 'Default'));
    title.append(label, el('span', null, row.id));
    name.append(title);
    tr.append(name, el('td', 'mono', row.ready), el('td', 'mono', signed(row.deltaReady)),
      el('td', 'mono', row.entered), el('td', 'mono', row.displaced), el('td', 'mono', row.overdueDisplaced));
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrap.append(table);
  block.append(wrap);
  return block;
}

function signed(value) {
  const number = Number(value);
  return number > 0 ? `+${number}` : String(number);
}

function renderReceipt(decision) {
  const receipt = decision.receipt;
  const block = el('div', 'detail-block');
  block.append(el('h3', null, 'What a partial receipt actually buys'));
  const grid = el('div', 'receipt-grid');
  receipt.scenarios.forEach((scenario, index) => {
    const card = el('div', `scenario${index === 1 ? ' is-swap' : ''}`);
    card.append(el('div', 'scenario-label', scenario.label));
    const value = el('div', 'scenario-value');
    value.append(document.createTextNode(scenario.ready), el('small', null, ' ready'));
    card.append(value);
    const enteredCount = scenario.entered.length;
    const displacedCount = scenario.displaced.length;
    const entered = enteredCount > 5
      ? `${enteredCount} orders`
      : scenario.entered.map((row) => `rank ${row.rank}`).join(', ');
    const displaced = displacedCount > 5
      ? `${displacedCount} orders`
      : scenario.displaced.map((row) => `rank ${row.rank}`).join(', ');
    const note = el('div', 'scenario-note');
    if (displacedCount) {
      note.append(
        document.createTextNode(`${entered} ${enteredCount === 1 ? 'enters' : 'enter'}; ${displaced} ${displacedCount === 1 ? 'leaves' : 'leave'}. `),
        el('b', null, 'A promise swap, not a bigger queue.'),
      );
    } else if (enteredCount) {
      note.append(document.createTextNode(`${entered} ${enteredCount === 1 ? 'enters' : 'enter'}. `), document.createTextNode(scenario.note || ''));
    } else {
      note.append(document.createTextNode(scenario.note || 'No queue change.'));
    }
    card.append(note);
    grid.append(card);
  });
  block.append(grid);
  const min = el('p', 'section-note');
  min.style.textAlign = 'left';
  min.style.marginTop = '8px';
  min.textContent = `${receipt.minimumToClearAll} units is the smallest receipt that clears all ${receipt.blocked} blocked orders; the full line reaches ${receipt.fullReady}.`;
  block.append(min);
  return block;
}

function renderEvidence(decision) {
  const block = el('div', 'detail-block');
  block.append(el('h3', null, 'Evidence'));
  const list = el('div', 'evidence-list');
  for (const item of decision.evidence || []) list.append(evidenceChip(item));
  block.append(list);
  return block;
}

function evidenceChip(item) {
  const button = el('button', 'evidence-chip');
  button.type = 'button';
  button.title = `${item.type} · ${item.id}`;
  button.append(el('span', 'ev-type', item.type), document.createTextNode(item.label || item.id));
  button.addEventListener('click', () => copyText(item.id, 'Record ID copied'));
  return button;
}

/* ── Prepared / watch / progress ──────────────────────────── */

function renderPrepared() {
  const container = $('#prepared');
  container.innerHTML = '';
  const today = state.today;
  if (!today) return;
  for (const artifact of today.artifacts) {
    const button = el('button', 'artifact-card');
    button.type = 'button';
    const iconName = artifact.kind === 'chase-message' ? 'truck'
      : artifact.kind === 'hold-notice' ? 'box'
      : artifact.kind === 'customer-impact' ? 'users' : 'note';
    const iconWrap = el('span', 'artifact-icon');
    iconWrap.append(icon(iconName));
    const copy = el('span', 'artifact-copy');
    copy.append(el('strong', null, artifact.title), el('span', null, artifact.description));
    const cta = el('span', 'artifact-cta', 'Open');
    button.append(iconWrap, copy, cta);
    button.addEventListener('click', () => openArtifact(artifact.kind));
    container.append(button);
  }
}

function renderWatch() {
  const container = $('#watch');
  container.innerHTML = '';
  const today = state.today;
  if (!today) return;
  for (const item of today.watch) {
    const card = el('article', 'watch-card');
    const top = el('div', 'watch-top');
    top.append(el('h3', 'watch-title', item.title));
    const status = el('span', `watch-status ${item.status === 'high' ? 'is-high' : 'is-watch'}`, item.statusLabel || item.status);
    top.append(status);
    card.append(top, el('p', 'watch-detail', item.detail));
    if (item.evidence?.length) {
      const list = el('div', 'evidence-list');
      for (const evidence of item.evidence) list.append(evidenceChip(evidence));
      card.append(list);
    }
    if (item.id === 'humidity') {
      const actions = el('div', 'watch-actions');
      const ask = el('button', 'mini-btn', 'Ask about humidity');
      ask.type = 'button';
      ask.addEventListener('click', () => {
        openChat();
        sendQuestion('Which soft-goods lots are exposed if humidity stays high?');
      });
      actions.append(ask);
      card.append(actions);
    }
    container.append(card);
  }
}

function renderMorningCheck() {
  const check = $('#morning-check');
  check.hidden = false;
  const count = Math.min(3, state.reviewed.size);
  setText('#reviewed-count', `${count} of 3 reviewed`);
  const bar = $('#reviewed-bar');
  bar.style.width = `${Math.round((count / 3) * 100)}%`;
}

/* ── Partner chat ─────────────────────────────────────────── */

function updatePartnerMode(mode) {
  const text = mode === 'live' ? 'Live AI · read-only tools'
    : mode === 'replay' ? 'Recorded walkthroughs'
    : mode === 'deterministic' ? 'Deterministic partner'
    : mode === 'disabled' ? 'Deterministic partner' : 'Preparing…';
  setText('#partner-mode', text);
  const note = mode === 'live'
    ? 'Live model. The deterministic engine still computes every number; 14 read-only tools, no write path.'
    : 'Live AI is not configured in this preview. Built-in questions use deterministic partner answers; free-form may be unavailable.';
  setText('#partner-note', note);
}

function openChat() {
  document.body.classList.add('chat-open');
}

function closeChat() {
  document.body.classList.remove('chat-open');
}

function renderChat(scrollMode = 'bottom') {
  const chat = $('#chat');
  chat.innerHTML = '';
  if (!state.messages.length) {
    const empty = el('div', 'chat-empty');
    empty.append(
      el('p', 'chat-empty-title', 'Ask about what you are looking at.'),
      el('p', null, 'I use the same deterministic engine as the cards, keep the current order or lot in context, and show the records behind the answer.'),
    );
    chat.append(empty);
    return;
  }
  for (const message of state.messages) {
    if (message.role === 'user') {
      chat.append(el('div', 'msg msg-user', message.text));
    } else {
      chat.append(renderAnswer(message.answer));
    }
  }
  if (scrollMode === 'start') {
    const last = chat.lastElementChild;
    if (last) chat.scrollTop = Math.max(0, last.offsetTop - chat.offsetTop - 6);
  } else {
    chat.scrollTop = chat.scrollHeight;
  }
}

function renderAnswer(answer) {
  const wrapper = el('div', 'msg msg-assistant');
  const mode = answer?.mode || 'disabled';
  const top = el('div', 'answer-top');
  const badge = el('span', `answer-badge ${mode}`, modeLabel(mode));
  const copy = el('button', 'answer-copy', 'Copy');
  copy.type = 'button';
  copy.addEventListener('click', () => copyText(answerToText(answer), 'Answer copied'));
  top.append(badge, copy);
  wrapper.append(top);
  if (!answer) {
    wrapper.append(el('p', 'answer-summary', 'No answer was returned.'));
    return wrapper;
  }
  wrapper.append(el('h4', 'answer-headline', answer.headline || 'Answer'));
  if (answer.summary) wrapper.append(el('p', 'answer-summary', answer.summary));
  if (answer.metrics?.length) {
    const metrics = el('div', 'answer-metrics');
    for (const metric of answer.metrics.slice(0, 4)) {
      const item = el('div', 'answer-metric');
      item.append(el('span', null, metric.label), el('b', null, metric.value));
      metrics.append(item);
    }
    wrapper.append(metrics);
  }
  if (answer.actions?.length) {
    const actions = el('div', 'answer-actions');
    for (const action of answer.actions.slice(0, 3)) {
      const item = el('div', 'answer-action');
      const head = el('div', 'answer-action-head');
      head.append(el('b', null, action.title), el('span', 'prio', action.priority || ''));
      item.append(head);
      if (action.detail) item.append(el('p', null, action.detail));
      if (action.evidence?.length) {
        const list = el('div', 'evidence-list');
        for (const evidence of action.evidence) list.append(evidenceChip(evidence));
        item.append(list);
      }
      actions.append(item);
    }
    wrapper.append(actions);
  }
  if (answer.assumptions?.length || answer.caveats?.length) {
    const details = el('details', 'answer-details');
    details.append(el('summary', null, 'Assumptions & limits'));
    if (answer.assumptions?.length) {
      const list = el('ul');
      for (const item of answer.assumptions) list.append(el('li', null, item));
      details.append(list);
    }
    if (answer.caveats?.length) {
      const list = el('ul');
      for (const item of answer.caveats) list.append(el('li', null, item));
      details.append(list);
    }
    wrapper.append(details);
  }
  return wrapper;
}

function modeLabel(mode) {
  if (mode === 'live') return 'Live AI';
  if (mode === 'replay') return 'Recorded walkthrough';
  if (mode === 'deterministic') return 'Deterministic partner';
  return 'No live AI';
}

function answerToText(answer) {
  const lines = [answer.headline || '', answer.summary || ''];
  for (const action of answer.actions || []) lines.push(`- ${action.title}: ${action.detail || ''}`);
  return lines.filter(Boolean).join('\n');
}

function renderSuggestions() {
  const container = $('#suggestions');
  container.innerHTML = '';
  if (!state.today) return;
  const suggestions = suggestionsFor();
  for (const text of suggestions) {
    const button = el('button', 'suggestion', text);
    button.type = 'button';
    button.disabled = state.busy;
    button.addEventListener('click', () => sendQuestion(text));
    container.append(button);
  }
}

function suggestionsFor() {
  if (!state.today) return [];
  if (state.focus) {
    const decision = state.today.decisions.find((item) => {
      if (state.focus.type === 'shipment' && item.id === 'candy-canes') return true;
      if (state.focus.type === 'lot' && item.id === 'gingerbread-hold') return true;
      if (state.focus.type === 'policy' && item.id === 'policy') return true;
      return item.focus?.type === state.focus.type && item.focus?.id === state.focus.id;
    });
    if (decision?.ask?.length) return decision.ask.slice(0, 3);
  }
  return (state.today.partner?.suggestions || []).slice(0, 5);
}

function setFocus(focus) {
  if (!focus) return;
  state.focus = focus;
  const chip = $('#focus-chip');
  chip.hidden = false;
  setText('#focus-text', focus.label || `${focus.type} ${focus.id}`);
  renderSuggestions();
}

function clearFocus() {
  state.focus = null;
  $('#focus-chip').hidden = true;
  renderSuggestions();
}

async function sendQuestion(text) {
  const question = String(text || '').trim();
  if (!question || state.busy) return;
  state.busy = true;
  state.messages.push({ role: 'user', text: question });
  saveStore();
  renderChat();
  renderSuggestions();
  $('#send-btn').disabled = true;
  const chat = $('#chat');
  const typing = el('div', 'msg msg-assistant');
  typing.append(el('div', 'answer-top', ''), (() => { const p = el('p', 'answer-summary'); p.innerHTML = ICONS.dots; return p; })());
  chat.append(typing);
  chat.scrollTop = chat.scrollHeight;
  let scrollMode = 'start';
  try {
    const answer = await apiPost('/partner/ask', {
      question,
      pickDay: state.pickDay,
      weatherMode: state.weatherMode,
      sessionId: state.sessionId,
      focus: state.focus ? { type: state.focus.type, id: state.focus.id } : null,
    });
    if (answer.sessionId) state.sessionId = answer.sessionId;
    state.messages.push({ role: 'assistant', answer });
    updatePartnerMode(answer.mode);
  } catch (error) {
    state.messages.push({
      role: 'assistant',
      answer: {
        mode: 'disabled',
        headline: 'The partner could not answer that',
        summary: error?.message || 'The request failed.',
        actions: [],
        metrics: [],
        caveats: ['The read-only workbench and the prepared cards are still available.'],
      },
    });
  } finally {
    state.busy = false;
    $('#send-btn').disabled = false;
    saveStore();
    renderChat(scrollMode);
    renderSuggestions();
  }
}

/* ── Artifacts ────────────────────────────────────────────── */

async function openArtifact(kind, params = {}) {
  const modal = $('#artifact-modal');
  state.artifactTrigger = document.activeElement;
  setText('#artifact-title', 'Preparing…');
  setText('#artifact-filename', '');
  $('#artifact-body').innerHTML = '<div class="skeleton skeleton-line w-70"></div><div class="skeleton skeleton-line"></div><div class="skeleton skeleton-line w-40"></div>';
  $('#copy-artifact').disabled = true;
  $('#download-artifact').disabled = true;
  modal.hidden = false;
  modal.querySelector('.modal-dialog')?.focus();
  try {
    const artifact = await apiPost('/partner/artifact', {
      kind,
      params,
      ...todayParams(),
    });
    state.artifact = artifact;
    setText('#artifact-title', artifact.title);
    setText('#artifact-filename', artifact.filename);
    setText('#artifact-hint', 'Generated from the pinned snapshot · read-only · nothing was sent');
    renderArtifact(artifact);
    $('#copy-artifact').disabled = false;
    $('#download-artifact').disabled = false;
  } catch (error) {
    setText('#artifact-title', 'Could not prepare the artifact');
    $('#artifact-body').innerHTML = '';
    const card = el('div', 'error-card');
    card.append(el('p', null, error?.message || 'The request failed.'));
    $('#artifact-body').append(card);
  }
}

function closeArtifact() {
  $('#artifact-modal').hidden = true;
  if (state.artifactTrigger?.focus) state.artifactTrigger.focus();
}

function renderArtifact(artifact) {
  const body = $('#artifact-body');
  body.innerHTML = '';
  for (const section of artifact.sections || []) {
    const wrap = el('section', 'artifact-section');
    wrap.append(el('h3', null, section.heading));
    for (const block of section.blocks || []) {
      if (block.type === 'p') wrap.append(el('p', null, block.text));
      if (block.type === 'ul' || block.type === 'ol') {
        const list = el(block.type === 'ul' ? 'ul' : 'ol');
        for (const item of block.items || []) list.append(el('li', null, item));
        wrap.append(list);
      }
      if (block.type === 'note') wrap.append(el('p', 'artifact-note', block.text));
      if (block.type === 'table') {
        const table = el('table');
        const thead = el('thead');
        const header = el('tr');
        for (const label of block.headers || []) header.append(el('th', null, label));
        thead.append(header);
        const tbody = el('tbody');
        for (const row of block.rows || []) {
          const tr = el('tr');
          for (const cell of row) tr.append(el('td', null, cell));
          tbody.append(tr);
        }
        table.append(thead, tbody);
        wrap.append(table);
      }
    }
    body.append(wrap);
  }
}

function downloadArtifact() {
  const artifact = state.artifact;
  if (!artifact) return;
  const blob = new Blob([artifact.body], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = artifact.filename || 'holiday-rush-artifact.md';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/* ── First run and events ─────────────────────────────────── */

function renderFirstRun() {
  const strip = $('#first-run');
  strip.hidden = state.firstRunDismissed;
}

function bindEvents() {
  $('#dismiss-first-run').addEventListener('click', () => {
    state.firstRunDismissed = true;
    saveStore();
    renderFirstRun();
  });

  $('#pick-day').addEventListener('change', (event) => {
    state.pickDay = event.target.value;
    switchScenario();
  });
  $('#weather-mode').addEventListener('change', (event) => {
    state.weatherMode = event.target.value;
    switchScenario();
  });

  $('#clear-focus').addEventListener('click', clearFocus);
  $('#clear-chat').addEventListener('click', () => {
    state.messages = [];
    state.sessionId = null;
    saveStore();
    renderChat();
    showToast('Conversation cleared');
  });
  $('#mobile-ask').addEventListener('click', openChat);
  $('#close-chat').addEventListener('click', closeChat);

  $('#ask-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $('#ask-input');
    const text = input.value;
    input.value = '';
    input.style.height = 'auto';
    sendQuestion(text);
  });
  $('#ask-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      $('#ask-form').requestSubmit();
    }
  });
  $('#ask-input').addEventListener('input', (event) => {
    const input = event.target;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 110)}px`;
  });

  $('#copy-artifact').addEventListener('click', () => {
    if (state.artifact) copyText(state.artifact.body, 'Markdown copied');
  });
  $('#download-artifact').addEventListener('click', downloadArtifact);
  $$('[data-close-artifact]').forEach((node) => node.addEventListener('click', closeArtifact));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!$('#artifact-modal').hidden) { closeArtifact(); return; }
      if (document.body.classList.contains('chat-open')) { closeChat(); return; }
    }
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const tag = document.activeElement?.tagName?.toLowerCase();
    if (['input', 'textarea', 'select'].includes(tag)) return;
    if (event.key === '/') {
      event.preventDefault();
      openChat();
      $('#ask-input').focus();
      return;
    }
    if (event.key === 'j' || event.key === 'k') {
      const cards = $$('.decision');
      if (!cards.length) return;
      const current = cards.findIndex((card) => card === document.activeElement || card.classList.contains('is-open'));
      const delta = event.key === 'j' ? 1 : -1;
      const next = Math.max(0, Math.min(cards.length - 1, (current < 0 ? 0 : current) + delta));
      cards[next].focus();
      cards[next].scrollIntoView({ block: 'center' });
    }
  });
}

function switchScenario() {
  const stored = (loadStore().scenarios || {})[scenarioKey()] || {};
  state.reviewed = new Set(stored.reviewed || []);
  state.sessionId = stored.sessionId || null;
  state.messages = Array.isArray(stored.messages) ? stored.messages : [];
  state.focus = null;
  clearFocus();
  saveStore();
  refresh();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
