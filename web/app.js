import { fetchHealth, fetchWeatherHumidity, getApiBase, isAbortError } from './api.js';
import { initializeLanguage } from './i18n.js';
import {
  copyText,
  escapeHtml,
  formatDateLabel,
  formatInt,
  formatNumber,
  formatTimestamp,
  normalizeStation,
  renderBadge,
  renderErrorBanner,
} from './format.js';
import { createLotHoldDemoModal } from './views/lot-hold-demo.js';
import { createBriefView } from './views/brief.js';
import { createDispatchView } from './views/dispatch.js';
import { createFefoView } from './views/fefo.js';
import { createHumidityView } from './views/humidity.js';
import { createOverviewView } from './views/overview.js';
import { createSuppliersView } from './views/suppliers.js';

const TAB_ORDER = ['brief', 'dispatch', 'fefo', 'suppliers', 'humidity', 'overview'];

const state = {
  activeTab: 'brief',
  pickDay: '2026-12-14',
  weatherMode: 'demo',
  context: null,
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
  dirtyTabs: new Set(['dispatch', 'fefo', 'suppliers', 'humidity', 'overview']),
  activeModalId: '',
  modalTriggerEl: null,
  releaseModalTrap: null,
};

const dom = {
  healthPill: document.getElementById('health-pill'),
  healthPillText: document.getElementById('health-pill-text'),
  snapshotValue: document.getElementById('ctx-snapshot'),
  pickDaySelect: document.getElementById('ctx-pick-day'),
  topSimIndicator: document.getElementById('top-sim-indicator'),
  weatherPill: document.getElementById('weather-pill'),
  weatherPillText: document.getElementById('weather-pill-text'),
  contextBanner: document.getElementById('global-context-banner'),
  btnOpenLotHoldDemo: document.getElementById('btn-open-lot-hold-demo'),
  systemMenu: document.getElementById('system-menu'),
  systemMenuTrigger: document.getElementById('system-menu-trigger'),
  btnOpenPolicy: document.getElementById('btn-open-policy'),
  btnOpenSco: document.getElementById('btn-open-sco'),
  tabList: document.querySelector('[role="tablist"]'),
  tabButtons: Array.from(document.querySelectorAll('[role="tab"]')),
  tabPanels: Array.from(document.querySelectorAll('[role="tabpanel"]')),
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
      if (typeof onEscape === 'function') {
        onEscape();
      }
      return;
    }
    if (event.key !== 'Tab') {
      return;
    }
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
  return () => {
    container.removeEventListener('keydown', onKeyDown);
  };
}

function handleEvidenceNavigation({ type, id }) {
  if (type === 'order') {
    state.dirtyTabs.delete('dispatch');
    activateTab('dispatch', { skipAutoLoad: true });
    views.dispatch.focusOrder(id, state.pickDay);
    return;
  }
  if (type === 'item') {
    state.dirtyTabs.delete('fefo');
    activateTab('fefo', { skipAutoLoad: true });
    views.fefo.load({ itemId: id, pickDay: state.pickDay });
    return;
  }
  if (type === 'supplier') {
    state.dirtyTabs.delete('suppliers');
    activateTab('suppliers', { skipAutoLoad: true });
    views.suppliers.load({ basis: 'committed', supplierId: id });
    return;
  }
  if (type === 'shipment') {
    state.dirtyTabs.delete('suppliers');
    activateTab('suppliers', { skipAutoLoad: true });
    views.suppliers.load({ basis: 'committed' });
    return;
  }
  if (type === 'issue') {
    state.dirtyTabs.delete('humidity');
    activateTab('humidity', { skipAutoLoad: true });
    views.humidity.load();
  }
}

