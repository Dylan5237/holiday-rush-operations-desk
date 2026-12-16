import { fetchHealth, fetchPartnerToday, fetchWeatherHumidity, getApiBase, isAbortError } from './api.js';
import { initializeLanguage } from './i18n.js';
import {
  copyText,
  escapeHtml,
  formatDateLabel,
  formatInt,
  formatShortDateLabel,
  formatNumber,
  formatTimestamp,
  normalizeStation,
  renderBadge,
  renderErrorBanner,
} from './format.js';
import { createAskDrawer } from './ask-drawer.js';
import { createLotHoldDemoModal } from './views/lot-hold-demo.js';
import { createTodayView } from './views/today.js';
import { createDispatchView } from './views/dispatch.js';
import { createFefoView } from './views/fefo.js';
import { createHumidityView } from './views/humidity.js';
import { createOverviewView } from './views/overview.js';
import { createSuppliersView } from './views/suppliers.js';
import { createActionsView } from './views/actions.js';

const VIEW_META = {
  brief: { title: 'Today', subtitle: 'Decision workspace' },
  dispatch: { title: 'Monday Dispatch', subtitle: 'Whole-order allocation' },
  fefo: { title: 'FEFO Lot Picker', subtitle: 'Strict shelf-life audit' },
  suppliers: { title: 'Suppliers & OTD', subtitle: 'Delivered shipment performance' },
  humidity: { title: 'Humidity & Alerts', subtitle: 'Outdoor advisory signal' },
  overview: { title: 'Warehouse Overview', subtitle: 'Dispatch, stock and quality checks' },
  actions: { title: 'Action Kit', subtitle: 'Prepared materials · draft only' },
};

const state = {
  activeView: 'overview',
  pickDay: '2026-12-14',
  weatherMode: 'demo',
  context: null,
  partner: null,
  partnerError: null,
  health: null,
  healthError: null,
  healthLoading: false,
  simSummary: {
    sku: 'PART001',
    eligibleOnHand: null,
    simulating: false,
    extraQty: 0,
  },
  latestWeather: null,
  latestWeatherError: null,
  dirtyViews: new Set(['dispatch', 'fefo', 'suppliers', 'humidity', 'overview', 'actions']),
  activeModalId: '',
  modalTriggerEl: null,
  releaseModalTrap: null,
  navOpen: false,
};

const dom = {
  sideNav: document.getElementById('side-nav'),
  navBackdrop: document.getElementById('nav-backdrop'),
  navButtons: Array.from(document.querySelectorAll('[data-view]')),
  panels: Array.from(document.querySelectorAll('[data-view-panel]')),
  viewTitle: document.getElementById('view-title'),
  viewSubtitle: document.getElementById('view-subtitle'),
  healthPill: document.getElementById('health-pill'),
  healthPillText: document.getElementById('health-pill-text'),
  snapshotValue: document.getElementById('ctx-snapshot'),
  pickDaySelect: document.getElementById('ctx-pick-day'),
  weatherModeSelect: document.getElementById('ctx-weather-mode'),
  weatherDot: document.getElementById('weather-dot'),
  weatherRh: document.getElementById('ctx-weather-rh'),
  topSimIndicator: document.getElementById('top-sim-indicator'),
  contextBanner: document.getElementById('global-context-banner'),
  btnMobileNav: document.getElementById('btn-mobile-nav'),
  btnGlobalAsk: document.getElementById('btn-global-ask'),
  btnSideEvidence: document.getElementById('btn-side-evidence'),
  systemMenu: document.getElementById('system-menu'),
  systemMenuTrigger: document.getElementById('system-menu-trigger'),
  btnOpenPolicy: document.getElementById('btn-open-policy'),
  btnOpenSco: document.getElementById('btn-open-sco'),
  sideSourceDot: document.getElementById('side-source-dot'),
  sideSourceText: document.getElementById('side-source-text'),
  sideSourceMeta: document.getElementById('side-source-meta'),
  livePolite: document.getElementById('live-polite'),
  liveAssertive: document.getElementById('live-assertive'),
  modalLotHoldDemo: document.getElementById('modal-lot-hold-demo'),
  modalPolicy: document.getElementById('modal-policy'),
  modalSco: document.getElementById('modal-sco'),
  modalScoBody: document.getElementById('modal-sco-body'),
};

function announcePolite(message) {
  if (!dom.livePolite) return;
  dom.livePolite.textContent = '';
  window.requestAnimationFrame(() => {
    dom.livePolite.textContent = message;
  });
}

function announceAssertive(message) {
  if (!dom.liveAssertive) return;
  dom.liveAssertive.textContent = '';
  window.requestAnimationFrame(() => {
    dom.liveAssertive.textContent = message;
  });
}

function getFocusableElements(container) {
  return Array.from(
    container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => !el.hasAttribute('hidden') && el.offsetParent !== null);
}

function trapFocus(container, onEscape) {
  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (typeof onEscape === 'function') onEscape();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusables = getFocusableElements(container);
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey) {
      if (document.activeElement === first || !container.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !container.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    }
  };
  container.addEventListener('keydown', onKeyDown);
  return () => container.removeEventListener('keydown', onKeyDown);
}

function routeForView(viewId, params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== undefined && value !== '') query.set(key, String(value));
  });
  const search = query.toString();
  return `#/${viewId}${search ? `?${search}` : ''}`;
}

