import { askAgent, fetchAgentBrief, fetchAgentStatus, isAbortError } from '../api.js';
import {
  escapeHtml,
  formatDateLabel,
  formatInt,
  renderBadge,
  renderErrorBanner,
} from '../format.js';

const SUGGESTIONS = [
  'Which supplier should we chase first, and which orders does it unlock?',
  'Can a 25-unit receipt clear our earliest blocked order?',
  'Would smaller-orders-first improve fulfillment without hurting overdue promises?',
  'Which soft-goods lots are exposed if humidity stays high?',
];

const MODE_META = {
  live: { variant: 'ready', icon: '◉', text: 'Live AI' },
  replay: { variant: 'info', icon: '▶', text: 'Recorded replay' },
  deterministic: { variant: 'warn', icon: '▦', text: 'Deterministic brief' },
  disabled: { variant: 'warn', icon: '▦', text: 'AI not configured' },
};

const PRIORITY_META = {
  now: { variant: 'blocked', text: 'Now' },
  next: { variant: 'warn', text: 'Next' },
  watch: { variant: 'info', text: 'Watch' },
};

const EVIDENCE_ICONS = {
  order: '#',
  item: '▣',
  supplier: '⌂',
  shipment: '↦',
  lot: '◫',
  issue: '⚠',
  policy: '▦',
};

const NAVIGABLE = new Set(['order', 'item', 'supplier', 'shipment', 'issue']);

const POLICY_ROWS = [
  ['promise', 'Promise-date', 'Baseline sequence: committed ship date, then placed date, then order ID.'],
  ['smaller', 'Smaller orders first', 'Fills the most orders by BOM share. Can displace overdue promises.'],
  ['maximum', 'Maximum count', 'Precomputed MILP upper bound for this pick day and receipt quantity.'],
  ['protected', 'Protected promise', 'Maximum count with every overdue promise already ready locked in place.'],
];

function modeBadge(answer, status) {
  const mode = answer?.mode || status?.mode || 'deterministic';
  const meta = MODE_META[mode] || MODE_META.deterministic;
  const model = answer?.model || status?.model;
  const label = mode === 'live' && model ? `${meta.text} · ${model}` : meta.text;
  return renderBadge(meta.variant, meta.icon, label);
}

function groundingBadge(answer) {
  const report = answer?.groundingReport;
  const unmatched = report?.unmatched?.length || 0;
  const failed = report?.failedClaims?.length || 0;
  if (answer?.grounding === 'partial') {
    if (unmatched) return renderBadge('warn', '!', `${unmatched} figure${unmatched === 1 ? '' : 's'} need review`);
    if (failed) return renderBadge('warn', '!', 'Business claim needs review');
    return renderBadge('warn', '!', 'Grounding needs review');
  }
  if (answer?.grounding === 'full') {
    const derived = report?.derived?.length || 0;
    return renderBadge('ready', '✓', derived ? `Figures traced · ${derived} derived` : 'Figures traced to tools');
  }
  return '';
}

function evidenceBadge(answer) {
  const evidence = answer?.groundingReport?.evidence;
  if (!evidence || !evidence.total) return '';
  if (answer?.evidenceStatus === 'partial') {
    return renderBadge('warn', '!', `${evidence.unverified} of ${evidence.total} records unverified`);
  }
  return renderBadge('ready', '✓', `${evidence.verified}/${evidence.total} records verified`);
}

