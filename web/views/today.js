import {
  fetchDispatchLotHold,
  fetchDispatchSimulate,
  fetchPartnerArtifact,
  fetchPartnerToday,
  isAbortError,
} from '../api.js';
import { evidenceChip } from '../answer.js';
import { createJointDesk, tr } from './joint.js';
import {
  addCalendarDays,
  copyText,
  draftText,
  escapeHtml,
  parseChaseArtifact,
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

const REVIEW_STEPS = [
  { id: 'candy-canes', label: 'Candy Canes chase' },
  { id: 'gingerbread-hold', label: 'Quality risk check' },
  { id: 'policy', label: 'Fulfillment policy' },
];

const REVIEW_STATUS = {
  pending: { label: 'Pending' },
  reviewed: { label: 'Reviewed' },
  deferred: { label: 'Deferred' },
  needs_recheck: { label: 'Needs re-check' },
};

function reviewStatusLabel(status) {
  return REVIEW_STATUS[status]?.label || REVIEW_STATUS.pending.label;
}

function reviewStepNumber(id) {
  return REVIEW_STEPS.findIndex((step) => step.id === id) + 1;
}

function reviewStepLabel(id) {
  return REVIEW_STEPS.find((step) => step.id === id)?.label || 'Review step';
}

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
    const gain = decision.impact?.find((item) => item.label === 'Net ready gain')?.value;
    return gain != null ? `${gain > 0 ? '+' : ''}${formatInt(gain)} ready` : '';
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
  if (decision.id === 'gingerbread-hold') return 'Prepare hold plan';
  return 'Prepare policy memo';
}

