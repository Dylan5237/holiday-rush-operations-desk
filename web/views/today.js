import {
  fetchDispatchLotHold,
  fetchDispatchSimulate,
  fetchPartnerArtifact,
  fetchPartnerToday,
  isAbortError,
} from '../api.js';
import { evidenceChip } from '../answer.js';
import {
  addCalendarDays,
  copyText,
  escapeHtml,
  formatDateLabel,
  formatInt,
  renderErrorBanner,
} from '../format.js';

const PRIORITY_META = {
  now: { text: 'Now' },
  next: { text: 'Next' },
  watch: { text: 'Watch' },
};

const RANK_BASES = [
  ['balanced', 'Balanced'],
  ['otd', 'Best OTD'],
  ['volume', 'Largest line'],
  ['eta', 'Earliest ETA'],
];

function formatRate(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(1) : '—';
}

function priorityBadge(decision) {
  const meta = PRIORITY_META[decision.priority] || PRIORITY_META.next;
  return `<span class="today-priority today-priority-${escapeHtml(decision.priority)}"><span class="today-priority-dot" aria-hidden="true"></span>${escapeHtml(meta.text)}</span>`;
}

function objectLabel(decision, data) {
  if (decision.id === 'candy-canes') return data.situation?.bottleneck?.itemName || 'Candy Canes';
  if (decision.id === 'gingerbread-hold') return decision.lot?.itemName || 'Gingerbread lot';
  return 'Promise-date policy';
}

function queueImpactTone(decision) {
  if (decision.id === 'candy-canes') return 'positive';
  if (decision.id === 'gingerbread-hold') return 'warn';
  return 'neutral';
}