function renderGroundingReport(answer) {
  const report = answer?.groundingReport;
  if (!report) return '';
  const unmatched = report.unmatched || [];
  const failed = report.failedClaims || [];
  const evidence = report.evidence || {};
  return `
    <details class="grounding-report">
      <summary>
        Grounding report · ${formatInt(report.checked || 0)} figures checked ·
        ${formatInt(unmatched.length)} unmatched · ${formatInt(evidence.verified || 0)}/${formatInt(evidence.total || 0)} records verified
      </summary>
      <div class="grounding-report-body">
        ${
          unmatched.length
            ? `<div><strong>Unmatched figures</strong><ul>${unmatched
                .map((item) => `<li><span class="mono">${escapeHtml(item.value)}</span> — ${escapeHtml(item.context || '')}</li>`)
                .join('')}</ul></div>`
            : '<p class="cell-secondary">Every cited number appears in a tool field or a documented derived field.</p>'
        }
        ${
          failed.length
            ? `<div><strong>Failed business claims</strong><ul>${failed
                .map((claim) => `<li>${escapeHtml(claim.text || '')} <span class="cell-secondary">(expected ${escapeHtml((claim.expected || []).join(', ') || 'no tool field')})</span></li>`)
                .join('')}</ul></div>`
            : ''
        }
        ${
          report.derived?.length
            ? `<div><strong>Documented derived figures</strong> <span class="mono">${escapeHtml(report.derived.join(', '))}</span></div>`
            : ''
        }
      </div>
    </details>
  `;
}

function confidenceBadge(answer) {
  const confidence = answer?.confidence;
  if (!confidence) return '';
  const variant = confidence === 'high' ? 'ready' : confidence === 'low' ? 'warn' : 'neutral';
  return renderBadge(variant, '', `${confidence} confidence`);
}

function evidenceChip(item, { interactive = true } = {}) {
  if (!item || !item.id) return '';
  const type = String(item.type || 'record');
  const label = String(item.label || item.id);
  const text = `${EVIDENCE_ICONS[type] || '•'} ${type}: ${label}`;
  if (interactive && NAVIGABLE.has(type) && item.verified !== false) {
    return `<button type="button" class="evidence-chip" data-evidence-type="${escapeHtml(type)}" data-evidence-id="${escapeHtml(String(item.id))}" data-evidence-label="${escapeHtml(label)}">${escapeHtml(text)}</button>`;
  }
  return `<span class="evidence-chip is-static">${escapeHtml(text)}</span>`;
}

function renderMetrics(metrics, { compact = false } = {}) {
  if (!Array.isArray(metrics) || metrics.length === 0) return '';
  return `
    <div class="brief-metrics${compact ? ' is-compact' : ''}">
      ${metrics
        .map(
          (metric) => `
        <div class="brief-metric">
          <span class="brief-metric-label">${escapeHtml(metric.label || 'Metric')}</span>
          <strong class="brief-metric-value">${escapeHtml(metric.value || '—')}</strong>
          ${metric.detail ? `<span class="brief-metric-detail">${escapeHtml(metric.detail)}</span>` : ''}
        </div>`,
        )
        .join('')}
    </div>
  `;
}

function renderActions(actions, { compact = false } = {}) {
  if (!Array.isArray(actions) || actions.length === 0) return '';
  return `
    <ol class="brief-actions${compact ? ' is-compact' : ''}">
      ${actions
        .map((action, index) => {
          const priority = PRIORITY_META[action.priority] || PRIORITY_META.next;
          const evidence = (action.evidence || []).map((item) => evidenceChip(item)).join('');
          return `
        <li class="brief-action">
          <div class="brief-action-head">
            <span class="brief-action-index mono">${String(index + 1).padStart(2, '0')}</span>
            ${renderBadge(priority.variant, '', priority.text)}
            <h3 class="brief-action-title">${escapeHtml(action.title || 'Recommended action')}</h3>
          </div>
          ${action.detail ? `<p class="brief-action-detail">${escapeHtml(action.detail)}</p>` : ''}
          ${evidence ? `<div class="brief-evidence">${evidence}</div>` : ''}
        </li>`;
        })
        .join('')}
    </ol>
  `;
}