function parseRoute() {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart] = raw.split('?');
  const view = Object.hasOwn(VIEW_META, pathPart) ? pathPart : 'overview';
  return { view, params: new URLSearchParams(queryPart || '') };
}

function routeParamsObject(params) {
  const result = {};
  for (const [key, value] of params.entries()) result[key] = value;
  return result;
}

const askDrawer = createAskDrawer({
  getPickDay: () => state.pickDay,
  getWeatherMode: () => state.weatherMode,
  getPartner: () => state.partner,
  onNavigate: handleEvidenceNavigation,
  announcePolite,
  trapFocus,
});

function currentAskFocus() {
  if (state.activeView === 'brief') return views.brief.getAskFocus?.() || null;
  if (state.activeView === 'actions') return views.brief.getJointFocus?.() || null;
  if (state.activeView === 'dispatch') return views.dispatch.getAskFocus?.() || null;
  if (state.activeView === 'fefo') return views.fefo.getAskFocus?.() || null;
  if (state.activeView === 'suppliers') return views.suppliers.getAskFocus?.() || null;
  if (state.activeView === 'humidity') return views.humidity.getAskFocus?.() || null;
  return null;
}

function openGlobalAsk(trigger = null) {
  askDrawer.open({ focus: currentAskFocus(), trigger: trigger || dom.btnGlobalAsk });
}

function chaseLineById(lineId) {
  const joint = views.brief.getJointLine?.(lineId);
  if (joint) return joint;
  const decisions = state.partner?.decisions || [];
  for (const decision of decisions) {
    const match = (decision.options || []).find((row) => row.shipmentLineId === lineId);
    if (match) return match;
  }
  return null;
}

async function handleEvidenceNavigation({ type, id, itemId }) {
  if (!type || !id) return;
  if (type === 'order') {
    activateView('dispatch', { route: { order: id }, historyMode: 'push' });
    return;
  }
  if (type === 'item') {
    activateView('fefo', { route: { item: id }, historyMode: 'push' });
    return;
  }
  if (type === 'lot') {
    activateView('fefo', { route: { lot: id, item: itemId || '' }, historyMode: 'push' });
    return;
  }
  if (type === 'supplier') {
    activateView('suppliers', { route: { supplier: id, basis: 'committed' }, historyMode: 'push' });
    return;
  }
  if (type === 'shipment') {
    let line = chaseLineById(id);
    if (!line && !state.partner) {
      await loadPartnerSummary();
      line = chaseLineById(id);
    }
    activateView('suppliers', {
      route: {
        shipment: line?.shipmentId || id,
        line: id,
        supplier: line?.supplierId || '',
        basis: 'committed',
      },
      historyMode: 'push',
    });
    return;
  }
  if (type === 'issue') {
    activateView('humidity', { route: { issue: id }, historyMode: 'push' });
    return;
  }
  if (type === 'policy') {
    activateView('brief', { route: { decision: 'policy' }, historyMode: 'push' });
  }
}

const views = {
  brief: createTodayView({
    panel: document.getElementById('panel-brief'),
    getPickDay: () => state.pickDay,
    getWeatherMode: () => state.weatherMode,
    onContextUpdate: updateGlobalContext,
    onNavigate: handleEvidenceNavigation,
    onOpenView: (viewId) => activateView(viewId, { historyMode: 'push' }),
    onOpenActions: (kind) => activateView('actions', { route: kind ? { kind } : {}, historyMode: 'push' }),
    onOpenLotHoldDemo: (trigger) => lotHoldDemo.open(trigger),
    onAsk: (focus, trigger) => askDrawer.open({ focus, trigger }),
    onResetAsk: (id) => askDrawer.invalidateDecision(id),
    onData: acceptPartner,
  }),

  dispatch: createDispatchView({
    panel: document.getElementById('panel-dispatch'),
    announcePolite,
    announceAssertive,
    trapFocus,
    onContextUpdate: (info) => {
      if (info.context) updateGlobalContext(info.context);
      state.simSummary = {
        sku: info.sku || 'PART001',
        eligibleOnHand: info.eligibleOnHand ?? null,
        simulating: Boolean(info.simulating),
        extraQty: info.extraQty ?? 0,
      };
      renderTopSimIndicator();
      if (state.activeModalId === 'modal-sco') renderScoModalBody();
    },
    onJumpToFefo: ({ itemId, pickDay }) => {
      activateView('fefo', { route: { item: itemId || 'PART004' }, historyMode: 'push' });
    },
    onJumpToSupplier: ({ supplierId }) => {
      activateView('suppliers', { route: { supplier: supplierId || '', basis: 'committed' }, historyMode: 'push' });
    },
  }),

  fefo: createFefoView({
    panel: document.getElementById('panel-fefo'),
    announcePolite,
    getContext: () => state.context,
    onJumpToDispatch: () => activateView('dispatch', { historyMode: 'push' }),
  }),

  suppliers: createSuppliersView({
    panel: document.getElementById('panel-suppliers'),
    announcePolite,
  }),

  humidity: createHumidityView({
    panel: document.getElementById('panel-humidity'),
    getWeatherMode: () => state.weatherMode,
    onWeatherModeChange: (mode) => setWeatherMode(mode, { fromView: true }),
    onWeatherUpdate: (data, err) => {
      if (data && data.mode !== state.weatherMode) return;
      state.latestWeather = data;
      state.latestWeatherError = err;
      renderScenarioWeather();
      updateSidebarBadges();
      updateViewHeading();
      if (state.activeModalId === 'modal-sco') renderScoModalBody();
    },
  }),

  overview: createOverviewView({
    panel: document.getElementById('panel-overview'),
    signals: () => ({
      partner: state.partner, partnerError: state.partnerError, mode: state.weatherMode,
      weather: state.latestWeather, weatherError: state.latestWeatherError,
      resume: views.brief.hasCurrentData() && views.brief.hasCustomArrival(),
    }),
    openView: (viewId, route) => activateView(viewId, { route, focusPanel: true }),
    openSco: trigger => openModal('modal-sco', trigger),
    retryChase: loadPartnerSummary,
    retryWeather: loadWeatherSignal,
  }),

  actions: createActionsView({
    panel: document.getElementById('panel-actions'),
    getPickDay: () => state.pickDay,
    getWeatherMode: () => state.weatherMode,
    getPartner: () => state.partner,
    getChaseContext: () => views.brief.getChaseContext(),
    getReviewMaterial: (kind) => views.brief.getReviewMaterial(kind),
    regenerateReviewBrief: () => views.brief.regenerateReviewBrief(),
    onNavigate: handleEvidenceNavigation,
    onOpenView: (viewId, route) => activateView(viewId, { route: route || {}, historyMode: 'push' }),
    onData: acceptPartner,
  }),
};