const views = {
  brief: createBriefView({
    panel: document.getElementById('panel-brief'),
    getPickDay: () => state.pickDay,
    getWeatherMode: () => state.weatherMode,
    onContextUpdate: updateGlobalContext,
    onNavigate: handleEvidenceNavigation,
    trapFocus,
  }),

  dispatch: createDispatchView({
    panel: document.getElementById('panel-dispatch'),
    announcePolite,
    announceAssertive,
    trapFocus,
    onContextUpdate: (info) => {
      if (info.context) {
        updateGlobalContext(info.context);
      }
      state.simSummary = {
        sku: info.sku || 'PART001',
        eligibleOnHand: info.eligibleOnHand ?? null,
        simulating: Boolean(info.simulating),
        extraQty: info.extraQty ?? 0,
      };
      renderTopSimIndicator();
      if (state.activeModalId === 'modal-sco') {
        renderScoModalBody();
      }
    },
    onJumpToFefo: ({ itemId, pickDay }) => {
      state.dirtyTabs.delete('fefo');
      activateTab('fefo', { skipAutoLoad: true });
      views.fefo.load({ itemId: itemId || 'PART004', pickDay: pickDay || state.pickDay });
    },
    onJumpToSupplier: ({ supplierId }) => {
      state.dirtyTabs.delete('suppliers');
      activateTab('suppliers', { skipAutoLoad: true });
      views.suppliers.load({ basis: 'committed', supplierId: supplierId || '' });
    },
  }),

  fefo: createFefoView({
    panel: document.getElementById('panel-fefo'),
    announcePolite,
    getContext: () => state.context,
    onJumpToDispatch: () => {
      activateTab('dispatch');
    },
  }),

  suppliers: createSuppliersView({
    panel: document.getElementById('panel-suppliers'),
    announcePolite,
  }),

  humidity: createHumidityView({
    panel: document.getElementById('panel-humidity'),
    getWeatherMode: () => state.weatherMode,
    onWeatherModeChange: (mode) => {
      state.weatherMode = mode;
      views.brief.resetSession();
      state.dirtyTabs.add('brief');
      loadTopWeatherSignal();
      if (state.activeTab === 'brief') views.brief.load(state.pickDay, state.weatherMode);
    },
    onWeatherUpdate: (data, err) => {
      state.latestWeather = data;
      state.latestWeatherError = err;
      renderWeatherPill();
      if (state.activeModalId === 'modal-sco') {
        renderScoModalBody();
      }
    },
  }),

  overview: createOverviewView({
    panel: document.getElementById('panel-overview'),
    onJumpToFefo: ({ itemId, pickDay }) => {
      state.dirtyTabs.delete('fefo');
      activateTab('fefo', { skipAutoLoad: true });
      views.fefo.load({ itemId: itemId || 'PART004', pickDay: pickDay || state.pickDay });
    },
    onJumpToSuppliers: () => {
      activateTab('suppliers');
    },
    onOpenSco: () => {
      openModal('modal-sco', dom.btnOpenSco);
    },
  }),
};

const lotHoldDemo = createLotHoldDemoModal({
  modalEl: dom.modalLotHoldDemo,
  getWorkbenchPickDay: () => state.pickDay,
  announcePolite,
  trapFocus,
  onJumpToFefo: ({ itemId, pickDay }) => {
    state.dirtyTabs.delete('fefo');
    activateTab('fefo', { skipAutoLoad: true, focusPanel: true });
    views.fefo.load({ itemId, pickDay });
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
    textEl.textContent = 'Checking API…';
    return;
  }

  if (state.healthError) {
    pill.className = 'status-pill is-down';
    textEl.textContent = 'API Offline · Retry';
    pill.title = `${state.healthError.message || 'Health check failed'} — click to retry`;
    return;
  }

  if (state.health && state.health.status === 'ok') {
    const source = state.health.source;
    pill.className = source === 'sco' ? 'status-pill is-live' : 'status-pill is-csv';
    textEl.textContent = formatBackendSourceLabel(state.health);
    pill.title = `Backend ${state.health.status} · Source: ${source} · Dataset: ${state.health.datasetVersion || '—'} (click for details)`;
    return;
  }

  pill.className = 'status-pill is-checking';
  textEl.textContent = 'Checking API…';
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
    if (state.activeModalId === 'modal-sco') {
      renderScoModalBody();
    }
  } catch (error) {
    if (isAbortError(error)) return;
    state.healthError = error;
    state.healthLoading = false;
    renderHealthPill();
    if (state.activeModalId === 'modal-sco') {
      renderScoModalBody();
    }
  }
}

function updateGlobalContext(ctx) {
  if (!ctx) return;
  state.context = ctx;

  if (ctx.snapshotDate) {
    dom.snapshotValue.textContent = formatDateLabel(ctx.snapshotDate);
  }
}

function renderTopSimIndicator() {
  const { simulating, eligibleOnHand, extraQty, sku } = state.simSummary;
  if (!simulating) {
    dom.topSimIndicator.hidden = true;
    dom.topSimIndicator.textContent = '';
    return;
  }
  const onHand = eligibleOnHand !== null && eligibleOnHand !== undefined ? formatInt(eligibleOnHand) : '—';
  dom.topSimIndicator.hidden = false;
  dom.topSimIndicator.textContent = `🔒 Sim +${extraQty} ${sku} (On-Hand ${onHand})`;
}