function draftTabLabel(decision) {
  if (decision.id === 'gingerbread-hold') return 'Hold plan';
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
  onResetAsk,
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
    simParams: { qty: null, compare: 0, availableDate: '' },
    holdSim: null,
    holdLoading: false,
    holdError: null,
    standup: { loading: false, error: null, artifact: null },
    review: {
      active: false,
      statuses: {},
      reasons: {},
      reviewedInputs: {},
      snapshots: {},
      simResults: {},
      holdSims: {},
      drafts: {},
      draftNeedsRegeneration: {},
      currentIndex: 0,
      summaryOpen: false,
      started: false,
      brief: null,
      summaryFrom: null,
    },
  };

  let els = {};
  let joint;

  function jointSeed() {
    const candy = reviewDecisionById('candy-canes');
    const line = selectedLine(candy);
    const sim = state.sim || state.review.simResults['candy-canes'];
    const applied = sim && sim.lineId === line?.shipmentLineId;
    return {
      pickDay: getPickDay(), weatherMode: getWeatherMode(), lineId: line?.shipmentLineId,
      qty: applied ? sim.qty : (state.data?.situation.bottleneck?.shortfall || 0),
      availableDate: applied ? sim.availableDate : getPickDay(),
      inputQty: state.simParams.qty, inputDate: state.simParams.availableDate,
      draftQty: state.draftParams.askQty, draftDate: state.draftParams.availableDate,
    };
  }

  function mount() {
    if (state.mounted) return;
    panel.innerHTML = `
      <div class="today-view">
        <section class="today-summary" id="today-summary" aria-live="polite"></section>
        <div class="today-grid">
          <aside class="today-queue" aria-label="Priority work queue">
            <div id="today-queue-head"></div>
            <div class="today-queue-list" id="today-queue-list"></div>
            <div id="today-joint"></div>
            <div class="today-standup" id="today-standup"></div>
            <div class="today-signals" id="today-signals"></div>
          </aside>
          <section class="today-workspace" id="today-workspace" aria-live="polite"></section>
        </div>
      </div>
    `;
    els = {
      summary: panel.querySelector('#today-summary'),
      queueHead: panel.querySelector('#today-queue-head'),
      queueList: panel.querySelector('#today-queue-list'),
      standup: panel.querySelector('#today-standup'),
      signals: panel.querySelector('#today-signals'),
      workspace: panel.querySelector('#today-workspace'),
      joint: panel.querySelector('#today-joint'),
    };
    joint = createJointDesk({
      host: els.workspace, getData: () => state.data, getSeed: jointSeed,
      onChange: () => { renderQueue(); renderStandup(); },
      onBack: render, onAsk, onKit: onOpenActions, onResetAsk,
    });
    document.addEventListener('desk-language', () => {
      if (state.data) {
        renderQueue();
        renderStandup();
        if (joint.isOpen() || state.review.summaryOpen) renderWorkspace();
      }
    });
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

  function recommendedQty(decision) {
    const ask = decision.receipt?.recommendedQty ?? decision.receipt?.minimumToClearAll ?? 1;
    return Math.min(ask, selectedLine(decision)?.quantity || 1);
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

  function reviewDecisionById(id) {
    return (state.data?.decisions || []).find((item) => item.id === id) || null;
  }

  function reviewStatus(id) {
    return state.review.statuses[id] || 'pending';
  }

  function reviewIsHandled(id) {
    return ['reviewed', 'deferred'].includes(reviewStatus(id));
  }

  function reviewCounts() {
    const counts = { reviewed: 0, deferred: 0, needs_recheck: 0, pending: 0 };
    REVIEW_STEPS.forEach((step) => {
      const status = reviewStatus(step.id);
      counts[status] = (counts[status] || 0) + 1;
    });
    return counts;
  }

  function reviewHasProgress() {
    return REVIEW_STEPS.some((step) => reviewStatus(step.id) !== 'pending');
  }

  function reviewAllHandled() {
    return REVIEW_STEPS.every((step) => reviewIsHandled(step.id));
  }

  function reviewProgressText() {
    const counts = reviewCounts();
    const parts = [`${counts.reviewed}/3 reviewed`];
    if (counts.deferred) parts.push(`${counts.deferred} deferred`);
    if (counts.needs_recheck) parts.push(`${counts.needs_recheck} needs re-check`);
    return parts.join(' · ');
  }

  function reviewCurrentIndex() {
    const selectedIndex = REVIEW_STEPS.findIndex((step) => step.id === state.selectedId);
    if (selectedIndex >= 0) return selectedIndex;
    return Math.min(Math.max(state.review.currentIndex || 0, 0), REVIEW_STEPS.length - 1);
  }

  function reviewFirstUnresolved() {
    return REVIEW_STEPS.findIndex((step) => !reviewIsHandled(step.id));
  }

  function reviewNextUnresolved(afterIndex) {
    for (let index = afterIndex + 1; index < REVIEW_STEPS.length; index += 1) {
      if (!reviewIsHandled(REVIEW_STEPS[index].id)) return index;
    }
    for (let index = 0; index < afterIndex; index += 1) {
      if (!reviewIsHandled(REVIEW_STEPS[index].id)) return index;
    }
    return -1;
  }

  function reviewMaterialInputs(decision) {
    if (!decision) return null;
    const common = { pickDay: state.pickDay };
    if (decision.id === 'candy-canes') {
      return {
        ...common,
        lineId: selectedLine(decision)?.shipmentLineId || '',
        sim: {
          qty: Number(state.simParams.qty) || 0,
          compare: Number(state.simParams.compare) || 0,
          availableDate: state.simParams.availableDate || '',
        },
        draft: {
          askQty: Number(state.draftParams.askQty) || 0,
          availableDate: state.draftParams.availableDate || '',
        },
      };
    }
    if (decision.id === 'gingerbread-hold') {
      return {
        ...common,
        weatherMode: state.weatherMode,
        hold: state.holdSim ? 'simulated' : 'baseline',
      };
    }
    return {
      ...common,
      policy: state.selectedPolicy,
      sensitivity: Number(state.sensitivity) || 0,
    };
  }

  function reviewHasDraft(id) {
    return Boolean(state.review.drafts[id] || (state.selectedId === id && state.draft));
  }

  function reviewCheckDecision(id, reason) {
    if (id === 'candy-canes') joint.seedChanged();
    const decision = reviewDecisionById(id);
    if (!decision) return false;
    const status = reviewStatus(id);
    if (status === 'needs_recheck') {
      if (reason) state.review.reasons[id] = reason;
      if (reviewHasDraft(id)) state.review.draftNeedsRegeneration[id] = true;
      return false;
    }
    if (status !== 'reviewed') return false;
    const reviewedInputs = state.review.reviewedInputs[id];
    if (!reviewedInputs) return false;
    if (JSON.stringify(reviewedInputs) !== JSON.stringify(reviewMaterialInputs(decision))) {
      state.review.statuses[id] = 'needs_recheck';
      state.review.reasons[id] = reason || 'The decision inputs changed.';
      if (reviewHasDraft(id)) state.review.draftNeedsRegeneration[id] = true;
      return true;
    }
    return false;
  }

  function reviewDowngradeAll(onlyId, reason) {
    REVIEW_STEPS.forEach((step) => {
      if (onlyId && step.id !== onlyId) return;
      if (reviewStatus(step.id) !== 'reviewed') return;
      state.review.statuses[step.id] = 'needs_recheck';
      state.review.reasons[step.id] = reason;
      if (reviewHasDraft(step.id)) state.review.draftNeedsRegeneration[step.id] = true;
    });
  }

  function reviewSnapshot(decision) {
    if (!decision) return null;
    if (decision.id === 'candy-canes') {
      const line = selectedLine(decision);
      const receipt = decision.receipt || {};
      const summary = state.sim?.result?.summary;
      return {
        kind: 'candy-canes',
        lineId: line?.shipmentLineId || '',
        po: line?.purchaseOrderId || line?.shipmentId || '—',
        eta: (line?.eta || '').slice(0, 10) || '—',
        committed: line?.committedDate || '—',
        supplier: line?.supplierName || '—',
        quantity: Number(line?.quantity) || 0,
        minAsk: receipt.minimumToClearAll,
        afterDelivery: state.data.situation.due - receipt.fullReady,
        blocked: Number(state.data?.situation?.blocked) || 0,
        sim: reviewSimCurrent(line) && summary ? {
          compare: Number(state.sim.compare) || 0,
          qty: Number(state.sim.qty) || 0,
          availableDate: state.sim.availableDate || '',
          comparisonReady: Number(summary.comparisonReady) || 0,
          simulatedReady: Number(summary.simulatedReady) || 0,
          entered: Number(summary.enteredCount) || 0,
          displaced: Number(summary.displacedCount) || 0,
        } : null,
        draftReady: state.draft?.kind === 'chase-message',
        draftEdited: !!state.draft?.edited,
        draftAskQty: Number(state.draft?.params?.askQty) || 0,
        draftAvailableDate: state.draft?.params?.availableDate || '',
      };
    }
    if (decision.id === 'gingerbread-hold') {
      const impact = decision.impact || [];
      const summary = state.holdSim?.summary;
      return {
        kind: 'gingerbread-hold',
        lotId: decision.lot?.lotId || '',
        itemName: decision.lot?.itemName || 'Gingerbread lot',
        quantity: Number(decision.lot?.quantity) || 0,
        baselineReady: Number(summary?.baselineReady ?? impact[0]?.value ?? 0),
        simulatedReady: Number(summary?.simulatedReady ?? impact[1]?.value ?? 0),
        reassigned: Number(summary?.reassignedCount ?? impact[2]?.value ?? 0),
        blocked: Number(summary?.blockedCount ?? impact[3]?.value ?? 0),
        affected: decision.evidence?.find((source) => source.type === 'order')?.label,
        simulated: !!state.holdSim,
        draftReady: state.draft?.kind === 'hold-notice',
        draftEdited: !!state.draft?.edited,
      };
    }
    const plans = decision.options || [];
    const plan = plans.find((row) => row.id === state.selectedPolicy) || plans.find((row) => row.recommended) || plans[0] || {};
    return {
      kind: 'policy',
      planId: plan.id || '',
      planName: plan.name || 'Promise-date',
      ready: Number(plan.ready) || 0,
      overdueDisplaced: Number(plan.overdueDisplaced) || 0,
      sensitivity: Number(state.sensitivity) || 0,
      draftReady: state.draft?.kind === 'policy-memo',
      draftEdited: !!state.draft?.edited,
    };
  }

  function reviewMarkReviewed(id) {
    const decision = reviewDecisionById(id);
    if (!decision) return;
    state.review.statuses[id] = 'reviewed';
    delete state.review.reasons[id];
    state.review.reviewedInputs[id] = reviewMaterialInputs(decision);
    state.review.snapshots[id] = reviewSnapshot(decision);
    if (state.sim) state.review.simResults[id] = state.sim;
    else delete state.review.simResults[id];
    if (state.holdSim) state.review.holdSims[id] = state.holdSim;
    else delete state.review.holdSims[id];
    delete state.review.draftNeedsRegeneration[id];
  }

  function reviewMarkDeferred(id) {
    if (!reviewDecisionById(id)) return;
    state.review.statuses[id] = 'deferred';
    delete state.review.reasons[id];
    delete state.review.reviewedInputs[id];
    delete state.review.snapshots[id];
    delete state.review.simResults[id];
    delete state.review.holdSims[id];
  }

  function reviewReopen(id) {
    if (!reviewDecisionById(id)) return;
    state.review.statuses[id] = 'pending';
    delete state.review.reasons[id];
    delete state.review.reviewedInputs[id];
    delete state.review.snapshots[id];
    delete state.review.simResults[id];
    delete state.review.holdSims[id];
  }

  function reviewRestoreInputs(id) {
    const decision = reviewDecisionById(id);
    const inputs = state.review.reviewedInputs[id];
    if (!decision || !inputs || reviewStatus(id) !== 'reviewed') return;
    if (decision.id === 'candy-canes') {
      if (inputs.lineId && (decision.options || []).some((row) => row.shipmentLineId === inputs.lineId)) {
        state.selectedLineId = inputs.lineId;
      }
      state.draftParams = {
        askQty: Number(inputs.draft?.askQty) || recommendedQty(decision),
        availableDate: inputs.draft?.availableDate || state.data?.context?.pickDay || '',
      };
      state.simParams = {
        qty: Number(inputs.sim?.qty) || recommendedQty(decision),
        compare: Number(inputs.sim?.compare) || 0,
        availableDate: inputs.sim?.availableDate || state.data?.context?.pickDay || '',
      };
      state.sim = state.review.simResults[id] || null;
      state.simError = null;
      state.simLoading = false;
      return;
    }
    if (decision.id === 'gingerbread-hold') {
      state.holdSim = state.review.holdSims[id] || null;
      state.holdError = null;
      state.holdLoading = false;
      return;
    }
    if ((decision.options || []).some((row) => row.id === inputs.policy)) state.selectedPolicy = inputs.policy;
    state.sensitivity = Number(inputs.sensitivity) || 0;
  }

  function reviewDraftCurrent(decision) {
    if (!decision || !state.draft) return false;
    if (state.draftLoading || state.draftError) return false;
    if (state.draft.kind !== artifactKind(decision)) return false;
    if (state.review.draftNeedsRegeneration[decision.id]) return false;
    return !draftStaleReason();
  }

  function reviewSimCurrent(line = selectedLine()) {
    if (!state.sim || !line) return false;
    return state.sim.lineId === line.shipmentLineId
      && Number(state.sim.qty) === Number(state.simParams.qty)
      && String(state.sim.availableDate) === String(state.simParams.availableDate)
      && Number(state.sim.compare ?? 1) === Number(state.simParams.compare ?? 1);
  }

  function reviewReviewedFacts(snapshot) {
    if (!snapshot) return [];
    if (snapshot.kind === 'candy-canes') {
      const facts = [
        snapshot.minAsk == null
          ? `${snapshot.supplier} ${formatInt(snapshot.quantity)}u line · ${formatInt(snapshot.afterDelivery)} still blocked after full delivery.`
          : `${snapshot.supplier} ${formatInt(snapshot.quantity)}u line · ${formatInt(snapshot.minAsk)}u needed to clear all ${formatInt(snapshot.blocked)} blocked orders.`,
      ];
      if (snapshot.sim) {
        facts.push(`Read-only what-if ${formatInt(snapshot.sim.qty)}u on ${snapshot.sim.availableDate}: ready ${formatInt(snapshot.sim.comparisonReady)} → ${formatInt(snapshot.sim.simulatedReady)}, ${formatInt(snapshot.sim.entered)} entered, ${formatInt(snapshot.sim.displaced)} displaced.`);
      }
      facts.push(snapshot.draftReady
        ? `Chase draft prepared for ${formatInt(snapshot.draftAskQty || 0)}u on ${snapshot.draftAvailableDate || '—'}${snapshot.draftEdited ? ' with manual edits' : ''}; not sent.`
        : 'No chase draft was attached to this review.');
      return facts;
    }
    if (snapshot.kind === 'gingerbread-hold') {
      return [
        `${snapshot.itemName} · lot ${snapshot.lotId || '—'} · ${formatInt(snapshot.quantity)}u. Floor inspection first; outdoor humidity is advisory only; no confirmed lot defect; no hold executed.`,
        `Conditional plan if QC confirms ${snapshot.simulated ? '(read-only simulation)' : '(plan baseline)'}: ready ${formatInt(snapshot.baselineReady)} → ${formatInt(snapshot.simulatedReady)}, ${formatInt(snapshot.reassigned)} reassigned and ${formatInt(snapshot.blocked)} blocked; no hold executed.`,
        snapshot.draftReady
          ? `Conditional hold notice prepared${snapshot.draftEdited ? ' with manual edits' : ''}; not sent.`
          : 'No hold notice was attached to this review.',
      ];
    }
    return [
      `${snapshot.planName} · ${formatInt(snapshot.ready)} ready · ${formatInt(snapshot.overdueDisplaced)} overdue promise${snapshot.overdueDisplaced === 1 ? '' : 's'} displaced${snapshot.sensitivity ? ` · +${formatInt(snapshot.sensitivity)}u sensitivity` : ''}.`,
      snapshot.draftReady
        ? `Policy memo prepared${snapshot.draftEdited ? ' with manual edits' : ''}; not sent. No plan was switched.`
        : 'No policy memo was attached to this review. No plan was switched.',
    ];
  }

  function reviewDeferredLine(id) {
    if (id === 'candy-canes') {
      const blocked = state.data?.situation?.blocked;
      return `Deferred; current queue retained${blocked != null ? ` (${formatInt(blocked)} blocked)` : ''}; no chase sent.`;
    }
    if (id === 'gingerbread-hold') {
      return 'Deferred; no hold. Floor inspection remains the next check; native stock unchanged.';
    }
    return 'Deferred; Promise-date baseline retained; no plan switched.';
  }

  function reviewPendingLine(id) {
    if (id === 'candy-canes') return 'Not reviewed; the current queue and no-chase baseline remain.';
    if (id === 'gingerbread-hold') return 'Not reviewed; no hold and floor inspection remains the next check.';
    return 'Not reviewed; Promise-date baseline remains in effect.';
  }

  function reviewSummarySignature() {
    return JSON.stringify({
      statuses: state.review.statuses,
      reasons: state.review.reasons,
      snapshots: state.review.snapshots,
      pickDay: state.pickDay,
      weatherMode: state.weatherMode,
    });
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
    state.simParams = { qty: null, compare: 0, availableDate: '' };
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
    const pickChanged = Boolean(state.pickDay && state.pickDay !== nextPick);
    const weatherChanged = Boolean(state.weatherMode && state.weatherMode !== nextWeather);
    const changed = pickChanged || weatherChanged;
    const resumeJoint = changed && joint.isOpen();
    const reviewSelection = state.review.active ? { id: state.selectedId, tab: state.workspaceTab } : null;
    if (changed) {
      joint.reset();
      if (pickChanged) {
        reviewDowngradeAll(null, 'Pick Day changed; re-check this decision against the new pinned snapshot.');
        state.review.reviewedInputs = {};
        state.review.simResults = {};
        state.review.holdSims = {};
      } else if (weatherChanged) {
        reviewDowngradeAll('gingerbread-hold', 'Weather basis changed; re-check the outdoor humidity advisory.');
        delete state.review.reviewedInputs['gingerbread-hold'];
        delete state.review.simResults['gingerbread-hold'];
        delete state.review.holdSims['gingerbread-hold'];
      }
      state.review.summaryOpen = false;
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
      if (reviewSelection && data.decisions.some((item) => item.id === reviewSelection.id)) {
        state.selectedId = reviewSelection.id;
        state.workspaceTab = 'decision';
        state.review.currentIndex = Math.max(0, REVIEW_STEPS.findIndex((step) => step.id === reviewSelection.id));
      }
      if (!state.selectedId || !data.decisions.some((item) => item.id === state.selectedId)) {
        state.selectedId = data.decisions.some((item) => item.id === 'candy-canes')
          ? 'candy-canes'
          : data.decisions[0]?.id || '';
      }
      if (!state.draft && state.review.drafts[state.selectedId]) restoreDraftForDecision(state.selectedId);
      const decision = selectedDecision();
      const optionIds = (decision?.options || []).map((item) => item.shipmentLineId);
      if (decision?.id === 'candy-canes' && (!state.selectedLineId || !optionIds.includes(state.selectedLineId))) {
        state.selectedLineId = decision.line?.shipmentLineId || '';
      }
      if (decision?.id === 'candy-canes' && decision.line) {
        state.draftParams = {
          askQty: state.draftParams.askQty || recommendedQty(decision),
          availableDate: state.draftParams.availableDate || data.context.pickDay,
        };
        state.simParams = {
          qty: state.simParams.qty || recommendedQty(decision),
          compare: state.simParams.compare ?? 0,
          availableDate: state.simParams.availableDate || data.context.pickDay,
        };
      }
    } catch (error) {
      if (isAbortError(error)) return;
      state.loading = false;
      state.error = error;
    }
    render();
    if (resumeJoint && state.data) await joint.open();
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
    els.queueHead.innerHTML = `
      <div class="today-queue-head">
        <div><span class="today-kicker">Priority queue</span><strong>Today's work</strong></div>
        <span class="today-queue-count">Loading…</span>
      </div>`;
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
    els.queueHead.innerHTML = `
      <div class="today-queue-head">
        <div><span class="today-kicker">Priority queue</span><strong>Today's work</strong></div>
        <span class="today-queue-count">Unavailable</span>
      </div>`;
    els.queueList.innerHTML = '';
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
    const valueOf = (label, fallback) => stats.find((row) => row.label === label)?.value ?? fallback;
    const ready = Number(valueOf('Ready', situation.ready)) || 0;
    const blocked = Number(valueOf('Blocked', situation.blocked)) || 0;
    const short = Number(valueOf('Units short', 0)) || 0;
    const otd = String(valueOf('Inbound OTD', '—'));
    const otdPct = Number.parseFloat(otd);
    const otdTone = Number.isFinite(otdPct) ? (otdPct < 58 ? 'is-danger' : otdPct < 63 ? 'is-warning' : 'is-positive') : '';
    const readyPct = situation.due ? ((ready / situation.due) * 100).toFixed(1) : '—';
    els.summary.innerHTML = `
      <div class="today-summary-main">
        <span class="today-date">${escapeHtml(data.greeting?.dayLabel || formatDateLabel(state.pickDay))}</span>
        <div class="today-summary-metrics">
          <span class="today-kpi">Ready <b>${formatInt(ready)}</b><small>/${formatInt(situation.due)} · ${readyPct}%</small></span>
          <span class="today-kpi">Blocked <b class="is-danger">${formatInt(blocked)}</b></span>
          ${data.situation.bottlenecks?.length > 1
            ? `<span class="today-kpi">Materials short <b class="is-warning">${formatInt(data.situation.bottlenecks.length)}</b></span>`
            : `<span class="today-kpi">Short <b class="is-warning">-${formatInt(short)}</b></span>`}
          <span class="today-kpi">OTD <b class="${otdTone}">${escapeHtml(otd)}</b></span>
        </div>
        <span class="today-readonly-note"><span class="today-readonly-dot" aria-hidden="true"></span>ERP read-only</span>
      </div>
    `;
  }

  function renderQueueHead() {
    const data = state.data;
    if (!data) return;
    if (state.review.active) {
      const counts = reviewCounts();
      const currentIndex = reviewCurrentIndex();
      els.queueHead.innerHTML = `
        <div class="today-review-head">
          <div class="today-review-head-copy">
            <span class="today-kicker">Morning Review</span>
            <strong>${escapeHtml(reviewProgressText())}</strong>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-action="review-exit">Exit</button>
        </div>
        <div class="today-review-progress" role="progressbar" aria-label="Morning review progress" aria-valuemin="0" aria-valuemax="3" aria-valuenow="${counts.reviewed}" aria-valuetext="${escapeHtml(reviewProgressText())}">
          ${REVIEW_STEPS.map((step, index) => {
            const status = reviewStatus(step.id);
            return `<span class="today-review-seg is-${status}${index === currentIndex ? ' is-current' : ''}" title="Step ${index + 1} · ${escapeHtml(step.label)} — ${escapeHtml(reviewStatusLabel(status))}"></span>`;
          }).join('')}
        </div>
      `;
      return;
    }
    const progress = reviewHasProgress();
    els.queueHead.innerHTML = `
      <div class="today-queue-head">
        <div>
          <strong>Today's work</strong>
        </div>
        <span class="today-queue-count">${formatInt(data.decisions.length)} priorities</span>
      </div>
      <button type="button" class="today-review-entry" data-action="review-start">
        <span class="today-review-entry-mark" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
        </span>
        <span class="today-review-entry-copy">
          <b>${progress ? 'Resume Review' : 'Start Morning Review'}</b>
          <small>${progress ? `${escapeHtml(reviewProgressText())}` : 'Review all three priorities'}</small>
        </span>
        <span class="today-review-entry-arrow" aria-hidden="true">→</span>
      </button>
    `;
  }

  function renderQueue() {
    const data = state.data;
    if (!data) return;
    renderQueueHead();
    els.joint.innerHTML = joint.entry();
    els.queueList.innerHTML = data.decisions
      .map((decision) => {
        const selected = !joint.isOpen() && decision.id === state.selectedId;
        const status = reviewStatus(decision.id);
        const stepIndex = REVIEW_STEPS.findIndex((step) => step.id === decision.id);
        return `
          <button type="button" class="today-queue-item${selected ? ' is-selected' : ''}${status !== 'pending' ? ` has-review-${status}` : ''}" data-decision-id="${escapeHtml(decision.id)}" aria-pressed="${selected}">
            <span class="today-queue-marker today-queue-marker-${escapeHtml(decision.priority)}" aria-hidden="true"></span>
            <span class="today-queue-copy">
              <span class="today-queue-top">
                ${state.review.active && stepIndex >= 0 ? `<span class="today-review-step-label">Step ${stepIndex + 1}</span>` : ''}
                ${priorityBadge(decision)}
                <span class="today-queue-side">
                  <span class="today-queue-impact" data-tone="${queueImpactTone(decision)}">${escapeHtml(queueImpact(decision))}</span>
                  ${status !== 'pending' ? `<span class="today-review-flag is-${status}">${escapeHtml(reviewStatusLabel(status))}</span>` : ''}
                </span>
              </span>
              <span class="today-queue-title">${decision.id === 'candy-canes' ? 'Follow up on Candy Canes' : escapeHtml(decision.title)}</span>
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
    const showSummary = state.review.started;
    const brief = getReviewMaterial('standup-brief');
    els.standup.innerHTML = `
      <div class="today-standup-head">
        <span class="today-standup-icon" aria-hidden="true">▤</span>
        <div><strong>Standup kit</strong><span>08:00 floor huddle</span></div>
        ${brief ? '' : artifact ? '<span class="today-standup-ready">Prepared</span>' : ''}
      </div>
      ${brief?.joint ? joint.summary() : ''}
      ${error ? `<div class="today-standup-error">${escapeHtml(error.message || 'The brief could not be prepared.')}</div>` : ''}
      <div class="today-standup-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-action="standup-copy" ${loading || brief?.previous != null || brief?.blocked || (brief && !brief.body) ? 'disabled' : ''}>${loading ? 'Preparing…' : 'Copy standup brief'}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-action="open-actions">Action Kit</button>
      </div>
      ${showSummary ? `
        <button type="button" class="today-review-summary-link" data-action="review-summary">
          <span class="today-review-summary-mark" aria-hidden="true">✓</span>
          <span class="today-review-summary-copy"><b>View Standup Summary</b><small>${reviewAllHandled() ? 'All 3 steps handled' : 'Review in progress'}</small></span>
          <span class="today-review-entry-arrow" aria-hidden="true">→</span>
        </button>` : ''}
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
    if (joint.isOpen()) return joint.render();
    els.workspace.classList.remove('jp-active', 'jp-pending');
    const decision = selectedDecision();
    if (!decision) {
      els.workspace.innerHTML = `<div class="today-empty">Select an item from the priority queue.</div>`;
      return;
    }
    renderQueue();
    renderStandup();
    if (state.review.active && state.review.summaryOpen) {
      els.workspace.classList.add('has-review-footer');
      els.workspace.innerHTML = `${renderReviewSummary()}${renderReviewFooter()}`;
      return;
    }
    const comparing = els.workspace.querySelector('.today-candidates')?.open;
    const tabs = workspaceTabs(decision);
    if (!tabs.some(([key]) => key === state.workspaceTab)) state.workspaceTab = 'decision';
    const data = state.data;
    const line = selectedLine(decision);
    const decisionReviewStatus = state.review.active ? reviewStatus(decision.id) : 'pending';
    const reviewReason = state.review.reasons[decision.id] || 'The inputs changed after this step was reviewed.';
    els.workspace.classList.toggle('has-review-footer', state.review.active);
    els.workspace.innerHTML = `
      <div class="today-ws-head">
        <div class="today-ws-copy">
          <div class="today-ws-top">${priorityBadge(decision)}<span class="today-ws-object">${escapeHtml(objectLabel(decision, data))}</span></div>
          <h2>${decision.id === 'candy-canes' && data.situation.bottlenecks?.length > 1
            ? `${formatInt(data.situation.blocked)} orders blocked across ${formatInt(data.situation.bottlenecks.length)} shortages`
            : decision.id === 'candy-canes'
            ? `${formatInt(data.situation.blocked)} orders waiting for ${escapeHtml(objectLabel(decision, data).replace(/\s*\(\d+ ct\)$/, ''))}`
            : escapeHtml(decision.title)}</h2>
        </div>
        <div class="today-ws-actions">
          ${state.review.active ? '' : '<button type="button" class="btn btn-secondary btn-sm" data-action="ask">Ask about this</button>'}
          ${decision.id === 'gingerbread-hold' ? '<button type="button" class="btn btn-secondary btn-sm" data-action="open-lot-hold-demo">Run lot hold demo</button>' : ''}
          ${state.workspaceTab === 'draft' || state.review.active ? '' : `<button type="button" class="btn btn-secondary btn-sm" data-action="primary">${escapeHtml(primaryLabel(decision))}</button>`}
        </div>
      </div>
      ${state.workspaceTab === 'decision' ? `<div class="today-hero">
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
      </div>` : ''}
      <div class="today-ws-tabs" role="tablist" aria-label="Decision workspace">
        ${tabs
          .map(
            ([key, label]) => `
            <button type="button" role="tab" class="today-ws-tab${state.workspaceTab === key ? ' is-active' : ''}" data-ws-tab="${key}" aria-selected="${state.workspaceTab === key}">${escapeHtml(label)}</button>`,
          )
          .join('')}
      </div>
      ${state.review.active && decisionReviewStatus === 'needs_recheck' ? `
        <div class="today-review-stale-banner" role="status">
          <span class="today-review-stale-mark" aria-hidden="true">!</span>
          <div class="today-review-stale-copy">
            <strong>Assumptions changed — re-check this step</strong>
            <span>${escapeHtml(reviewReason)}</span>
          </div>
          ${state.workspaceTab !== 'decision' ? '<button type="button" class="today-link" data-action="review-to-decision">Review decision →</button>' : ''}
        </div>` : ''}
      <div class="today-ws-body ${state.workspaceTab === 'draft' ? 'is-draft' : state.workspaceTab === 'decision' && decision.id === 'candy-canes' ? 'is-candy' : 'is-scroll'}">
        ${renderWorkspaceBody(decision, line)}
      </div>
      ${state.review.active ? renderReviewFooter() : ''}
    `;
    const candidates = els.workspace.querySelector('.today-candidates');
    if (comparing && candidates) candidates.open = true;
  }

  function reviewPrimaryAction(decision, status) {
    if (!decision) return { label: 'Next Step →', action: 'review-next' };
    if (status === 'reviewed') {
      const nextIndex = reviewNextUnresolved(reviewCurrentIndex());
      return nextIndex >= 0
        ? { label: 'Next Step →', action: 'review-next' }
        : { label: 'View Standup Summary →', action: 'review-summary' };
    }
    if (status === 'deferred') return { label: 'Reopen & Review →', action: 'review-reopen' };
    if (state.workspaceTab === 'draft') return reviewDraftPrimary(decision, status);
    if (decision.id === 'candy-canes') {
      if (state.simLoading) return { label: 'Calculating…', action: 'review-simulate', disabled: true };
      if (state.simError) return { label: 'Retry Impact Calculation', action: 'review-simulate' };
      if (reviewSimCurrent()) {
        return {
          label: status === 'needs_recheck' ? `Re-check draft for ${formatInt(state.sim.qty)} units →` : `Review draft for ${formatInt(state.sim.qty)} units →`,
          action: 'review-to-draft',
        };
      }
      return {
        label: status === 'needs_recheck' ? 'Recalculate & Review Impact' : 'Calculate & Review Impact',
        action: 'review-simulate',
      };
    }
    if (decision.id === 'gingerbread-hold') {
      return {
        label: status === 'needs_recheck' ? 'Re-check Hold Notice →' : 'Review Hold Notice →',
        action: 'review-to-draft',
      };
    }
    return {
      label: status === 'needs_recheck' ? 'Re-check Policy Memo →' : 'Review Policy Memo →',
      action: 'review-to-draft',
    };
  }

  function reviewDraftPrimary(decision, status) {
    if (state.draftLoading) return { label: 'Preparing Draft…', action: 'review-draft-regenerate', disabled: true };
    if (state.draftError) return { label: 'Retry Draft', action: 'review-draft-regenerate' };
    if (!state.draft) return { label: 'Prepare Draft', action: 'review-draft-generate' };
    if (!reviewDraftCurrent(decision)) {
      const label = decision.id === 'candy-canes'
        ? 'Regenerate Chase Draft'
        : decision.id === 'gingerbread-hold' ? 'Regenerate Hold Notice' : 'Regenerate Policy Memo';
      return {
        label: state.draftConfirmRegenerate ? 'Confirm Regenerate' : label,
        action: 'review-draft-regenerate',
      };
    }
    if (decision.id === 'policy') return { label: 'Confirm & View Standup Plan →', action: 'review-mark-summary' };
    const nextIndex = reviewNextUnresolved(reviewCurrentIndex());
    if (nextIndex < 0) return { label: 'Mark Reviewed & View Summary →', action: 'review-mark-summary' };
    return {
      label: `Mark Reviewed & Next (${nextIndex + 1}/3) →`,
      action: 'review-mark',
    };
  }

  function renderReviewFooter() {
    if (!state.review.active) return '';
    const counts = reviewCounts();
    if (state.review.summaryOpen) {
      const fromId = state.review.summaryFrom?.id || state.selectedId;
      const fromIndex = Math.max(0, REVIEW_STEPS.findIndex((step) => step.id === fromId));
      const complete = reviewAllHandled();
      return `
        <footer id="today-review-footer" class="today-review-footer is-summary" aria-label="Morning review summary actions">
          <div class="today-review-footer-left">
            <span class="today-review-summary-state${complete ? ' is-complete' : ''}">
              <span class="today-review-summary-state-mark" aria-hidden="true">${complete ? '✓' : '·'}</span>
              <b>${complete ? 'Morning review complete' : 'Morning review in progress'}</b>
              <span class="today-review-summary-counts">${counts.reviewed} reviewed${counts.deferred ? ` · ${counts.deferred} deferred` : ''}${counts.needs_recheck ? ` · ${counts.needs_recheck} needs re-check` : ''}</span>
            </span>
            <span class="today-review-no-erp">No ERP changes made</span>
          </div>
          <div class="today-review-footer-right">
            <button type="button" class="btn btn-secondary btn-sm" data-action="review-return">Return to Step ${fromIndex + 1}</button>
            <button type="button" class="btn btn-primary btn-sm today-review-primary" data-action="review-exit">Exit Review Mode</button>
          </div>
        </footer>`;
    }
    const decision = selectedDecision();
    if (!decision) return '';
    const index = reviewCurrentIndex();
    const status = reviewStatus(decision.id);
    const primary = reviewPrimaryAction(decision, status);
    const step = REVIEW_STEPS[index] || REVIEW_STEPS[0];
    return `
      <footer id="today-review-footer" class="today-review-footer" aria-label="Morning review step actions">
        <div class="today-review-footer-left">
          ${index > 0 ? '<button type="button" class="btn btn-ghost btn-sm" data-action="review-prev">← Prev</button>' : ''}
          <span class="today-review-step-copy"><b>Step ${index + 1} of 3</b><span>${escapeHtml(step.label)}</span></span>
          ${status === 'deferred'
            ? '<button type="button" class="btn btn-ghost btn-sm" data-action="review-reopen">Reopen</button>'
            : '<button type="button" class="btn btn-ghost btn-sm" data-action="review-defer">Defer</button>'}
        </div>
        <div class="today-review-footer-right">
          <button type="button" class="btn btn-secondary btn-sm today-review-ask" data-action="review-ask">Ask Partner</button>
          <button type="button" class="btn btn-primary btn-sm today-review-primary" data-action="${primary.action}" ${primary.disabled ? 'disabled' : ''}>${escapeHtml(primary.label)}</button>
        </div>
      </footer>`;
  }

  function renderReviewSummaryItem(id) {
    const decision = reviewDecisionById(id);
    if (!decision) return '';
    const index = reviewStepNumber(id) - 1;
    const status = reviewStatus(id);
    const reason = state.review.reasons[id] || 'The inputs changed after this step was reviewed.';
    const snapshot = state.review.snapshots[id];
    const facts = status === 'reviewed' && snapshot ? reviewReviewedFacts(snapshot) : [];
    const draftLabel = id === 'candy-canes' ? 'chase draft' : id === 'gingerbread-hold' ? 'hold notice' : 'policy memo';
    const openTab = status === 'reviewed' ? 'draft' : 'decision';
    const openLabel = status === 'reviewed' ? `Open ${draftLabel} →` : status === 'deferred' ? 'Reopen step →' : 'Open step →';
    return `
      <article class="today-review-item is-${status}">
        <div class="today-review-item-head">
          <span class="today-review-step-label">Step ${index + 1}</span>
          <strong>${escapeHtml(reviewStepLabel(id))}</strong>
          <span class="today-review-flag is-${status}">${escapeHtml(reviewStatusLabel(status))}</span>
        </div>
        ${status === 'reviewed'
          ? facts.map((fact) => `<p>${escapeHtml(fact)}</p>`).join('')
          : status === 'deferred'
            ? `<p>${escapeHtml(reviewDeferredLine(id))}</p>`
            : status === 'needs_recheck'
              ? `<p class="is-warning">Re-check required: ${escapeHtml(reason)}</p><p>Previous review is not presented as current.</p>`
              : `<p>${escapeHtml(reviewPendingLine(id))}</p>`}
        <div class="today-review-item-actions">
          <button type="button" class="today-link" data-action="review-open-item" data-review-id="${escapeHtml(id)}" data-review-tab="${openTab}">${openLabel}</button>
          ${status === 'reviewed' ? `<button type="button" class="today-link" data-action="review-open-item" data-review-id="${escapeHtml(id)}" data-review-tab="decision">Re-check decision</button>` : ''}
        </div>
      </article>`;
  }

  function renderReviewSummary() {
    const counts = reviewCounts();
    const reviewed = REVIEW_STEPS.filter((step) => reviewStatus(step.id) === 'reviewed');
    const deferred = REVIEW_STEPS.filter((step) => reviewStatus(step.id) === 'deferred');
    const unresolved = REVIEW_STEPS.filter((step) => ['needs_recheck', 'pending'].includes(reviewStatus(step.id)));
    const complete = reviewAllHandled();
    const brief = getReviewMaterial('standup-brief');
    return `
      <div class="today-review-summary-view">
        <header class="today-review-summary-head">
          <div class="today-review-summary-head-copy">
            <span class="today-kicker">Morning Review</span>
            <h2>Standup summary</h2>
            <div class="today-review-scope">
              <span>Drafts not sent</span><span>ERP unchanged</span>
            </div>
          </div>
          <span class="today-review-summary-badge${complete ? ' is-complete' : ''}">${complete ? 'Review complete' : 'Review in progress'}</span>
        </header>
        ${joint.summary()}
        <div class="today-review-summary-grid">
          <section class="today-review-summary-card today-review-decisions">
            <div class="today-review-summary-section">
              <div class="today-review-card-head"><h3>Reviewed decisions</h3><span>${counts.reviewed}</span></div>
              ${reviewed.length
                ? reviewed.map((step) => renderReviewSummaryItem(step.id)).join('')
                : '<p class="today-review-empty">No decisions reviewed yet.</p>'}
            </div>
            ${deferred.length ? `
              <div class="today-review-summary-section">
                <div class="today-review-card-head"><h3>Deferred</h3><span>${deferred.length}</span></div>
                ${deferred.map((step) => renderReviewSummaryItem(step.id)).join('')}
              </div>` : ''}
            ${unresolved.length ? `
              <div class="today-review-summary-section">
                <div class="today-review-card-head"><h3>Needs re-check / pending</h3><span>${unresolved.length}</span></div>
                ${unresolved.map((step) => renderReviewSummaryItem(step.id)).join('')}
              </div>` : ''}
          </section>
          <section class="today-review-summary-card today-review-brief-card">
            <div class="today-review-card-head today-review-brief-head">
              <div>
                <h3>8:00 AM Standup Brief</h3>
                <span>${brief.joint ? tr('Joint plan · verified inputs', '联合方案 · 已校验输入') : 'Editable draft · generated from the pinned snapshot'}</span>
              </div>
              <span class="today-draft-status">Draft · not sent</span>
            </div>
            <textarea class="today-review-brief" id="today-review-brief" spellcheck="true" aria-label="Standup brief" ${brief.joint || brief.previous != null ? 'readonly' : ''}>${escapeHtml(brief.blocked || brief.body)}</textarea>
            ${brief.previous != null ? `
              <div class="today-review-stale-banner is-inline">
                <span class="today-review-stale-mark" aria-hidden="true">!</span>
                <div class="today-review-stale-copy">
                  <strong>Review status changed after this brief was edited.</strong>
                  <span>Current preview only. Regenerate before sharing.</span>
                  <details><summary>Previous edits · out of date</summary><pre>${escapeHtml(brief.previous)}</pre></details>
                </div>
              </div>` : ''}
            <div class="today-review-brief-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-action="review-summary-copy" ${brief.previous != null || !brief.body ? 'disabled' : ''}>Copy Standup Brief</button>
              <button type="button" class="btn btn-secondary btn-sm" data-action="review-summary-actions">Open in Action Kit</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="review-summary-regenerate" ${brief.joint ? 'hidden' : ''}>${brief.previous != null ? 'Regenerate brief' : 'Reset to generated'}</button>
            </div>
            <p class="today-review-boundary">Read-only review. Drafts are not sent; ERP and SCO stock are unchanged.</p>
          </section>
        </div>
      </div>`;
  }

  function impactCells(decision, data, line) {
    if (decision.id === 'candy-canes') {
      const receipt = decision.receipt || {};
      const rate = (decision.options || []).find((item) => item.shipmentLineId === line?.shipmentLineId)?.otdRate ?? line?.otdRate;
      const fullReady = receipt.fullReady ?? data.situation.ready;
      const remaining = data.situation.due - fullReady;
      return [
        { label: 'Ready', parts: [{ text: `${formatInt(data.situation.ready)} → ` }, { text: formatInt(fullReady), tone: fullReady > data.situation.ready ? 'positive' : '' }], detail: receipt.minimumToClearAll == null ? 'if the full line lands' : `if ${formatInt(receipt.minimumToClearAll)} arrive by pick day` },
        { label: 'Blocked', parts: [{ text: `${formatInt(data.situation.blocked)} → ` }, { text: formatInt(remaining), tone: remaining ? 'warn' : 'positive' }], detail: 'orders' },
        receipt.minimumToClearAll == null
          ? { label: 'Material gap', value: `${formatInt(receipt.recommendedQty)} units`, detail: 'Candy Canes only' }
          : { label: 'Minimum ask', value: `${formatInt(receipt.minimumToClearAll)} units`, detail: 'clears all blocked orders' },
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
    if (decision.id === 'candy-canes') {
      const recommended = decision.line;
      const rate = (decision.options || []).find((item) => item.shipmentLineId === recommended?.shipmentLineId)?.otdRate;
      const usingOther = line && recommended && line.shipmentLineId !== recommended.shipmentLineId;
      return `
        <div class="today-recommendation">
          <div class="today-rec-copy">
            <span class="today-rec-label">Recommended follow-up</span>
            <strong>Ask ${escapeHtml(recommended?.supplierName || '—')} for ${formatInt(decision.receipt.recommendedQty)} units</strong>
            ${decision.receipt.minimumToClearAll == null ? `<span>${escapeHtml(decision.receipt.scenarios.at(-1).note)}</span>
            ${data.situation.bottlenecks.filter(row => row.itemId !== recommended.itemId).map(row =>
              `<span>${escapeHtml(row.itemName)} · ${formatInt(row.shortfall)} units short</span>`).join('')}` : ''}
            <span>${formatInt(recommended?.quantity ?? 0)} units in transit · ETA ${escapeHtml((recommended?.eta || '').slice(0, 10) || '—')} · ${formatRate(rate)}% on time</span>
            ${usingOther ? `<span class="today-rec-selected">Draft and simulation now use ${escapeHtml(line.supplierName)} ${formatInt(line.quantity)} units. <button type="button" class="today-link" data-action="reset-line">Use recommended</button></span>` : ''}
          </div>
          <button type="button" class="today-link" data-action="compare-lines">Compare lines →</button>
        </div>
      `;
    }
    if (decision.id === 'gingerbread-hold') {
      return `
        <div class="today-recommendation">
          <div class="today-rec-copy">
            <span class="today-rec-label">Recommendation</span>
            <strong>Inspect the lot before placing a hold</strong>
            <span>Outdoor humidity is a warning. No defect is confirmed and no hold has been placed.</span>
          </div>
        </div>
      `;
    }
    return `
      <div class="today-recommendation">
        <div class="today-rec-copy">
          <span class="today-rec-label">Recommendation</span>
          <strong>Keep promise-date priority</strong>
          <span>For more orders, compare the protected plan before switching priorities.</span>
        </div>
      </div>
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
    const target = receipt.target?.orderId === line?.targetOrderId ? receipt.target : null;
    return `
      <div class="today-block today-whatif">
        <div class="today-block-head">
          <h3>Test a delivery</h3>
          <span>${escapeHtml(line.supplierName)} · ${escapeHtml(line.shipmentLineId.slice(0, 8))}</span>
        </div>
        <div class="today-whatif-controls">
          <div class="today-whatif-field">
            <label for="today-sim-qty">Units to test</label>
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
          </div>
          <div class="today-whatif-field">
            <label for="today-sim-compare">Compare with</label>
            <select class="select-input" id="today-sim-compare">
              <option value="0"${state.simParams.compare === 0 ? ' selected' : ''}>No receipt</option>
              <option value="1"${state.simParams.compare === 1 ? ' selected' : ''}>1 unit</option>
            </select>
          </div>
          <div class="today-whatif-action">
            <button type="button" class="btn btn-primary btn-sm" data-action="simulate" ${state.simLoading ? 'disabled' : ''}>${state.simLoading ? 'Calculating…' : 'Calculate impact'}</button>
            <span class="cell-secondary">Simulation only</span>
          </div>
        </div>
        ${target ? `<p class="today-test-target">
          <strong>#${formatInt(target.rank)} ${escapeHtml(target.customerName)}</strong> · due ${escapeHtml(target.committedShipDate)}
          ${line.minimumQualifiedQty != null ? `<span> · ${formatInt(line.minimumQualifiedQty)} ${line.minimumQualifiedQty === 1 ? 'unit' : 'units'} needed by pick day</span>` : ''}
          ${line.minimumQualifiedQty === 2 && line.quantity >= 2 ? `<button type="button" class="today-link" data-action="test-order" ${state.simLoading ? 'disabled' : ''}>${tr(`Test order #${formatInt(target.rank)} · 1 vs 2 units`, `试算订单 #${formatInt(target.rank)} · 1 份与 2 份对比`)}</button>` : ''}
        </p>` : ''}
        ${renderSimResult(decision, line)}
      </div>

      <button type="button" class="today-joint-prompt" data-action="joint-open">
        <span>What if the gingerbread lot is also held?</span>
        <b>Plan together →</b>
      </button>

      <details class="today-block today-candidates">
        <summary>Compare ${formatInt(options.length)} supply lines</summary>
        <div class="today-block-head">
          <h3>Candidate lines</h3>
          <div class="today-rank" role="group" aria-label="Candidate line sorting">
            <span>Rank by</span>
            ${RANK_BASES.map(([key, label]) => `<button type="button" class="today-rank-btn${state.rankBasis === key ? ' is-active' : ''}" data-rank-basis="${key}" aria-pressed="${state.rankBasis === key}">${escapeHtml(label)}</button>`).join('')}
          </div>
        </div>
        <div class="today-union">Each line can cover the same ${formatInt(state.data.situation.blocked)} blocked orders. Count each order once.</div>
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
        <p class="today-note">Selecting a line updates the simulation and draft. The recommendation stays fixed.</p>
      </details>

      <div class="today-block">
        <details class="today-why-details">
          <summary>Why this recommendation</summary>
          <p class="today-note">${escapeHtml(decision.lineBasisShort || decision.recommendationDetail)}</p>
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
      return '';
    }
    const result = state.sim.result;
    const summary = result.summary || {};
    const swap = result.enteredOrders?.length === 1 && result.displacedOrders?.length === 1
      ? `Same total. #${result.enteredOrders[0].rank} replaces #${result.displacedOrders[0].rank}.` : '';
    const rows = [
      ...(result.enteredOrders || []).map((row) => ({ ...row, effect: 'entered' })),
      ...(result.displacedOrders || []).map((row) => ({ ...row, effect: 'displaced' })),
    ].sort((left, right) => (left.rank ?? 9999) - (right.rank ?? 9999));
    return `
      <div class="today-sim-result" role="status">
        ${simQty() < decision.receipt.minimumToClearAll ? `<p class="today-partial">Partial receipt · ${formatInt(simQty())} of ${formatInt(decision.receipt.minimumToClearAll)} units needed to clear all blocked orders.</p>` : ''}
        <div class="today-sim-metrics">
          <div><span>Ready</span><strong class="${summary.simulatedReady > summary.comparisonReady ? 'is-positive' : ''}">${formatInt(summary.comparisonReady)} → ${formatInt(summary.simulatedReady)}</strong></div>
          <div><span>Entered</span><strong class="${summary.enteredCount > 0 ? 'is-positive' : ''}">${formatInt(summary.enteredCount)}</strong></div>
          <div><span>Displaced</span><strong class="${summary.displacedCount > 0 ? 'is-warning' : ''}">${formatInt(summary.displacedCount)}</strong></div>
          <div><span>Target</span><strong><span class="today-target-pill ${result.target?.ready ? 'is-positive' : 'is-danger'}">${result.target?.ready ? 'Ready' : 'Blocked'}</span></strong><small>${result.target?.minimumQualifiedQty != null ? `minimum ${formatInt(result.target.minimumQualifiedQty)} units` : ''}</small></div>
        </div>
        <p class="today-sim-note">${escapeHtml(swap || result.swapNote || summary.note || '')} Stock is unchanged.</p>
        ${state.sim.availableDate > state.data.context.pickDay ? `<p class="today-note is-warning">This receipt becomes available after the pick day; the pick-day queue is unchanged. Use it to test delayed arrival.</p>` : ''}
        <div class="today-sim-foot">
          ${rows.length
            ? `<details class="today-sim-orders">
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
          ${state.review.active && reviewStatus('candy-canes') === 'pending' ? '' :
            '<button type="button" class="btn btn-secondary btn-sm" data-action="sim-use-draft">Use these assumptions in the chase draft</button>'}
        </div>
      </div>
    `;
  }

  function renderHoldDecision(decision) {
    const lot = decision.lot || {};
    const hold = state.holdSim;
    const blocked = hold?.blockedOrders || [];
    return `
      <div class="today-block today-hold">
        <div class="today-block-head">
          <h3>Conditional hold simulation</h3>
          <span>Only if inspection confirms a defect</span>
        </div>
        <div class="today-hold-facts">
          <div><span>Lot</span><strong class="mono">${escapeHtml(lot.lotId || '—')}</strong></div>
          <div><span>Item</span><strong>${escapeHtml(lot.itemName || '—')}</strong></div>
          <div><span>Quantity</span><strong class="mono">${formatInt(lot.quantity ?? 0)} units</strong></div>
          <div><span>Expires</span><strong class="mono">${escapeHtml(lot.expirationDate || '—')}</strong></div>
        </div>
        ${state.holdLoading ? `<div class="today-loading-panel today-whatif-loading"><span class="today-loading-dot"></span><span>Recalculating lot allocation…</span></div>` : ''}
        ${state.holdError ? renderErrorBanner({ title: 'The lot hold simulation could not be calculated', error: state.holdError, retryAction: 'today-hold-retry' }) : ''}
        <p class="today-note">This tests the hold alone. If a delivery also arrives, <button type="button" class="today-link" data-action="joint-open">check both events together →</button></p>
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
        <div class="today-block-head">
          <h3>Plan comparison</h3>
          <span>Same pinned snapshot · click a plan to inspect entered and displaced orders</span>
        </div>
        <div class="today-table-wrap">
          <table class="today-table today-policy-table">
            <thead><tr><th>Plan</th><th class="num">Ready</th><th class="num">Net</th><th class="num">Entered</th><th class="num">Displaced</th><th class="num">Overdue displaced</th></tr></thead>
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
    if (!state.draft) return '';
    if (state.draft.pickDay && state.draft.pickDay !== state.pickDay) return 'The draft was generated for a different Pick Day.';
    if (state.draft.kind === 'hold-notice' && state.draft.weatherMode && state.draft.weatherMode !== state.weatherMode) return 'The draft was generated under a different weather basis.';
    if (state.draft.kind === 'policy-memo') {
      if (state.draft.policyId !== state.selectedPolicy) return 'The selected fulfillment policy changed.';
      if (Number(state.draft.sensitivity) !== Number(state.sensitivity)) return 'The extra stock sensitivity changed.';
    }
    if (state.draft.kind !== 'chase-message') return '';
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
    const reviewStale = Boolean(state.review.draftNeedsRegeneration[decision.id]);
    const locked = stale || reviewStale || (state.review.started && reviewStatus(decision.id) !== 'reviewed');
    return `
      <div class="today-draft-layout">
        <div class="today-draft-main">
          <div class="today-draft-toolbar">
            <span class="today-draft-status">Draft · not sent</span>
            <div class="today-draft-actions">
              <button type="button" class="btn btn-ghost btn-xs" data-action="draft-reset">${state.draftConfirmRegenerate ? 'Confirm regenerate' : 'Regenerate'}</button>
              <button type="button" class="btn btn-ghost btn-xs" data-action="draft-download" ${locked ? 'disabled' : ''}>Download .md</button>
              <button type="button" class="btn btn-primary btn-xs" data-action="draft-copy" ${locked ? 'disabled' : ''}>Copy</button>
            </div>
          </div>
          ${isChase && !stale && !reviewStale && decision.receipt.minimumToClearAll == null
            ? `<p class="today-partial">${tr(
              `Internal only · Even a full delivery leaves ${formatInt(state.data.situation.due - decision.receipt.fullReady)} orders blocked.`,
              `仅供内部复核 · 即使整条供应线到货，仍有 ${formatInt(state.data.situation.due - decision.receipt.fullReady)} 单受阻。`)}</p>` : ''}
          ${isChase && !stale && !reviewStale && draft.params.askQty < decision.receipt.minimumToClearAll
            ? `<p class="today-partial">Partial request · ${formatInt(draft.params.askQty)} of ${formatInt(decision.receipt.minimumToClearAll)} units needed to clear all blocked orders.</p>` : ''}
          ${locked && !stale && !reviewStale ? '<p class="today-note">Mark this step reviewed to enable copying and downloading.</p>' : ''}
          ${stale || reviewStale ? `<div class="today-draft-stale ${draft.edited ? 'is-edited' : ''}">
            <strong>${reviewStale ? 'The assumptions changed after this draft was prepared.' : draft.edited ? 'Manual edits may not match the latest assumptions.' : 'The assumptions changed since this draft was generated.'}</strong>
            <span>${reviewStale && draft.edited ? 'Your manual edits are preserved. ' : ''}${stale ? escapeHtml(stale) + ' ' : ''}Regenerating replaces the current text${draft.edited ? ' and your manual edits' : ''}.</span>
            <button type="button" class="btn btn-secondary btn-xs" data-action="draft-regenerate">${state.draftConfirmRegenerate ? 'Confirm regenerate' : 'Regenerate draft'}</button>
          </div>` : ''}
          ${
            isChase
              ? `<div class="today-draft-fields">
                  <label>To <input class="text-input" id="today-draft-to" value="${escapeHtml(draft.to)}"></label>
                  <label>Subject <textarea class="text-input" rows="2" id="today-draft-subject">${escapeHtml(draft.subject)}</textarea></label>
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
                  <input class="text-input" type="number" id="today-draft-qty" min="1" max="${formatInt(line?.quantity ?? 1)}" value="${formatInt(state.draftParams.askQty ?? recommendedQty(decision))}">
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
              : `<h3>${decision.id === 'gingerbread-hold' ? 'Hold plan facts' : 'Policy memo facts'}</h3>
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
      <div class="today-rec-evidence"><span>Verified evidence</span>${mainEvidence(decision, line).map((item) => evidenceChip(item)).join('')}</div>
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
        ${decision.id !== 'candy-canes' ? `<h3>Why this recommendation</h3>
        <ul class="today-why">${(decision.why || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
        <h3>Assumptions and boundary</h3>
        <ul class="today-why">
          ${assumptions.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          <li>${escapeHtml(boundary)}</li>
        </ul>
      </div>
    `;
  }

  function goToReviewStep(index, { tab = 'decision' } = {}) {
    const step = REVIEW_STEPS[index];
    if (!step) return;
    const changedDecision = state.selectedId !== step.id;
    if (changedDecision) rememberDraft();
    state.selectedId = step.id;
    state.review.currentIndex = index;
    state.workspaceTab = tab;
    state.review.summaryOpen = false;
    if (changedDecision) {
      state.draft = null;
      state.draftError = null;
      state.draftLoading = false;
      state.draftConfirmRegenerate = false;
      state.sim = null;
      state.simError = null;
      state.simLoading = false;
      state.holdSim = null;
      state.holdError = null;
      state.holdLoading = false;
      reviewRestoreInputs(step.id);
      restoreDraftForDecision(step.id);
    }
    renderQueue();
    renderStandup();
    renderWorkspace();
    if (tab === 'draft') ensureDraft();
  }

  function startReview() {
    state.review.started = true;
    state.review.active = true;
    state.review.summaryOpen = false;
    if (reviewAllHandled()) {
      openReviewSummary();
      return;
    }
    const nextIndex = reviewFirstUnresolved();
    goToReviewStep(nextIndex >= 0 ? nextIndex : 0, { tab: 'decision' });
  }

  function exitReview() {
    const from = state.review.summaryOpen ? state.review.summaryFrom : null;
    if (from?.id && REVIEW_STEPS.some((step) => step.id === from.id)) {
      rememberDraft();
      state.selectedId = from.id;
      state.review.currentIndex = Math.max(0, REVIEW_STEPS.findIndex((step) => step.id === from.id));
      state.workspaceTab = from.tab === 'draft' ? 'draft' : 'decision';
      restoreDraftForDecision(from.id);
    }
    state.review.active = false;
    state.review.summaryOpen = false;
    renderQueue();
    renderStandup();
    renderWorkspace();
    if (state.workspaceTab === 'draft') ensureDraft();
  }

  // The review owns one handoff. Never append a default recommendation to the
  // operator's decisions, or hand an earlier edit to another view as current.
  function buildReviewBrief() {
    const { due, ready, blocked } = state.data.situation;
    const counts = reviewCounts();
    const lines = [
      `08:00 Standup · ${state.pickDay} · Morning Review`,
      `${reviewProgressText()}${counts.pending ? ` · ${counts.pending} pending` : ''}`,
      `${due} due · ${ready} ready · ${blocked} blocked · ERP snapshot ${state.data.context.snapshotDate}`,
      'Separate scenarios. Check the joint plan if both the receipt and the hold occur.',
    ];
    for (const step of REVIEW_STEPS) {
      const status = reviewStatus(step.id);
      const snapshot = state.review.snapshots[step.id];
      lines.push('');
      if (status !== 'reviewed' || !snapshot) {
        const reason = status === 'deferred' ? reviewDeferredLine(step.id)
          : status === 'needs_recheck' ? state.review.reasons[step.id] : reviewPendingLine(step.id);
        lines.push(`${step.label} — ${reviewStatusLabel(status)}. ${reason}`);
        continue;
      }
      if (step.id === 'candy-canes') {
        lines.push(
          `Procurement · ${snapshot.supplier} · ${snapshot.quantity}u line`,
          `PO ${snapshot.po} · ETA ${snapshot.eta} · committed ${snapshot.committed}`,
          snapshot.minAsk == null
            ? `Confirm ${snapshot.draftAskQty}u for ${snapshot.draftAvailableDate}. Even full delivery by ${state.pickDay} leaves ${snapshot.afterDelivery} orders blocked.`
            : `${snapshot.draftAskQty < snapshot.minAsk ? 'Partial request · ' : ''}Confirm ${snapshot.draftAskQty}u for ${snapshot.draftAvailableDate}. Clearing all ${snapshot.blocked} blocked orders requires ${snapshot.minAsk}u by ${state.pickDay}.`,
        );
        if (snapshot.sim) {
          const sim = snapshot.sim;
          lines.push(`What-if ${sim.qty}u vs ${sim.compare}u · ${sim.comparisonReady} → ${sim.simulatedReady} ready · ${sim.entered} entered · ${sim.displaced} displaced.`);
        }
      } else if (step.id === 'gingerbread-hold') {
        lines.push(
          `Quality · Inspect ${snapshot.itemName} on the floor by 08:30. Outdoor humidity is advisory.`,
          `Hold alone · Only if QC confirms a defect, hold ${snapshot.quantity}u from lot ${snapshot.lotId}. ${snapshot.baselineReady} → ${snapshot.simulatedReady} ready · ${snapshot.reassigned} reassigned · ${snapshot.blocked} blocked.`,
        );
        if (snapshot.affected) lines.push(`Customer service · If held, contact ${snapshot.affected}.`);
      } else {
        lines.push(`Picking · ${reviewReviewedFacts(snapshot)[0]} No plan was switched.`);
      }
    }
    lines.push('', 'Draft only · No messages sent, stock held or ERP records changed.');
    return lines.join('\n');
  }

  function getReviewMaterial(kind) {
    const combined = joint?.material(kind);
    if (combined) return combined;
    const step = REVIEW_STEPS.find((row) => artifactKind(row) === kind);
    if (!state.review.started || (!step && kind !== 'standup-brief')) return null;
    if (!state.data || state.pickDay !== getPickDay() || state.weatherMode !== getWeatherMode()) {
      return { blocked: 'Open Today to refresh the review for this Pick Day and weather basis.' };
    }
    const review = state.review;
    if (step) {
      const draft = review.drafts[step.id];
      const status = reviewStatus(step.id);
      if (status !== 'reviewed' || !draft || review.draftNeedsRegeneration[step.id]) {
        return { blocked: `${reviewStatusLabel(status)} · Review this step in Today before handing it off.` };
      }
      return { artifact: draft.artifact, edited: draft.edited, body: draftText(draft), reviewedDraft: true };
    }
    const signature = reviewSummarySignature();
    if (review.brief?.signature !== signature) {
      const previous = review.brief?.edited ? review.brief.body : review.brief?.previous;
      const sources = REVIEW_STEPS.filter(({ id }) => reviewStatus(id) === 'reviewed')
        .flatMap(({ id }) => review.drafts[id]?.artifact.sources || []);
      review.brief = {
        signature, previous, edited: false, body: buildReviewBrief(),
        artifact: {
          kind, title: '08:00 Standup · Morning Review', filename: `holiday-rush-standup-${state.pickDay}.md`,
          generatedAt: new Date().toISOString(), scenario: state.data.scenario, sources,
        },
      };
    }
    return review.brief;
  }

  function openReviewSummary() {
    state.review.started = true;
    state.review.active = true;
    state.review.summaryFrom = {
      id: state.selectedId,
      tab: state.workspaceTab === 'draft' ? 'draft' : 'decision',
    };
    state.review.summaryOpen = true;
    renderQueue();
    renderStandup();
    renderWorkspace();
  }

  function regenerateReviewBrief() {
    const brief = getReviewMaterial('standup-brief');
    if (!brief || brief.blocked || brief.joint) return;
    const message = document.documentElement.lang === 'zh-CN'
      ? '用本次复核结果替换手工编辑的内容？'
      : 'Replace your manual edits with the current review?';
    if ((brief.edited || brief.previous != null) && !window.confirm(message)) return;
    state.review.brief = null;
    renderStandup();
    renderWorkspace();
  }

  async function copyReviewBrief(action) {
    const brief = getReviewMaterial('standup-brief');
    if (!brief?.body || brief.previous != null || brief.blocked) return;
    const button = panel.querySelector(`[data-action="${action}"]`);
    if (await copyText(brief.body) && button?.isConnected) {
      const label = button.textContent;
      button.textContent = 'Copied';
      window.setTimeout(() => { if (button.isConnected) button.textContent = label; }, 1600);
    }
  }

  function refreshReviewChrome() {
    renderQueue();
    renderStandup();
    if (!state.review.active || state.review.summaryOpen) return;
    const footer = els.workspace.querySelector('.today-review-footer');
    if (footer) footer.outerHTML = renderReviewFooter();
  }

  function simQty() {
    return Number(state.simParams.qty) || 0;
  }

  function rememberDraft() {
    if (state.selectedId && state.draft) state.review.drafts[state.selectedId] = state.draft;
  }

  function restoreDraftForDecision(id) {
    state.draft = state.review.drafts[id] || null;
    state.draftError = null;
    state.draftLoading = false;
    state.draftConfirmRegenerate = false;
  }

  function ensureDraft(force = false) {
    const decision = selectedDecision();
    if (!decision) return;
    const kind = artifactKind(decision);
    if (!kind) return;
    const line = selectedLine(decision);
    const lineId = line?.shipmentLineId || '';
    if (!force && !state.draft && state.review.drafts[decision.id]) {
      restoreDraftForDecision(decision.id);
      if (state.workspaceTab === 'draft') renderWorkspace();
    }
    if (!force && state.draft && state.draft.kind !== kind) state.draft = null;
    if (!force && state.draft) {
      const needsRegeneration = Boolean(state.review.draftNeedsRegeneration[decision.id]);
      if (state.draft.kind === kind && (state.draft.edited || needsRegeneration)) return;
      if (state.draft.kind === kind && state.draft.lineId === lineId && !draftStaleReason()) return;
    }
    if (state.draftLoading) return;
    loadDraft(kind, line, force);
  }

  async function loadDraft(kind, line, force = false) {
    const decision = selectedDecision();
    if (!decision) return;
    const requestPickDay = state.pickDay;
    const requestWeatherMode = state.weatherMode;
    const requestPolicy = state.selectedPolicy;
    const requestSensitivity = Number(state.sensitivity) || 0;
    state.draftLoading = true;
    state.draftError = null;
    renderWorkspace();
    try {
      const params = {};
      if (decision.id === 'candy-canes' && line) {
        params.lineId = line.shipmentLineId;
        const requested = Number(state.draftParams.askQty || recommendedQty(decision));
        params.askQty = Math.max(1, Math.min(Math.trunc(requested), Number(line.quantity) || 1));
        params.availableDate = state.draftParams.availableDate || state.data.context.pickDay;
      }
      const artifact = await fetchPartnerArtifact({
        kind,
        params,
        pickDay: requestPickDay,
        weatherMode: requestWeatherMode,
      }, 'today-artifact');
      const parsed = parseChaseArtifact(artifact);
      const nextDraft = {
        kind,
        artifact,
        lineId: line?.shipmentLineId || '',
        params,
        to: parsed.to,
        subject: parsed.subject,
        body: kind === 'chase-message' ? parsed.body : String(artifact.body || ''),
        edited: false,
        pickDay: requestPickDay,
        weatherMode: requestWeatherMode,
        policyId: decision.id === 'policy' ? requestPolicy : '',
        sensitivity: decision.id === 'policy' ? requestSensitivity : 0,
      };
      state.review.drafts[decision.id] = nextDraft;
      delete state.review.draftNeedsRegeneration[decision.id];
      if (selectedDecision()?.id === decision.id && state.pickDay === requestPickDay && state.weatherMode === requestWeatherMode) {
        state.draft = nextDraft;
        state.draftConfirmRegenerate = false;
      }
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
    reviewCheckDecision('candy-canes', 'Simulation assumptions changed; recalculate and re-check.');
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
      joint.seedChanged();
      state.simLoading = false;
    } catch (error) {
      state.simLoading = false;
      state.simError = error;
    }
    renderWorkspace();
    panel.querySelector('.today-sim-result')?.scrollIntoView({ block: 'nearest' });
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
      reviewCheckDecision('gingerbread-hold', 'Hold simulation changed; re-check the conditional plan.');
    } catch (error) {
      state.holdLoading = false;
      state.holdError = error;
    }
    renderWorkspace();
  }

  async function copyStandup() {
    if (state.review.started || joint.isLinked()) return copyReviewBrief('standup-copy');
    if (state.standup.loading) return;
    const params = getChaseContext() || {};
    const day = state.pickDay;
    const mode = state.weatherMode;
    state.standup.loading = true;
    state.standup.error = null;
    renderStandup();
    try {
      const artifact = await fetchPartnerArtifact({
        kind: 'standup-brief',
        params, pickDay: day, weatherMode: mode,
      }, 'today-standup');
      if (state.pickDay !== day || state.weatherMode !== mode) return;
      if (state.review.started || JSON.stringify(params) !== JSON.stringify(getChaseContext() || {})) {
        state.standup.loading = false;
        renderStandup();
        return;
      }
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
    if (joint.isOpen() || (joint.isLinked() && state.review.summaryOpen)) return joint.focus();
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
          `No confirmed quality defect; outdoor humidity is advisory only; the hold is a conditional read-only plan and has not been executed. Current simulation for ${decision.lot?.itemId || 'the lot'}: `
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
    const decision = reviewDecisionById('candy-canes');
    const line = selectedLine(decision);
    if (!line) return null;
    return {
      lineId: line.shipmentLineId,
      askQty: Number(state.draftParams.askQty || recommendedQty(decision)),
      availableDate: state.draftParams.availableDate || state.data?.context?.pickDay || state.pickDay,
    };
  }

  function focusRoute(route) {
    if (!route || !state.data) return;
    if (route.tab === 'joint') return joint.open();
    joint.leave();
    const decisionId = route.decision;
    if (decisionId && state.data.decisions.some((item) => item.id === decisionId)) {
      rememberDraft();
      if (state.selectedId !== decisionId) {
        state.sim = null;
        state.holdSim = null;
        state.selectedId = decisionId;
        reviewRestoreInputs(decisionId);
      }
      restoreDraftForDecision(decisionId);
      if (state.review.active) {
        state.review.summaryOpen = false;
        state.review.currentIndex = Math.max(0, REVIEW_STEPS.findIndex((step) => step.id === decisionId));
      }
    }
    if (route.line) {
      const decision = selectedDecision();
      if (decision?.id === 'candy-canes' && (decision.options || []).some((row) => row.shipmentLineId === route.line)) {
        if (state.selectedLineId !== route.line) state.sim = null;
        state.selectedLineId = route.line;
        reviewCheckDecision('candy-canes', 'Candidate line changed; re-check the chase.');
      }
    }
    if (route.tab && ['decision', 'draft', 'evidence'].includes(route.tab)) {
      state.workspaceTab = route.tab;
    }
    renderQueue();
    renderStandup();
    renderWorkspace();
    if (state.workspaceTab === 'draft') ensureDraft();
  }

  function onClick(event) {
    if (event.target.closest('.jp') && !event.target.closest('[data-action]')) return joint.click(event.target);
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
      const wasJoint = joint.isOpen();
      joint.leave();
      const id = queue.getAttribute('data-decision-id');
      if (id && id !== state.selectedId) {
        rememberDraft();
        state.selectedId = id;
        state.workspaceTab = 'decision';
        state.draft = null;
        state.sim = null;
        state.holdSim = null;
        if (state.review.active) {
          state.review.summaryOpen = false;
          const index = REVIEW_STEPS.findIndex((step) => step.id === id);
          if (index >= 0) state.review.currentIndex = index;
        }
        reviewRestoreInputs(id);
        restoreDraftForDecision(id);
        renderQueue();
        renderStandup();
        renderWorkspace();
      } else if (id && (wasJoint || (state.review.active && state.review.summaryOpen))) {
        state.review.summaryOpen = false;
        renderQueue();
        renderStandup();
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
      reviewCheckDecision('policy', 'Policy plan changed; re-check the memo and promise-date impact.');
      renderWorkspace();
      return;
    }
    const sensitivity = event.target.closest('[data-sensitivity]');
    if (sensitivity) {
      state.sensitivity = Number(sensitivity.getAttribute('data-sensitivity')) || 0;
      reviewCheckDecision('policy', 'Extra stock sensitivity changed; re-check the memo.');
      renderWorkspace();
      return;
    }
    const rank = event.target.closest('[data-rank-basis]');
    if (rank) {
      state.rankBasis = rank.getAttribute('data-rank-basis');
      renderWorkspace();
      panel.querySelector('.today-rank-btn.is-active')?.focus();
      return;
    }
    const lineNode = event.target.closest('[data-line-id]');
    if (lineNode) {
      const lineId = lineNode.getAttribute('data-line-id');
      if (lineId) {
        const changed = state.selectedLineId !== lineId;
        const comparison = panel.querySelector('.today-candidates');
        if (comparison) comparison.open = false;
        const keepEditedDraft = changed && Boolean(state.draft?.edited);
        state.selectedLineId = lineId;
        if (changed) {
          if (!keepEditedDraft) state.draft = null;
          state.sim = null;
        }
        reviewCheckDecision('candy-canes', 'Candidate line or assumptions changed; re-check the chase.');
        renderWorkspace();
        if (state.workspaceTab === 'draft' && !keepEditedDraft) ensureDraft(changed);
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
      reviewCheckDecision('candy-canes', 'Draft assumptions changed; re-check the chase draft.');
      renderWorkspace();
      return;
    }
    const simQtyButton = event.target.closest('[data-sim-qty]')?.getAttribute('data-sim-qty');
    if (simQtyButton) {
      const line = selectedLine();
      const input = panel.querySelector('#today-sim-qty');
      const value = simQtyButton === 'full' ? Number(line?.quantity || 1) : Number(simQtyButton);
      if (input) input.value = String(value);
      state.simParams.qty = value;
      if (state.sim) state.sim = null;
      reviewCheckDecision('candy-canes', 'Simulation assumptions changed; recalculate and re-check.');
      renderWorkspace();
    }
  }

  function captureDraftAssumptions() {
    const qtyInput = panel.querySelector('#today-draft-qty');
    const dateInput = panel.querySelector('#today-draft-date');
    state.draftParams = {
      askQty: qtyInput ? Number(qtyInput.value) : state.draftParams.askQty,
      availableDate: dateInput ? dateInput.value : state.draftParams.availableDate,
    };
    reviewCheckDecision('candy-canes', 'Draft assumptions changed; re-check the chase draft.');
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
    if (action === 'joint-open') return joint.open();
    if (action === 'joint-unlink') { joint.unlink(); render(); return; }
    if (['review-start','review-summary','review-exit'].includes(action)) joint.leave();
    const decision = selectedDecision();
    if (action === 'review-start') {
      startReview();
      return;
    }
    if (action === 'review-exit') {
      exitReview();
      return;
    }
    if (action === 'review-summary') {
      openReviewSummary();
      return;
    }
    if (action === 'review-prev') {
      const index = reviewCurrentIndex();
      if (index > 0) goToReviewStep(index - 1, { tab: 'decision' });
      return;
    }
    if (action === 'review-next') {
      const index = reviewNextUnresolved(reviewCurrentIndex());
      if (index >= 0) goToReviewStep(index, { tab: 'decision' });
      else openReviewSummary();
      return;
    }
    if (action === 'review-defer') {
      const id = decision?.id;
      if (!id) return;
      reviewMarkDeferred(id);
      const index = reviewNextUnresolved(reviewCurrentIndex());
      if (index >= 0) goToReviewStep(index, { tab: 'decision' });
      else openReviewSummary();
      return;
    }
    if (action === 'review-reopen') {
      const id = decision?.id;
      if (!id) return;
      reviewReopen(id);
      state.review.summaryOpen = false;
      state.workspaceTab = 'decision';
      renderQueue();
      renderStandup();
      renderWorkspace();
      return;
    }
    if (action === 'review-mark') {
      if (!decision || !reviewDraftCurrent(decision)) return;
      reviewMarkReviewed(decision.id);
      const index = reviewNextUnresolved(reviewCurrentIndex());
      if (index >= 0) goToReviewStep(index, { tab: 'decision' });
      else openReviewSummary();
      return;
    }
    if (action === 'review-mark-summary') {
      if (!decision || !reviewDraftCurrent(decision)) return;
      reviewMarkReviewed(decision.id);
      openReviewSummary();
      return;
    }
    if (action === 'review-to-draft' || action === 'review-draft-generate') {
      if (decision?.id === 'candy-canes' && state.sim) {
        state.draftParams = { askQty: state.sim.qty, availableDate: state.sim.availableDate };
      }
      state.workspaceTab = 'draft';
      renderWorkspace();
      ensureDraft();
      return;
    }
    if (action === 'review-to-decision') {
      state.workspaceTab = 'decision';
      renderWorkspace();
      return;
    }
    if (action === 'review-simulate') {
      runSimulation();
      return;
    }
    if (action === 'review-draft-regenerate') {
      requestDraftRegenerate();
      return;
    }
    if (action === 'review-ask') {
      if (typeof onAsk === 'function') onAsk(getAskFocus(), node);
      return;
    }
    if (action === 'review-open-item') {
      const id = node?.getAttribute('data-review-id');
      const tab = node?.getAttribute('data-review-tab') === 'draft' ? 'draft' : 'decision';
      const index = REVIEW_STEPS.findIndex((step) => step.id === id);
      if (index >= 0) goToReviewStep(index, { tab });
      return;
    }
    if (action === 'review-summary-copy') {
      copyReviewBrief('review-summary-copy');
      return;
    }
    if (action === 'review-summary-actions') {
      if (typeof onOpenActions === 'function') onOpenActions('standup-brief');
      return;
    }
    if (action === 'review-summary-regenerate') {
      regenerateReviewBrief();
      return;
    }
    if (action === 'review-return') {
      const from = state.review.summaryFrom;
      rememberDraft();
      state.review.summaryOpen = false;
      if (from?.id && REVIEW_STEPS.some((step) => step.id === from.id)) {
        state.selectedId = from.id;
        state.review.currentIndex = Math.max(0, REVIEW_STEPS.findIndex((step) => step.id === from.id));
        state.workspaceTab = from.tab === 'draft' ? 'draft' : 'decision';
        restoreDraftForDecision(from.id);
      }
      renderQueue();
      renderStandup();
      renderWorkspace();
      if (state.workspaceTab === 'draft') ensureDraft();
      return;
    }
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
      const comparison = panel.querySelector('.today-candidates');
      if (comparison) {
        comparison.open = true;
        comparison.querySelector('summary').focus();
        comparison.scrollIntoView({ block: 'start' });
      }
      return;
    }
    if (action === 'reset-line') {
      const keepEditedDraft = Boolean(state.draft?.edited);
      state.selectedLineId = decision?.line?.shipmentLineId || '';
      if (!keepEditedDraft) state.draft = null;
      state.sim = null;
      reviewCheckDecision('candy-canes', 'Candidate line changed; re-check the chase.');
      renderWorkspace();
      if (state.workspaceTab === 'draft' && !keepEditedDraft) ensureDraft();
      return;
    }
    if (action === 'draft-generate' || action === 'draft-reset' || action === 'draft-regenerate') {
      requestDraftRegenerate();
      return;
    }
    if (action === 'draft-copy' || action === 'draft-download') {
      if (!reviewDraftCurrent(decision) || (state.review.started && reviewStatus(decision.id) !== 'reviewed')) return;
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
    if (action === 'test-order') {
      panel.querySelector('#today-sim-qty').value = '2';
      panel.querySelector('#today-sim-compare').value = '1';
      runSimulation();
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
        reviewCheckDecision('candy-canes', 'Draft assumptions changed; re-check the chase draft.');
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
      reviewCheckDecision('gingerbread-hold', 'Hold simulation reset; re-check the conditional plan.');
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
    if (event.target.closest('.jp')) return joint.input(event.target);
    const targetId = event.target.id;
    if (targetId === 'today-review-brief') {
      const brief = getReviewMaterial('standup-brief');
      if (brief && !brief.joint && !brief.blocked && brief.previous == null) {
        brief.body = event.target.value;
        brief.edited = true;
        const copy = panel.querySelector('[data-action="review-summary-copy"]');
        if (copy) copy.disabled = !brief.body;
        renderStandup();
      }
      return;
    }
    if (targetId === 'today-sim-qty') {
      const value = Number(event.target.value);
      state.simParams.qty = Number.isFinite(value) ? value : 0;
      if (state.sim) {
        state.sim = null;
        panel.querySelector('.today-sim-result')?.remove();
      }
      reviewCheckDecision('candy-canes', 'Simulation assumptions changed; recalculate and re-check.');
      refreshReviewChrome();
      return;
    }
    if (targetId === 'today-draft-qty') {
      const value = Number(event.target.value);
      if (Number.isFinite(value)) state.draftParams.askQty = value;
      reviewCheckDecision('candy-canes', 'Draft assumptions changed; re-check the chase draft.');
      refreshReviewChrome();
      return;
    }
    if (!state.draft) return;
    state.draftConfirmRegenerate = false;
    if (['today-draft-to', 'today-draft-subject', 'today-draft-body'].includes(targetId)
        && reviewStatus(state.selectedId) === 'reviewed') {
      // Editing the saved message reopens the step without erasing the typed text.
      reviewReopen(state.selectedId);
      panel.querySelectorAll('[data-action="draft-copy"], [data-action="draft-download"]').forEach((button) => {
        button.disabled = true;
      });
      refreshReviewChrome();
    }
    if (targetId === 'today-draft-to') {
      state.draft.to = event.target.value;
      state.draft.edited = true;
    }
    if (targetId === 'today-draft-subject') {
      // Keep the subject a single line in downloads even when it wraps on screen.
      if (event.target.value.includes('\n')) event.target.value = event.target.value.replace(/\n+/g, ' ');
      state.draft.subject = event.target.value;
      state.draft.edited = true;
    }
    if (targetId === 'today-draft-body') {
      state.draft.body = event.target.value;
      state.draft.edited = true;
    }
    rememberDraft();
  }

  function onChange(event) {
    if (event.target.closest('.jp')) return joint.change(event.target);
    if (event.target.id === 'today-sim-qty') {
      const value = Number(event.target.value);
      state.simParams.qty = Number.isFinite(value) ? value : state.simParams.qty;
      if (state.sim) state.sim = null;
      reviewCheckDecision('candy-canes', 'Simulation assumptions changed; recalculate and re-check.');
      renderWorkspace();
      return;
    }
    if (event.target.id === 'today-draft-qty') {
      const value = Number(event.target.value);
      if (Number.isFinite(value)) state.draftParams.askQty = value;
      reviewCheckDecision('candy-canes', 'Draft assumptions changed; re-check the chase draft.');
      renderWorkspace();
      return;
    }
    if (event.target.id === 'today-sim-date') {
      state.simParams.availableDate = event.target.value;
      if (state.sim) state.sim = null;
      reviewCheckDecision('candy-canes', 'Simulation assumptions changed; recalculate and re-check.');
      renderWorkspace();
      return;
    }
    if (event.target.id === 'today-sim-compare') {
      state.simParams.compare = Number(event.target.value) === 1 ? 1 : 0;
      if (state.sim) state.sim = null;
      reviewCheckDecision('candy-canes', 'Simulation comparison changed; recalculate and re-check.');
      renderWorkspace();
      return;
    }
    if (event.target.id === 'today-draft-date') {
      state.draftParams.availableDate = event.target.value;
      reviewCheckDecision('candy-canes', 'Draft assumptions changed; re-check the chase draft.');
      renderWorkspace();
      return;
    }
  }

  return {
    mount,
    load,
    focusRoute,
    getAskFocus,
    getJointFocus: () => joint?.isLinked() ? joint.focus() : null,
    getJointLine: id => joint?.line(id),
    hasCustomArrival() {
      const preview = reviewDecisionById('candy-canes')?.receipt?.withHold;
      if (!preview || state.pickDay !== getPickDay() || state.weatherMode !== getWeatherMode()) return false;
      const plan = joint?.getScenario();
      const arrival = plan?.receipt || jointSeed();
      return preview.lineId !== arrival.lineId || preview.quantity !== (arrival.quantity ?? arrival.qty)
        || preview.availableDate !== arrival.availableDate
        || !!(plan && (preview.holdLotId !== plan.holdLotId || preview.expirationDate !== arrival.expirationDate));
    },
    invalidateJoint: () => joint?.reset(),
    hasCurrentData: () => !!state.data && !state.loading && state.pickDay === getPickDay()
      && state.weatherMode === getWeatherMode(),
    getChaseContext,
    getReviewMaterial,
    regenerateReviewBrief,
    refresh: render,
    openAsk: null,
    closeAsk: null,
    resetSession: () => {},
  };
}