const lotHoldDemo = createLotHoldDemoModal({
  modalEl: dom.modalLotHoldDemo,
  getWorkbenchPickDay: () => state.pickDay,
  announcePolite,
  trapFocus,
  onJumpToFefo: ({ itemId, pickDay }) => {
    activateView('fefo', { route: { item: itemId || 'PART004' }, historyMode: 'push' });
  },
});

function formatBackendSourceLabel(health) {
  if (!health) return 'Unknown';
  if (health.source === 'sco') return 'Live SCO';
  if (health.source === 'official-csv') return 'Official CSV';
  return health.source ? `Live (${health.source})` : 'Live';
}

function renderHealthPill() {
  const pill = dom.healthPill;
  const textEl = dom.healthPillText;
  if (!pill || !textEl) return;
  if (state.healthLoading && !state.health) {
    pill.className = 'status-pill is-checking';
    textEl.textContent = 'Checking…';
    return;
  }
  if (state.healthError) {
    pill.className = 'status-pill is-down';
    textEl.textContent = 'API offline';
    pill.title = `${state.healthError.message || 'Health check failed'} — click to retry`;
    return;
  }
  if (state.health && state.health.status === 'ok') {
    const source = state.health.source;
    pill.className = source === 'sco' ? 'status-pill is-live' : 'status-pill is-csv';
    textEl.textContent = formatBackendSourceLabel(state.health);
    pill.title = `Frozen ERP snapshot · Backend ${state.health.status} · Source: ${source} · Dataset: ${state.health.datasetVersion || '—'} (click for details)`;
    return;
  }
  pill.className = 'status-pill is-checking';
  textEl.textContent = 'Checking…';
}

function renderSideSource() {
  if (!dom.sideSourceText) return;
  if (state.healthError) {
    dom.sideSourceDot.className = 'side-source-dot is-down';
    dom.sideSourceText.textContent = 'Backend offline';
    dom.sideSourceMeta.textContent = 'Retry from the status pill';
    return;
  }
  if (!state.health) {
    dom.sideSourceDot.className = 'side-source-dot is-checking';
    dom.sideSourceText.textContent = 'Checking backend…';
    dom.sideSourceMeta.textContent = 'Read-only engine';
    return;
  }
  const live = state.health.source === 'sco';
  dom.sideSourceDot.className = `side-source-dot ${live ? 'is-live' : 'is-csv'}`;
  dom.sideSourceText.textContent = live ? 'SCO connected' : 'Official CSV engine';
  dom.sideSourceMeta.textContent = `Dataset ${String(state.health.datasetVersion || '').slice(0, 10) || '—'} · stock unchanged`;
}

async function loadHealth() {
  state.healthLoading = true;
  renderHealthPill();
  try {
    const data = await fetchHealth('top-health');
    state.health = data;
    state.healthError = null;
    state.healthLoading = false;
    renderHealthPill();
    renderSideSource();
    if (state.activeModalId === 'modal-sco') renderScoModalBody();
  } catch (error) {
    if (isAbortError(error)) return;
    state.healthError = error;
    state.healthLoading = false;
    renderHealthPill();
    renderSideSource();
    if (state.activeModalId === 'modal-sco') renderScoModalBody();
  }
}

function updateGlobalContext(ctx) {
  if (!ctx || (ctx.pickDay && ctx.pickDay !== state.pickDay)) return;
  state.context = ctx;
  if (ctx.snapshotDate) dom.snapshotValue.textContent = ctx.snapshotDate;
}

function renderTopSimIndicator() {
  const { simulating, eligibleOnHand, extraQty, sku } = state.simSummary;
  if (!simulating || state.activeView !== 'dispatch') {
    dom.topSimIndicator.hidden = true;
    dom.topSimIndicator.textContent = '';
    return;
  }
  const onHand = eligibleOnHand !== null && eligibleOnHand !== undefined ? formatInt(eligibleOnHand) : '—';
  dom.topSimIndicator.hidden = false;
  dom.topSimIndicator.textContent = `Sim +${extraQty} ${sku} · on hand ${onHand}`;
}

