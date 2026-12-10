import {
  askPartner,
  fetchAgentStatus,
  fetchDispatchSimulate,
  fetchPartnerArtifact,
  fetchPartnerToday,
  isAbortError,
} from '../api.js';
import {
  addCalendarDays,
  copyText,
  escapeHtml,
  formatDateLabel,
  formatInt,
  renderBadge,
  renderErrorBanner,
} from '../format.js';

const MODE_META = {
  live: { variant: 'ready', icon: '●', text: 'Live AI' },
  replay: { variant: 'info', icon: '▶', text: 'Recorded walkthrough' },
  disabled: { variant: 'warn', icon: '—', text: 'No live AI' },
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

function modeBadge(answer, status) {
  const mode = answer?.mode || status?.mode || 'disabled';
  const meta = MODE_META[mode] || MODE_META.disabled;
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

function renderNotes(answer) {
  const assumptions = answer?.assumptions || [];
  const caveats = answer?.caveats || [];
  if (assumptions.length === 0 && caveats.length === 0) return '';
  return `
    <section class="brief-section">
      <h3 class="brief-section-title">Assumptions &amp; limits</h3>
      <div class="brief-notes">
        ${
          assumptions.length
            ? `<div class="brief-note-group"><h4>Assumptions</h4><ul>${assumptions.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></div>`
            : ''
        }
        ${
          caveats.length
            ? `<div class="brief-note-group"><h4>Caveats</h4><ul>${caveats.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></div>`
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

function formatRate(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(1) : '—';
}

function priorityBadge(decision) {
  const meta = PRIORITY_META[decision.priority] || PRIORITY_META.next;
  const dot = `<span class="today-priority-dot" aria-hidden="true"></span>`;
  return `<span class="today-priority today-priority-${escapeHtml(decision.priority)}">${dot}${escapeHtml(meta.text)}</span>`;
}

function objectLabel(decision, data) {
  if (decision.id === 'candy-canes') return data.situation?.bottleneck?.itemName || 'Candy Canes';
  if (decision.id === 'gingerbread-hold') return decision.lot?.itemName || 'Gingerbread lot';
  return 'Promise-date policy';
}

function queueValue(decision) {
  if (decision.id === 'candy-canes') {
    const row = (decision.impact || []).find((item) => item.label === 'Full line clears');
    return row ? `Unlocks ${formatInt(row.value)} blocked orders` : '';
  }
  if (decision.id === 'gingerbread-hold') {
    const [before, after] = decision.impact || [];
    return before && after ? `Ready ${formatInt(before.value)} → ${formatInt(after.value)}` : '';
  }
  const protectedRow = (decision.impact || []).find((item) => item.label === 'Protected');
  return protectedRow ? `Protected fallback ${formatInt(protectedRow.value)} ready` : '';
}

function artifactKind(decision) {
  if (!decision) return '';
  if (decision.id === 'candy-canes') return 'chase-message';
  if (decision.id === 'gingerbread-hold') return 'hold-notice';
  if (decision.id === 'policy') return 'policy-memo';
  return '';
}

function primaryLabel(decision) {
  if (decision.id === 'candy-canes') return 'Prepare chase draft';
  if (decision.id === 'gingerbread-hold') return 'Prepare hold notice';
  return 'Prepare policy memo';
}

function workspaceTabs(decision) {
  if (decision.id === 'candy-canes') {
    return [
      ['decision', 'Decision'],
      ['draft', 'Chase draft'],
      ['simulate', 'Simulate'],
      ['evidence', 'Evidence'],
    ];
  }
  return [
    ['decision', 'Decision'],
    ['draft', decision.id === 'gingerbread-hold' ? 'Hold notice' : 'Policy memo'],
    ['evidence', 'Evidence'],
  ];
}

function parseChaseArtifact(artifact) {
  const section = (artifact.sections || []).find((item) => item.heading === 'Message');
  const paragraphs = (section?.blocks || [])
    .filter((block) => block.type === 'p')
    .map((block) => String(block.text || ''));
  const to = paragraphs.find((text) => text.startsWith('To:'))?.replace(/^To:\s*/, '') || '';
  const subject = paragraphs.find((text) => text.startsWith('Subject:'))?.replace(/^Subject:\s*/, '') || '';
  const body = paragraphs
    .filter((text) => !text.startsWith('To:') && !text.startsWith('Subject:'))
    .join('\n\n');
  return { to, subject, body };
}

function draftText(draft) {
  if (!draft) return '';
  if (draft.kind === 'chase-message') {
    return `To: ${draft.to}\nSubject: ${draft.subject}\n\n${draft.body}`;
  }
  return draft.body || '';
}

export function createTodayView({ panel, getPickDay, getWeatherMode, onContextUpdate, onNavigate, trapFocus }) {
  const state = {
    pickDay: '',
    weatherMode: 'demo',
    data: null,
    status: null,
    loading: false,
    error: null,
    mounted: false,
    selectedId: '',
    selectedLineId: '',
    workspaceTab: 'decision',
    draft: null,
    draftLoading: false,
    draftError: null,
    draftParams: { askQty: null, availableDate: '' },
    sim: null,
    simLoading: false,
    simError: null,
    simParams: { qty: 2, compare: 1, availableDate: '' },
    askOpen: false,
    thread: [],
    asking: false,
    sessionId: '',
    releaseAskTrap: null,
    askTrigger: null,
  };

  let els = {};

  function mount() {
    if (state.mounted) return;
    panel.innerHTML = `
      <div class="today-view">
        <div class="today-summary" id="today-summary" aria-live="polite"></div>
        <div class="today-grid">
          <aside class="today-queue" aria-label="Priority work queue">
            <div class="today-queue-head">
              <div>
                <span class="today-kicker">Priority queue</span>
                <strong>Today's work</strong>
              </div>
              <span class="today-queue-count" id="today-queue-count"></span>
            </div>
            <div class="today-queue-list" id="today-queue-list"></div>
            <div class="today-signals" id="today-signals"></div>
          </aside>
          <section class="today-workspace" id="today-workspace" aria-live="polite"></section>
        </div>
      </div>

      <div class="ask-backdrop" id="today-ask-backdrop" hidden></div>
      <aside class="ask-drawer" id="today-ask-drawer" role="dialog" aria-modal="true" aria-labelledby="today-ask-title" hidden>
        <header class="ask-header">
          <div>
            <h2 class="ask-title" id="today-ask-title">Ask the desk</h2>
            <p class="cell-secondary ask-subtitle" id="today-ask-subtitle">Read-only tools over the pinned snapshot. The selected object is attached to each question.</p>
            <div class="today-ask-mode" id="today-ask-mode"></div>
          </div>
          <button type="button" class="btn-icon" id="today-ask-close" aria-label="Close Ask the desk">✕</button>
        </header>
        <div class="today-ask-context" id="today-ask-context" hidden></div>
        <div class="ask-thread" id="today-ask-thread"></div>
        <form class="ask-composer" id="today-ask-form">
          <label class="sr-only" for="today-ask-input">Question for the desk</label>
          <textarea id="today-ask-input" class="text-input ask-input" rows="2" maxlength="500" placeholder="Ask about this order, shipment, lot or policy…"></textarea>
          <div class="ask-composer-row">
            <span class="cell-secondary"><span id="today-ask-count">0</span>/500 · read-only tools · no writes</span>
            <button type="submit" class="btn btn-primary btn-sm" id="today-ask-send">Ask</button>
          </div>
        </form>
        <p class="today-ask-note" id="today-ask-note" hidden>Live model. The deterministic engine computes the numbers; the desk only plans, calls read-only tools and explains.</p>
      </aside>
    `;

    els = {
      summary: panel.querySelector('#today-summary'),
      queueCount: panel.querySelector('#today-queue-count'),
      queueList: panel.querySelector('#today-queue-list'),
      signals: panel.querySelector('#today-signals'),
      workspace: panel.querySelector('#today-workspace'),
      backdrop: panel.querySelector('#today-ask-backdrop'),
      drawer: panel.querySelector('#today-ask-drawer'),
      askClose: panel.querySelector('#today-ask-close'),
      askSubtitle: panel.querySelector('#today-ask-subtitle'),
      askMode: panel.querySelector('#today-ask-mode'),
      askContext: panel.querySelector('#today-ask-context'),
      thread: panel.querySelector('#today-ask-thread'),
      form: panel.querySelector('#today-ask-form'),
      input: panel.querySelector('#today-ask-input'),
      count: panel.querySelector('#today-ask-count'),
      send: panel.querySelector('#today-ask-send'),
      note: panel.querySelector('#today-ask-note'),
    };

    panel.addEventListener('click', onClick);
    panel.addEventListener('input', onInput);
    els.askClose.addEventListener('click', closeAsk);
    els.backdrop.addEventListener('click', closeAsk);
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

  function selectedDecision() {
    if (!state.data) return null;
    return state.data.decisions.find((item) => item.id === state.selectedId) || state.data.decisions[0] || null;
  }

  function selectedLine(decision = selectedDecision()) {
    if (!decision || decision.id !== 'candy-canes') return null;
    return (decision.options || []).find((item) => item.shipmentLineId === state.selectedLineId) || decision.line || null;
  }

  function selectedFocus() {
    const decision = selectedDecision();
    if (!decision) return null;
    if (decision.id === 'candy-canes') {
      const line = selectedLine(decision);
      return line ? { type: 'shipment', id: line.shipmentLineId, label: `${line.supplierName} · ${line.quantity} units · ETA ${line.eta || 'n/a'}` } : null;
    }
    if (decision.id === 'gingerbread-hold') {
      return decision.lot ? { type: 'lot', id: decision.lot.lotId, label: `${decision.lot.itemName} · ${decision.lot.quantity} units` } : null;
    }
    return { type: 'policy', id: 'promise', label: 'Promise-date policy' };
  }

  function selectedDecisionValue() {
    const decision = selectedDecision();
    return decision ? decision.id : '';
  }

  function resetContextState() {
    state.draft = null;
    state.draftError = null;
    state.draftLoading = false;
    state.draftParams = { askQty: null, availableDate: '' };
    state.sim = null;
    state.simError = null;
    state.simLoading = false;
    state.simParams = { qty: 2, compare: 1, availableDate: '' };
    state.workspaceTab = 'decision';
    state.selectedId = '';
    state.selectedLineId = '';
  }

  async function load(pickDay, weatherMode) {
    mount();
    const nextPick = pickDay || getPickDay?.() || state.pickDay;
    const nextWeather = weatherMode || getWeatherMode?.() || state.weatherMode;
    const changed = (state.pickDay && state.pickDay !== nextPick) || (state.weatherMode && state.weatherMode !== nextWeather);
    if (changed) {
      resetSession();
      state.data = null;
      resetContextState();
    }
    state.pickDay = nextPick;
    state.weatherMode = nextWeather;
    state.loading = true;
    state.error = null;
    render();

    const statusPromise = fetchAgentStatus()
      .then((status) => {
        state.status = status;
        renderAskMode();
      })
      .catch(() => {});

    try {
      const data = await fetchPartnerToday({ pickDay: state.pickDay, weatherMode: state.weatherMode });
      state.data = data;
      state.loading = false;
      if (data.context && typeof onContextUpdate === 'function') onContextUpdate(data.context);
      if (!state.selectedId || !data.decisions.some((item) => item.id === state.selectedId)) {
        state.selectedId = data.decisions.some((item) => item.id === 'candy-canes')
          ? 'candy-canes'
          : data.decisions[0]?.id || '';
      }
      const decision = selectedDecision();
      const line = decision?.line;
      const optionIds = (decision?.options || []).map((item) => item.shipmentLineId);
      if (decision?.id === 'candy-canes' && (!state.selectedLineId || !optionIds.includes(state.selectedLineId))) {
        state.selectedLineId = line?.shipmentLineId || '';
      }
      if (decision?.id === 'candy-canes' && line) {
        if (!state.selectedLineId) state.selectedLineId = line.shipmentLineId;
        state.draftParams = {
          askQty: state.draftParams.askQty || decision.receipt?.minimumToClearAll || 1,
          availableDate: state.draftParams.availableDate || data.context.pickDay,
        };
        state.simParams = {
          qty: state.simParams.qty || 2,
          compare: state.simParams.compare ?? 1,
          availableDate: state.simParams.availableDate || data.context.pickDay,
        };
      }
    } catch (error) {
      if (isAbortError(error)) return;
      state.loading = false;
      state.error = error;
    }
    await statusPromise;
    render();
  }

  function render() {
    if (!state.mounted) return;
    if (state.loading && !state.data) {
      renderLoading();
      return;
    }
    if (state.error && !state.data) {
      renderError();
      return;
    }
    renderSummary();
    renderQueue();
    renderWorkspace();
    renderAskMode();
  }

  function renderLoading() {
    els.summary.innerHTML = `<div class="today-summary-loading"><span class="today-loading-dot" aria-hidden="true"></span> Reading the pinned snapshot…</div>`;
    els.queueCount.textContent = '';
    els.queueList.innerHTML = `
      <div class="today-queue-skeleton"></div>
      <div class="today-queue-skeleton"></div>
      <div class="today-queue-skeleton"></div>
    `;
    els.signals.innerHTML = '';
    els.workspace.innerHTML = `
      <div class="today-loading-panel">
        <span class="today-loading-dot" aria-hidden="true"></span>
        <span>Preparing priorities, evidence and the supplier decision…</span>
      </div>
    `;
  }

  function renderError() {
    els.summary.innerHTML = '';
    els.queueList.innerHTML = '';
    els.queueCount.textContent = '';
    els.signals.innerHTML = '';
    els.workspace.innerHTML = renderErrorBanner({
      title: 'The Today workspace could not load the pinned snapshot',
      error: state.error,
      retryAction: 'today',
    });
  }

  function renderSummary() {
    const data = state.data;
    if (!data) return;
    const situation = data.situation || {};
    const stats = situation.stats || [];
    const detailFor = (label) => {
      if (label === 'Ready') return `of ${formatInt(situation.due)} due`;
      if (label === 'Blocked') return situation.bottleneck?.itemName || '';
      if (label === 'Units short') {
        return situation.bottleneck
          ? `${formatInt(situation.bottleneck.eligibleOnHand)} eligible vs ${formatInt(situation.bottleneck.demand)} demand`
          : '';
      }
      if (label === 'Inbound OTD') return 'all suppliers · committed-date basis';
      return '';
    };
    els.summary.innerHTML = `
      <div class="today-summary-main">
        <div class="today-summary-head">
          <span class="today-date">${escapeHtml(data.greeting?.dayLabel || formatDateLabel(state.pickDay))}</span>
          <span class="today-context">Pick day ${escapeHtml(data.context?.pickDay || state.pickDay)} · Snapshot ${escapeHtml(data.context?.snapshotDate || '—')} · ${escapeHtml(data.scenario?.humidityLabel || '')}</span>
        </div>
        <div class="today-summary-metrics">
          ${stats
            .map((stat) => `
              <div class="today-summary-metric${stat.tone === 'risk' ? ' is-risk' : ''}">
                <span>${escapeHtml(stat.label)}</span>
                <strong>${escapeHtml(String(stat.value))}</strong>
                <small>${escapeHtml(detailFor(stat.label))}</small>
              </div>`)
            .join('')}
        </div>
      </div>
      <div class="today-summary-side">
        <span class="badge badge-neutral">Read-only</span>
        <span class="badge badge-neutral">Deterministic engine</span>
      </div>
    `;
  }

  function renderQueue() {
    const data = state.data;
    if (!data) return;
    els.queueCount.textContent = `${data.decisions.length} items · sorted by impact`;
    els.queueList.innerHTML = data.decisions
      .map((decision) => {
        const selected = decision.id === state.selectedId;
        return `
          <button type="button" class="today-queue-item${selected ? ' is-selected' : ''}" data-decision-id="${escapeHtml(decision.id)}" aria-pressed="${selected}">
            <span class="today-queue-marker today-queue-marker-${escapeHtml(decision.priority)}" aria-hidden="true"></span>
            <span class="today-queue-copy">
              <span class="today-queue-top">${priorityBadge(decision)}<span class="today-queue-object">${escapeHtml(objectLabel(decision, data))}</span></span>
              <span class="today-queue-title">${escapeHtml(decision.title)}</span>
              <span class="today-queue-sub">${escapeHtml(decision.subtitle || '')}</span>
              <span class="today-queue-value">${escapeHtml(queueValue(decision))}</span>
            </span>
            <span class="today-queue-arrow" aria-hidden="true">›</span>
          </button>`;
      })
      .join('');
    els.signals.innerHTML = `
      <div class="today-signals-head">Signals</div>
      ${(data.watch || [])
        .map((item) => `
          <div class="today-signal" title="${escapeHtml(item.detail || '')}">
            <span class="today-signal-dot${item.status === 'high' ? ' is-high' : ''}" aria-hidden="true"></span>
            <span><b>${escapeHtml(item.title)}</b>${escapeHtml(item.summary || item.statusLabel || '')}</span>
          </div>`)
        .join('')}
    `;
  }

  function renderWorkspace() {
    const decision = selectedDecision();
    if (!decision) {
      els.workspace.innerHTML = `<div class="today-empty">Select an item from the priority queue.</div>`;
      return;
    }
    const tabs = workspaceTabs(decision);
    if (!tabs.some(([key]) => key === state.workspaceTab)) state.workspaceTab = 'decision';
    const data = state.data;
    const line = selectedLine(decision);
    const impact = impactCells(decision, data, line);
    els.workspace.innerHTML = `
      <div class="today-ws-head">
        <div class="today-ws-copy">
          <div class="today-ws-top">${priorityBadge(decision)}<span class="today-ws-object">${escapeHtml(objectLabel(decision, data))}</span></div>
          <h2>${escapeHtml(decision.title)}</h2>
          <p>${escapeHtml(decision.subtitle || '')}</p>
        </div>
        <div class="today-ws-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-action="ask">Ask about this</button>
          <button type="button" class="btn btn-primary" data-action="primary">${escapeHtml(primaryLabel(decision))}</button>
        </div>
      </div>
      ${renderRecommendation(decision, data, line)}
      <div class="today-impact" role="list">
        ${impact
          .map((item) => `
            <div class="today-impact-cell" role="listitem">
              <span>${escapeHtml(item.label)}</span>
              <strong>${escapeHtml(item.value)}</strong>
              <small>${escapeHtml(item.detail || '')}</small>
            </div>`)
          .join('')}
      </div>
      <div class="today-ws-tabs" role="tablist" aria-label="Decision workspace">
        ${tabs
          .map(([key, label]) => `
            <button type="button" role="tab" class="today-ws-tab${state.workspaceTab === key ? ' is-active' : ''}" data-ws-tab="${key}" aria-selected="${state.workspaceTab === key}">${escapeHtml(label)}</button>`)
          .join('')}
      </div>
      <div class="today-ws-body">
        ${renderWorkspaceBody(decision, line)}
      </div>
    `;
  }

  function impactCells(decision, data, line) {
    if (decision.id === 'candy-canes') {
      const receipt = decision.receipt || {};
      const rate = (decision.options || []).find((item) => item.shipmentLineId === decision.line?.shipmentLineId)?.otdRate
        ?? line?.otdRate;
      return [
        { label: 'Ready', value: `${formatInt(data.situation.ready)} → ${formatInt(receipt.fullReady ?? data.situation.ready)}`, detail: 'if the full line lands' },
        { label: 'Blocked', value: `${formatInt(data.situation.blocked)} → 0`, detail: 'orders' },
        { label: 'Minimum ask', value: `${formatInt(receipt.minimumToClearAll ?? 0)} units`, detail: 'clears all blocked orders' },
        { label: 'Supplier OTD', value: `${formatRate(rate)}%`, detail: 'recommended line · committed' },
      ];
    }
    if (decision.id === 'gingerbread-hold') {
      const values = decision.impact || [];
      return [
        { label: 'Ready', value: `${formatInt(values[0]?.value ?? 0)} → ${formatInt(values[1]?.value ?? 0)}`, detail: 'if held' },
        { label: 'Reassigned', value: formatInt(values[2]?.value ?? 0), detail: 'orders move lots' },
        { label: 'Blocked', value: formatInt(values[3]?.value ?? 0), detail: 'order loses coverage' },
        { label: 'Native stock', value: 'Unchanged', detail: 'read-only simulation' },
      ];
    }
    const values = decision.impact || [];
    return [
      { label: 'Promise-date', value: formatInt(values[0]?.value ?? 0), detail: 'ready' },
      { label: 'Protected', value: formatInt(values[1]?.value ?? 0), detail: 'count-first fallback' },
      { label: 'Maximum', value: formatInt(values[2]?.value ?? 0), detail: 'unprotected' },
      { label: 'Overdue displaced', value: formatInt(values[3]?.value ?? 0), detail: 'promise-date' },
    ];
  }

  function renderRecommendation(decision, data, line) {
    if (decision.id === 'candy-canes') {
      const recommended = decision.line;
      const rate = (decision.options || []).find((item) => item.shipmentLineId === recommended?.shipmentLineId)?.otdRate;
      const usingOther = line && recommended && line.shipmentLineId !== recommended.shipmentLineId;
      return `
        <div class="today-recommendation">
          <div class="today-rec-copy">
            <span class="today-rec-label">Recommended line</span>
            <strong>${escapeHtml(recommended?.supplierName || '—')} · ${formatInt(recommended?.quantity ?? 0)} units</strong>
            <span>ETA ${escapeHtml((recommended?.eta || '').slice(0, 10) || '—')} · ${formatRate(rate)}% OTD · unlocks all ${formatInt(data.situation.blocked)} blocked orders</span>
            <span class="today-rec-basis">All ${formatInt((decision.options || []).length)} lines unlock the same ${formatInt(data.situation.blocked)} orders; ETA and supplier OTD break the tie.</span>
            ${usingOther ? `<span class="today-rec-selected">Draft and simulation currently use ${escapeHtml(line.supplierName)} ${formatInt(line.quantity)} units. <button type="button" class="today-link" data-action="reset-line">Use recommended</button></span>` : ''}
          </div>
          <button type="button" class="today-link" data-action="compare-lines">Compare lines →</button>
        </div>
      `;
    }
    return `
      <div class="today-recommendation">
        <div class="today-rec-copy">
          <span class="today-rec-label">Recommendation</span>
          <strong>${escapeHtml(decision.recommendation || '')}</strong>
          <span>${escapeHtml(decision.recommendationDetail || '')}</span>
        </div>
      </div>
    `;
  }

  function renderWorkspaceBody(decision, line) {
    if (state.workspaceTab === 'draft') return renderDraftTab(decision);
    if (state.workspaceTab === 'simulate') return renderSimulateTab(decision, line);
    if (state.workspaceTab === 'evidence') return renderEvidenceTab(decision, line);
    return renderDecisionTab(decision, line);
  }

  function renderDecisionTab(decision, line) {
    if (decision.id === 'candy-canes') {
      const receipt = decision.receipt || {};
      return `
        <div class="today-block">
          <h3>Why this recommendation</h3>
          <ul class="today-why">${(decision.why || []).slice(0, 4).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
        </div>
        <div class="today-block">
          <div class="today-block-head">
            <h3>Candidate lines</h3>
            <span>${formatInt((decision.options || []).length)} lines · select a line to draft or simulate</span>
          </div>
          <div class="today-table-wrap">
            <table class="today-table">
              <thead><tr><th>Supplier</th><th class="num">Qty</th><th>ETA</th><th class="num">OTD</th><th class="num">Unlocks</th><th></th></tr></thead>
              <tbody>
                ${(decision.options || [])
                  .map((row) => {
                    const selected = row.shipmentLineId === line?.shipmentLineId;
                    return `
                      <tr class="${row.recommended ? 'is-recommended' : ''}${selected ? ' is-selected' : ''}" data-line-id="${escapeHtml(row.shipmentLineId)}">
                        <td>
                          <div class="today-line-name">${escapeHtml(row.supplierName)}${row.recommended ? ' <span class="today-rec-text">Recommended</span>' : ''}</div>
                          <div class="cell-secondary mono">${escapeHtml((row.shipmentLineId || '').slice(0, 8))} · ${escapeHtml(row.carrierName || 'carrier n/a')}</div>
                        </td>
                        <td class="num mono">${formatInt(row.quantity)}</td>
                        <td class="mono">${escapeHtml(row.eta || '—')}</td>
                        <td class="num mono">${formatRate(row.otdRate)}%</td>
                        <td class="num mono">${formatInt(row.unlockableOrders)}</td>
                        <td class="num">${selected ? '<span class="today-used">Selected</span>' : '<button type="button" class="btn btn-ghost btn-xs" data-line-id="' + escapeHtml(row.shipmentLineId) + '">Use</button>'}</td>
                      </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
          <p class="today-note">The recommendation is a default, not a lock. Selecting another line updates the draft and simulation below; the recommendation stays visible for comparison.</p>
        </div>
        <div class="today-block">
          <div class="today-block-head">
            <h3>Partial receipt impact</h3>
            <span>Recommended line · minimum ${formatInt(receipt.minimumToClearAll ?? 0)} units clears all ${formatInt(receipt.blocked ?? 0)} blocked orders</span>
          </div>
          <div class="today-table-wrap">
            <table class="today-table today-table-scenarios">
              <thead><tr><th>Scenario</th><th class="num">Ready</th><th>Entered</th><th>Displaced</th><th>What changes</th></tr></thead>
              <tbody>
                ${(receipt.scenarios || [])
                  .map((scenario, index) => `
                    <tr class="${index === 1 ? 'is-swap' : ''}">
                      <td class="cell-primary">${escapeHtml(scenario.label)}</td>
                      <td class="num mono">${formatInt(scenario.ready)}</td>
                      <td class="mono">${scenario.entered.map((row) => `rank ${row.rank}`).join(', ') || '—'}</td>
                      <td class="mono">${scenario.displaced.map((row) => `rank ${row.rank}`).join(', ') || '—'}</td>
                      <td class="cell-secondary">${escapeHtml(scenario.note || '')}</td>
                    </tr>`)
                  .join('')}
              </tbody>
            </table>
          </div>
          <p class="today-note">These scenarios use the recommended line. The Simulate tab recalculates for the line selected above.</p>
        </div>
      `;
    }
    if (decision.id === 'gingerbread-hold') {
      const lot = decision.lot || {};
      const blocked = (decision.evidence || []).find((item) => item.type === 'order');
      return `
        <div class="today-block">
          <h3>Why this recommendation</h3>
          <ul class="today-why">${(decision.why || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
        </div>
        <div class="today-block">
          <h3>Lot and impact</h3>
          <table class="today-table today-table-scenarios">
            <tbody>
              <tr><th>Lot</th><td class="mono">${escapeHtml(lot.lotId || '—')}</td></tr>
              <tr><th>Item</th><td>${escapeHtml(lot.itemName || '—')}</td></tr>
              <tr><th>Quantity</th><td class="mono">${formatInt(lot.quantity ?? 0)} units</td></tr>
              <tr><th>Expires</th><td class="mono">${escapeHtml(lot.expirationDate || '—')}</td></tr>
              <tr><th>Allocation impact</th><td>Ready ${formatInt(decision.impact?.[0]?.value ?? 0)} → ${formatInt(decision.impact?.[1]?.value ?? 0)}; ${formatInt(decision.impact?.[2]?.value ?? 0)} reassigned; ${formatInt(decision.impact?.[3]?.value ?? 0)} blocked</td></tr>
              <tr><th>Order losing coverage</th><td>${blocked ? evidenceChip(blocked) : '—'}</td></tr>
            </tbody>
          </table>
          <p class="today-note">The hold is a quality decision, not an engine mandate. If released, the baseline is ${formatInt(dataSafe().situation?.ready ?? 0)} ready orders; the simulation only shows the allocation effect.</p>
        </div>
      `;
    }
    const plans = decision.options || [];
    return `
      <div class="today-block">
        <h3>Why this recommendation</h3>
        <ul class="today-why">${(decision.why || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
      </div>
      <div class="today-block">
        <div class="today-block-head">
          <h3>Plan comparison</h3>
          <span>Same pinned snapshot · no automatic switch</span>
        </div>
        <div class="today-table-wrap">
          <table class="today-table">
            <thead><tr><th>Plan</th><th class="num">Ready</th><th class="num">Net ready</th><th class="num">Entered</th><th class="num">Displaced</th><th class="num">Overdue displaced</th></tr></thead>
            <tbody>
              ${plans
                .map((row) => `
                  <tr class="${row.recommended ? 'is-recommended' : ''}">
                    <td><div class="today-line-name">${escapeHtml(row.name)}${row.recommended ? ' <span class="today-rec-text">Default</span>' : ''}</div><div class="cell-secondary mono">${escapeHtml(row.id)}</div></td>
                    <td class="num mono">${formatInt(row.ready)}</td>
                    <td class="num mono">${row.deltaReady > 0 ? '+' : ''}${formatInt(row.deltaReady)}</td>
                    <td class="num mono">${formatInt(row.entered)}</td>
                    <td class="num mono">${formatInt(row.displaced)}</td>
                    <td class="num mono">${formatInt(row.overdueDisplaced)}</td>
                  </tr>`)
                .join('')}
            </tbody>
          </table>
        </div>
        <p class="today-note">${escapeHtml(decision.recommendationDetail || '')}</p>
      </div>
    `;
  }

  function dataSafe() {
    return state.data || {};
  }

  function ensureDraft(force = false) {
    const decision = selectedDecision();
    if (!decision) return;
    const kind = artifactKind(decision);
    if (!kind) return;
    const line = selectedLine(decision);
    const lineId = line?.shipmentLineId || '';
    if (!force && state.draft && state.draft.kind === kind && state.draft.lineId === lineId) return;
    if (state.draftLoading) return;
    loadDraft(kind, line, force);
  }

  async function loadDraft(kind, line, force = false) {
    const decision = selectedDecision();
    if (!decision) return;
    state.draftLoading = true;
    state.draftError = null;
    renderWorkspace();
    try {
      const params = {};
      if (decision.id === 'candy-canes' && line) {
        params.lineId = line.shipmentLineId;
        const requested = Number(state.draftParams.askQty || decision.receipt?.minimumToClearAll || 1);
        params.askQty = Math.max(1, Math.min(Math.trunc(requested), Number(line.quantity) || 1));
        params.availableDate = state.draftParams.availableDate || state.data.context.pickDay;
      }
      const artifact = await fetchPartnerArtifact({
        kind,
        params,
        pickDay: state.pickDay,
        weatherMode: state.weatherMode,
      }, 'today-artifact');
      const parsed = parseChaseArtifact(artifact);
      state.draft = {
        kind,
        artifact,
        lineId: line?.shipmentLineId || '',
        params,
        to: parsed.to,
        subject: parsed.subject,
        body: parsed.body,
      };
      state.draftLoading = false;
    } catch (error) {
      state.draftLoading = false;
      state.draftError = error;
    }
    renderWorkspace();
  }

  function renderDraftTab(decision) {
    if (state.draftLoading) {
      return `<div class="today-loading-panel"><span class="today-loading-dot" aria-hidden="true"></span><span>Preparing the draft from the pinned snapshot…</span></div>`;
    }
    if (state.draftError) {
      return renderErrorBanner({
        title: 'The draft could not be prepared',
        error: state.draftError,
        retryAction: 'today-draft-retry',
      });
    }
    if (!state.draft) {
      return `<div class="today-empty">The draft has not been prepared yet. <button type="button" class="today-link" data-action="draft-generate">Generate draft</button></div>`;
    }
    const draft = state.draft;
    const isChase = draft.kind === 'chase-message';
    const line = selectedLine(decision);
    return `
      <div class="today-draft-layout">
        <div class="today-draft-main">
          <div class="today-draft-toolbar">
            <span class="today-draft-status">Draft · not sent</span>
            <div class="today-draft-actions">
              <button type="button" class="btn btn-ghost btn-xs" data-action="draft-reset">Regenerate</button>
              <button type="button" class="btn btn-ghost btn-xs" data-action="draft-download">Download .md</button>
              <button type="button" class="btn btn-primary btn-xs" data-action="draft-copy">Copy</button>
            </div>
          </div>
          ${
            isChase
              ? `<div class="today-draft-fields">
                  <label>To <input class="text-input" id="today-draft-to" value="${escapeHtml(draft.to)}"></label>
                  <label>Subject <input class="text-input" id="today-draft-subject" value="${escapeHtml(draft.subject)}"></label>
                </div>`
              : ''
          }
          <textarea class="today-draft-body" id="today-draft-body" spellcheck="true">${escapeHtml(draft.body)}</textarea>
          <p class="today-draft-boundary">Generated from the pinned snapshot. Edits stay in this browser; nothing is sent.</p>
        </div>
        <aside class="today-draft-side">
          ${
            isChase
              ? `<h3>Draft assumptions</h3>
                <label class="today-field">Ask quantity
                  <input class="text-input" type="number" id="today-draft-qty" min="1" max="${formatInt(line?.quantity ?? 1)}" value="${formatInt(state.draftParams.askQty ?? decision.receipt?.minimumToClearAll ?? 1)}">
                </label>
                <div class="today-quick-row">
                  ${[2, 25, 50].map((qty) => `<button type="button" class="btn btn-ghost btn-xs" data-draft-qty="${qty}">${qty}</button>`).join('')}
                  <button type="button" class="btn btn-ghost btn-xs" data-draft-qty="full">Full line</button>
                </div>
                <label class="today-field">Requested arrival
                  <input class="text-input" type="date" id="today-draft-date" value="${escapeHtml(state.draftParams.availableDate || state.data.context.pickDay)}" min="${escapeHtml(state.data.context.pickDay)}">
                </label>
                <button type="button" class="btn btn-secondary btn-sm" data-action="draft-generate">Regenerate with these assumptions</button>
                <p class="today-note">Regenerating replaces the current draft text.</p>`
              : `<h3>${decision.id === 'gingerbread-hold' ? 'Hold notice facts' : 'Policy memo facts'}</h3>
                <p class="today-note">${escapeHtml(decision.recommendation || '')}</p>`
          }
          <div class="today-side-facts">
            ${isChase && line ? `
              <div><span>Supplier</span><b>${escapeHtml(line.supplierName)}</b></div>
              <div><span>PO</span><b class="mono">${escapeHtml(line.purchaseOrderId || line.shipmentId || '—')}</b></div>
              <div><span>Shipment</span><b class="mono">${escapeHtml(line.shipmentId || '—')}</b></div>
              <div><span>ETA</span><b class="mono">${escapeHtml((line.eta || '—').slice(0, 10))}</b></div>
              <div><span>Line quantity</span><b class="mono">${formatInt(line.quantity)} units</b></div>
            ` : ''}
            ${decision.id === 'gingerbread-hold' ? `
              <div><span>Lot</span><b class="mono">${escapeHtml(decision.lot?.lotId || '—')}</b></div>
              <div><span>Expires</span><b class="mono">${escapeHtml(decision.lot?.expirationDate || '—')}</b></div>
            ` : ''}
            ${decision.id === 'policy' ? `
              <div><span>Default</span><b>Promise-date</b></div>
              <div><span>Fallback</span><b>Protected promise</b></div>
            ` : ''}
          </div>
          <p class="today-draft-boundary">Read-only simulation. No business data is changed.</p>
        </aside>
      </div>
    `;
  }

  function ensureSimulation(force = false) {
    const decision = selectedDecision();
    const line = selectedLine(decision);
    if (!line || decision.id !== 'candy-canes') return;
    if (!force && state.sim && state.sim.lineId === line.shipmentLineId) return;
    if (state.simLoading) return;
    runSimulation();
  }

  async function runSimulation() {
    const decision = selectedDecision();
    const line = selectedLine(decision);
    if (!line) return;
    const qtyInput = panel.querySelector('#today-sim-qty');
    const compareInput = panel.querySelector('#today-sim-compare');
    const dateInput = panel.querySelector('#today-sim-date');
    const quantity = qtyInput ? Number(qtyInput.value) : Number(state.simParams.qty);
    const compare = compareInput ? Number(compareInput.value) : Number(state.simParams.compare);
    const availableDate = dateInput ? dateInput.value : state.simParams.availableDate;
    const maxQty = Number(line.quantity) || 1;
    const qty = Math.max(1, Math.min(Math.trunc(Number.isFinite(quantity) ? quantity : 1), maxQty));
    const compareQty = compare === 1 ? 1 : 0;
    state.simParams = { qty, compare: compareQty, availableDate };
    state.simLoading = true;
    state.simError = null;
    renderWorkspace();
    try {
      const result = await fetchDispatchSimulate({
        pickDay: state.pickDay,
        orderId: line.targetOrderId,
        shipmentLineId: line.shipmentLineId,
        sku: line.itemId,
        extraQty: qty,
        availableDate,
        expirationDate: addCalendarDays(state.pickDay, 31),
        compareToExtra: compareQty,
        context: state.data.context,
      }, 'today-simulate');
      state.sim = { result, lineId: line.shipmentLineId, qty, compare: compareQty, availableDate };
      state.simLoading = false;
    } catch (error) {
      state.simLoading = false;
      state.simError = error;
    }
    renderWorkspace();
  }

  function renderSimulateTab(decision, line) {
    if (!line) return `<div class="today-empty">Select a candidate line first.</div>`;
    const sim = state.sim;
    const result = sim?.result;
    const summary = result?.summary;
    const maxQty = Number(line.quantity) || 1;
    const rows = result
      ? [
          ...(result.enteredOrders || []).map((row) => ({ ...row, effect: 'entered' })),
          ...(result.displacedOrders || []).map((row) => ({ ...row, effect: 'displaced' })),
        ].sort((left, right) => (left.rank ?? 9999) - (right.rank ?? 9999))
      : [];
    return `
      <div class="today-sim-layout">
        <div class="today-sim-controls">
          <div class="today-sim-controls-head">
            <h3>Receipt assumptions</h3>
            <button type="button" class="btn btn-primary btn-sm" data-action="simulate">Recalculate</button>
          </div>
          <label class="today-field">Units received
            <input class="text-input" type="number" id="today-sim-qty" min="1" max="${formatInt(maxQty)}" value="${formatInt(state.simParams.qty)}">
          </label>
          <div class="today-quick-row">
            ${[1, 2, 25, 50].map((qty) => `<button type="button" class="btn btn-ghost btn-xs" data-sim-qty="${qty}">${qty}</button>`).join('')}
            <button type="button" class="btn btn-ghost btn-xs" data-sim-qty="full">Full line</button>
          </div>
          <label class="today-field">Compare with
            <select class="select-input" id="today-sim-compare">
              <option value="0"${state.simParams.compare === 0 ? ' selected' : ''}>No receipt</option>
              <option value="1"${state.simParams.compare === 1 ? ' selected' : ''}>1 unit</option>
            </select>
          </label>
          <label class="today-field">Available date
            <input class="text-input" type="date" id="today-sim-date" min="${escapeHtml(state.data.context.pickDay)}" value="${escapeHtml(state.simParams.availableDate || state.data.context.pickDay)}">
          </label>
        </div>
        <div class="today-sim-results">
          ${state.simLoading ? `<div class="today-loading-panel"><span class="today-loading-dot"></span><span>Recalculating the queue…</span></div>` : ''}
          ${state.simError ? renderErrorBanner({ title: 'The simulation could not be calculated', error: state.simError }) : ''}
          ${result && !state.simLoading ? `
            <div class="today-sim-metrics">
              <div><span>Ready</span><strong>${formatInt(summary.comparisonReady)} → ${formatInt(summary.simulatedReady)}</strong></div>
              <div><span>Entered</span><strong>${formatInt(summary.enteredCount)}</strong></div>
              <div><span>Displaced</span><strong>${formatInt(summary.displacedCount)}</strong></div>
              <div><span>Target</span><strong>${result.target?.ready ? 'Ready' : 'Blocked'}</strong><small>${result.target?.minimumQualifiedQty != null ? `minimum ${formatInt(result.target.minimumQualifiedQty)} units` : ''}</small></div>
            </div>
            <p class="today-note">Read-only simulation. The receipt is not recorded; SCO stock is unchanged.</p>
            ${sim.availableDate > state.data.context.pickDay ? `<p class="today-note is-warning">This receipt becomes available after the pick day; the pick-day queue is unchanged. Use it to test delayed arrival.</p>` : ''}
            ${rows.length ? `
              <div class="today-table-wrap">
                <table class="today-table">
                  <thead><tr><th class="num">Rank</th><th>Order</th><th>Customer</th><th>Commit</th><th>Effect</th></tr></thead>
                  <tbody>${rows.slice(0, 12).map((row) => `
                    <tr>
                      <td class="num mono">${formatInt(row.rank ?? 0)}</td>
                      <td class="mono">${escapeHtml(String(row.orderId || '').slice(0, 8))}</td>
                      <td>${escapeHtml(row.customerName || '—')}</td>
                      <td class="mono">${escapeHtml(row.committedShipDate || '—')}</td>
                      <td><span class="today-effect today-effect-${row.effect}">${row.effect}</span></td>
                    </tr>`).join('')}</tbody>
                </table>
              </div>
              ${rows.length > 12 ? `<p class="today-note">${formatInt(rows.length - 12)} more ${rows.length - 12 === 1 ? 'order is' : 'orders are'} in the workbench result.</p>` : ''}
            ` : '<p class="today-note">No orders enter or leave the ready queue under these assumptions.</p>'}
            <div class="today-sim-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-action="sim-use-draft">Use these assumptions in the draft</button>
              ${evidenceChip({ type: 'shipment', id: line.shipmentLineId, label: `${line.supplierName} line` })}
              ${result.target?.orderId ? evidenceChip({ type: 'order', id: result.target.orderId, label: 'Target order' }) : ''}
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  function renderEvidenceTab(decision, line) {
    const data = state.data;
    const context = data.context || {};
    const assumptions = decision.assumptions || [];
    const boundary = decision.id === 'candy-canes'
      ? 'Inbound lines are assumed receivable on the pick day and their shelf life must clear the 21-day cutoff. The receipt is simulated in memory; SCO stock is unchanged.'
      : decision.id === 'gingerbread-hold'
        ? 'The hold is simulated in memory. Native stock is unchanged; the quality disposition remains a business decision.'
        : 'Policy plans are precomputed over the same snapshot. The application does not switch the plan automatically.';
    const selectedRecords = line ? [
      { type: 'shipment', id: line.shipmentLineId, label: `${line.supplierName} line · ${formatInt(line.quantity)} units` },
      { type: 'supplier', id: line.supplierId, label: line.supplierName },
      { type: 'item', id: line.itemId, label: line.itemName },
      ...(line.targetOrderId ? [{ type: 'order', id: line.targetOrderId, label: 'Target order' }] : []),
    ] : [];
    const decisionRecords = (decision.evidence || []).filter(
      (item) => !selectedRecords.some((selected) => selected.type === item.type && selected.id === item.id),
    );
    return `
      <div class="today-evidence-grid">
        <div class="today-block">
          <h3>Context</h3>
          <table class="today-table today-table-facts">
            <tbody>
              <tr><th>Warehouse</th><td class="mono">${escapeHtml(context.warehouseId || '—')}</td></tr>
              <tr><th>Snapshot</th><td class="mono">${escapeHtml(context.snapshotDate || '—')}</td></tr>
              <tr><th>Pick day</th><td class="mono">${escapeHtml(context.pickDay || '—')}</td></tr>
              <tr><th>Dataset</th><td class="mono">${escapeHtml(String(context.datasetVersion || '').slice(0, 12) || '—')}</td></tr>
              <tr><th>Rule</th><td class="mono">${escapeHtml(context.ruleVersion || '—')}</td></tr>
              <tr><th>Humidity basis</th><td>${escapeHtml(data.scenario?.humidityLabel || '—')}</td></tr>
            </tbody>
          </table>
        </div>
        <div class="today-block">
          <h3>${selectedRecords.length ? 'Selected line records' : 'Records'}</h3>
          ${selectedRecords.length ? `<div class="today-evidence-list">${selectedRecords.map((item) => evidenceChip(item)).join('')}</div>` : ''}
          ${decisionRecords.length ? `
            <h3 style="margin-top: 14px;">Decision records</h3>
            <div class="today-evidence-list">${decisionRecords.map((item) => evidenceChip(item)).join('')}</div>` : ''}
          ${line ? `
            <table class="today-table today-table-facts" style="margin-top: 10px;">
              <tbody>
                <tr><th>Selected line</th><td class="mono">${escapeHtml(line.shipmentLineId)}</td></tr>
                <tr><th>Supplier</th><td>${escapeHtml(line.supplierName)} · ${formatRate(line.otdRate)}% OTD</td></tr>
                <tr><th>ETA / committed</th><td class="mono">${escapeHtml((line.eta || '—').slice(0, 10))} / ${escapeHtml(line.committedDate || '—')}</td></tr>
              </tbody>
            </table>` : ''}
        </div>
      </div>
      <div class="today-block">
        <h3>Assumptions and boundary</h3>
        <ul class="today-why">
          ${assumptions.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          <li>${escapeHtml(boundary)}</li>
        </ul>
      </div>
    `;
  }

  function onClick(event) {
    const evidence = event.target.closest('[data-evidence-type]');
    if (evidence) {
      const type = evidence.getAttribute('data-evidence-type');
      const id = evidence.getAttribute('data-evidence-id');
      const label = evidence.getAttribute('data-evidence-label') || '';
      if (type && id && typeof onNavigate === 'function') {
        if (state.askOpen) closeAsk();
        onNavigate({ type, id, label });
      }
      return;
    }
    const retry = event.target.closest('[data-retry-action]');
    if (retry) {
      if (retry.getAttribute('data-retry-action') === 'today') load(state.pickDay, state.weatherMode);
      if (retry.getAttribute('data-retry-action') === 'today-draft-retry') ensureDraft(true);
      return;
    }
    const queue = event.target.closest('[data-decision-id]');
    if (queue) {
      const id = queue.getAttribute('data-decision-id');
      if (id && id !== state.selectedId) {
        state.selectedId = id;
        state.selectedLineId = selectedDecision()?.line?.shipmentLineId || '';
        state.workspaceTab = 'decision';
        state.draft = null;
        state.sim = null;
        renderQueue();
        renderWorkspace();
      }
      return;
    }
    const tab = event.target.closest('[data-ws-tab]');
    if (tab) {
      state.workspaceTab = tab.getAttribute('data-ws-tab') || 'decision';
      renderWorkspace();
      if (state.workspaceTab === 'draft') ensureDraft();
      if (state.workspaceTab === 'simulate') ensureSimulation();
      return;
    }
    const lineNode = event.target.closest('[data-line-id]');
    if (lineNode) {
      const lineId = lineNode.getAttribute('data-line-id');
      if (lineId) {
        const changed = state.selectedLineId !== lineId;
        state.selectedLineId = lineId;
        if (changed) {
          state.draft = null;
          state.sim = null;
        }
        renderWorkspace();
        if (state.workspaceTab === 'draft') ensureDraft(changed);
        if (state.workspaceTab === 'simulate') ensureSimulation(changed);
      }
      return;
    }
    const action = event.target.closest('[data-action]')?.getAttribute('data-action');
    if (action) {
      onAction(action);
      return;
    }
    const draftQty = event.target.closest('[data-draft-qty]')?.getAttribute('data-draft-qty');
    if (draftQty) {
      const line = selectedLine();
      const input = panel.querySelector('#today-draft-qty');
      const value = draftQty === 'full' ? Number(line?.quantity || 1) : Number(draftQty);
      if (input) input.value = String(value);
      state.draftParams.askQty = value;
      return;
    }
    const simQty = event.target.closest('[data-sim-qty]')?.getAttribute('data-sim-qty');
    if (simQty) {
      const line = selectedLine();
      const input = panel.querySelector('#today-sim-qty');
      const value = simQty === 'full' ? Number(line?.quantity || 1) : Number(simQty);
      if (input) input.value = String(value);
      state.simParams.qty = value;
    }
  }

  function onAction(action) {
    const decision = selectedDecision();
    if (action === 'ask') {
      openAsk();
      return;
    }
    if (action === 'primary') {
      state.workspaceTab = 'draft';
      renderWorkspace();
      ensureDraft();
      return;
    }
    if (action === 'compare-lines') {
      state.workspaceTab = 'decision';
      renderWorkspace();
      requestAnimationFrame(() => panel.querySelector('.today-table-wrap')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      return;
    }
    if (action === 'reset-line') {
      state.selectedLineId = decision?.line?.shipmentLineId || '';
      state.draft = null;
      state.sim = null;
      renderWorkspace();
      if (state.workspaceTab === 'draft') ensureDraft();
      if (state.workspaceTab === 'simulate') ensureSimulation();
      return;
    }
    if (action === 'draft-generate' || action === 'draft-reset') {
      const qtyInput = panel.querySelector('#today-draft-qty');
      const dateInput = panel.querySelector('#today-draft-date');
      state.draftParams = {
        askQty: qtyInput ? Number(qtyInput.value) : state.draftParams.askQty,
        availableDate: dateInput ? dateInput.value : state.draftParams.availableDate,
      };
      ensureDraft(true);
      return;
    }
    if (action === 'draft-copy') {
      if (state.draft) {
        copyText(draftText(state.draft)).then((ok) => {
          const button = panel.querySelector('[data-action="draft-copy"]');
          if (button && ok) {
            const previous = button.textContent;
            button.textContent = 'Copied';
            setTimeout(() => { button.textContent = previous; }, 1400);
          }
        });
      }
      return;
    }
    if (action === 'draft-download') {
      if (!state.draft) return;
      const blob = new Blob([draftText(state.draft)], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = state.draft.artifact?.filename || 'holiday-rush-draft.md';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      return;
    }
    if (action === 'simulate') {
      runSimulation();
      return;
    }
    if (action === 'sim-use-draft') {
      state.draftParams = {
        askQty: state.simParams.qty,
        availableDate: state.simParams.availableDate,
      };
      state.workspaceTab = 'draft';
      state.draft = null;
      renderWorkspace();
      ensureDraft(true);
      return;
    }
    if (action === 'draft-retry') {
      ensureDraft(true);
    }
  }

  function onInput(event) {
    if (!state.draft) return;
    if (event.target.id === 'today-draft-to') state.draft.to = event.target.value;
    if (event.target.id === 'today-draft-subject') state.draft.subject = event.target.value;
    if (event.target.id === 'today-draft-body') state.draft.body = event.target.value;
  }

  function renderAskMode() {
    if (!els.askMode) return;
    const live = state.status?.mode === 'live';
    els.askMode.innerHTML = modeBadge(null, live ? state.status : { mode: 'disabled' });
    els.note.textContent = live
      ? 'Live model. The deterministic engine computes the numbers; the desk only plans, calls read-only tools and explains.'
      : 'Live AI is not configured in this preview. Decisions, drafts and simulations are computed by the deterministic engine.';
    els.note.classList.toggle('is-live', live);
    els.note.hidden = !live;
    if (els.input) {
      els.input.disabled = !live;
      els.input.placeholder = live
        ? 'Ask about this order, shipment, lot or policy…'
        : 'Connect a server-side model key to ask free-form questions';
    }
    if (els.send) els.send.disabled = !live || state.asking;
    if (!state.thread.length) renderThread();
  }

  function askSuggestions() {
    const decision = selectedDecision();
    const own = decision?.ask || [];
    const fallback = state.data?.partner?.suggestions || [];
    return [...new Set([...own, ...fallback])].slice(0, 4);
  }

  function renderThread({ focusLast = false } = {}) {
    if (!els.thread) return;
    const live = state.status?.mode === 'live';
    if (!state.thread.length) {
      const objectName = selectedDecision()?.id === 'candy-canes' ? 'shipment line' : selectedDecision()?.id === 'gingerbread-hold' ? 'lot' : 'policy';
      els.thread.innerHTML = `
        <div class="today-ask-empty">
          <h3>${live ? 'Ask about the selected decision' : 'Live AI is not configured'}</h3>
          <p>${live
            ? `The desk plans with read-only tools and shows the records behind the answer. The current ${escapeHtml(objectName)} is attached.`
            : 'This preview runs without a model key, so free-form answers are unavailable. The decision, chase draft, simulation and evidence on this page are still computed by the deterministic engine.'}</p>
          ${live ? `<div class="ask-suggestions" role="group" aria-label="Suggested questions">
            ${askSuggestions().map((question) => `<button type="button" class="ask-suggestion" data-suggestion="${escapeHtml(question)}">${escapeHtml(question)}</button>`).join('')}
          </div>` : ''}
        </div>`;
      return;
    }
    els.thread.innerHTML = state.thread
      .map((turn) => {
        if (turn.role === 'user') return `<div class="ask-turn is-user"><div class="ask-bubble">${escapeHtml(turn.text)}</div></div>`;
        if (turn.pending) return `<div class="ask-turn is-assistant"><div class="ask-thinking"><span class="brief-loading-dot"></span><span>Reading orders, lots, suppliers and plans…</span></div></div>`;
        if (turn.error) return `<div class="ask-turn is-assistant"><div class="alert-box alert-error" role="alert"><div class="stack-sm"><div class="cell-primary">The desk could not answer <span class="badge badge-blocked mono">${escapeHtml(turn.error.code || 'ERROR')}</span></div><div>${escapeHtml(turn.error.message || 'Unexpected error.')}</div></div></div></div>`;
        return `<div class="ask-turn is-assistant">${renderAnswerCard(turn.answer)}</div>`;
      })
      .join('');
    if (focusLast) {
      const last = els.thread.lastElementChild;
      if (last) els.thread.scrollTop = Math.max(0, last.offsetTop - els.thread.offsetTop - 6);
    } else {
      els.thread.scrollTop = els.thread.scrollHeight;
    }
  }

  function renderAskContext() {
    const focus = selectedFocus();
    if (!focus) {
      els.askContext.hidden = true;
      return;
    }
    els.askContext.hidden = false;
    els.askContext.innerHTML = `<span class="today-ask-context-label">Context</span><span>${escapeHtml(focus.label)}</span>`;
  }

  function openAsk() {
    mount();
    if (!state.data) return;
    if (state.askOpen) {
      els.input?.focus();
      return;
    }
    state.askTrigger = document.activeElement;
    state.askOpen = true;
    renderAskContext();
    renderAskMode();
    els.drawer.hidden = false;
    els.backdrop.hidden = false;
    document.body.classList.add('ask-open');
    if (typeof trapFocus === 'function') state.releaseAskTrap = trapFocus(els.drawer, closeAsk);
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
    if (state.askTrigger?.focus) state.askTrigger.focus();
  }

  function updateCounter() {
    if (els.count) els.count.textContent = String(els.input?.value.length || 0);
  }

  async function submitAsk(questionText) {
    const question = String(questionText ?? els.input?.value ?? '').trim();
    if (state.status?.mode !== 'live' || !question || state.asking || question.length > 500) return;
    const focus = selectedFocus();
    state.asking = true;
    state.thread.push({ role: 'user', text: question });
    state.thread.push({ role: 'assistant', pending: true });
    if (els.input) els.input.value = '';
    updateCounter();
    renderThread({ focusLast: true });
    els.send.disabled = true;
    try {
      const answer = await askPartner({
        question,
        pickDay: state.pickDay,
        weatherMode: state.weatherMode,
        sessionId: state.sessionId,
        focus,
      });
      if (answer.sessionId) state.sessionId = answer.sessionId;
      state.thread[state.thread.length - 1] = { role: 'assistant', answer };
    } catch (error) {
      if (isAbortError(error)) state.thread.pop();
      else state.thread[state.thread.length - 1] = { role: 'assistant', error: { code: error?.code, message: error?.message } };
    }
    state.asking = false;
    els.send.disabled = false;
    renderThread({ focusLast: true });
    els.input?.focus();
  }

  function focusAsk() {
    openAsk();
  }

  function resetSession() {
    state.sessionId = '';
    state.thread = [];
    if (state.askOpen) closeAsk();
    renderThread();
  }

  panel.addEventListener('click', (event) => {
    const suggestion = event.target.closest('[data-suggestion]');
    if (suggestion) {
      submitAsk(suggestion.getAttribute('data-suggestion') || '');
    }
  });

  return {
    mount,
    load,
    openAsk,
    closeAsk,
    focusAsk,
    resetSession,
  };
}