function renderWeatherPill() {
  const pill = dom.weatherPill;
  const textEl = dom.weatherPillText;
  if (state.latestWeatherError) {
    pill.className = 'weather-pill is-error';
    textEl.textContent = 'Weather Offline';
    pill.title = 'Weather signal error — click to open Humidity & Alerts';
    return;
  }
  if (!state.latestWeather) {
    pill.className = 'weather-pill is-normal';
    textEl.textContent = 'Weather…';
    return;
  }
  const station = normalizeStation(state.latestWeather.station);
  const obs = state.latestWeather.observations?.at(-1);
  const rh = obs ? `${formatNumber(obs.humidity)}% RH` : 'No reading';
  const modeLabel =
    state.latestWeather.mode === 'demo'
      ? 'Synthetic Replay'
      : state.latestWeather.mode === 'live'
        ? 'Live NWS'
        : 'Recorded';
  const isHigh = state.latestWeather.state === 'high';
  pill.className = `weather-pill ${isHigh ? '' : 'is-normal'}`;
  textEl.textContent = isHigh ? `${modeLabel} Weather · High` : `${modeLabel} Weather`;
  pill.title = `${station.id} · ${rh} · Outdoor weather advisory`;
}

function activateTab(tabId, { skipAutoLoad = false, focusPanel = false } = {}) {
  if (!TAB_ORDER.includes(tabId)) {
    return;
  }
  state.activeTab = tabId;

  for (const btn of dom.tabButtons) {
    const selected = btn.getAttribute('data-tab') === tabId;
    btn.setAttribute('aria-selected', String(selected));
    btn.tabIndex = selected ? 0 : -1;
  }

  for (const panelEl of dom.tabPanels) {
    const active = panelEl.getAttribute('data-tab-panel') === tabId;
    panelEl.hidden = !active;
  }

  if (!skipAutoLoad && state.dirtyTabs.has(tabId)) {
    state.dirtyTabs.delete(tabId);
    loadTab(tabId);
  }

  if (focusPanel) {
    const activePanel = dom.tabPanels.find((p) => p.getAttribute('data-tab-panel') === tabId);
    if (activePanel) {
      activePanel.setAttribute('tabindex', '-1');
      activePanel.focus();
    }
  }
}

function loadTab(tabId) {
  if (tabId === 'brief') {
    views.brief.load(state.pickDay);
  } else if (tabId === 'dispatch') {
    views.dispatch.load(state.pickDay);
  } else if (tabId === 'fefo') {
    views.fefo.load({ pickDay: state.pickDay });
  } else if (tabId === 'suppliers') {
    views.suppliers.load();
  } else if (tabId === 'humidity') {
    views.humidity.load();
  } else if (tabId === 'overview') {
    views.overview.load(state.pickDay);
  }
}

function openModal(modalId, triggerEl = null) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  if (lotHoldDemo.isOpen()) {
    lotHoldDemo.close();
  }
  if (state.activeModalId && state.activeModalId !== modalId) {
    closeModal();
  }
  state.activeModalId = modalId;
  state.modalTriggerEl = triggerEl || document.activeElement;
  if (modalId === 'modal-sco') {
    renderScoModalBody();
  }
  modal.hidden = false;

  const dialog = modal.querySelector('[role="dialog"]');
  if (dialog) {
    state.releaseModalTrap = trapFocus(dialog, closeModal);
    const closeBtn = dialog.querySelector('[data-modal-close]');
    if (closeBtn) {
      closeBtn.focus();
    } else {
      dialog.focus();
    }
  }
}

function closeModal() {
  if (!state.activeModalId) return;
  const modal = document.getElementById(state.activeModalId);
  if (modal) {
    modal.hidden = true;
  }
  if (typeof state.releaseModalTrap === 'function') {
    state.releaseModalTrap();
    state.releaseModalTrap = null;
  }
  const trigger = state.modalTriggerEl;
  state.activeModalId = '';
  state.modalTriggerEl = null;
  if (trigger && typeof trigger.focus === 'function') {
    trigger.focus();
  }
}