function renderScenarioWeather() {
  if (!dom.weatherDot) return;
  dom.weatherModeSelect.value = state.weatherMode;
  if (state.latestWeatherError) {
    dom.weatherDot.className = 'weather-dot is-error';
    dom.weatherRh.textContent = 'offline';
    dom.weatherRh.title = 'Weather signal error';
    return;
  }
  if (!state.latestWeather) {
    dom.weatherDot.className = 'weather-dot is-checking';
    dom.weatherRh.textContent = '';
    return;
  }
  const obs = state.latestWeather.observations?.at(-1);
  const high = state.latestWeather.state === 'high';
  dom.weatherDot.className = `weather-dot ${high ? 'is-high' : 'is-normal'}`;
  dom.weatherRh.textContent = obs ? `${formatNumber(obs.humidity)}% RH` : '—';
  dom.weatherRh.title = `${normalizeStation(state.latestWeather.station).id} · outdoor weather advisory`;
}

function updateSidebarBadges() {
  const setBadge = (viewId, text, title = '', tone = 'neutral') => {
    const badge = document.querySelector(`[data-badge="${viewId}"]`);
    if (!badge) return;
    badge.textContent = text || '';
    badge.title = title || text || '';
    badge.dataset.tone = tone;
    badge.hidden = !text;
  };
  const partner = state.partner;
  if (!partner) ['brief', 'dispatch', 'suppliers', 'actions'].forEach(id => setBadge(id, ''));
  if (partner?.decisions) setBadge('brief', String(partner.decisions.length), 'Priority items', 'neutral');
  if (partner?.situation) {
    setBadge('dispatch', String(partner.situation.due), 'Orders due', 'neutral');
    const rate = partner.situation.stats?.find(row => row.label === 'Inbound OTD');
    setBadge('suppliers', rate?.value, 'Delivered on time against committed dates');
    setBadge('actions', String((partner.artifacts || []).length), 'Prepared materials', 'neutral');
  }
  const obs = state.latestWeather?.observations?.at(-1);
  if (obs) {
    const humidWatch = ['high', 'awaitingSecondObservation'].includes(state.latestWeather?.state);
    setBadge('humidity', `${formatNumber(obs.humidity)}%`, 'Outdoor relative humidity', humidWatch ? 'warn' : 'neutral');
  } else setBadge('humidity', '');
  if (state.activeView === 'overview') views.overview.renderSignals();
}

function viewSubtitle(viewId) {
  const meta = VIEW_META[viewId];
  const partner = state.partner;
  if (viewId === 'brief' && partner?.greeting) {
    const day = partner.context?.pickDay ? formatShortDateLabel(partner.context.pickDay) : partner.greeting.dayLabel;
    return `${day} · ${formatInt(partner.situation.ready)} ready · ${formatInt(partner.situation.blocked)} blocked`;
  }
  if (viewId === 'dispatch') return `Whole-order allocation · ${state.pickDay}`;
  if (viewId === 'fefo') return `Strict cutoff · Pick Day + 21d`;
  if (viewId === 'suppliers') return `Delivered OTD · committed basis`;
  if (viewId === 'humidity') return `${state.partner?.scenario?.humidityLabel || state.weatherMode} · outdoor advisory`;
  if (viewId === 'actions') return `${formatInt((state.partner?.artifacts || []).length || 5)} prepared materials · draft only`;
  return meta.subtitle;
}

function updateViewHeading() {
  dom.viewTitle.textContent = VIEW_META[state.activeView].title;
  dom.viewSubtitle.textContent = viewSubtitle(state.activeView);
}