function renderPolicy(plans) {
  const rows = plans?.plans;
  if (!rows || typeof rows !== 'object') return '';
  const scenario = plans.scenario || {};
  const available = POLICY_ROWS.filter(([key]) => rows[key]);
  if (available.length === 0) return '';
  return `
    <section class="brief-section" aria-labelledby="brief-policy-title">
      <div class="brief-section-head">
        <h3 class="brief-section-title" id="brief-policy-title">Policy comparison</h3>
        <span class="cell-secondary mono">Receipt +${formatInt(scenario.receiptQty || 0)} ${escapeHtml(scenario.receiptItem || '')} · eligible on hand ${formatInt(scenario.eligibleOnHand ?? 0)}</span>
      </div>
      <div class="table-wrap">
        <table class="data-table data-table-static brief-policy-table">
          <thead>
            <tr>
              <th>Policy</th>
              <th class="num">Ready</th>
              <th class="num">Entered</th>
              <th class="num">Displaced</th>
              <th class="num">Overdue displaced</th>
              <th>Earliest displaced</th>
            </tr>
          </thead>
          <tbody>
            ${available
              .map(([key, label, note]) => {
                const row = rows[key];
                const earliest = row.earliestDisplaced
                  ? `<span class="mono">rank ${formatInt(row.earliestDisplaced.rank)}</span> · ${escapeHtml(String(row.earliestDisplaced.orderId).slice(0, 8))} · ${escapeHtml(row.earliestDisplaced.committedShipDate || '')}`
                  : '—';
                return `
              <tr>
                <td>
                  <div class="cell-primary">${escapeHtml(label)}${row.method ? ` <span class="badge badge-neutral mono">${escapeHtml(row.method)}</span>` : ''}</div>
                  <div class="cell-secondary">${escapeHtml(note)}</div>
                </td>
                <td class="num mono">${formatInt(row.ready ?? 0)}</td>
                <td class="num mono">${formatInt(row.entered ?? 0)}</td>
                <td class="num mono">${formatInt(row.displaced ?? 0)}</td>
                <td class="num mono">${formatInt(row.overdueDisplaced ?? 0)}</td>
                <td>${earliest}</td>
              </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>
      ${plans.recommendation?.reason ? `<p class="cell-secondary brief-policy-note">${escapeHtml(plans.recommendation.reason)}</p>` : ''}
    </section>
  `;
}

function renderNotes(answer) {
  const assumptions = answer?.assumptions || [];
  const caveats = answer?.caveats || [];
  if (assumptions.length === 0 && caveats.length === 0) return '';
  return `
    <section class="brief-section" aria-labelledby="brief-notes-title">
      <h3 class="brief-section-title" id="brief-notes-title">Assumptions &amp; limits</h3>
      <div class="brief-notes">
        ${
          assumptions.length
            ? `<div class="brief-note-group">
                <h4>Assumptions</h4>
                <ul>${assumptions.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          caveats.length
            ? `<div class="brief-note-group">
                <h4>Caveats</h4>
                <ul>${caveats.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
      </div>
    </section>
  `;
}

function renderTrace(trace, { open = false } = {}) {
  if (!Array.isArray(trace) || trace.length === 0) return '';
  return `
    <details class="brief-trace"${open ? ' open' : ''}>
      <summary>Read-only tool trace · ${trace.length} call${trace.length === 1 ? '' : 's'}</summary>
      <ul class="brief-trace-list">
        ${trace
          .map(
            (call) => `
          <li>
            <span class="brief-trace-name mono">${escapeHtml(call.name || 'tool')}</span>
            ${renderBadge(call.ok ? 'ready' : 'blocked', call.ok ? '✓' : '✕', call.ok ? 'ok' : 'error')}
            ${Number.isFinite(call.ms) ? `<span class="cell-secondary mono">${formatInt(call.ms)} ms</span>` : ''}
            <span class="brief-trace-summary">${escapeHtml(call.summary || '')}</span>
          </li>`,
          )
          .join('')}
      </ul>
    </details>
  `;
}

function renderAnswerCard(answer) {
  const caveats = answer?.caveats || [];
  return `
    <article class="ask-answer">
      <div class="ask-answer-meta">
        ${modeBadge(answer)}
        ${confidenceBadge(answer)}
        ${groundingBadge(answer)}
        ${evidenceBadge(answer)}
        ${answer?.contextUsed ? renderBadge('info', '↺', 'Uses prior turns') : ''}
        ${answer?.scenario?.humidityLabel ? renderBadge('neutral', '', `Humidity: ${answer.scenario.humidityLabel}`) : ''}
      </div>
      <h4 class="ask-answer-headline">${escapeHtml(answer?.headline || 'Answer')}</h4>
      ${answer?.summary ? `<p class="ask-answer-summary">${escapeHtml(answer.summary)}</p>` : ''}
      ${renderMetrics(answer?.metrics, { compact: true })}
      ${renderActions(answer?.actions, { compact: true })}
      ${
        caveats.length
          ? `<ul class="ask-caveats">${caveats.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
          : ''
      }
      ${renderGroundingReport(answer)}
      ${renderTrace(answer?.toolTrace)}
    </article>
  `;
}

export function createBriefView({ panel, getPickDay, getWeatherMode, onContextUpdate, onNavigate, trapFocus }) {
  const state = {
    pickDay: '',
    weatherMode: 'demo',
    sessionId: '',
    status: null,
    data: null,
    loadedAt: null,
    loading: false,
    error: null,
    mounted: false,
    askOpen: false,
    thread: [],
    asking: false,
    releaseAskTrap: null,
  };

  let els = {};

  function mount() {
    if (state.mounted) return;
    panel.innerHTML = `
      <div class="stack-md brief-view">
        <div id="brief-error-mount"></div>
        <section class="brief-hero" id="brief-hero" aria-labelledby="brief-headline">
          <div class="brief-hero-top">
            <span class="brief-kicker">AI decision brief</span>
            <span id="brief-mode-badge"></span>
            <span id="brief-grounding-badge"></span>
            <span id="brief-evidence-badge"></span>
            <span class="cell-secondary brief-weather" id="brief-weather"></span>
            <span class="cell-secondary brief-updated" id="brief-updated"></span>
          </div>
          <h2 class="brief-headline" id="brief-headline">Reading the pinned snapshot…</h2>
          <p class="brief-summary" id="brief-summary">The desk is loading orders, receipts, supplier lines, policy plans and the humidity signal.</p>
          <div class="brief-hero-actions">
            <button type="button" class="btn btn-primary" id="brief-ask-btn">
              <span aria-hidden="true">✦</span>
              <span>Ask the desk</span>
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="brief-refresh-btn">↻ Refresh brief</button>
            <span class="cell-secondary brief-boundary">Read-only · the deterministic engine computes · Sam decides</span>
          </div>
        </section>
        <div id="brief-content-mount" aria-live="polite"></div>
        <p class="cell-secondary brief-provenance" id="brief-provenance"></p>
      </div>

      <div class="ask-backdrop" id="ask-backdrop" hidden></div>
      <aside
        class="ask-drawer"
        id="ask-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ask-title"
        hidden
      >
        <header class="ask-header">
          <div>
            <h2 class="ask-title" id="ask-title">Ask the desk</h2>
            <p class="cell-secondary ask-subtitle" id="ask-subtitle">Plans with read-only tools over the pinned SCO snapshot.</p>
          </div>
          <button type="button" class="btn-icon" id="ask-close" aria-label="Close Ask the desk">✕</button>
        </header>
        <div class="ask-thread" id="ask-thread"></div>
        <form class="ask-composer" id="ask-form">
          <label class="sr-only" for="ask-input">Question for the desk</label>
          <textarea
            id="ask-input"
            class="text-input ask-input"
            rows="2"
            maxlength="500"
            placeholder="Ask about orders, receipts, suppliers, lots or humidity…"
          ></textarea>
          <div class="ask-composer-row">
            <span class="cell-secondary"><span id="ask-count">0</span>/500 · read-only tools · no writes</span>
            <button type="submit" class="btn btn-primary btn-sm" id="ask-send">Ask</button>
          </div>
        </form>
      </aside>
    `;

    els = {
      errorMount: panel.querySelector('#brief-error-mount'),
      hero: panel.querySelector('#brief-hero'),
      modeBadge: panel.querySelector('#brief-mode-badge'),
      groundingBadge: panel.querySelector('#brief-grounding-badge'),
      evidenceBadge: panel.querySelector('#brief-evidence-badge'),
      weather: panel.querySelector('#brief-weather'),
      updated: panel.querySelector('#brief-updated'),
      headline: panel.querySelector('#brief-headline'),
      summary: panel.querySelector('#brief-summary'),
      contentMount: panel.querySelector('#brief-content-mount'),
      provenance: panel.querySelector('#brief-provenance'),
      askButton: panel.querySelector('#brief-ask-btn'),
      refreshButton: panel.querySelector('#brief-refresh-btn'),
      backdrop: panel.querySelector('#ask-backdrop'),
      drawer: panel.querySelector('#ask-drawer'),
      askClose: panel.querySelector('#ask-close'),
      askSubtitle: panel.querySelector('#ask-subtitle'),
      thread: panel.querySelector('#ask-thread'),
      form: panel.querySelector('#ask-form'),
      input: panel.querySelector('#ask-input'),
      count: panel.querySelector('#ask-count'),
      send: panel.querySelector('#ask-send'),
    };

    els.errorMount.addEventListener('click', (event) => {
      if (event.target.closest('[data-retry-action="brief"]')) {
        load(state.pickDay);
      }
    });
    els.refreshButton.addEventListener('click', () => load(state.pickDay));
    els.askButton.addEventListener('click', openAsk);
    els.askClose.addEventListener('click', closeAsk);
    els.backdrop.addEventListener('click', closeAsk);

    els.contentMount.addEventListener('click', onEvidenceClick);
    els.thread.addEventListener('click', (event) => {
      const suggestion = event.target.closest('[data-suggestion]');
      if (suggestion) {
        submitAsk(suggestion.getAttribute('data-suggestion'));
        return;
      }
      if (event.target.closest('[data-ask-open]')) {
        openAsk();
        return;
      }
      onEvidenceClick(event);
    });

    els.input.addEventListener('input', updateCounter);
    els.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        submitAsk();
      }
    });
    els.form.addEventListener('submit', (event) => {
      event.preventDefault();
      submitAsk();
    });

    state.mounted = true;
  }

  function onEvidenceClick(event) {
    const chip = event.target.closest('[data-evidence-type]');
    if (!chip) return;
    const type = chip.getAttribute('data-evidence-type');
    const id = chip.getAttribute('data-evidence-id');
    const label = chip.getAttribute('data-evidence-label');
    if (!type || !id || typeof onNavigate !== 'function') return;
    if (state.askOpen) closeAsk();
    onNavigate({ type, id, label });
  }

  function updateCounter() {
    if (els.count) els.count.textContent = String(els.input.value.length);
  }

  function renderStatus() {
    if (!state.mounted) return;
    const mode = state.status?.mode || state.data?.mode;
    if (els.modeBadge) {
      els.modeBadge.innerHTML = mode
        ? modeBadge(state.data, state.status)
        : '';
    }
    if (els.askSubtitle) {
      const limits = state.status?.limits;
      const weather = state.data?.scenario?.humidityLabel || state.weatherMode;
      els.askSubtitle.textContent = mode === 'live'
        ? `Live AI · ${state.status?.model || 'model'} · up to ${limits?.toolCalls ?? 6} read-only tool calls · humidity basis ${weather}.`
        : mode === 'replay'
          ? `Recorded answers from the live agent · humidity basis ${weather}. The workbench remains fully available.`
          : `The deterministic workbench is fully available · humidity basis ${weather}. Live AI is not configured on this server.`;
    }
  }

  function renderHero() {
    if (!state.mounted) return;
    if (state.loading && !state.data) {
      els.headline.textContent = 'Reading the pinned snapshot…';
      els.summary.textContent = 'The desk is loading orders, receipts, supplier lines, policy plans and the humidity signal.';
      els.updated.textContent = '';
      els.groundingBadge.innerHTML = '';
      return;
    }
    if (state.error && !state.data) {
      els.headline.textContent = 'The desk could not load the brief';
      els.summary.textContent = 'The deterministic workbench tabs remain available. Retry the brief or ask a question once the backend is reachable.';
      els.updated.textContent = '';
      els.groundingBadge.innerHTML = '';
      return;
    }
    const data = state.data;
    if (!data) return;
    els.headline.textContent = data.headline || 'Monday brief';
    els.summary.textContent = data.summary || '';
    els.groundingBadge.innerHTML = groundingBadge(data);
    els.evidenceBadge.innerHTML = evidenceBadge(data);
    els.weather.textContent = data.scenario?.humidityLabel
      ? `Humidity basis: ${data.scenario.humidityLabel}`
      : '';
    const context = data.context || {};
    const stamp = state.loadedAt
      ? state.loadedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : '';
    els.updated.textContent = [
      context.pickDay ? `Pick day ${formatDateLabel(context.pickDay)}` : '',
      stamp ? `updated ${stamp}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    els.provenance.textContent = data.mode === 'live'
      ? `Live answer from ${data.model || 'the configured model'} over ${data.toolTrace?.length || 0} deterministic tool calls. Every number is computed by the Holiday Rush engine; the model plans and explains.`
      : `Deterministic brief from the Holiday Rush engine${data.mode === 'deterministic' ? ' (live AI unavailable or not configured)' : ''}. Same read-only snapshot, no model-generated numbers.`;
  }

  function renderContent() {
    if (!state.mounted) return;
    if (state.loading && !state.data) {
      els.contentMount.innerHTML = `
        <div class="brief-loading" role="status">
          <span class="brief-loading-dot" aria-hidden="true"></span>
          <span>Computing the dispatch picture, chase priorities, policy comparison and humidity exposure…</span>
        </div>
      `;
      return;
    }
    const data = state.data;
    if (!data) {
      els.contentMount.innerHTML = '';
      return;
    }
    els.contentMount.innerHTML = `
      ${renderMetrics(data.metrics)}
      ${renderActions(data.actions)}
      ${renderPolicy(data.plans)}
      ${renderNotes(data)}
      ${renderGroundingReport(data)}
      ${renderTrace(data.toolTrace, { open: false })}
    `;
  }

  function renderError() {
    if (!state.mounted) return;
    els.errorMount.innerHTML = state.error
      ? renderErrorBanner({
          title: 'The AI desk could not load the brief',
          error: state.error,
          retryAction: 'brief',
        })
      : '';
  }

  function renderThread() {
    if (!state.mounted) return;
    if (state.thread.length === 0) {
      els.thread.innerHTML = `
        <div class="ask-empty">
          <div class="ask-empty-mark" aria-hidden="true">✦</div>
          <h3>Ask about the Monday decision</h3>
          <p>The desk plans, calls read-only tools over the pinned SCO snapshot, and explains the result. It never invents a number or writes to SCO.</p>
          <div class="ask-suggestions" role="group" aria-label="Suggested questions">
            ${SUGGESTIONS.map(
              (question) => `<button type="button" class="ask-suggestion" data-suggestion="${escapeHtml(question)}">${escapeHtml(question)}</button>`,
            ).join('')}
          </div>
        </div>
      `;
      return;
    }
    els.thread.innerHTML = state.thread
      .map((turn) => {
        if (turn.role === 'user') {
          return `<div class="ask-turn is-user"><div class="ask-bubble">${escapeHtml(turn.text)}</div></div>`;
        }
        if (turn.pending) {
          return `
            <div class="ask-turn is-assistant">
              <div class="ask-thinking" role="status">
                <span class="brief-loading-dot" aria-hidden="true"></span>
                <span>Reading orders, lots, suppliers and plans…</span>
              </div>
            </div>`;
        }
        if (turn.error) {
          return `
            <div class="ask-turn is-assistant">
              <div class="alert-box alert-error" role="alert">
                <div class="stack-sm">
                  <div class="cell-primary"><span aria-hidden="true">✕</span> The desk could not answer <span class="badge badge-blocked mono">${escapeHtml(turn.error.code || 'ERROR')}</span></div>
                  <div>${escapeHtml(turn.error.message || 'Unexpected error.')}</div>
                </div>
              </div>
            </div>`;
        }
        return `<div class="ask-turn is-assistant">${renderAnswerCard(turn.answer)}</div>`;
      })
      .join('');
    els.thread.scrollTop = els.thread.scrollHeight;
  }

  function render() {
    renderStatus();
    renderError();
    renderHero();
    renderContent();
  }

  async function load(pickDay, weatherMode) {
    mount();
    const nextPick = pickDay || getPickDay?.() || state.pickDay;
    const nextWeather = weatherMode || getWeatherMode?.() || state.weatherMode;
    const contextChanged =
      (state.pickDay && state.pickDay !== nextPick) || (state.weatherMode && state.weatherMode !== nextWeather);
    if (contextChanged) {
      resetSession();
      state.data = null;
    }
    state.pickDay = nextPick;
    state.weatherMode = nextWeather;
    state.loading = true;
    state.error = null;
    render();

    const statusPromise = fetchAgentStatus()
      .then((status) => {
        state.status = status;
        renderStatus();
      })
      .catch(() => {});

    try {
      const data = await fetchAgentBrief({ pickDay: state.pickDay, weatherMode: state.weatherMode });
      state.data = data;
      state.loadedAt = new Date();
      if (data.context && typeof onContextUpdate === 'function') {
        onContextUpdate(data.context);
      }
      state.loading = false;
    } catch (error) {
      if (isAbortError(error)) return;
      state.loading = false;
      state.error = error;
    }
    await statusPromise;
    render();
  }

  function openAsk() {
    mount();
    if (state.askOpen) {
      els.input?.focus();
      return;
    }
    state.askOpen = true;
    els.drawer.hidden = false;
    els.backdrop.hidden = false;
    document.body.classList.add('ask-open');
    if (typeof trapFocus === 'function') {
      state.releaseAskTrap = trapFocus(els.drawer, closeAsk);
    }
    renderThread();
    updateCounter();
    window.requestAnimationFrame(() => els.input?.focus());
  }

  function closeAsk() {
    if (!state.askOpen) return;
    state.askOpen = false;
    els.drawer.hidden = true;
    els.backdrop.hidden = true;
    document.body.classList.remove('ask-open');
    if (typeof state.releaseAskTrap === 'function') {
      state.releaseAskTrap();
      state.releaseAskTrap = null;
    }
    els.askButton?.focus();
  }

  async function submitAsk(questionText) {
    const question = String(questionText ?? els.input?.value ?? '').trim();
    if (!question || state.asking) return;
    if (question.length > 500) return;
    state.asking = true;
    state.thread.push({ role: 'user', text: question });
    state.thread.push({ role: 'assistant', pending: true });
    if (els.input) els.input.value = '';
    updateCounter();
    renderThread();
    els.send.disabled = true;

    try {
      const answer = await askAgent({
        question, pickDay: state.pickDay, weatherMode: state.weatherMode, sessionId: state.sessionId,
      });
      if (answer.sessionId) state.sessionId = answer.sessionId;
      state.thread[state.thread.length - 1] = { role: 'assistant', answer };
    } catch (error) {
      if (isAbortError(error)) {
        state.thread.pop();
      } else {
        state.thread[state.thread.length - 1] = {
          role: 'assistant',
          error: { code: error?.code, message: error?.message },
        };
      }
    }
    state.asking = false;
    els.send.disabled = false;
    renderThread();
    els.input?.focus();
  }

  function focusAsk() {
    openAsk();
  }

  function resetSession() {
    state.sessionId = '';
    state.thread = [];
    if (state.askOpen) renderThread();
  }

  return {
    mount,
    load,
    openAsk,
    closeAsk,
    focusAsk,
    resetSession,
  };
}