function queueImpact(decision) {
  if (decision.id === 'candy-canes') {
    const blocked = decision.impact?.find((item) => item.label === 'Full line clears')?.value;
    return blocked != null ? `+${formatInt(blocked)} ready` : '';
  }
  if (decision.id === 'gingerbread-hold') {
    const [before, after] = decision.impact || [];
    return before && after ? `${formatInt(before.value)} → ${formatInt(after.value)}` : '';
  }
  const protectedRow = (decision.impact || []).find((item) => item.label === 'Protected');
  return protectedRow ? `Protected ${formatInt(protectedRow.value)}` : '';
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

function draftTabLabel(decision) {
  if (decision.id === 'gingerbread-hold') return 'Hold notice';
  if (decision.id === 'policy') return 'Policy memo';
  return 'Chase draft';
}

function workspaceTabs(decision) {
  return [
    ['decision', 'Decision'],
    ['draft', draftTabLabel(decision)],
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

function artifactBoundary(artifact) {
  const section = (artifact?.sections || []).find((item) => item.heading === 'Boundary');
  return (section?.blocks || []).find((block) => block.type === 'note')?.text || 'Read-only. No business data was changed.';
}

export function createTodayView({
  panel,
  getPickDay,
  getWeatherMode,
  onContextUpdate,
  onNavigate,
  onOpenView,
  onOpenActions,
  onOpenLotHoldDemo,
  onAsk,
  onData,
}) {
  const state = {
    pickDay: '',
    weatherMode: 'demo',
    data: null,
    loading: false,
    error: null,
    mounted: false,
    selectedId: '',
    selectedLineId: '',
    workspaceTab: 'decision',
    rankBasis: 'balanced',
    selectedPolicy: 'promise',
    sensitivity: 0,
    draft: null,
    draftLoading: false,
    draftError: null,
    draftConfirmRegenerate: false,
    draftParams: { askQty: null, availableDate: '' },
    sim: null,
    simLoading: false,
    simError: null,
    simParams: { qty: 2, compare: 1, availableDate: '' },
    holdSim: null,
    holdLoading: false,
    holdError: null,
    standup: { loading: false, error: null, artifact: null },
  };

  let els = {};

  function mount() {
    if (state.mounted) return;
    panel.innerHTML = `
      <div class="today-view">
        <section class="today-summary" id="today-summary" aria-live="polite"></section>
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
            <div class="today-standup" id="today-standup"></div>
            <div class="today-signals" id="today-signals"></div>
          </aside>
          <section class="today-workspace" id="today-workspace" aria-live="polite"></section>
        </div>
      </div>
    `;
    els = {
      summary: panel.querySelector('#today-summary'),
      queueCount: panel.querySelector('#today-queue-count'),
      queueList: panel.querySelector('#today-queue-list'),
      standup: panel.querySelector('#today-standup'),
      signals: panel.querySelector('#today-signals'),
      workspace: panel.querySelector('#today-workspace'),
    };
    panel.addEventListener('click', onClick);
    panel.addEventListener('input', onInput);
    panel.addEventListener('change', onChange);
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

  function rankedOptions(decision) {
    const options = [...(decision.options || [])];
    const recommendedId = decision.line?.shipmentLineId;
    const key = state.rankBasis;
    options.sort((left, right) => {
      if (left.shipmentLineId === recommendedId) return -1;
      if (right.shipmentLineId === recommendedId) return 1;
      if (key === 'otd') return (right.otdRate || 0) - (left.otdRate || 0) || String(left.eta || '9999').localeCompare(String(right.eta || '9999'));
      if (key === 'volume') return (right.quantity || 0) - (left.quantity || 0) || (right.otdRate || 0) - (left.otdRate || 0);
      if (key === 'eta') return String(left.eta || '9999').localeCompare(String(right.eta || '9999')) || (right.otdRate || 0) - (left.otdRate || 0);
      return (right.otdRate || 0) - (left.otdRate || 0) || String(left.eta || '9999').localeCompare(String(right.eta || '9999'));
    });
    return options;
  }

  function resetContextState() {
    state.draft = null;
    state.draftError = null;
    state.draftLoading = false;
    state.draftConfirmRegenerate = false;
    state.draftParams = { askQty: null, availableDate: '' };
    state.sim = null;
    state.simError = null;
    state.simLoading = false;
    state.simParams = { qty: 2, compare: 1, availableDate: '' };
    state.holdSim = null;
    state.holdError = null;
    state.holdLoading = false;
    state.standup = { loading: false, error: null, artifact: null };
    state.workspaceTab = 'decision';
    state.selectedId = '';
    state.selectedLineId = '';
    state.selectedPolicy = 'promise';
    state.sensitivity = 0;
  }

  async function load(pickDay, weatherMode) {
    mount();
    const nextPick = pickDay || getPickDay?.() || state.pickDay;
    const nextWeather = weatherMode || getWeatherMode?.() || state.weatherMode;
    const changed = (state.pickDay && state.pickDay !== nextPick) || (state.weatherMode && state.weatherMode !== nextWeather);
    if (changed) {
      resetContextState();
      state.data = null;
    }
    state.pickDay = nextPick;
    state.weatherMode = nextWeather;
    state.loading = true;
    state.error = null;
    render();

    try {
      const data = await fetchPartnerToday({ pickDay: state.pickDay, weatherMode: state.weatherMode });
      state.data = data;
      state.loading = false;
      if (data.context && typeof onContextUpdate === 'function') onContextUpdate(data.context);
      if (typeof onData === 'function') onData(data);
      if (!state.selectedId || !data.decisions.some((item) => item.id === state.selectedId)) {
        state.selectedId = data.decisions.some((item) => item.id === 'candy-canes')
          ? 'candy-canes'
          : data.decisions[0]?.id || '';
      }
      const decision = selectedDecision();
      const optionIds = (decision?.options || []).map((item) => item.shipmentLineId);
      if (decision?.id === 'candy-canes' && (!state.selectedLineId || !optionIds.includes(state.selectedLineId))) {
        state.selectedLineId = decision.line?.shipmentLineId || '';
      }
      if (decision?.id === 'candy-canes' && decision.line) {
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
    renderStandup();
    renderSignals();
    renderWorkspace();
  }

  function renderLoading() {
    els.summary.innerHTML = `<div class="today-summary-loading"><span class="today-loading-dot" aria-hidden="true"></span> Reading the pinned snapshot…</div>`;
    els.queueCount.textContent = '';
    els.queueList.innerHTML = `
      <div class="today-queue-skeleton"></div>
      <div class="today-queue-skeleton"></div>
      <div class="today-queue-skeleton"></div>
    `;
    els.standup.innerHTML = '';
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
    els.standup.innerHTML = '';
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
      if (label === 'Inbound OTD') return 'all suppliers · committed basis';
      return '';
    };
    els.summary.innerHTML = `
      <div class="today-summary-main">
        <div class="today-summary-head">
          <span class="today-date">${escapeHtml(data.greeting?.dayLabel || formatDateLabel(state.pickDay))}</span>
          <span class="today-context">Pick ${escapeHtml(data.context?.pickDay || state.pickDay)} · Snapshot ${escapeHtml(data.context?.snapshotDate || '—')} · ${escapeHtml(data.scenario?.humidityLabel || '')}</span>
        </div>
        <div class="today-summary-metrics">
          ${stats
            .map((stat) => `
              <div class="today-summary-metric${stat.tone === 'risk' ? ' is-risk' : ''}${stat.tone === 'warn' ? ' is-warn' : ''}">
                <span>${escapeHtml(stat.label)}</span>
                <strong>${escapeHtml(String(stat.value))}</strong>
                <small>${escapeHtml(detailFor(stat.label))}</small>
              </div>`)
            .join('')}
        </div>
      </div>
      <div class="today-summary-side">
        <span class="today-readonly-note"><span class="today-readonly-dot" aria-hidden="true"></span>Read-only engine · no ERP writes</span>
        ${data.situation?.bottleneck ? `<span class="today-bottleneck">Only bottleneck: <strong>${escapeHtml(data.situation.bottleneck.itemName)}</strong></span>` : ''}
      </div>
    `;
  }

  function renderQueue() {
    const data = state.data;
    if (!data) return;
    els.queueCount.textContent = `${data.decisions.length} items · ranked by impact`;
    els.queueList.innerHTML = data.decisions
      .map((decision) => {
        const selected = decision.id === state.selectedId;
        return `
          <button type="button" class="today-queue-item${selected ? ' is-selected' : ''}" data-decision-id="${escapeHtml(decision.id)}" aria-pressed="${selected}">
            <span class="today-queue-marker today-queue-marker-${escapeHtml(decision.priority)}" aria-hidden="true"></span>
            <span class="today-queue-copy">
              <span class="today-queue-top">${priorityBadge(decision)}<span class="today-queue-object">${escapeHtml(objectLabel(decision, data))}</span><span class="today-queue-impact" data-tone="${queueImpactTone(decision)}">${escapeHtml(queueImpact(decision))}</span></span>
              <span class="today-queue-title">${escapeHtml(decision.title)}</span>
              <span class="today-queue-sub">${escapeHtml(decision.subtitle || '')}</span>
            </span>
            <span class="today-queue-arrow" aria-hidden="true">›</span>
          </button>`;
      })
      .join('');
  }

  function renderStandup() {
    const data = state.data;
    if (!data) return;
    const { loading, error, artifact } = state.standup;
    els.standup.innerHTML = `
      <div class="today-standup-head">
        <span class="today-standup-icon" aria-hidden="true">▤</span>
        <div><strong>Standup kit</strong><span>08:00 floor huddle</span></div>
        ${artifact ? '<span class="today-standup-ready">Prepared</span>' : ''}
      </div>
      <p>Morning brief, chase draft, hold notice and customer list are generated from this snapshot.</p>
      ${error ? `<div class="today-standup-error">${escapeHtml(error.message || 'The brief could not be prepared.')}</div>` : ''}
      <div class="today-standup-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-action="standup-copy" ${loading ? 'disabled' : ''}>${loading ? 'Preparing…' : 'Copy standup brief'}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="open-actions">Action Kit</button>
      </div>
    `;
  }

  function renderSignals() {
    const data = state.data;
    if (!data) return;
    els.signals.innerHTML = `
      <div class="today-signals-head">Signals</div>
      ${(data.watch || [])
        .map((item) => {
          const target = item.id === 'humidity' ? 'humidity' : item.id === 'inbound-reliability' ? 'suppliers' : '';
          const tag = item.id === 'humidity' ? (item.status === 'high' ? 'High' : item.statusLabel) : item.statusLabel;
          return `
            <button type="button" class="today-signal" ${target ? `data-signal="${escapeHtml(target)}"` : 'disabled'} title="${escapeHtml(item.detail || '')}">
              <span class="today-signal-dot${item.status === 'high' ? ' is-high' : ''}" aria-hidden="true"></span>
              <span class="today-signal-copy"><b>${escapeHtml(item.title)}</b><span>${escapeHtml(item.summary || tag || '')}</span></span>
              ${target ? '<span class="today-signal-link">Open →</span>' : ''}
            </button>`;
        })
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
    els.workspace.innerHTML = `
      <div class="today-ws-head">
        <div class="today-ws-copy">
          <div class="today-ws-top">${priorityBadge(decision)}<span class="today-ws-object">${escapeHtml(objectLabel(decision, data))}</span></div>
          <h2>${escapeHtml(decision.title)}</h2>
          <p>${escapeHtml(decision.subtitle || '')}</p>
        </div>
        <div class="today-ws-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-action="ask">Ask about this</button>
          ${decision.id === 'gingerbread-hold' ? '<button type="button" class="btn btn-secondary btn-sm" data-action="open-lot-hold-demo">Run lot hold demo</button>' : ''}
          ${state.workspaceTab === 'draft' ? '' : `<button type="button" class="btn btn-secondary btn-sm" data-action="primary">${escapeHtml(primaryLabel(decision))}</button>`}
        </div>
      </div>
      ${renderRecommendation(decision, data, line)}
      <div class="today-impact" role="list">
        ${impactCells(decision, data, line)
          .map(
            (item) => `
            <div class="today-impact-cell" role="listitem">
              <span>${escapeHtml(item.label)}</span>
              <strong>${renderImpactValue(item)}</strong>
              <small>${escapeHtml(item.detail || '')}</small>
            </div>`,
          )
          .join('')}
      </div>
      <div class="today-ws-tabs" role="tablist" aria-label="Decision workspace">
        ${tabs
          .map(
            ([key, label]) => `
            <button type="button" role="tab" class="today-ws-tab${state.workspaceTab === key ? ' is-active' : ''}" data-ws-tab="${key}" aria-selected="${state.workspaceTab === key}">${escapeHtml(label)}</button>`,
          )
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
      const rate = (decision.options || []).find((item) => item.shipmentLineId === line?.shipmentLineId)?.otdRate ?? line?.otdRate;
      const fullReady = receipt.fullReady ?? data.situation.ready;
      return [
        { label: 'Ready', parts: [{ text: `${formatInt(data.situation.ready)} → ` }, { text: formatInt(fullReady), tone: fullReady > data.situation.ready ? 'positive' : '' }], detail: 'if the full line lands' },
        { label: 'Blocked', parts: [{ text: `${formatInt(data.situation.blocked)} → ` }, { text: '0', tone: 'positive' }], detail: 'orders' },
        { label: 'Minimum ask', value: `${formatInt(receipt.minimumToClearAll ?? 0)} units`, detail: 'clears all blocked orders' },
        { label: 'Supplier OTD', value: `${formatRate(rate)}%`, detail: 'selected line · committed' },
      ];
    }
    if (decision.id === 'gingerbread-hold') {
      const values = state.holdSim
        ? [state.holdSim.summary.baselineReady, state.holdSim.summary.simulatedReady, state.holdSim.summary.reassignedCount, state.holdSim.summary.blockedCount]
        : (decision.impact || []).map((item) => item.value);
      const before = Number(values[0] ?? 0);
      const after = Number(values[1] ?? 0);
      const reassigned = Number(values[2] ?? 0);
      const blockedCount = Number(values[3] ?? 0);
      return [
        { label: 'Ready', parts: [{ text: `${formatInt(before)} → ` }, { text: formatInt(after), tone: after < before ? 'danger' : after > before ? 'positive' : '' }], detail: state.holdSim ? 'simulated hold' : 'if held' },
        { label: 'Reassigned', parts: [{ text: formatInt(reassigned), tone: reassigned > 0 ? 'brand' : '' }], detail: 'orders move lots' },
        { label: 'Blocked', parts: [{ text: formatInt(blockedCount), tone: blockedCount > 0 ? 'danger' : 'positive' }], detail: 'order loses coverage' },
        { label: 'Native stock', parts: [{ text: 'Unchanged', tone: 'positive' }], detail: 'read-only simulation' },
      ];
    }
    const values = decision.impact || [];
    const overdue = Number(values[3]?.value ?? 0);
    return [
      { label: 'Promise-date', value: formatInt(values[0]?.value ?? 0), detail: 'ready' },
      { label: 'Protected', parts: [{ text: formatInt(values[1]?.value ?? 0), tone: 'positive' }], detail: 'count-first fallback' },
      { label: 'Maximum', value: formatInt(values[2]?.value ?? 0), detail: 'unprotected' },
      { label: 'Overdue displaced', parts: [{ text: formatInt(overdue), tone: overdue > 0 ? 'danger' : 'positive' }], detail: 'promise-date' },
    ];
  }

  function renderImpactValue(item) {
    if (!Array.isArray(item.parts)) return escapeHtml(item.value);
    return item.parts
      .map((part) => (part.tone ? `<b class="today-impact-value is-${part.tone}">${escapeHtml(part.text)}</b>` : escapeHtml(part.text)))
      .join('');
  }

  function mainEvidence(decision, line) {
    if (decision.id === 'candy-canes' && line) {
      const items = [
        { type: 'shipment', id: line.shipmentLineId, label: `${line.supplierName} · ${formatInt(line.quantity)} units` },
        { type: 'item', id: line.itemId, label: line.itemName || line.itemId },
      ];
      const targetId = line.targetOrderId || decision.receipt?.target?.orderId;
      if (targetId) items.push({ type: 'order', id: targetId, label: 'Target blocked order' });
      return items;
    }
    if (decision.id === 'gingerbread-hold') {
      const blocked = (decision.evidence || []).find((item) => item.type === 'order');
      return [
        ...(decision.lot ? [{ type: 'lot', id: decision.lot.lotId, label: `${decision.lot.itemName} · ${formatInt(decision.lot.quantity)} units`, itemId: decision.lot.itemId }] : []),
        ...(blocked ? [blocked] : []),
      ];
    }
    return (decision.evidence || []).slice(0, 2).map((item) => ({ ...item, type: 'policy' }));
  }

  function renderRecommendation(decision, data, line) {
    const chips = mainEvidence(decision, line).map((item) => evidenceChip(item)).join('');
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
            <span class="today-rec-basis">All ${formatInt((decision.options || []).length)} lines unlock the same ${formatInt(data.situation.blocked)} orders; ETA and supplier OTD break the tie. This recommendation stays fixed when you sort the comparison.</span>
            ${usingOther ? `<span class="today-rec-selected">Draft and simulation now use ${escapeHtml(line.supplierName)} ${formatInt(line.quantity)} units. <button type="button" class="today-link" data-action="reset-line">Use recommended</button></span>` : ''}
          </div>
          <button type="button" class="today-link" data-action="compare-lines">Compare candidates →</button>
        </div>
        ${chips ? `<div class="today-rec-evidence"><span>Verified evidence</span>${chips}</div>` : ''}
      `;
    }
    if (decision.id === 'gingerbread-hold') {
      return `
        <div class="today-recommendation">
          <div class="today-rec-copy">
            <span class="today-rec-label">Recommendation</span>
            <strong>${escapeHtml(decision.recommendation || '')}</strong>
            <span>${escapeHtml(decision.recommendationDetail || '')}</span>
            <span class="today-rec-basis">Outdoor humidity is an advisory trigger. The hold below is a read-only simulation; no confirmed lot defect is recorded in this snapshot.</span>
          </div>
        </div>
        ${chips ? `<div class="today-rec-evidence"><span>Verified evidence</span>${chips}</div>` : ''}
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
      ${chips ? `<div class="today-rec-evidence"><span>Verified evidence</span>${chips}</div>` : ''}
    `;
  }

  function renderWorkspaceBody(decision, line) {
    if (state.workspaceTab === 'draft') return renderDraftTab(decision);
    if (state.workspaceTab === 'evidence') return renderEvidenceTab(decision, line);
    if (decision.id === 'gingerbread-hold') return renderHoldDecision(decision);
    if (decision.id === 'policy') return renderPolicyDecision(decision);
    return renderCandyDecision(decision, line);
  }

  function renderCandyDecision(decision, line) {
    const options = rankedOptions(decision);
    const receipt = decision.receipt || {};
    return `
      <div class="today-block">
        <div class="today-block-head">
          <h3>Candidate lines</h3>
          <div class="today-rank" role="group" aria-label="Candidate line sorting">
            <span>Rank by</span>
            ${RANK_BASES.map(([key, label]) => `<button type="button" class="today-rank-btn${state.rankBasis === key ? ' is-active' : ''}" data-rank-basis="${key}" aria-pressed="${state.rankBasis === key}">${escapeHtml(label)}</button>`).join('')}
          </div>
        </div>
        <div class="today-union"><strong>Order-ID union:</strong> all ${formatInt(options.length)} lines unlock the same ${formatInt(state.data.situation.blocked)} blocked orders. Do not add the line counts together.</div>
        <div class="today-table-wrap">
          <table class="today-table">
            <thead><tr><th>Supplier</th><th class="num">Qty</th><th>ETA</th><th class="num">OTD</th><th class="num">Unlocks</th><th></th></tr></thead>
            <tbody>
              ${options
                .map((row) => {
                  const selected = row.shipmentLineId === line?.shipmentLineId;
                  return `
                    <tr class="${row.recommended ? 'is-recommended' : ''}${selected ? ' is-selected' : ''}" data-line-id="${escapeHtml(row.shipmentLineId)}">
                      <td>
                        <div class="today-line-name">${escapeHtml(row.supplierName)}${row.recommended ? ' <span class="today-rec-text">Recommended</span>' : ''}</div>
                        <div class="cell-secondary mono">${escapeHtml((row.shipmentLineId || '').slice(0, 8))} · ${escapeHtml(row.carrierName || 'carrier n/a')} · ETA ${row.etaPastSnapshot ? 'past snapshot' : 'future'}</div>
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
        <p class="today-note">Selecting a line updates the what-if and draft below; the recommendation stays visible for comparison.</p>
      </div>

      <div class="today-block today-whatif">
        <div class="today-block-head">
          <h3>Receipt what-if</h3>
          <span>Selected line · read-only · computed by the engine</span>
        </div>
        <div class="today-whatif-controls">
          <div class="today-whatif-field">
            <label for="today-sim-qty">Units received</label>
            <div class="today-whatif-inline">
              <input class="text-input mono" id="today-sim-qty" type="number" min="1" max="${formatInt(line?.quantity ?? 1)}" value="${formatInt(state.simParams.qty)}">
              <span class="cell-secondary mono">of ${formatInt(line?.quantity ?? 0)}</span>
            </div>
            <div class="today-quick-row">
              ${[1, 2, 25, 50].map((qty) => `<button type="button" class="btn btn-ghost btn-xs" data-sim-qty="${qty}">${qty}u</button>`).join('')}
              <button type="button" class="btn btn-ghost btn-xs" data-sim-qty="full">Full line</button>
            </div>
          </div>
          <div class="today-whatif-field">
            <label for="today-sim-date">Assumed arrival</label>
            <input class="text-input mono" id="today-sim-date" type="date" min="${escapeHtml(state.data.context.pickDay)}" value="${escapeHtml(state.simParams.availableDate || state.data.context.pickDay)}">
            <label for="today-sim-compare">Compare with</label>
            <select class="select-input" id="today-sim-compare">
              <option value="0"${state.simParams.compare === 0 ? ' selected' : ''}>No receipt</option>
              <option value="1"${state.simParams.compare === 1 ? ' selected' : ''}>1 unit</option>
            </select>
          </div>
          <div class="today-whatif-action">
            <button type="button" class="btn btn-primary btn-sm" data-action="simulate" ${state.simLoading ? 'disabled' : ''}>${state.simLoading ? 'Calculating…' : 'Calculate impact'}</button>
            <span class="cell-secondary">${formatInt(receipt.minimumToClearAll ?? 0)} units clears all ${formatInt(state.data.situation.blocked)} blocked orders</span>
          </div>
        </div>
        ${renderSimResult(decision, line)}
      </div>

      <div class="today-block">
        <details class="today-why-details">
          <summary>Why this recommendation</summary>
          <ul class="today-why">${(decision.why || []).slice(0, 4).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
        </details>
      </div>
    `;
  }

  function renderSimResult(decision, line) {
    if (state.simLoading) {
      return `<div class="today-loading-panel today-whatif-loading"><span class="today-loading-dot"></span><span>Recalculating the whole-order queue…</span></div>`;
    }
    if (state.simError) {
      return renderErrorBanner({ title: 'The receipt simulation could not be calculated', error: state.simError, retryAction: 'today-sim-retry' });
    }
    if (!state.sim) {
      return `<div class="today-whatif-empty">Run the what-if to see entered and displaced orders under these assumptions.</div>`;
    }
    const result = state.sim.result;
    const summary = result.summary || {};
    const rows = [
      ...(result.enteredOrders || []).map((row) => ({ ...row, effect: 'entered' })),
      ...(result.displacedOrders || []).map((row) => ({ ...row, effect: 'displaced' })),
    ].sort((left, right) => (left.rank ?? 9999) - (right.rank ?? 9999));
    return `
      <div class="today-sim-result">
        <div class="today-sim-metrics">
          <div><span>Ready</span><strong class="${summary.simulatedReady > summary.comparisonReady ? 'is-positive' : ''}">${formatInt(summary.comparisonReady)} → ${formatInt(summary.simulatedReady)}</strong></div>
          <div><span>Entered</span><strong class="${summary.enteredCount > 0 ? 'is-positive' : ''}">${formatInt(summary.enteredCount)}</strong></div>
          <div><span>Displaced</span><strong class="${summary.displacedCount > 0 ? 'is-warning' : ''}">${formatInt(summary.displacedCount)}</strong></div>
          <div><span>Target</span><strong><span class="today-target-pill ${result.target?.ready ? 'is-positive' : 'is-danger'}">${result.target?.ready ? 'Ready' : 'Blocked'}</span></strong><small>${result.target?.minimumQualifiedQty != null ? `minimum ${formatInt(result.target.minimumQualifiedQty)} units` : ''}</small></div>
        </div>
        <p class="today-sim-note">${escapeHtml(result.swapNote || summary.note || (simQty() === line?.quantity ? 'Full line simulated.' : 'Partial receipt simulated.'))} The receipt is not recorded; SCO stock is unchanged.</p>
        ${state.sim.availableDate > state.data.context.pickDay ? `<p class="today-note is-warning">This receipt becomes available after the pick day; the pick-day queue is unchanged. Use it to test delayed arrival.</p>` : ''}
        ${rows.length
          ? `<details class="today-sim-orders" open>
              <summary>Entered and displaced orders · ${formatInt(rows.length)}</summary>
              <ul>
                ${rows.slice(0, 10).map((row) => `
                  <li>
                    <span class="today-effect today-effect-${row.effect}">${row.effect}</span>
                    <span class="mono">#${formatInt(row.rank ?? 0)}</span>
                    <span class="mono">${escapeHtml(String(row.orderId || '').slice(0, 8))}</span>
                    <span>${escapeHtml(row.customerName || '—')}</span>
                    <span class="mono">${escapeHtml(row.committedShipDate || '')}</span>
                  </li>`).join('')}
              </ul>
              ${rows.length > 10 ? `<p class="today-note">${formatInt(rows.length - 10)} more orders are in the full result.</p>` : ''}
            </details>`
          : '<p class="today-note">No orders enter or leave the ready queue under these assumptions.</p>'}
        <div class="today-sim-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-action="sim-use-draft">Use these assumptions in the chase draft</button>
          ${evidenceChip({ type: 'shipment', id: line?.shipmentLineId, label: `${line?.supplierName} line` })}
          ${result.target?.orderId ? evidenceChip({ type: 'order', id: result.target.orderId, label: 'Target order' }) : ''}
        </div>
      </div>
    `;
  }

  function renderHoldDecision(decision) {
    const lot = decision.lot || {};
    const hold = state.holdSim;
    const baseline = decision.impact || [];
    const blocked = hold?.blockedOrders || [];
    return `
      <div class="today-block">
        <h3>Why this recommendation</h3>
        <ul class="today-why">${(decision.why || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
      </div>

      <div class="today-block today-hold">
        <div class="today-block-head">
          <h3>Read-only lot hold</h3>
          <span>In-memory simulation · native SCO stock unchanged</span>
        </div>
        <div class="today-hold-facts">
          <div><span>Lot</span><strong class="mono">${escapeHtml(lot.lotId || '—')}</strong></div>
          <div><span>Item</span><strong>${escapeHtml(lot.itemName || '—')}</strong></div>
          <div><span>Quantity</span><strong class="mono">${formatInt(lot.quantity ?? 0)} units</strong></div>
          <div><span>Expires</span><strong class="mono">${escapeHtml(lot.expirationDate || '—')}</strong></div>
        </div>
        <div class="today-hold-metrics">
          <div><span>Ready</span><strong>${formatInt(baseline[0]?.value ?? 0)} → ${formatInt(hold?.summary?.simulatedReady ?? baseline[1]?.value ?? 0)}</strong><small>${hold ? 'simulated' : 'if held'}</small></div>
          <div><span>Reassigned</span><strong>${formatInt(hold?.summary?.reassignedCount ?? baseline[2]?.value ?? 0)}</strong><small>orders move lots</small></div>
          <div><span>Blocked</span><strong>${formatInt(hold?.summary?.blockedCount ?? baseline[3]?.value ?? 0)}</strong><small>order loses coverage</small></div>
          <div><span>Native stock</span><strong class="is-positive">Unchanged</strong><small>read-only</small></div>
        </div>
        ${state.holdLoading ? `<div class="today-loading-panel today-whatif-loading"><span class="today-loading-dot"></span><span>Recalculating lot allocation…</span></div>` : ''}
        ${state.holdError ? renderErrorBanner({ title: 'The lot hold simulation could not be calculated', error: state.holdError, retryAction: 'today-hold-retry' }) : ''}
        <div class="today-boundary-row">
          <span class="today-boundary is-advisory">Outdoor signal · advisory trigger</span>
          <span class="today-boundary is-sim">Hold · read-only simulation</span>
          <span class="today-boundary is-confirmed">Confirmed lot defect · none recorded</span>
        </div>
        ${hold ? `
          <div class="today-hold-result">
            ${blocked.length ? `
              <div class="today-hold-orders">
                <div class="today-block-head"><h4>Orders losing coverage</h4><span>${formatInt(blocked.length)} shown</span></div>
                <ul>
                  ${blocked.slice(0, 8).map((row) => `<li><span class="mono">#${formatInt(row.rank ?? 0)}</span><span class="mono">${escapeHtml(String(row.orderId || '').slice(0, 8))}</span><span>${escapeHtml(row.customerName || '')}</span><span class="mono">${escapeHtml(row.committedShipDate || '')}</span></li>`).join('')}
                </ul>
              </div>` : '<p class="today-note">No order loses coverage under this hold.</p>'}
            <div class="today-sim-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-action="open-actions" data-artifact-kind="customer-impact">Prepare customer-impact list</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="hold-reset">Reset to baseline</button>
            </div>
          </div>` : `
          <div class="today-sim-actions">
            <button type="button" class="btn btn-primary btn-sm" data-action="hold-run" ${state.holdLoading ? 'disabled' : ''}>Run read-only hold simulation</button>
            <button type="button" class="btn btn-secondary btn-sm" data-action="open-actions" data-artifact-kind="customer-impact">Prepare customer-impact list</button>
          </div>`}
      </div>
    `;
  }

  function renderPolicyDecision(decision) {
    const plans = decision.options || [];
    const selected = plans.find((row) => row.id === state.selectedPolicy) || plans[0];
    const sensitivity = decision.sensitivity || [];
    const sensitivityRow = sensitivity.find((row) => row.extraUnits === state.sensitivity) || sensitivity[0];
    return `
      <div class="today-block">
        <h3>Why this recommendation</h3>
        <ul class="today-why">${(decision.why || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
      </div>

      <div class="today-block">
        <div class="today-block-head">
          <h3>Plan comparison</h3>
          <span>Same pinned snapshot · click a plan to inspect entered and displaced orders</span>
        </div>
        <div class="today-table-wrap">
          <table class="today-table today-policy-table">
            <thead><tr><th>Plan</th><th class="num">Ready</th><th class="num">Net</th><th class="num">Entered</th><th class="num">Displaced</th><th class="num">Overdue</th></tr></thead>
            <tbody>
              ${plans.map((row) => `
                <tr class="${row.recommended ? 'is-recommended' : ''}${row.id === 'protected' && !row.recommended ? ' is-alternative' : ''}${selected?.id === row.id ? ' is-selected' : ''}" data-policy-id="${escapeHtml(row.id)}">
                  <td><div class="today-line-name">${escapeHtml(row.name)}${row.recommended ? ' <span class="today-rec-text">Default</span>' : row.id === 'protected' ? ' <span class="today-alt-text">Fallback</span>' : ''}</div><div class="cell-secondary mono">${escapeHtml(row.id)}</div></td>
                  <td class="num mono">${formatInt(row.ready)}</td>
                  <td class="num mono">${row.deltaReady > 0 ? '+' : ''}${formatInt(row.deltaReady)}</td>
                  <td class="num mono">${formatInt(row.entered)}</td>
                  <td class="num mono">${formatInt(row.displaced)}</td>
                  <td class="num mono"><span class="pill-${row.overdueDisplaced > 0 ? 'danger' : 'positive'}">${formatInt(row.overdueDisplaced)}</span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${selected ? `
          <div class="today-plan-detail">
            <div class="today-plan-detail-head"><strong>${escapeHtml(selected.name)}</strong><span class="mono ${selected.overdueDisplaced > 0 ? 'is-danger' : 'is-positive'}">${selected.overdueDisplaced > 0 ? `${formatInt(selected.overdueDisplaced)} overdue displaced` : '0 overdue promises displaced'}</span></div>
            <div class="today-plan-orders">
              <div><span class="today-plan-label">Entered</span>${(selected.enteredOrders || []).map((row) => evidenceChip({ type: 'order', id: row.orderId, label: `#${row.rank} ${row.customerName}` })).join('') || '<span class="cell-secondary">None</span>'}</div>
              <div><span class="today-plan-label">Displaced</span>${(selected.displacedOrders || []).map((row) => evidenceChip({ type: 'order', id: row.orderId, label: `#${row.rank} ${row.customerName}` })).join('') || '<span class="cell-secondary">None</span>'}</div>
            </div>
          </div>` : ''}
        <p class="today-note">${escapeHtml(decision.recommendationDetail || '')}</p>
      </div>

      ${sensitivity.length ? `
        <div class="today-block today-sensitivity">
          <div class="today-block-head">
            <h3>Extra Candy Canes sensitivity</h3>
            <div class="today-rank" role="group" aria-label="Extra stock sensitivity">
              ${sensitivity.map((row) => `<button type="button" class="today-rank-btn${state.sensitivity === row.extraUnits ? ' is-active' : ''}" data-sensitivity="${row.extraUnits}" aria-pressed="${state.sensitivity === row.extraUnits}">+${row.extraUnits}u</button>`).join('')}
            </div>
          </div>
          ${sensitivityRow ? `
            <div class="today-sensitivity-grid">
              <div><span>Promise-date ready</span><strong>${formatInt(sensitivityRow.promiseReady)}</strong><small>keeps overdue promises</small></div>
              <div><span>Smaller-first ready</span><strong>${formatInt(sensitivityRow.smallerReady)}</strong><small>${formatInt(sensitivityRow.smallerEntered)} enter · ${formatInt(sensitivityRow.smallerDisplaced)} displaced</small></div>
              <div><span>Protected promise</span><strong class="is-positive">${sensitivityRow.protectedReady != null ? formatInt(sensitivityRow.protectedReady) : '—'}</strong><small>${sensitivityRow.precomputed ? 'precomputed plan' : 'not precomputed at this quantity'}</small></div>
              <div><span>Unprotected maximum</span><strong>${sensitivityRow.maximumReady != null ? formatInt(sensitivityRow.maximumReady) : '—'}</strong><small>${sensitivityRow.precomputed ? 'precomputed plan' : 'not precomputed at this quantity'}</small></div>
              <div><span>Overdue displaced</span><strong class="${sensitivityRow.smallerOverdueDisplaced > 0 ? 'is-warning' : 'is-positive'}">${formatInt(sensitivityRow.smallerOverdueDisplaced)}</strong><small>under smaller-first</small></div>
            </div>` : ''}
          <p class="today-note">Sensitivity adds real extra Candy Canes units to the same engine. ${sensitivityRow?.precomputed ? 'Protected and maximum plans are precomputed for this quantity.' : 'Protected and maximum plans are not precomputed for this quantity; the interface shows only the plans the engine can compute.'}</p>
        </div>` : ''}
    `;
  }

  function draftStaleReason() {
    if (!state.draft || state.draft.kind !== 'chase-message') return '';
    const line = selectedLine();
    if (state.draft.lineId && line && state.draft.lineId !== line.shipmentLineId) return 'The selected shipment line changed.';
    const draftQty = Number(state.draft.params?.askQty);
    const draftDate = state.draft.params?.availableDate;
    if (Number(state.draftParams.askQty) !== draftQty || String(state.draftParams.availableDate) !== String(draftDate)) {
      return 'The draft assumptions differ from the current inputs.';
    }
    if (state.sim && state.sim.lineId === state.draft.lineId) {
      if (Number(state.sim.qty) !== draftQty || String(state.sim.availableDate) !== String(draftDate)) {
        return 'The latest simulation uses different assumptions.';
      }
    }
    return '';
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
    const stale = draftStaleReason();
    return `
      <div class="today-draft-layout">
        <div class="today-draft-main">
          <div class="today-draft-toolbar">
            <span class="today-draft-status">Draft · not sent</span>
            <div class="today-draft-actions">
              <button type="button" class="btn btn-ghost btn-xs" data-action="draft-reset">${state.draftConfirmRegenerate ? 'Confirm regenerate' : 'Regenerate'}</button>
              <button type="button" class="btn btn-ghost btn-xs" data-action="draft-download">Download .md</button>
              <button type="button" class="btn btn-primary btn-xs" data-action="draft-copy">Copy</button>
            </div>
          </div>
          ${stale ? `<div class="today-draft-stale ${draft.edited ? 'is-edited' : ''}">
            <strong>${draft.edited ? 'Manual edits may not match the latest assumptions.' : 'The assumptions changed since this draft was generated.'}</strong>
            <span>${escapeHtml(stale)} Regenerating replaces the current text${draft.edited ? ' and your manual edits' : ''}.</span>
            <button type="button" class="btn btn-secondary btn-xs" data-action="draft-regenerate">${state.draftConfirmRegenerate ? 'Confirm regenerate' : 'Regenerate draft'}</button>
          </div>` : ''}
          ${
            isChase
              ? `<div class="today-draft-fields">
                  <label>To <input class="text-input" id="today-draft-to" value="${escapeHtml(draft.to)}"></label>
                  <label>Subject <input class="text-input" id="today-draft-subject" value="${escapeHtml(draft.subject)}"></label>
                </div>`
              : ''
          }
          <textarea class="today-draft-body" id="today-draft-body" spellcheck="true">${escapeHtml(draft.body)}</textarea>
          <p class="today-draft-boundary">${escapeHtml(artifactBoundary(draft.artifact))}</p>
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
                <div class="today-draft-link">
                  ${state.sim
                    ? `<strong>Latest what-if</strong><span>${formatInt(state.sim.qty)} units on ${escapeHtml(state.sim.availableDate)} → ${formatInt(state.sim.result.summary.comparisonReady)} → ${formatInt(state.sim.result.summary.simulatedReady)} ready; ${formatInt(state.sim.result.summary.enteredCount)} entered, ${formatInt(state.sim.result.summary.displacedCount)} displaced.</span><button type="button" class="today-link" data-action="sim-use-draft">Use simulation assumptions</button>`
                    : '<strong>Latest what-if</strong><span>Run the receipt what-if in Decision to link a simulation result to this draft.</span>'}
                </div>
                <p class="today-note">Regenerating replaces the current draft text. Manual edits are never overwritten silently.</p>`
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

  function renderEvidenceTab(decision, line) {
    const data = state.data;
    const context = data.context || {};
    const assumptions = decision.assumptions || [];
    const boundary = decision.id === 'candy-canes'
      ? 'Inbound lines are assumed receivable on the pick day and their shelf life must clear the 21-day cutoff. The receipt is simulated in memory; SCO stock is unchanged.'
      : decision.id === 'gingerbread-hold'
        ? 'The hold is simulated in memory. Native stock is unchanged; the quality disposition remains a business decision. Outdoor humidity is an advisory trigger, not a confirmed lot defect.'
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

  function simQty() {
    return Number(state.simParams.qty) || 0;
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
        edited: false,
      };
      state.draftConfirmRegenerate = false;
      state.draftLoading = false;
    } catch (error) {
      state.draftLoading = false;
      state.draftError = error;
    }
    renderWorkspace();
  }

  async function runSimulation() {
    const decision = selectedDecision();
    const line = selectedLine(decision);
    if (!line || decision.id !== 'candy-canes') return;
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

  async function runHoldSimulation() {
    const decision = selectedDecision();
    if (!decision || decision.id !== 'gingerbread-hold' || !decision.lot?.lotId) return;
    state.holdLoading = true;
    state.holdError = null;
    renderWorkspace();
    try {
      const result = await fetchDispatchLotHold({
        lotId: decision.lot.lotId,
        pickDay: state.pickDay,
        context: state.data.context,
      }, 'today-hold');
      state.holdSim = result;
      state.holdLoading = false;
    } catch (error) {
      state.holdLoading = false;
      state.holdError = error;
    }
    renderWorkspace();
  }

  async function copyStandup() {
    if (state.standup.loading) return;
    state.standup.loading = true;
    state.standup.error = null;
    renderStandup();
    try {
      const artifact = await fetchPartnerArtifact({
        kind: 'standup-brief',
        params: {},
        pickDay: state.pickDay,
        weatherMode: state.weatherMode,
      }, 'today-standup');
      state.standup = { loading: false, error: null, artifact };
      renderStandup();
      const ok = await copyText(artifact.body);
      if (ok) {
        const button = els.standup.querySelector('[data-action="standup-copy"]');
        if (button) {
          button.textContent = 'Copied';
          window.setTimeout(() => { if (button.isConnected) button.textContent = 'Copy standup brief'; }, 1600);
        }
      }
    } catch (error) {
      state.standup = { loading: false, error, artifact: state.standup.artifact };
      renderStandup();
    }
  }

  function getAskFocus() {
    const decision = selectedDecision();
    if (!decision) return null;
    const line = selectedLine(decision);
    const context = state.data?.context;
    const scenarioBits = [];
    if (decision.id === 'candy-canes' && line) {
      if (state.sim) {
        scenarioBits.push(
          `Current read-only what-if: ${formatInt(state.sim.qty)} units of ${line.itemId} available ${state.sim.availableDate}; `
          + `ready ${formatInt(state.sim.result.summary.comparisonReady)} to ${formatInt(state.sim.result.summary.simulatedReady)}, `
          + `${formatInt(state.sim.result.summary.enteredCount)} entered and ${formatInt(state.sim.result.summary.displacedCount)} displaced.`,
        );
      }
      return {
        type: 'shipment',
        id: line.shipmentLineId,
        label: `${line.supplierName} · ${formatInt(line.quantity)} units · ETA ${line.eta || 'n/a'}`,
        orderId: line.targetOrderId || decision.receipt?.target?.orderId,
        sku: line.itemId,
        qty: state.sim?.qty || state.simParams.qty,
        availableDate: state.sim?.availableDate || state.simParams.availableDate || context?.pickDay,
        expirationDate: addCalendarDays(state.pickDay, 31),
        context,
        scenario: scenarioBits.join(' '),
        suggestions: decision.ask || [],
      };
    }
    if (decision.id === 'gingerbread-hold') {
      if (state.holdSim) {
        scenarioBits.push(
          `Current read-only hold simulation for ${decision.lot?.itemId || 'the lot'}: `
          + `ready ${formatInt(state.holdSim.summary.baselineReady)} to ${formatInt(state.holdSim.summary.simulatedReady)}, `
          + `${formatInt(state.holdSim.summary.reassignedCount)} reassigned and ${formatInt(state.holdSim.summary.blockedCount)} blocked.`,
        );
      }
      return {
        type: 'lot',
        id: decision.lot?.lotId,
        label: `${decision.lot?.itemName} · ${formatInt(decision.lot?.quantity ?? 0)} units · expires ${decision.lot?.expirationDate}`,
        itemId: decision.lot?.itemId,
        context,
        scenario: scenarioBits.join(' '),
        suggestions: decision.ask || [],
      };
    }
    return {
      type: 'policy',
      id: 'promise',
      label: 'Promise-date policy',
      context,
      scenario: scenarioBits.join(' '),
      suggestions: decision.ask || [],
    };
  }

  function getChaseContext() {
    const decision = selectedDecision();
    if (!decision || decision.id !== 'candy-canes') return null;
    const line = selectedLine(decision);
    if (!line) return null;
    return {
      lineId: line.shipmentLineId,
      askQty: Number(state.draftParams.askQty || decision.receipt?.minimumToClearAll || 1),
      availableDate: state.draftParams.availableDate || state.data?.context?.pickDay || state.pickDay,
    };
  }

  function focusRoute(route) {
    if (!route || !state.data) return;
    const decisionId = route.decision;
    if (decisionId && state.data.decisions.some((item) => item.id === decisionId)) {
      state.selectedId = decisionId;
    }
    if (route.line) {
      const decision = selectedDecision();
      if (decision?.id === 'candy-canes' && (decision.options || []).some((row) => row.shipmentLineId === route.line)) {
        state.selectedLineId = route.line;
      }
    }
    if (route.tab && ['decision', 'draft', 'evidence'].includes(route.tab)) {
      state.workspaceTab = route.tab;
    }
    renderQueue();
    renderWorkspace();
    if (state.workspaceTab === 'draft') ensureDraft();
  }

  function onClick(event) {
    const evidence = event.target.closest('[data-evidence-type]');
    if (evidence) {
      const type = evidence.getAttribute('data-evidence-type');
      const id = evidence.getAttribute('data-evidence-id');
      const itemId = evidence.getAttribute('data-evidence-item');
      if (type && id && typeof onNavigate === 'function') onNavigate({ type, id, itemId });
      return;
    }
    const retry = event.target.closest('[data-retry-action]');
    if (retry) {
      const action = retry.getAttribute('data-retry-action');
      if (action === 'today') load(state.pickDay, state.weatherMode);
      if (action === 'today-draft-retry') ensureDraft(true);
      if (action === 'today-sim-retry') runSimulation();
      if (action === 'today-hold-retry') runHoldSimulation();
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
        state.holdSim = null;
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
      return;
    }
    const policyRow = event.target.closest('[data-policy-id]');
    if (policyRow) {
      state.selectedPolicy = policyRow.getAttribute('data-policy-id');
      renderWorkspace();
      return;
    }
    const sensitivity = event.target.closest('[data-sensitivity]');
    if (sensitivity) {
      state.sensitivity = Number(sensitivity.getAttribute('data-sensitivity')) || 0;
      renderWorkspace();
      return;
    }
    const rank = event.target.closest('[data-rank-basis]');
    if (rank) {
      state.rankBasis = rank.getAttribute('data-rank-basis');
      renderWorkspace();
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
      }
      return;
    }
    const action = event.target.closest('[data-action]')?.getAttribute('data-action');
    if (action) {
      onAction(action, event.target.closest('[data-action]'));
      return;
    }
    const signal = event.target.closest('[data-signal]');
    if (signal) {
      if (typeof onOpenView === 'function') onOpenView(signal.getAttribute('data-signal'));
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
    const simQtyButton = event.target.closest('[data-sim-qty]')?.getAttribute('data-sim-qty');
    if (simQtyButton) {
      const line = selectedLine();
      const input = panel.querySelector('#today-sim-qty');
      const value = simQtyButton === 'full' ? Number(line?.quantity || 1) : Number(simQtyButton);
      if (input) input.value = String(value);
      state.simParams.qty = value;
    }
  }

  function captureDraftAssumptions() {
    const qtyInput = panel.querySelector('#today-draft-qty');
    const dateInput = panel.querySelector('#today-draft-date');
    state.draftParams = {
      askQty: qtyInput ? Number(qtyInput.value) : state.draftParams.askQty,
      availableDate: dateInput ? dateInput.value : state.draftParams.availableDate,
    };
  }

  function requestDraftRegenerate() {
    captureDraftAssumptions();
    if (state.draft?.edited && !state.draftConfirmRegenerate) {
      state.draftConfirmRegenerate = true;
      renderWorkspace();
      return;
    }
    state.draftConfirmRegenerate = false;
    ensureDraft(true);
  }

  function onAction(action, node) {
    const decision = selectedDecision();
    if (action === 'ask') {
      if (typeof onAsk === 'function') onAsk(getAskFocus(), node);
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
      window.requestAnimationFrame(() => panel.querySelector('.today-table-wrap')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      return;
    }
    if (action === 'reset-line') {
      state.selectedLineId = decision?.line?.shipmentLineId || '';
      state.draft = null;
      state.sim = null;
      renderWorkspace();
      if (state.workspaceTab === 'draft') ensureDraft();
      return;
    }
    if (action === 'draft-generate' || action === 'draft-reset' || action === 'draft-regenerate') {
      requestDraftRegenerate();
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
      if (state.sim) {
        state.draftParams = { askQty: state.sim.qty, availableDate: state.sim.availableDate };
        state.workspaceTab = 'draft';
        if (state.draft?.edited) {
          renderWorkspace();
        } else {
          state.draft = null;
          renderWorkspace();
          ensureDraft(true);
        }
      }
      return;
    }
    if (action === 'hold-run') {
      runHoldSimulation();
      return;
    }
    if (action === 'hold-reset') {
      state.holdSim = null;
      state.holdError = null;
      renderWorkspace();
      return;
    }
    if (action === 'standup-copy') {
      copyStandup();
      return;
    }
    if (action === 'open-actions') {
      if (typeof onOpenActions === 'function') onOpenActions(node?.getAttribute('data-artifact-kind') || '');
      return;
    }
    if (action === 'open-lot-hold-demo') {
      if (typeof onOpenLotHoldDemo === 'function') onOpenLotHoldDemo(node);
      return;
    }
    if (action === 'draft-retry') {
      ensureDraft(true);
    }
  }

  function onInput(event) {
    if (!state.draft) return;
    state.draftConfirmRegenerate = false;
    if (event.target.id === 'today-draft-to') {
      state.draft.to = event.target.value;
      state.draft.edited = true;
    }
    if (event.target.id === 'today-draft-subject') {
      state.draft.subject = event.target.value;
      state.draft.edited = true;
    }
    if (event.target.id === 'today-draft-body') {
      state.draft.body = event.target.value;
      state.draft.edited = true;
    }
  }

  function onChange(event) {
    if (event.target.id === 'today-sim-date') {
      state.simParams.availableDate = event.target.value;
      if (state.sim) state.sim = null;
      renderWorkspace();
    }
    if (event.target.id === 'today-sim-compare') {
      state.simParams.compare = Number(event.target.value) === 1 ? 1 : 0;
      if (state.sim) state.sim = null;
      renderWorkspace();
    }
    if (event.target.id === 'today-draft-date') {
      state.draftParams.availableDate = event.target.value;
      renderWorkspace();
    }
  }

  return {
    mount,
    load,
    focusRoute,
    getAskFocus,
    getChaseContext,
    openAsk: null,
    closeAsk: null,
    resetSession: () => {},
  };
}