function setNavigationState(viewId) {
  for (const button of dom.navButtons) {
    const active = button.getAttribute('data-view') === viewId;
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  for (const panelEl of dom.panels) {
    panelEl.hidden = panelEl.getAttribute('data-view-panel') !== viewId;
  }
}

async function loadView(viewId, route = {}) {
  state.dirtyViews.delete(viewId);
  if (viewId === 'brief') {
    const { pickDay, weatherMode } = state;
    await views.brief.load(pickDay, weatherMode);
    if (state.activeView === 'brief' && pickDay === state.pickDay && weatherMode === state.weatherMode
        && (route.decision || route.line || route.tab)) views.brief.focusRoute(route);
    return;
  }
  if (viewId === 'dispatch') {
    await views.dispatch.load(state.pickDay, route);
    return;
  }
  if (viewId === 'fefo') {
    await views.fefo.load({ itemId: route.item || 'PART004', lotId: route.lot || '', pickDay: state.pickDay });
    return;
  }
  if (viewId === 'suppliers') {
    await views.suppliers.load({
      basis: route.basis || 'committed',
      supplierId: route.supplier || '',
      shipmentId: route.shipment || '',
      lineId: route.line || '',
    });
    return;
  }
  if (viewId === 'humidity') {
    await views.humidity.load({ mode: state.weatherMode });
    if (route.issue && typeof views.humidity.focusIssue === 'function') views.humidity.focusIssue(route.issue);
    return;
  }
  if (viewId === 'overview') {
    await views.overview.load(state.pickDay);
    return;
  }
  if (viewId === 'actions') {
    await views.actions.load({ kind: route.kind || '' });
  }
}

function activateView(viewId, { route = {}, historyMode = 'push', focusPanel = false, skipLoad = false } = {}) {
  if (!VIEW_META[viewId]) return;
  state.activeView = viewId;
  renderTopSimIndicator();
  setNavigationState(viewId);
  updateViewHeading();
  const workspaceEl = document.getElementById('main-workspace');
  if (workspaceEl) workspaceEl.scrollTop = 0;
  closeMobileNav();
  const targetHash = routeForView(viewId, route);
  if (historyMode === 'push') {
    if (window.location.hash !== targetHash) window.history.pushState(null, '', targetHash);
  } else if (historyMode === 'replace') {
    window.history.replaceState(null, '', targetHash);
  }
  const shouldLoad = viewId === 'actions' || state.dirtyViews.has(viewId) || Object.keys(route).length > 0;
  if (!skipLoad && viewId === 'overview' && !shouldLoad) views.overview.renderSignals();
  if (!skipLoad && viewId === 'brief' && (route.tab === 'joint' || route.decision) && !state.dirtyViews.has(viewId)
      && views.brief.hasCurrentData()) {
    // Do not let a late Today reload replace a more recent Morning Review action.
    views.brief.focusRoute(route);
  } else if (shouldLoad && !skipLoad) {
    loadView(viewId, route);
  } else if (viewId === 'brief') {
    views.brief.mount();
    views.brief.refresh();
  }
  if (viewId !== 'brief' && !state.partner) {
    loadPartnerSummary();
  }
  if (focusPanel) {
    const activePanel = dom.panels.find((p) => p.getAttribute('data-view-panel') === viewId);
    if (activePanel) {
      activePanel.setAttribute('tabindex', '-1');
      activePanel.focus();
    }
  }
}

// A request from a previous workspace can finish after a day or weather change.
function acceptPartner(data) {
  if (data.context?.pickDay !== state.pickDay || data.scenario?.weatherMode !== state.weatherMode) return;
  state.partner = data;
  state.partnerError = null;
  updateGlobalContext(data.context);
  updateSidebarBadges();
  updateViewHeading();
}

async function loadPartnerSummary() {
  const { pickDay, weatherMode } = state;
  state.partnerError = null;
  if (state.activeView === 'overview') views.overview.renderSignals();
  try {
    const data = await fetchPartnerToday({ pickDay, weatherMode }, 'partner-summary');
    if (data.context?.pickDay !== pickDay || data.scenario?.weatherMode !== weatherMode) {
      throw new Error('The delivery advice belongs to a different scenario.');
    }
    acceptPartner(data);
  } catch (error) {
    if (isAbortError(error) || state.pickDay !== pickDay || state.weatherMode !== weatherMode) return;
    state.partnerError = error;
    if (state.activeView === 'overview') views.overview.renderSignals();
  }
}

function setPickDay(nextDay) {
  if (!nextDay || nextDay === state.pickDay) return;
  state.pickDay = nextDay;
  if (state.activeView !== 'brief') views.brief.invalidateJoint();
  dom.pickDaySelect.value = nextDay;
  state.dirtyViews.add('brief');
  state.dirtyViews.add('dispatch');
  state.dirtyViews.add('fefo');
  state.dirtyViews.add('overview');
  state.dirtyViews.add('actions');
  askDrawer.resetSession();
  dom.contextBanner.hidden = false;
  dom.contextBanner.innerHTML = `
    <span>Pick Day switched to <strong class="mono">${escapeHtml(formatDateLabel(nextDay))}</strong>. Cutoffs, due orders and prepared materials are recalculated from the frozen ERP snapshot.</span>
    <button type="button" class="btn btn-xs" id="btn-dismiss-ctx-banner">Dismiss</button>
  `;
  state.partner = null;
  state.partnerError = null;
  updateSidebarBadges();
  updateViewHeading();
  if (state.activeView !== 'brief') loadPartnerSummary();
  loadView(state.activeView, {});
  loadWeatherSignal();
  announcePolite(`Pick Day switched to ${formatDateLabel(nextDay)}.`);
}

function setWeatherMode(nextMode, { fromView = false } = {}) {
  if (!nextMode || nextMode === state.weatherMode) {
    if (fromView) dom.weatherModeSelect.value = nextMode;
    return;
  }
  state.weatherMode = nextMode;
  state.latestWeather = null;
  state.latestWeatherError = null;
  renderScenarioWeather();
  if (state.activeView !== 'brief') views.brief.invalidateJoint();
  dom.weatherModeSelect.value = nextMode;
  state.dirtyViews.add('brief');
  state.dirtyViews.add('humidity');
  state.dirtyViews.add('actions');
  askDrawer.resetSession();
  state.partner = null;
  state.partnerError = null;
  updateSidebarBadges();
  updateViewHeading();
  loadWeatherSignal();
  if (state.activeView === 'humidity') views.humidity.load({ mode: nextMode });
  else if (state.activeView === 'brief') loadView('brief', {});
  else if (state.activeView === 'actions') loadView('actions', {});
  if (state.activeView !== 'brief' && state.activeView !== 'humidity' && state.activeView !== 'actions') loadPartnerSummary();
  announcePolite(`Weather basis switched to ${dom.weatherModeSelect.selectedOptions[0]?.textContent || nextMode}.`);
}

async function loadWeatherSignal() {
  const mode = state.weatherMode;
  state.latestWeatherError = null;
  if (state.activeView === 'overview') views.overview.renderSignals();
  try {
    const data = await fetchWeatherHumidity({ mode }, 'top-weather');
    if (state.weatherMode !== mode) return;
    if (data.mode !== mode) throw new Error('The weather source has changed.');
    state.latestWeather = data;
    state.latestWeatherError = null;
    renderScenarioWeather();
    updateSidebarBadges();
    updateViewHeading();
  } catch (error) {
    if (isAbortError(error) || state.weatherMode !== mode) return;
    state.latestWeather = null;
    state.latestWeatherError = error;
    renderScenarioWeather();
    updateSidebarBadges();
  }
}

function openModal(modalId, triggerEl = null) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  if (lotHoldDemo.isOpen()) lotHoldDemo.close();
  if (state.activeModalId && state.activeModalId !== modalId) closeModal();
  state.activeModalId = modalId;
  state.modalTriggerEl = triggerEl || document.activeElement;
  if (modalId === 'modal-sco') renderScoModalBody();
  modal.hidden = false;
  const dialog = modal.querySelector('[role="dialog"]');
  if (dialog) {
    state.releaseModalTrap = trapFocus(dialog, closeModal);
    const closeBtn = dialog.querySelector('[data-modal-close]');
    if (closeBtn) closeBtn.focus();
    else dialog.focus();
  }
}