function renderScoModalBody() {
  const summary = views.dispatch.getContextSummary();
  const ctx = summary.context || state.context || {};
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const scoUrl = (window.__HOLIDAY_RUSH_SCO_URL__ || (local ? 'http://127.0.0.1:58173' : '')).replace(/\/+$/, '');
  const apiUrl = new URL(getApiBase(), window.location.origin).href;
  const onHand = summary.eligibleOnHand !== null && summary.eligibleOnHand !== undefined
    ? formatInt(summary.eligibleOnHand)
    : '—';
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
          <div class="kv-item"><span class="kv-label">Workbench Pick Day</span><span class="kv-value mono">${escapeHtml(ctx.pickDay || state.pickDay)}</span></div>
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

async function loadTopWeatherSignal() {
  try {
    const data = await fetchWeatherHumidity({ mode: state.weatherMode }, 'top-weather');
    state.latestWeather = data;
    state.latestWeatherError = null;
    renderWeatherPill();
  } catch (error) {
    if (isAbortError(error)) return;
    state.latestWeatherError = error;
    renderWeatherPill();
  }
}

function bindGlobalEvents() {
  dom.pickDaySelect.addEventListener('change', () => {
    const nextDay = dom.pickDaySelect.value;
    state.pickDay = nextDay;
    views.brief.resetSession();
    state.dirtyTabs.add('dispatch');
    state.dirtyTabs.add('brief');
    state.dirtyTabs.add('fefo');
    state.dirtyTabs.add('overview');

    dom.contextBanner.hidden = false;
    dom.contextBanner.innerHTML = `
      <span>Scenario Pick Day switched to <strong class="mono">${escapeHtml(formatDateLabel(nextDay))}</strong>. Cutoff dates and due orders recalculated from the frozen ERP snapshot.</span>
      <button type="button" class="btn btn-xs" id="btn-dismiss-ctx-banner">Dismiss</button>
    `;

    state.dirtyTabs.delete(state.activeTab);
    loadTab(state.activeTab);
    announcePolite(`Scenario Pick Day switched to ${formatDateLabel(nextDay)}.`);
  });

  dom.contextBanner.addEventListener('click', (event) => {
    if (event.target.closest('#btn-dismiss-ctx-banner')) {
      dom.contextBanner.hidden = true;
    }
  });

  dom.healthPill.addEventListener('click', () => {
    if (state.healthError) {
      loadHealth();
      announcePolite('Retrying backend health check.');
      return;
    }
    openModal('modal-sco', dom.healthPill);
  });

  dom.btnOpenLotHoldDemo.addEventListener('click', () => {
    closeModal();
    lotHoldDemo.open(dom.btnOpenLotHoldDemo);
  });

  dom.weatherPill.addEventListener('click', () => {
    activateTab('humidity');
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

  dom.tabList.addEventListener('click', (event) => {
    const tabBtn = event.target.closest('[role="tab"]');
    if (!tabBtn) return;
    activateTab(tabBtn.getAttribute('data-tab'));
  });

  dom.tabList.addEventListener('keydown', (event) => {
    const currentIdx = dom.tabButtons.indexOf(document.activeElement);
    if (currentIdx === -1) return;

    let nextIdx = null;
    if (event.key === 'ArrowRight') {
      nextIdx = (currentIdx + 1) % dom.tabButtons.length;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (currentIdx - 1 + dom.tabButtons.length) % dom.tabButtons.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = dom.tabButtons.length - 1;
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activateTab(dom.tabButtons[currentIdx].getAttribute('data-tab'));
      return;
    }

    if (nextIdx !== null) {
      event.preventDefault();
      const targetBtn = dom.tabButtons[nextIdx];
      targetBtn.focus();
      activateTab(targetBtn.getAttribute('data-tab'));
    }
  });

  for (const modal of [dom.modalPolicy, dom.modalSco]) {
    modal.addEventListener('click', (event) => {
      if (event.target === modal || event.target.closest('[data-modal-close]')) {
        closeModal();
      }
    });
  }

  dom.modalScoBody.addEventListener('click', async (event) => {
    if (event.target.closest('[data-retry-action="sco-health"]')) {
      await loadHealth();
      renderScoModalBody();
      return;
    }
    if (event.target.closest('#btn-sco-refresh')) {
      await Promise.all([
        loadHealth(),
        loadTab(state.activeTab),
        loadTopWeatherSignal(),
      ]);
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

  document.addEventListener('keydown', (event) => {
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

    if (event.key === 'Escape') {
      if (views.dispatch.closeDrawerIfOpen()) {
        event.preventDefault();
      }
      return;
    }

    const activeTag = document.activeElement?.tagName;
    const isTyping =
      activeTag === 'INPUT' ||
      activeTag === 'TEXTAREA' ||
      activeTag === 'SELECT' ||
      Boolean(document.activeElement?.isContentEditable);

    if (isTyping || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    if (event.key === '/') {
      event.preventDefault();
      if (state.activeTab === 'brief') {
        views.brief.focusAsk();
      } else if (state.activeTab === 'dispatch') {
        views.dispatch.focusSearch();
      } else if (state.activeTab === 'fefo') {
        views.fefo.focusSearch();
      } else if (state.activeTab === 'suppliers') {
        views.suppliers.focusSearch();
      }
    } else if (state.activeTab === 'dispatch' && event.key === '[') {
      event.preventDefault();
      views.dispatch.stepQty(-1);
    } else if (state.activeTab === 'dispatch' && event.key === ']') {
      event.preventDefault();
      views.dispatch.stepQty(1);
    } else if (state.activeTab === 'dispatch' && event.key === '0') {
      event.preventDefault();
      views.dispatch.resetQty();
    }
  });
}

function init() {
  initializeLanguage(document.querySelector('[data-language-toggle]'));
  bindGlobalEvents();
  state.dirtyTabs.delete('brief');
  loadHealth();
  views.brief.load(state.pickDay);
  loadTopWeatherSignal();
}

init();