function closeModal() {
  if (!state.activeModalId) return;
  const modal = document.getElementById(state.activeModalId);
  if (modal) modal.hidden = true;
  if (typeof state.releaseModalTrap === 'function') {
    state.releaseModalTrap();
    state.releaseModalTrap = null;
  }
  const trigger = state.modalTriggerEl;
  state.activeModalId = '';
  state.modalTriggerEl = null;
  if (trigger?.isConnected) trigger.focus();
  else if (trigger?.dataset.wh === 'sco') document.querySelector('[data-wh="sco"]')?.focus();
}

function renderScoModalBody() {
  const dispatch = views.dispatch.getContextSummary();
  const summary = state.activeView === 'dispatch' && dispatch.context?.pickDay === state.pickDay
    ? dispatch : { sku: state.partner?.situation?.bottleneck?.itemId || 'PART001' };
  const ctx = state.context || summary.context || {};
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const gateway = String(window.__HOLIDAY_RUSH_SCO_URL__ || state.health?.localGateway || '').replace(/\/+$/, '');
  const scoUrl = local && !state.healthError && state.health?.source === 'sco'
    && /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(gateway) ? gateway : '';
  const apiUrl = new URL(getApiBase(), window.location.origin).href;
  const bottleneck = state.partner?.situation?.bottleneck;
  const stock = summary.eligibleOnHand ?? (bottleneck?.itemId === summary.sku ? bottleneck.eligibleOnHand : null);
  const onHand = stock != null ? formatInt(stock) : '—';
  const weather = state.latestWeather;
  const station = normalizeStation(weather?.station);
  const latestObs = weather?.observations?.at(-1);
  const warehouseDisplay = ctx.warehouseId === 'LOC-WARE-001'
    ? 'LOC-WARE-001 · CrunchCo Distribution Center (Harrisburg, PA)'
    : (ctx.warehouseId || '—');

  const healthBlockHtml = state.healthError
    ? renderErrorBanner({
        title: 'Backend health probe failed',
        error: state.healthError,
        retryAction: 'sco-health',
      })
    : `
      <div class="alert-box alert-info">
        <div>
          <strong>Live Backend Health:</strong>
          Status <code class="mono">${escapeHtml(state.health?.status || 'checking')}</code> ·
          Source <code class="mono">${escapeHtml(state.health?.source || 'unknown')}</code> ·
          Dataset <code class="mono">${escapeHtml(state.health?.datasetVersion || ctx.datasetVersion || '—')}</code>
        </div>
        ${
          state.health?.status === 'ok'
            ? renderBadge(state.health.source === 'sco' ? 'ready' : 'info', '●', formatBackendSourceLabel(state.health))
            : renderBadge('neutral', '…', 'Checking')
        }
      </div>
    `;

  const curlCommands = [
    `# Read-only Dispatch baseline (${state.pickDay})`,
    `curl -s "${apiUrl}/dispatch/overview?pickDay=${state.pickDay}"`,
    ``,
    `# Warehouse queue and shelf life`,
    `curl -s "${apiUrl}/warehouse/overview?pickDay=${state.pickDay}"`,
    ``,
    `# Live backend health status`,
    `curl -s "${apiUrl}/health"`,
    ``,
    `# IRIS Production weather poll totals`,
    `curl -s "${apiUrl}/weather/production"`,
    ...(scoUrl ? [
      ``,
      `# Native SCO BI KPI definition & values readback`,
      `curl --user "<SCO_USER>" -s "${scoUrl}/api/SC/scbi/v1/kpi/definitions/HolidayRushSupplierOTD"`,
      `curl --user "<SCO_USER>" -s "${scoUrl}/api/SC/scbi/v1/kpi/values/HolidayRushSupplierOTD"`,
      ``,
      `# Native SCO Issues readback (Humidity & ProductInventoryCube expired issues)`,
      `curl --user "<SCO_USER>" -s "${scoUrl}/api/SC/scdata/v1/issues"`,
    ] : []),
  ].join('\n');

  dom.modalScoBody.innerHTML = `
    ${healthBlockHtml}

    <div class="alert-box alert-ready">
      <div>
        <strong>Read-Only Proof:</strong>
        All dispatch receipt simulations and FEFO lot-hold trials compute in memory and never mutate <code>SC_Data.ProductInventory</code> or trigger shipments.
      </div>
      ${
        summary.simulating
          ? renderBadge('sim', '🔒', `UI Sim: +${summary.extraQty} ${summary.sku} | Live On-Hand: ${onHand} Unchanged`)
          : renderBadge('ready', '✓', `Baseline Active | Live On-Hand (${summary.sku}): ${onHand}`)
      }
    </div>

    <div class="two-col-grid">
      <div class="diff-list-box">
        <h4>Warehouse &amp; Context Versions</h4>
        <div class="kv-grid">
          <div class="kv-item" style="grid-column: 1 / -1;"><span class="kv-label">Warehouse</span><span class="kv-value mono">${escapeHtml(warehouseDisplay)}</span></div>
          <div class="kv-item"><span class="kv-label">ERP Snapshot (Read-Only)</span><span class="kv-value mono">${escapeHtml(ctx.snapshotDate || '—')}</span></div>
          <div class="kv-item"><span class="kv-label">Workbench Pick Day</span><span class="kv-value mono">${escapeHtml(state.pickDay)}</span></div>
          <div class="kv-item"><span class="kv-label">Dataset Version</span><span class="kv-value mono">${escapeHtml(ctx.datasetVersion || state.health?.datasetVersion || '—')}</span></div>
          <div class="kv-item"><span class="kv-label">Rule Version</span><span class="kv-value mono">${escapeHtml(ctx.ruleVersion || '—')}</span></div>
        </div>
      </div>

      <div class="diff-list-box">
        <h4>Humidity &amp; SCO Issue Status</h4>
        <div class="kv-grid">
          <div class="kv-item"><span class="kv-label">Weather Source</span><span class="kv-value mono">${escapeHtml(weather?.mode || 'recorded')} (${escapeHtml(station.id)})</span></div>
          <div class="kv-item"><span class="kv-label">Latest Observation</span><span class="kv-value mono">${latestObs ? `${formatNumber(latestObs.humidity)}% @ ${formatTimestamp(latestObs.observedAt)}` : '—'}</span></div>
          <div class="kv-item"><span class="kv-label">SCO Issue ID</span><span class="kv-value mono">${escapeHtml(weather?.issueId || 'None linked')}</span></div>
          <div class="kv-item"><span class="kv-label">Issue State</span><span class="kv-value">${escapeHtml(weather?.issueState || weather?.state || '—')}</span></div>
        </div>
      </div>
    </div>

    ${state.health?.source === 'sco' ? `
      <details class="diff-list-box">
        <summary>Native warehouse dashboard · 4 widget definitions</summary>
        <p><code>HolidayRushWarehouse.dashboard</code> · <code>HolidayRush.Install.DashboardEvidence()</code></p>
        <p>Business KPIs · <code>HolidayRushSupplierOTD</code> / <code>HolidayRushOutdoorHumidity</code></p>
        <p>Analytics cubes · <code>HolidayRushSupplier</code> / <code>HolidayRushHumidity</code></p>
        <p>Warehouse Overview is the web view. The separate native definition can be checked in IRIS without a DeepSee portal.</p>
      </details>` : ''}

    <div class="diff-list-box">
      <div class="order-card-row" style="margin-bottom: 8px;">
        <h4 style="margin: 0;">SCO Workbench &amp; Verification Commands</h4>
        <div class="sim-group">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-sco-refresh">↻ Refresh Readback</button>
          <button type="button" class="btn btn-secondary btn-sm" data-copy-sco-curl="1">Copy curl Commands</button>
          ${scoUrl ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(scoUrl)}/csp/sys/UtilHome.csp" target="_blank" rel="noopener noreferrer">Open SCO Management Portal ↗</a>` : ''}
        </div>
      </div>
      <pre class="code-block" id="sco-curl-pre">${escapeHtml(curlCommands)}</pre>
    </div>
  `;
}

function closeMobileNav() {
  state.navOpen = false;
  document.body.classList.remove('nav-open');
  dom.navBackdrop.hidden = true;
  dom.btnMobileNav?.setAttribute('aria-expanded', 'false');
}

function toggleMobileNav() {
  state.navOpen = !state.navOpen;
  document.body.classList.toggle('nav-open', state.navOpen);
  dom.navBackdrop.hidden = !state.navOpen;
  dom.btnMobileNav?.setAttribute('aria-expanded', String(state.navOpen));
  if (state.navOpen) {
    const current = dom.navButtons.find((button) => button.getAttribute('data-view') === state.activeView);
    window.requestAnimationFrame(() => current?.focus());
  }
}

function bindGlobalEvents() {
  dom.pickDaySelect.addEventListener('change', () => setPickDay(dom.pickDaySelect.value));
  dom.weatherModeSelect.addEventListener('change', () => setWeatherMode(dom.weatherModeSelect.value));

  dom.contextBanner.addEventListener('click', (event) => {
    if (event.target.closest('#btn-dismiss-ctx-banner')) dom.contextBanner.hidden = true;
  });

  dom.healthPill.addEventListener('click', () => {
    if (state.healthError) {
      loadHealth();
      announcePolite('Retrying backend health check.');
      return;
    }
    openModal('modal-sco', dom.healthPill);
  });

  dom.btnGlobalAsk.addEventListener('click', () => openGlobalAsk(dom.btnGlobalAsk));
  dom.btnMobileNav.addEventListener('click', toggleMobileNav);
  dom.navBackdrop.addEventListener('click', closeMobileNav);
  dom.btnSideEvidence.addEventListener('click', () => openModal('modal-sco', dom.btnSideEvidence));

  for (const button of dom.navButtons) {
    button.addEventListener('click', () => activateView(button.getAttribute('data-view'), { historyMode: 'push' }));
  }

  dom.sideNav.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const buttons = dom.navButtons;
    const currentIdx = buttons.indexOf(document.activeElement);
    if (currentIdx === -1) return;
    event.preventDefault();
    let nextIdx = currentIdx;
    if (event.key === 'ArrowDown') nextIdx = (currentIdx + 1) % buttons.length;
    if (event.key === 'ArrowUp') nextIdx = (currentIdx - 1 + buttons.length) % buttons.length;
    if (event.key === 'Home') nextIdx = 0;
    if (event.key === 'End') nextIdx = buttons.length - 1;
    buttons[nextIdx].focus();
  });

  dom.btnOpenPolicy.addEventListener('click', () => {
    dom.systemMenu.open = false;
    openModal('modal-policy', dom.systemMenuTrigger);
  });

  dom.btnOpenSco.addEventListener('click', () => {
    dom.systemMenu.open = false;
    openModal('modal-sco', dom.systemMenuTrigger);
  });

  document.addEventListener('click', (event) => {
    if (dom.systemMenu.open && !dom.systemMenu.contains(event.target)) dom.systemMenu.open = false;
  });

  dom.systemMenu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && dom.systemMenu.open) {
      event.preventDefault();
      event.stopPropagation();
      dom.systemMenu.open = false;
      dom.systemMenuTrigger.focus();
    }
  });

  for (const modal of [dom.modalPolicy, dom.modalSco]) {
    modal.addEventListener('click', (event) => {
      if (event.target === modal || event.target.closest('[data-modal-close]')) closeModal();
    });
  }

  dom.modalScoBody.addEventListener('click', async (event) => {
    if (event.target.closest('[data-retry-action="sco-health"]')) {
      await loadHealth();
      renderScoModalBody();
      return;
    }
    if (event.target.closest('#btn-sco-refresh')) {
      await Promise.all([loadHealth(), loadView(state.activeView, {}), loadWeatherSignal()]);
      renderScoModalBody();
      return;
    }
    const copyBtn = event.target.closest('[data-copy-sco-curl]');
    if (copyBtn) {
      const pre = document.getElementById('sco-curl-pre');
      if (pre) {
        const ok = await copyText(pre.textContent || '');
        if (ok) {
          copyBtn.textContent = '✓ Copied';
          announcePolite('Verification curl commands copied.');
          window.setTimeout(() => {
            if (copyBtn.isConnected) copyBtn.textContent = 'Copy curl Commands';
          }, 2000);
        }
      }
    }
  });

  window.addEventListener('hashchange', () => {
    const { view, params } = parseRoute();
    activateView(view, { route: routeParamsObject(params), historyMode: 'none' });
  });

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (askDrawer.isOpen()) askDrawer.close();
      else openGlobalAsk(dom.btnGlobalAsk);
      return;
    }

    if (lotHoldDemo.isOpen()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        lotHoldDemo.close();
      }
      return;
    }

    if (state.activeModalId) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal();
      }
      return;
    }

    if (askDrawer.isOpen()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        askDrawer.close();
      }
      return;
    }

    if (event.key === 'Escape') {
      if (state.navOpen) {
        event.preventDefault();
        closeMobileNav();
        return;
      }
      if (views.dispatch.closeDrawerIfOpen()) event.preventDefault();
      return;
    }

    const activeTag = document.activeElement?.tagName;
    const isTyping =
      activeTag === 'INPUT' ||
      activeTag === 'TEXTAREA' ||
      activeTag === 'SELECT' ||
      Boolean(document.activeElement?.isContentEditable);
    if (isTyping || event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === '/') {
      event.preventDefault();
      if (state.activeView === 'dispatch') views.dispatch.focusSearch();
      else if (state.activeView === 'fefo') views.fefo.focusSearch();
      else if (state.activeView === 'suppliers') views.suppliers.focusSearch();
    } else if (state.activeView === 'dispatch' && event.key === '[') {
      event.preventDefault();
      views.dispatch.stepQty(-1);
    } else if (state.activeView === 'dispatch' && event.key === ']') {
      event.preventDefault();
      views.dispatch.stepQty(1);
    } else if (state.activeView === 'dispatch' && event.key === '0') {
      event.preventDefault();
      views.dispatch.resetQty();
    }
  });
}

async function init() {
  initializeLanguage(document.querySelector('[data-language-toggle]'));
  bindGlobalEvents();
  dom.pickDaySelect.value = state.pickDay;
  dom.weatherModeSelect.value = state.weatherMode;

  const initial = parseRoute();
  activateView(initial.view, { route: routeParamsObject(initial.params), historyMode: 'replace', skipLoad: true });

  loadHealth();
  loadWeatherSignal();
  loadView(initial.view, routeParamsObject(initial.params));
  const bootSplash = document.getElementById('boot-splash');
  if (bootSplash) bootSplash.remove();
  const mainWorkspace = document.getElementById('main-workspace');
  if (mainWorkspace) mainWorkspace.removeAttribute('aria-busy');
}

init();
