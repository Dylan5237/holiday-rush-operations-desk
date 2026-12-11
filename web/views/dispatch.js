import { originalText } from '../i18n.js';
import {
  fetchDispatchOrder,
  fetchDispatchOverview,
  fetchDispatchSimulate,
  fetchDispatchUnlockPreview,
  isAbortError,
} from '../api.js';
import {
  addCalendarDays,
  buildChaseBrief,
  copyText,
  escapeHtml,
  formatDateLabel,
  formatInt,
  formatNumber,
  isValidIsoDate,
  normalizeDiffEntry,
  renderBadge,
  renderErrorBanner,
  renderSkeletonCards,
  renderSkeletonRows,
  shortId,
} from '../format.js';

const PRESET_QTYS = [0, 10, 25, 50];

export function createDispatchView({
  panel,
  announcePolite,
  announceAssertive,
  onContextUpdate,
  onJumpToFefo,
  onJumpToSupplier,
  trapFocus,
}) {
  const state = {
    pickDay: '2026-12-14',
    overview: null,
    overviewLoading: false,
    overviewError: null,
    simulation: null,
    simLoading: false,
    simError: null,
    selectedOrderId: '',
    orderDetail: null,
    receiptDetail: null,
    orderLoading: false,
    orderError: null,
    unlockPreview: null,
    unlockLoading: false,
    unlockError: null,
    unlockSlow: false,
    unlockSeq: 0,
    unlockTimer: null,
    sku: 'PART001',
    pinnedShipmentLineId: '',
    extraQty: 0,
    previousExtraQty: 0,
    compareMode: 'baseline', // 'baseline' | 'previous'
    availableDate: '2026-12-14',
    expirationDate: addCalendarDays('2026-12-14', 31),
    datesCustomized: false,
    filter: 'all', // 'all' | 'blocked' | 'changed' | 'entered' | 'displaced'
    searchQuery: '',
    diffExpanded: false,
    simOptionsOpen: false,
    mobileSimExpanded: false,
    mobileDrawerOpen: false,
    lastFocusedTrigger: null,
    releaseFocusTrap: null,
    mounted: false,
  };

  let els = {};

  function mount() {
    if (state.mounted) {
      return;
    }
    panel.innerHTML = `
      <div class="stack-md view-fill">
        <div id="dispatch-error-mount"></div>
        <div id="dispatch-kpi-mount"></div>

        <section class="sim-bar" id="dispatch-sim-bar" aria-label="Read-only receipt simulator">
          <div class="sim-mobile-bar">
            <div class="sim-group">
              <span class="badge badge-sim mono" id="sim-mobile-summary">Baseline (+0) · PART001</span>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="sim-mobile-toggle" aria-expanded="false" aria-controls="sim-controls-body">
              What-If Sim
            </button>
          </div>

          <div class="sim-controls-body is-collapsed" id="sim-controls-body">
            <div class="sim-row">
              <div class="sim-group">
                <span class="control-label">What-If Receipt</span>
                <span class="badge badge-neutral mono" id="sim-sku-pill">PART001</span>

                <div class="segmented-group" id="sim-preset-group" role="radiogroup" aria-label="Preset receipt quantities">
                  ${PRESET_QTYS.map(
                    (qty, idx) => `
                    <button
                      type="button"
                      role="radio"
                      class="seg-btn mono"
                      data-sim-preset="${qty}"
                      aria-checked="${qty === 0 ? 'true' : 'false'}"
                      tabindex="${idx === 0 ? '0' : '-1'}"
                    >+${qty}</button>
                  `,
                  ).join('')}
                </div>

                <div class="qty-stepper" aria-label="Custom receipt quantity">
                  <button type="button" class="btn btn-secondary btn-sm mono" id="sim-step-minus" aria-label="Decrease simulated receipt by 1">-</button>
                  <input
                    id="sim-qty-input"
                    type="number"
                    min="0"
                    step="1"
                    value="0"
                    class="text-input qty-input mono"
                    aria-label="Custom qualified receipt quantity"
                  >
                  <button type="button" class="btn btn-secondary btn-sm mono" id="sim-step-plus" aria-label="Increase simulated receipt by 1">+</button>
                  <button type="button" class="btn btn-secondary btn-sm" id="sim-reset-btn" hidden>Reset</button>
                </div>
              </div>

              <div class="sim-group">
                <span class="badge badge-neutral mono" id="sim-readonly-badge">Baseline · Read-Only</span>
                <span class="badge badge-info mono" id="sim-line-pill" hidden></span>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  id="sim-options-toggle"
                  aria-expanded="false"
                  aria-controls="sim-advanced-row"
                >Options &amp; Dates ▾</button>
              </div>
            </div>

            <div class="sim-advanced-row" id="sim-advanced-row" hidden>
              <div class="sim-row">
                <div class="sim-group">
                  <label class="control-label" for="sim-sku-select">SKU</label>
                  <select id="sim-sku-select" class="select-input mono"></select>

                  <span class="control-label">Compare</span>
                  <div class="segmented-group" id="sim-compare-group" role="radiogroup" aria-label="Simulation comparison basis">
                    <button
                      type="button"
                      role="radio"
                      class="seg-btn is-active"
                      data-compare-mode="baseline"
                      aria-checked="true"
                      tabindex="0"
                    >vs. Baseline (+0)</button>
                    <button
                      type="button"
                      role="radio"
                      class="seg-btn"
                      data-compare-mode="previous"
                      aria-checked="false"
                      tabindex="-1"
                    >vs. Previous Step</button>
                  </div>
                  <span class="cell-secondary mono" id="sim-compare-pair"></span>
                </div>

                <div class="sim-group">
                  <div class="sim-date-field">
                    <label class="control-label" for="sim-available-date">Available</label>
                    <input id="sim-available-date" type="date" class="text-input mono" value="${escapeHtml(state.availableDate)}">
                  </div>
                  <div class="sim-date-field">
                    <label class="control-label" for="sim-expiration-date">Expiration</label>
                    <input id="sim-expiration-date" type="date" class="text-input mono" value="${escapeHtml(state.expirationDate)}">
                  </div>
                </div>
              </div>
            </div>

            <div id="sim-date-hint" class="sim-date-warning" hidden></div>
          </div>
        </section>

        <div id="dispatch-diff-mount"></div>

        <div class="dispatch-split">
          <section class="queue-panel" aria-label="Priority order queue">
            <div class="queue-toolbar">
              <div class="queue-toolbar-row">
                <div class="filter-chips" id="dispatch-filter-chips" role="group" aria-label="Filter dispatch orders"></div>
                <div class="search-wrap">
                  <label class="sr-only" for="dispatch-search">Search order ID or customer</label>
                  <input
                    id="dispatch-search"
                    type="search"
                    class="text-input"
                    placeholder="Search Order ID or Customer (/)"
                    autocomplete="off"
                  >
                </div>
                <div class="queue-meta-inline">
                  <span class="cell-secondary mono" id="dispatch-queue-count"></span>
                  <details class="inline-disclosure inline-disclosure-compact">
                    <summary>Priority rule</summary>
                    <div class="inline-disclosure-body mono">CommittedShipDate ASC → PlacedDate ASC → OrderId ASC (Locked)</div>
                  </details>
                </div>
              </div>
            </div>

            <div id="dispatch-queue-body"></div>
          </section>

          <div class="drawer-backdrop" id="dispatch-drawer-backdrop"></div>
          <aside
            class="drawer-panel"
            id="dispatch-drawer-panel"
            aria-label="Order evidence and inbound chase drawer"
          >
            <div id="dispatch-drawer-mount"></div>
          </aside>
        </div>
      </div>
    `;

    els = {
      errorMount: panel.querySelector('#dispatch-error-mount'),
      kpiMount: panel.querySelector('#dispatch-kpi-mount'),
      simBar: panel.querySelector('#dispatch-sim-bar'),
      simMobileToggle: panel.querySelector('#sim-mobile-toggle'),
      simMobileSummary: panel.querySelector('#sim-mobile-summary'),
      simControlsBody: panel.querySelector('#sim-controls-body'),
      simSkuPill: panel.querySelector('#sim-sku-pill'),
      simSkuSelect: panel.querySelector('#sim-sku-select'),
      simPresetGroup: panel.querySelector('#sim-preset-group'),
      simStepMinus: panel.querySelector('#sim-step-minus'),
      simStepPlus: panel.querySelector('#sim-step-plus'),
      simQtyInput: panel.querySelector('#sim-qty-input'),
      simResetBtn: panel.querySelector('#sim-reset-btn'),
      simReadonlyBadge: panel.querySelector('#sim-readonly-badge'),
      simLinePill: panel.querySelector('#sim-line-pill'),
      simOptionsToggle: panel.querySelector('#sim-options-toggle'),
      simAdvancedRow: panel.querySelector('#sim-advanced-row'),
      simCompareGroup: panel.querySelector('#sim-compare-group'),
      simComparePair: panel.querySelector('#sim-compare-pair'),
      simAvailableDate: panel.querySelector('#sim-available-date'),
      simExpirationDate: panel.querySelector('#sim-expiration-date'),
      simDateHint: panel.querySelector('#sim-date-hint'),
      diffMount: panel.querySelector('#dispatch-diff-mount'),
      filterChips: panel.querySelector('#dispatch-filter-chips'),
      searchInput: panel.querySelector('#dispatch-search'),
      queueCount: panel.querySelector('#dispatch-queue-count'),
      queueBody: panel.querySelector('#dispatch-queue-body'),
      drawerBackdrop: panel.querySelector('#dispatch-drawer-backdrop'),
      drawerPanel: panel.querySelector('#dispatch-drawer-panel'),
      drawerMount: panel.querySelector('#dispatch-drawer-mount'),
    };

    bindStaticListeners();
    state.mounted = true;
  }

  function bindStaticListeners() {
    els.simMobileToggle.addEventListener('click', () => {
      state.mobileSimExpanded = !state.mobileSimExpanded;
      renderSimBar();
    });

    els.simOptionsToggle.addEventListener('click', () => {
      state.simOptionsOpen = !state.simOptionsOpen;
      renderSimBar();
    });

    els.simSkuSelect.addEventListener('change', () => {
      state.sku = els.simSkuSelect.value;
      state.receiptDetail = state.orderDetail;
      if (state.pinnedShipmentLineId) {
        state.pinnedShipmentLineId = '';
      }
      if (state.selectedOrderId) {
        loadUnlockPreview();
      }
      if (isSimQueryNeeded()) {
        runSimulation();
      } else {
        renderSimBar();
      }
    });

    els.simPresetGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-sim-preset]');
      if (!btn) {
        return;
      }
      const qty = Number(btn.getAttribute('data-sim-preset'));
      setSimulationQty(qty);
    });

    els.simPresetGroup.addEventListener('keydown', (event) => {
      const buttons = Array.from(els.simPresetGroup.querySelectorAll('[data-sim-preset]'));
      const currentIdx = buttons.indexOf(document.activeElement);
      if (currentIdx === -1) {
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        const nextIdx = (currentIdx + delta + buttons.length) % buttons.length;
        const nextBtn = buttons[nextIdx];
        nextBtn.focus();
        setSimulationQty(Number(nextBtn.getAttribute('data-sim-preset')));
      }
    });

    els.simStepMinus.addEventListener('click', () => {
      setSimulationQty(Math.max(0, state.extraQty - 1));
    });

    els.simStepPlus.addEventListener('click', () => {
      setSimulationQty(state.extraQty + 1);
    });

    els.simQtyInput.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const step = event.shiftKey ? 5 : 1;
        const next = event.key === 'ArrowUp' ? state.extraQty + step : Math.max(0, state.extraQty - step);
        setSimulationQty(next);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const parsed = parseNonNegativeInt(els.simQtyInput.value);
        setSimulationQty(parsed);
      }
    });

    els.simQtyInput.addEventListener('change', () => {
      const parsed = parseNonNegativeInt(els.simQtyInput.value);
      setSimulationQty(parsed);
    });

    els.simResetBtn.addEventListener('click', () => {
      resetQty();
    });

    els.simCompareGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-compare-mode]');
      if (!btn) {
        return;
      }
      setCompareMode(btn.getAttribute('data-compare-mode'));
    });

    els.simCompareGroup.addEventListener('keydown', (event) => {
      const buttons = Array.from(els.simCompareGroup.querySelectorAll('[data-compare-mode]'));
      const idx = buttons.indexOf(document.activeElement);
      if (idx === -1) {
        return;
      }
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const next = buttons[(idx + 1) % buttons.length];
        next.focus();
        setCompareMode(next.getAttribute('data-compare-mode'));
      }
    });

    const handleDateInputChange = () => {
      const avail = els.simAvailableDate.value;
      const exp = els.simExpirationDate.value;
      if (isValidIsoDate(avail)) {
        state.availableDate = avail;
        state.datesCustomized = true;
      }
      if (isValidIsoDate(exp)) {
        state.expirationDate = exp;
        state.datesCustomized = true;
      }
      renderSimBar();
      if (state.selectedOrderId) {
        loadUnlockPreview();
      }
      if (isSimQueryNeeded()) {
        runSimulation();
      }
    };

    els.simAvailableDate.addEventListener('change', handleDateInputChange);
    els.simExpirationDate.addEventListener('change', handleDateInputChange);

    els.simLinePill.addEventListener('click', (event) => {
      if (event.target.closest('[data-clear-line]')) {
        state.pinnedShipmentLineId = '';
        renderSimBar();
        if (state.selectedOrderId) {
          loadUnlockPreview();
        }
        if (isSimQueryNeeded()) {
          runSimulation();
        }
      }
    });

    els.filterChips.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-queue-filter]');
      if (!chip) {
        return;
      }
      state.filter = chip.getAttribute('data-queue-filter');
      renderQueue();
    });

    els.searchInput.addEventListener('input', () => {
      state.searchQuery = els.searchInput.value.trim();
      renderQueue();
    });

    els.errorMount.addEventListener('click', (event) => {
      const retry = event.target.closest('[data-retry-action]');
      if (!retry) {
        return;
      }
      const action = retry.getAttribute('data-retry-action');
      if (action === 'overview') {
        load(state.pickDay);
      } else if (action === 'simulate') {
        runSimulation();
      }
    });

    els.diffMount.addEventListener('click', (event) => {
      if (event.target.closest('#btn-toggle-diff-breakdown')) {
        state.diffExpanded = !state.diffExpanded;
        renderDiffBanner();
        return;
      }
      const drill = event.target.closest('[data-drill-order-id]');
      if (drill) {
        const orderId = drill.getAttribute('data-drill-order-id');
        selectOrder(orderId, {
          openMobileDrawer: isCompactViewport(),
          focusDrawer: true,
          triggerEl: drill,
        });
      }
    });

    els.queueBody.addEventListener('click', (event) => {
      const copyBtn = event.target.closest('[data-copy-text]');
      if (copyBtn) {
        event.stopPropagation();
        handleCopyButton(copyBtn, copyBtn.getAttribute('data-copy-text'), 'Order ID copied');
        return;
      }
      const row = event.target.closest('[data-order-id]');
      if (!row) {
        return;
      }
      const orderId = row.getAttribute('data-order-id');
      const openDrawer = Boolean(event.target.closest('[data-inspect-order]')) || isCompactViewport();
      selectOrder(orderId, {
        openMobileDrawer: openDrawer,
        focusDrawer: openDrawer,
        triggerEl: row,
      });
    });

    els.queueBody.addEventListener('keydown', (event) => {
      const row = event.target.closest('tr[data-order-id]');
      if (!row) {
        return;
      }
      const rows = Array.from(els.queueBody.querySelectorAll('tr[data-order-id]'));
      const idx = rows.indexOf(row);
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const nextIdx = event.key === 'ArrowDown' ? Math.min(rows.length - 1, idx + 1) : Math.max(0, idx - 1);
        const nextRow = rows[nextIdx];
        if (nextRow) {
          nextRow.focus();
          selectOrder(nextRow.getAttribute('data-order-id'), { openMobileDrawer: false });
        }
      } else if (event.key === 'Enter' || event.key === ' ') {
        if (event.target.closest('button')) {
          return;
        }
        event.preventDefault();
        selectOrder(row.getAttribute('data-order-id'), {
          openMobileDrawer: isCompactViewport(),
          focusDrawer: true,
          triggerEl: row,
        });
      }
    });

    els.drawerBackdrop.addEventListener('click', () => {
      closeDrawer();
    });

    els.drawerMount.addEventListener('click', (event) => {
      if (event.target.closest('[data-close-drawer]')) {
        closeDrawer();
        return;
      }
      const retry = event.target.closest('[data-retry-action]');
      if (retry) {
        const action = retry.getAttribute('data-retry-action');
        if (action === 'order-detail' && state.selectedOrderId) {
          selectOrder(state.selectedOrderId, { openMobileDrawer: state.mobileDrawerOpen });
        } else if (action === 'unlock-preview' && state.selectedOrderId) {
          loadUnlockPreview();
        }
        return;
      }
      const copyBtn = event.target.closest('[data-copy-text]');
      if (copyBtn) {
        handleCopyButton(copyBtn, copyBtn.getAttribute('data-copy-text'), 'Copied to clipboard');
        return;
      }
      const previewMinBtn = event.target.closest('[data-preview-min-qty]');
      if (previewMinBtn) {
        const qty = Number(previewMinBtn.getAttribute('data-preview-min-qty'));
        const sku = previewMinBtn.getAttribute('data-preview-sku') || state.sku;
        const lineId = previewMinBtn.getAttribute('data-preview-line') || '';
        state.sku = sku;
        state.receiptDetail = state.orderDetail;
        if (lineId) {
          state.pinnedShipmentLineId = lineId;
        }
        setSimulationQty(qty);
        return;
      }
      const useSimBtn = event.target.closest('[data-use-candidate-line]');
      if (useSimBtn) {
        const lineId = useSimBtn.getAttribute('data-use-candidate-line') || '';
        const sku = useSimBtn.getAttribute('data-candidate-sku') || state.sku;
        state.pinnedShipmentLineId = lineId;
        state.sku = sku;
        state.receiptDetail = state.orderDetail;
        state.simOptionsOpen = true;
        renderSimBar();
        loadUnlockPreview();
        if (isSimQueryNeeded()) {
          runSimulation();
        }
        announcePolite(`Selected candidate line ${shortId(lineId, 12)} for read-only simulation.`);
        return;
      }
      const chaseBtn = event.target.closest('[data-copy-chase-index]');
      if (chaseBtn) {
        const idx = Number(chaseBtn.getAttribute('data-copy-chase-index'));
        const candidate = state.orderDetail?.inTransitLinks?.[idx];
        if (candidate && state.orderDetail) {
          const brief = buildChaseBrief({
            context: state.orderDetail.context || state.overview?.context,
            order: state.orderDetail.order,
            shortages: state.orderDetail.shortages,
            candidate,
          });
          handleCopyButton(
            chaseBtn,
            brief,
            `Chase brief copied for shipment ${shortId(candidate.shipmentId, 8)}`,
          );
        }
        return;
      }
      const fefoBtn = event.target.closest('[data-jump-fefo]');
      if (fefoBtn) {
        const itemId = fefoBtn.getAttribute('data-jump-fefo');
        if (typeof onJumpToFefo === 'function') {
          onJumpToFefo({ itemId, pickDay: state.pickDay });
        }
        return;
      }
      const supBtn = event.target.closest('[data-jump-supplier]');
      if (supBtn) {
        const supplierId = supBtn.getAttribute('data-jump-supplier');
        if (typeof onJumpToSupplier === 'function') {
          onJumpToSupplier({ supplierId });
        }
      }
    });
  }

  function parseNonNegativeInt(raw) {
    const num = Math.floor(Number(raw));
    if (!Number.isFinite(num) || num < 0) {
      return 0;
    }
    return num;
  }

  function isCompactViewport() {
    return window.innerWidth < 1280;
  }

  function isSimQueryNeeded() {
    return state.extraQty > 0 || state.compareMode === 'previous';
  }

  function matchingReceipt(detail, sku) {
    const links = (detail?.inTransitLinks || []).filter((link) => link.itemId === sku);
    return links.find((link) => link.shipmentLineId === state.pinnedShipmentLineId) || links[0] || null;
  }

  function getActiveShipmentLineId() {
    return matchingReceipt(state.orderDetail, getTargetSkuForDetail(state.orderDetail))?.shipmentLineId || '';
  }

  function getTargetSkuForDetail(detail) {
    const shortages = detail?.shortages || [];
    if (shortages.some((s) => s.itemId === state.sku)) {
      return state.sku;
    }
    return shortages[0]?.itemId || state.sku;
  }

  function getPrimaryBottleneck() {
    const bottlenecks = state.overview?.bottlenecks || [];
    return bottlenecks.find((b) => b.itemId === state.sku) || bottlenecks[0] || null;
  }

  function notifyGlobalContext() {
    const ctx = state.simulation?.context || state.overview?.context || null;
    const primary = getPrimaryBottleneck();
    if (typeof onContextUpdate === 'function') {
      onContextUpdate({
        context: ctx,
        sku: primary?.itemId || state.sku,
        eligibleOnHand: state.simulation?.scoEligibleOnHand ?? primary?.eligibleOnHand ?? null,
        simulating: state.extraQty > 0,
        extraQty: state.extraQty,
      });
    }
  }

  async function load(pickDay = state.pickDay) {
    mount();
    state.pickDay = pickDay;
    if (!state.datesCustomized) {
      state.availableDate = pickDay;
      state.expirationDate = addCalendarDays(pickDay, 31);
    }

    state.overviewLoading = true;
    state.overviewError = null;
    state.simulation = null;
    state.simError = null;
    state.extraQty = 0;
    state.previousExtraQty = 0;
    state.compareMode = 'baseline';
    state.pinnedShipmentLineId = '';
    state.orderDetail = null;
    state.receiptDetail = null;
    state.orderError = null;
    state.unlockPreview = null;
    state.unlockError = null;
    state.unlockLoading = false;
    state.unlockSlow = false;
    state.unlockSeq += 1;
    clearUnlockTimer();
    renderAll();

    try {
      const data = await fetchDispatchOverview({ pickDay });
      state.overview = data;
      state.overviewLoading = false;
      state.overviewError = null;

      if (Array.isArray(data?.bottlenecks) && data.bottlenecks.length > 0) {
        if (!data.bottlenecks.some((b) => b.itemId === state.sku)) {
          state.sku = data.bottlenecks[0].itemId;
        }
      }

      const orders = Array.isArray(data?.orders) ? data.orders : [];
      const defaultOrder = orders.find((o) => !o.ready) || orders[0] || null;
      state.selectedOrderId = defaultOrder?.orderId || '';

      notifyGlobalContext();
      renderAll();

      if (state.selectedOrderId) {
        await selectOrder(state.selectedOrderId, { openMobileDrawer: false });
      }
    } catch (error) {
      if (isAbortError(error)) {
        return;
      }
      state.overviewLoading = false;
      state.overviewError = error;
      renderAll();
    }
  }

  async function selectOrder(orderId, { openMobileDrawer = false, focusDrawer = false, triggerEl = null } = {}) {
    if (!orderId) {
      return;
    }
    state.selectedOrderId = orderId;
    if (triggerEl) {
      state.lastFocusedTrigger = triggerEl;
    }
    if (openMobileDrawer && isCompactViewport()) {
      state.mobileDrawerOpen = true;
    }
    state.orderLoading = true;
    state.orderError = null;
    state.unlockPreview = null;
    state.unlockError = null;
    state.unlockLoading = false;
    state.unlockSlow = false;
    state.unlockSeq += 1;
    clearUnlockTimer();
    renderQueue();
    renderDrawer({ focusDrawer });

    try {
      const detail = await fetchDispatchOrder({ orderId, pickDay: state.pickDay });
      if (state.selectedOrderId !== orderId) {
        return;
      }
      state.orderDetail = detail;
      if (!state.receiptDetail && matchingReceipt(detail, state.sku)) {
        state.receiptDetail = detail;
      }
      state.orderLoading = false;
      state.orderError = null;
      renderSimBar();
      renderDrawer({ focusDrawer });
      await loadUnlockPreview();
    } catch (error) {
      if (isAbortError(error)) {
        return;
      }
      state.orderLoading = false;
      state.orderError = error;
      state.orderDetail = null;
      renderDrawer({ focusDrawer });
    }
  }

  async function loadUnlockPreview() {
    if (!state.selectedOrderId) return;
    const orderId = state.selectedOrderId;
    const targetSku = getTargetSkuForDetail(state.orderDetail);
    const shipmentLineId = getActiveShipmentLineId();
    if (!shipmentLineId || state.orderDetail?.order?.orderId !== orderId) {
      state.unlockLoading = false;
      state.unlockSlow = false;
      state.unlockError = null;
      state.unlockPreview = null;
      clearUnlockTimer();
      renderDrawer();
      return;
    }

    const seq = ++state.unlockSeq;
    state.unlockLoading = true;
    state.unlockSlow = false;
    state.unlockError = null;
    clearUnlockTimer();
    state.unlockTimer = window.setTimeout(() => {
      if (seq === state.unlockSeq && state.unlockLoading) {
        state.unlockSlow = true;
        renderDrawer();
      }
    }, 8000);
    renderDrawer();

    try {
      const data = await fetchDispatchUnlockPreview({
        orderId,
        pickDay: state.pickDay,
        shipmentLineId,
        sku: targetSku,
        availableDate: state.availableDate,
        expirationDate: state.expirationDate,
        context: state.overview?.context,
      });
      if (seq !== state.unlockSeq || state.selectedOrderId !== orderId) return;
      state.unlockPreview = data;
      state.unlockLoading = false;
      state.unlockSlow = false;
      state.unlockError = null;
      clearUnlockTimer();
      renderDrawer();
    } catch (error) {
      if (seq !== state.unlockSeq || state.selectedOrderId !== orderId) return;
      if (isAbortError(error)) {
        state.unlockLoading = false;
        state.unlockSlow = false;
        clearUnlockTimer();
        renderDrawer();
        return;
      }
      state.unlockLoading = false;
      state.unlockSlow = false;
      state.unlockError = error;
      clearUnlockTimer();
      renderDrawer();
    }
  }

  function clearUnlockTimer() {
    if (state.unlockTimer) {
      window.clearTimeout(state.unlockTimer);
      state.unlockTimer = null;
    }
  }

  function setSimulationQty(nextQty) {
    const normalized = parseNonNegativeInt(nextQty);
    if (normalized !== state.extraQty) {
      state.previousExtraQty = state.extraQty;
      state.extraQty = normalized;
    }
    if (!isSimQueryNeeded()) {
      state.simulation = null;
      state.simError = null;
      state.simLoading = false;
      state.diffExpanded = false;
      if (state.filter === 'changed' || state.filter === 'entered' || state.filter === 'displaced') {
        state.filter = 'all';
      }
      notifyGlobalContext();
      renderAll();
      const primary = getPrimaryBottleneck();
      announcePolite(
        `Simulation reset to +0 ${state.sku}. SCO live on-hand remains ${primary?.eligibleOnHand ?? 'unchanged'}.`,
      );
      return;
    }
    runSimulation();
  }

  function setCompareMode(mode) {
    if (mode !== 'baseline' && mode !== 'previous') {
      return;
    }
    state.compareMode = mode;
    if (mode === 'previous') {
      state.simOptionsOpen = true;
    }
    if (!isSimQueryNeeded()) {
      state.simulation = null;
      state.simError = null;
      renderAll();
      return;
    }
    runSimulation();
  }

  async function runSimulation() {
    const detail = state.receiptDetail || state.orderDetail;
    const candidate = matchingReceipt(detail, state.sku);
    const compareToExtra = state.compareMode === 'previous' ? state.previousExtraQty : undefined;
    if (!candidate) {
      state.simulation = null;
      state.simError = new Error('Select an inbound shipment line for the item before running the simulation.');
      state.simLoading = false;
      renderAll();
      return;
    }
    if (state.extraQty > candidate.quantity || (compareToExtra ?? 0) > candidate.quantity) {
      state.simulation = null;
      state.simError = new Error(`The selected shipment line has a maximum of ${candidate.quantity} units.`);
      state.simLoading = false;
      renderAll();
      return;
    }
    state.simLoading = true;
    state.simError = null;
    renderAll();

    try {
      const sim = await fetchDispatchSimulate({
        pickDay: state.pickDay,
        orderId: detail.order.orderId,
        shipmentLineId: candidate.shipmentLineId,
        sku: state.sku,
        extraQty: state.extraQty,
        availableDate: state.availableDate,
        expirationDate: state.expirationDate,
        compareToExtra,
        context: state.overview?.context,
      });

      state.simulation = sim;
      state.simLoading = false;
      state.simError = null;

      const displacedCount = sim?.summary?.displacedCount ?? sim?.displacedOrders?.length ?? 0;
      const enteredCount = sim?.summary?.enteredCount ?? sim?.enteredOrders?.length ?? 0;
      const net = sim?.summary?.netChange ?? 0;
      if (displacedCount > 0 || (net === 0 && (enteredCount > 0 || displacedCount > 0))) {
        state.diffExpanded = true;
      }

      notifyGlobalContext();
      renderAll();
      announceSimulationResult(sim);
    } catch (error) {
      if (isAbortError(error)) {
        return;
      }
      state.simLoading = false;
      state.simError = error;
      renderAll();
    }
  }

  function announceSimulationResult(sim) {
    const s = sim?.summary || {};
    const primary = getPrimaryBottleneck();
    const entered = s.enteredCount ?? sim?.enteredOrders?.length ?? 0;
    const displaced = s.displacedCount ?? sim?.displacedOrders?.length ?? 0;
    const net = s.netChange ?? 0;
    const onHandText = primary?.eligibleOnHand !== undefined ? ` Read-only, SCO stock remains ${primary.eligibleOnHand}.` : '';

    if (displaced > 0) {
      const displacedIds = (sim?.displacedOrders || [])
        .map((d) => shortId(typeof d === 'string' ? d : d.orderId, 8))
        .slice(0, 3)
        .join(', ');
      announceAssertive(
        `Warning: +${state.extraQty} ${state.sku} simulation results in Net ${net} change (${s.simulatedReady} ready), with ${entered} newly ready and ${displaced} displaced (${displacedIds}).${onHandText}`,
      );
    } else {
      announcePolite(
        `Simulation updated to +${state.extraQty} ${state.sku}: ${s.simulatedReady} of ${s.dueOrders} orders ready, net ${net >= 0 ? `+${net}` : net}, ${entered} newly ready, 0 displaced.${onHandText}`,
      );
    }
  }

  function closeDrawer() {
    const wasOpen = state.mobileDrawerOpen;
    state.mobileDrawerOpen = false;
    if (typeof state.releaseFocusTrap === 'function') {
      state.releaseFocusTrap();
      state.releaseFocusTrap = null;
    }
    els.drawerBackdrop.classList.remove('is-open');
    els.drawerPanel.classList.remove('is-open');
    if (wasOpen && state.lastFocusedTrigger && typeof state.lastFocusedTrigger.focus === 'function') {
      state.lastFocusedTrigger.focus();
      state.lastFocusedTrigger = null;
    }
  }

  function renderAll() {
    renderErrorBannerArea();
    renderKpis();
    renderSimBar();
    renderDiffBanner();
    renderQueue();
    renderDrawer();
  }

  function renderErrorBannerArea() {
    const errors = [];
    if (state.overviewError) {
      errors.push(
        renderErrorBanner({
          title: 'Failed to load Monday Dispatch baseline',
          error: state.overviewError,
          retryAction: 'overview',
        }),
      );
    }
    if (state.simError) {
      errors.push(
        renderErrorBanner({
          title: 'Read-only simulation request failed',
          error: state.simError,
          retryAction: 'simulate',
        }),
      );
    }
    els.errorMount.innerHTML = errors.join('');
  }

  function renderKpis() {
    if (state.overviewLoading && !state.overview) {
      els.kpiMount.innerHTML = renderSkeletonCards(4);
      return;
    }
    if (!state.overview) {
      els.kpiMount.innerHTML = '';
      return;
    }

    const baseSummary = state.overview.summary || {};
    const simSummary = state.simulation?.summary || null;
    const isSim = state.extraQty > 0 && Boolean(simSummary);

    const dueOrders = simSummary?.dueOrders ?? baseSummary.dueOrders;
    const totalBaskets = simSummary?.totalBaskets ?? baseSummary.totalBaskets;
    const baselineReady = baseSummary.baselineReady ?? baseSummary.simulatedReady ?? 0;
    const currentReady = simSummary?.simulatedReady ?? baselineReady;
    const baseBlocked = baseSummary.blocked ?? (dueOrders !== undefined ? dueOrders - baselineReady : 0);
    const currentBlocked = simSummary?.blocked ?? baseBlocked;
    const netVsBase = currentReady - baselineReady;

    const primary = getPrimaryBottleneck();
    const bottlenecks = state.overview.bottlenecks || [];

    const readyValueHtml = isSim
      ? `${formatInt(baselineReady)} → ${formatInt(currentReady)} <span class="badge badge-sim badge-compact mono">${netVsBase >= 0 ? `+${netVsBase}` : netVsBase}</span>`
      : `${formatInt(baselineReady)} / ${formatInt(dueOrders)}`;

    const blockedValueHtml = isSim
      ? `${formatInt(baseBlocked)} → ${formatInt(currentBlocked)}`
      : formatInt(baseBlocked);

    const bottleneckHtml = primary
      ? `
        <div class="kpi-value mono">${formatInt(primary.eligibleOnHand)} / ${formatInt(primary.demand)}</div>
        <div class="kpi-meta">
          <span>${escapeHtml(primary.itemName || primary.itemId)} · in-transit excluded</span>
        </div>
      `
      : `
        <div class="kpi-value">—</div>
        <div class="kpi-meta">No bottleneck SKU reported</div>
      `;

    const modeCardHtml = isSim
      ? `
        <article class="kpi-card is-sim">
          <div class="kpi-label"><span>What-If Mode</span><span class="mono">Read-Only</span></div>
          <div class="kpi-value mono" style="font-size: 20px;">+${formatInt(state.extraQty)} ${escapeHtml(state.sku)}</div>
          <div class="kpi-meta">SCO live stock unchanged (${primary ? formatInt(primary.eligibleOnHand) : '—'})</div>
        </article>
      `
      : `
        <article class="kpi-card">
          <div class="kpi-label"><span>Plan Status</span><span class="mono">${escapeHtml(state.pickDay)}</span></div>
          <div class="kpi-value mono" style="font-size: 20px;">Baseline (+0)</div>
          <div class="kpi-meta">Snapshot ${escapeHtml(state.overview?.context?.snapshotDate || '—')} · Read-only</div>
        </article>
      `;

    els.kpiMount.innerHTML = `
      <div class="kpi-grid">
        <article class="kpi-card kpi-ok ${isSim ? 'is-sim' : ''}">
          <div class="kpi-label"><span>Ready to Pack</span><span class="mono">Whole-Order</span></div>
          <div class="kpi-value mono">${readyValueHtml}</div>
          <div class="kpi-meta">
            <span class="mono">${formatInt(totalBaskets)} baskets remaining</span>
          </div>
        </article>

        <article class="kpi-card ${baseBlocked > 0 ? 'kpi-bad' : 'kpi-ok'} ${isSim ? 'is-sim' : ''}">
          <div class="kpi-label"><span>Blocked Orders</span><span class="mono">${escapeHtml(formatInt(dueOrders))} due</span></div>
          <div class="kpi-value mono ${baseBlocked > 0 && !isSim ? 'is-danger' : ''}">${blockedValueHtml}</div>
          <div class="kpi-meta">
            <span>${bottlenecks.length > 0 ? `${escapeHtml(bottlenecks.map((b) => b.itemId).join(', '))}` : 'Whole-order policy'}</span>
          </div>
        </article>

        <article class="kpi-card kpi-warn">
          <div class="kpi-label">
            <span>Bottleneck · ${escapeHtml(primary?.itemId || state.sku)}</span>
            <span class="mono">Eligible / Need</span>
          </div>
          ${bottleneckHtml}
        </article>

        ${modeCardHtml}
      </div>
    `;
  }

  function renderSimBar() {
    const isSim = state.extraQty > 0;
    els.simBar.classList.toggle('is-simulating', isSim);
    els.simControlsBody.classList.toggle('is-collapsed', !state.mobileSimExpanded);
    els.simMobileToggle.setAttribute('aria-expanded', String(state.mobileSimExpanded));
    els.simMobileToggle.textContent = state.mobileSimExpanded ? 'Done' : 'What-If Sim';

    const primary = getPrimaryBottleneck();
    const scoOnHand = primary?.eligibleOnHand;
    const onHandSuffix = scoOnHand !== undefined && scoOnHand !== null ? ` (On-Hand: ${formatInt(scoOnHand)})` : '';

    if (els.simSkuPill) {
      els.simSkuPill.textContent = state.sku;
    }

    if (els.simResetBtn) {
      els.simResetBtn.hidden = !isSim && state.compareMode === 'baseline';
    }

    els.simMobileSummary.textContent = isSim
      ? `🔒 Sim: +${state.extraQty} ${state.sku}${onHandSuffix}`
      : `Baseline (+0) · ${state.sku}${onHandSuffix}`;

    if (isSim) {
      els.simReadonlyBadge.className = 'badge badge-sim mono';
      els.simReadonlyBadge.textContent = `🔒 Sim +${state.extraQty} · Read-Only${onHandSuffix}`;
    } else {
      els.simReadonlyBadge.className = 'badge badge-neutral mono';
      els.simReadonlyBadge.textContent = `Baseline · Read-Only${onHandSuffix}`;
    }

    // Preserve focus & selection in SKU select by only rewriting options when SKU list changed
    const skuSet = new Set();
    for (const b of state.overview?.bottlenecks || []) {
      if (b.itemId) skuSet.add(b.itemId);
    }
    for (const s of state.orderDetail?.shortages || []) {
      if (s.itemId) skuSet.add(s.itemId);
    }
    if (state.sku) {
      skuSet.add(state.sku);
    }
    const skuOptions = Array.from(skuSet);
    const sig = skuOptions.join('|');
    if (els.simSkuSelect.dataset.optionsSig !== sig) {
      els.simSkuSelect.innerHTML = skuOptions
        .map((id) => {
          const b = (state.overview?.bottlenecks || []).find((row) => row.itemId === id);
          const label = b?.itemName ? `${id} — ${b.itemName}` : id;
          return `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`;
        })
        .join('');
      els.simSkuSelect.dataset.optionsSig = sig;
    }
    els.simSkuSelect.value = state.sku;

    for (const btn of els.simPresetGroup.querySelectorAll('[data-sim-preset]')) {
      const qty = Number(btn.getAttribute('data-sim-preset'));
      const active = qty === state.extraQty;
      btn.setAttribute('aria-checked', String(active));
      btn.classList.toggle('is-active', active);
      btn.tabIndex = active ? 0 : -1;
    }

    if (document.activeElement !== els.simQtyInput) {
      els.simQtyInput.value = String(state.extraQty);
    }
    const candidate = matchingReceipt(state.receiptDetail || state.orderDetail, state.sku);
    if (candidate) {
      els.simQtyInput.max = String(candidate.quantity);
    } else {
      els.simQtyInput.removeAttribute('max');
    }

    for (const btn of els.simCompareGroup.querySelectorAll('[data-compare-mode]')) {
      const mode = btn.getAttribute('data-compare-mode');
      const active = mode === state.compareMode;
      btn.setAttribute('aria-checked', String(active));
      btn.classList.toggle('is-active', active);
      btn.tabIndex = active ? 0 : -1;
    }

    els.simComparePair.textContent =
      state.compareMode === 'previous'
        ? `Prev +${state.previousExtraQty} → Current +${state.extraQty}`
        : `Baseline +0 → Current +${state.extraQty}`;

    if (document.activeElement !== els.simAvailableDate) {
      els.simAvailableDate.value = state.availableDate;
    }
    if (document.activeElement !== els.simExpirationDate) {
      els.simExpirationDate.value = state.expirationDate;
    }

    if (state.pinnedShipmentLineId) {
      els.simLinePill.hidden = false;
      els.simLinePill.innerHTML = `Line: ${escapeHtml(shortId(state.pinnedShipmentLineId, 12))} <button type="button" class="inline-copy-btn" data-clear-line="1" aria-label="Clear pinned shipment line">×</button>`;
    } else {
      els.simLinePill.hidden = true;
      els.simLinePill.innerHTML = '';
    }

    const warnings = [];
    if (isValidIsoDate(state.availableDate) && state.availableDate > state.pickDay) {
      warnings.push(`Assumed Available Date (${state.availableDate}) is after Pick Day (${state.pickDay}); simulated receipt will not count on Pick Day.`);
    }
    const cutoff = addCalendarDays(state.pickDay, 21);
    if (isValidIsoDate(state.expirationDate) && cutoff && state.expirationDate <= cutoff) {
      warnings.push(`Assumed Expiration Date (${state.expirationDate}) fails the strict > ${cutoff} (> Pick Day + 21d) shelf-life rule.`);
    }
    if (warnings.length > 0) {
      state.simOptionsOpen = true;
      els.simDateHint.hidden = false;
      els.simDateHint.textContent = `⚠ ${warnings.join(' ')}`;
    } else {
      els.simDateHint.hidden = true;
      els.simDateHint.textContent = '';
    }

    const shouldShowOptions = state.simOptionsOpen || state.compareMode === 'previous';
    if (els.simAdvancedRow && els.simOptionsToggle) {
      els.simAdvancedRow.hidden = !shouldShowOptions;
      els.simOptionsToggle.setAttribute('aria-expanded', String(shouldShowOptions));
      els.simOptionsToggle.textContent = shouldShowOptions ? 'Options & Dates ▴' : 'Options & Dates ▾';
    }
  }

  function renderDiffBanner() {
    if (!state.overview) {
      els.diffMount.innerHTML = '';
      return;
    }

    if (state.simLoading && !state.simulation) {
      els.diffMount.innerHTML = `<div class="diff-banner is-sim" aria-busy="true">Calculating read-only whole-order impact…</div>`;
      return;
    }

    if (!state.simulation) {
      els.diffMount.innerHTML = '';
      return;
    }

    const s = state.simulation.summary || {};
    const orderMap = buildOrderLookupMap();
    const entered = (state.simulation.enteredOrders || []).map((item) => normalizeDiffEntry(item, orderMap));
    const displaced = (state.simulation.displacedOrders || []).map((item) => normalizeDiffEntry(item, orderMap));

    const fromCount = s.comparisonReady ?? s.baselineReady ?? 0;
    const toCount = s.simulatedReady ?? fromCount;
    const net = s.netChange ?? (toCount - fromCount);
    const enteredCount = s.enteredCount ?? entered.length;
    const displacedCount = s.displacedCount ?? displaced.length;
    const isZeroNetSwap = net === 0 && (enteredCount > 0 || displacedCount > 0);
    const hasDisplaced = displacedCount > 0 || displaced.length > 0;
    const isWarn = isZeroNetSwap || hasDisplaced;

    const bannerClass = isWarn ? 'diff-banner is-warn' : 'diff-banner is-sim';
    const compareLabel = state.compareMode === 'previous'
      ? `Prev (+${state.previousExtraQty}): ${formatInt(fromCount)} → Current (+${state.extraQty}): ${formatInt(toCount)}`
      : `Baseline (+0): ${formatInt(fromCount)} → Simulated (+${state.extraQty}): ${formatInt(toCount)}`;

    const swapWarningHtml = isZeroNetSwap
      ? renderBadge('warn', '⚠', `Net 0 — Order Swap Detected (+${formatInt(enteredCount)} Entered, -${formatInt(displacedCount)} Displaced)`)
      : hasDisplaced
        ? renderBadge('warn', '⚠', `Queue Displacement Warning (-${formatInt(displacedCount)} Displaced)`)
        : renderBadge('sim', '🔒', 'Simulation Diff');

    const breakdownHtml = state.diffExpanded
      ? `
        <div class="diff-breakdown">
          <div class="diff-list-box">
            <h4>▲ Newly Ready / Entered (${formatInt(entered.length)})</h4>
            ${
              entered.length === 0
                ? '<p class="cell-secondary">No orders entered in this comparison.</p>'
                : `<ul class="diff-order-list">${entered.map((entry) => renderDiffOrderItem(entry, 'entered')).join('')}</ul>`
            }
          </div>
          <div class="diff-list-box">
            <h4>▼ Displaced / Exited (${formatInt(displaced.length)})</h4>
            ${
              displaced.length === 0
                ? '<p class="cell-secondary">No orders displaced in this comparison.</p>'
                : `<ul class="diff-order-list">${displaced.map((entry) => renderDiffOrderItem(entry, 'displaced')).join('')}</ul>`
            }
          </div>
        </div>
      `
      : '';

    els.diffMount.innerHTML = `
      <div class="${bannerClass}">
        <div class="diff-banner-top">
          <div class="diff-metrics">
            ${swapWarningHtml}
            <span class="mono">${escapeHtml(compareLabel)}</span>
            <span class="badge badge-neutral mono">Net Change: ${net > 0 ? `+${formatInt(net)}` : formatInt(net)}</span>
            ${renderBadge('ready', '▲', `+${formatInt(enteredCount)} Newly Ready (Entered)`, 'mono')}
            ${renderBadge(displacedCount > 0 ? 'warn' : 'neutral', '▼', `-${formatInt(displacedCount)} Displaced (Exited)`, 'mono')}
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-toggle-diff-breakdown" aria-expanded="${String(state.diffExpanded)}">
            ${state.diffExpanded ? '▲ Hide Entered & Displaced Breakdown' : `▼ Expand Entered & Displaced Breakdown (${formatInt(entered.length)} / ${formatInt(displaced.length)})`}
          </button>
        </div>
        ${breakdownHtml}
      </div>
    `;
  }

  function renderDiffOrderItem(entry, kind) {
    const rankLabel = entry.rank !== null && entry.rank !== undefined ? `#${entry.rank}` : 'Rank —';
    const customerLabel = [entry.customerId, entry.customerName].filter(Boolean).join(' · ');
    const commitLabel = entry.committedShipDate ? `Commit ${entry.committedShipDate}` : '';
    const shortageText = entry.shortages?.length
      ? entry.shortages.map((s) => `${formatNumber(s.quantity)} × ${s.itemId}`).join(', ')
      : '';

    let detailHtml = '';
    if (kind === 'displaced') {
      const hasBackendAttribution = Boolean(entry.reasonText) || entry.displacedByOrderIds.length > 0;
      if (hasBackendAttribution) {
        const blockerLinks = entry.displacedByOrderIds
          .map(
            (id) => `<button type="button" class="link-btn mono" data-drill-order-id="${escapeHtml(id)}">${escapeHtml(shortId(id, 8))}</button>`,
          )
          .join(', ');
        detailHtml = `
          <div class="cell-secondary">
            <strong>Displaced by earlier-promised order:</strong>
            ${entry.reasonText ? escapeHtml(entry.reasonText) : ''}
            ${blockerLinks ? ` (by ${blockerLinks})` : ''}
          </div>
        `;
      } else {
        detailHtml = `
          <div class="cell-secondary">
            Exited ready set in this comparison.${shortageText ? ` Shortage: ${escapeHtml(shortageText)}` : ''}
          </div>
        `;
      }
    } else if (shortageText) {
      detailHtml = `<div class="cell-secondary">Baseline shortage resolved: ${escapeHtml(shortageText)}</div>`;
    }

    return `
      <li class="diff-order-item">
        <div class="order-card-row">
          <button type="button" class="link-btn mono" data-drill-order-id="${escapeHtml(entry.orderId)}">
            ${escapeHtml(rankLabel)} · ${escapeHtml(shortId(entry.orderId, 8))}
          </button>
          <span class="cell-secondary mono">${escapeHtml(commitLabel)}</span>
        </div>
        ${customerLabel ? `<div class="cell-secondary">${escapeHtml(customerLabel)}</div>` : ''}
        ${detailHtml}
      </li>
    `;
  }

  function buildOrderLookupMap() {
    const map = new Map();
    for (const o of state.overview?.orders || []) {
      map.set(o.orderId, o);
    }
    for (const o of state.simulation?.orders || []) {
      map.set(o.orderId, o);
    }
    return map;
  }

  function getDecoratedOrders() {
    const baseOrders = state.overview?.orders || [];
    const activeOrders = state.simulation?.orders || baseOrders;
    const baseMap = new Map(baseOrders.map((o) => [o.orderId, o]));
    const simActive = Boolean(state.simulation);

    const enteredIds = new Set(
      (state.simulation?.enteredOrders || []).map((e) => (typeof e === 'string' ? e : e.orderId)),
    );
    const displacedIds = new Set(
      (state.simulation?.displacedOrders || []).map((e) => (typeof e === 'string' ? e : e.orderId)),
    );

    return activeOrders.map((order) => {
      const base = baseMap.get(order.orderId);
      const isEntered = simActive && enteredIds.has(order.orderId);
      const isDisplaced = simActive && displacedIds.has(order.orderId);
      const isChanged = isEntered || isDisplaced || (simActive && base && Boolean(base.ready) !== Boolean(order.ready));

      let simStatus = 'READY';
      if (isEntered) {
        simStatus = 'NEWLY READY';
      } else if (isDisplaced) {
        simStatus = 'DISPLACED';
      } else if (!order.ready) {
        simStatus = 'BLOCKED';
      }

      return {
        ...order,
        baselineReady: base ? Boolean(base.ready) : Boolean(order.ready),
        isEntered,
        isDisplaced,
        isChanged,
        simStatus,
      };
    });
  }

  function renderQueue() {
    if (state.overviewLoading && !state.overview) {
      els.filterChips.innerHTML = '';
      els.queueCount.textContent = '';
      els.queueBody.innerHTML = renderSkeletonRows(8);
      return;
    }

    if (!state.overview) {
      els.filterChips.innerHTML = '';
      els.queueCount.textContent = '';
      els.queueBody.innerHTML = state.overviewError
        ? `<div class="empty-state">Unable to display order queue until baseline data loads.</div>`
        : '';
      return;
    }

    const decorated = getDecoratedOrders();
    const simActive = Boolean(state.simulation);

    const counts = {
      all: decorated.length,
      blocked: decorated.filter((o) => !o.ready).length,
      changed: decorated.filter((o) => o.isChanged).length,
      entered: decorated.filter((o) => o.isEntered).length,
      displaced: decorated.filter((o) => o.isDisplaced).length,
    };

    const chips = [
      { id: 'all', label: `All (${formatInt(counts.all)})` },
      { id: 'blocked', label: `Blocked (${formatInt(counts.blocked)})` },
      ...(simActive
        ? [
            { id: 'changed', label: `Changed (${formatInt(counts.changed)})` },
            { id: 'entered', label: `Newly Ready (${formatInt(counts.entered)})` },
            { id: 'displaced', label: `Displaced (${formatInt(counts.displaced)})` },
          ]
        : []),
    ];

    els.filterChips.innerHTML = chips
      .map(
        (c) => `
        <button
          type="button"
          class="chip-btn ${state.filter === c.id ? 'is-active' : ''}"
          data-queue-filter="${c.id}"
        >${escapeHtml(c.label)}</button>
      `,
      )
      .join('');

    const q = state.searchQuery.toLowerCase();
    const filtered = decorated.filter((o) => {
      if (state.filter === 'blocked' && o.ready) return false;
      if (state.filter === 'changed' && !o.isChanged) return false;
      if (state.filter === 'entered' && !o.isEntered) return false;
      if (state.filter === 'displaced' && !o.isDisplaced) return false;
      if (q) {
        const hay = `${o.orderId} ${o.customerId} ${o.customerName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    els.queueCount.textContent = `${formatInt(filtered.length)} / ${formatInt(decorated.length)}`;

    if (filtered.length === 0) {
      els.queueBody.innerHTML = `
        <div class="empty-state">
          <p><strong>No orders match the current filter or search.</strong></p>
          <p class="cell-secondary">Try switching back to All Orders or clearing the search box.</p>
        </div>
      `;
      return;
    }

    const rowsHtml = filtered
      .map((order) => {
        const selected = order.orderId === state.selectedOrderId;
        const pastDue = order.committedShipDate && order.committedShipDate < state.pickDay;
        const rowClass = [
          selected ? 'is-selected' : '',
          order.isEntered ? 'is-entered-pulse' : '',
          order.isDisplaced ? 'is-displaced-pulse' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const needText =
          order.shortages?.length > 0
            ? order.shortages.map((s) => `${formatNumber(s.quantity)} × ${s.itemId}`).join(', ')
            : '0 short';

        return `
          <tr
            class="${rowClass}"
            data-order-id="${escapeHtml(order.orderId)}"
            tabindex="0"
            aria-selected="${String(selected)}"
          >
            <td class="mono cell-primary">#${formatInt(order.rank)}</td>
            <td>
              <div class="mono cell-primary" title="${escapeHtml(order.orderId)}">${escapeHtml(shortId(order.orderId, 8))}</div>
              <div class="cell-secondary">Placed ${escapeHtml(order.placedDate || '—')}</div>
            </td>
            <td>
              <div class="cell-primary">${escapeHtml(order.customerId || '—')}</div>
              <div class="cell-secondary">${escapeHtml(order.customerName || '')}</div>
            </td>
            <td class="mono">
              <div class="${pastDue ? 'is-danger' : ''}">${escapeHtml(order.committedShipDate || '—')}</div>
              ${pastDue ? `<div class="cell-secondary">${renderBadge('blocked', '!', 'Past Pick Day', 'badge-compact')}</div>` : ''}
            </td>
            <td class="mono">${formatNumber(order.remainingBaskets)} bskt</td>
            <td class="mono">${escapeHtml(needText)}</td>
            <td>${renderOrderSimBadge(order)}</td>
          </tr>
        `;
      })
      .join('');

    const cardsHtml = filtered
      .map((order) => {
        const selected = order.orderId === state.selectedOrderId;
        const needText =
          order.shortages?.length > 0
            ? order.shortages.map((s) => `${formatNumber(s.quantity)} × ${s.itemId}`).join(', ')
            : 'Covered';
        return `
          <article class="order-card ${selected ? 'is-selected' : ''}" data-order-id="${escapeHtml(order.orderId)}">
            <div class="order-card-row">
              <span class="mono cell-primary">#${formatInt(order.rank)} · ${escapeHtml(shortId(order.orderId, 8))}</span>
              <span class="mono cell-secondary">Commit ${escapeHtml(order.committedShipDate || '—')}</span>
            </div>
            <div class="order-card-row">
              <span class="cell-secondary">${escapeHtml(order.customerId || '')} ${escapeHtml(order.customerName || '')}</span>
              <span class="mono cell-secondary">Need: ${escapeHtml(needText)}</span>
            </div>
            <div class="order-card-row">
              ${renderOrderSimBadge(order)}
              <button type="button" class="btn btn-secondary btn-sm" data-inspect-order="1">Inspect →</button>
            </div>
          </article>
        `;
      })
      .join('');

    els.queueBody.innerHTML = `
      <div class="table-wrap queue-table-wrap">
        <table class="data-table dispatch-queue-table">
          <colgroup>
            <col style="width: 6%">
            <col style="width: 14%">
            <col style="width: 16%">
            <col style="width: 15%">
            <col style="width: 11%">
            <col style="width: 22%">
            <col style="width: 16%">
          </colgroup>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Order ID</th>
              <th>Customer</th>
              <th>Commit Ship</th>
              <th>Baskets</th>
              <th>Shortage / Need</th>
              <th>Sim Status</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="queue-cards-wrap">${cardsHtml}</div>
    `;
  }

  function renderOrderSimBadge(order) {
    if (order.isEntered) {
      return renderBadge('ready', '▲', 'NEWLY READY');
    }
    if (order.isDisplaced) {
      return renderBadge('warn', '▼', 'DISPLACED');
    }
    if (order.ready) {
      return renderBadge('ready', '✓', 'READY');
    }
    return renderBadge('blocked', '✕', 'BLOCKED');
  }

  function renderDrawer({ focusDrawer = false } = {}) {
    const isCompact = isCompactViewport();
    const shouldShowModalDrawer = isCompact && state.mobileDrawerOpen;
    els.drawerBackdrop.classList.toggle('is-open', shouldShowModalDrawer);
    els.drawerPanel.classList.toggle('is-open', shouldShowModalDrawer);

    if (shouldShowModalDrawer) {
      els.drawerPanel.setAttribute('role', 'dialog');
      els.drawerPanel.setAttribute('aria-modal', 'true');
    } else {
      els.drawerPanel.removeAttribute('role');
      els.drawerPanel.removeAttribute('aria-modal');
    }

    if (!state.selectedOrderId) {
      els.drawerMount.innerHTML = `
        <div class="drawer-header">
          <h2 class="section-title" id="drawer-title">Order Evidence &amp; Chase</h2>
          <button type="button" class="btn-icon drawer-close-btn" data-close-drawer="1" aria-label="Close order drawer">✕</button>
        </div>
        <div class="drawer-body">
          <div class="empty-state">Select an order from the queue to inspect remaining lines, BOM shortages, conditional unlock qty, and inbound candidate shipments.</div>
        </div>
      `;
      return;
    }

    if (state.orderLoading && !state.orderDetail) {
      els.drawerMount.innerHTML = `
        <div class="drawer-header">
          <h2 class="section-title" id="drawer-title">Loading Order ${escapeHtml(shortId(state.selectedOrderId, 8))}…</h2>
          <button type="button" class="btn-icon drawer-close-btn" data-close-drawer="1" aria-label="Close order drawer">✕</button>
        </div>
        <div class="drawer-body">${renderSkeletonRows(6)}</div>
      `;
      return;
    }

    if (state.orderError) {
      els.drawerMount.innerHTML = `
        <div class="drawer-header">
          <h2 class="section-title" id="drawer-title">Order ${escapeHtml(shortId(state.selectedOrderId, 8))}</h2>
          <button type="button" class="btn-icon drawer-close-btn" data-close-drawer="1" aria-label="Close order drawer">✕</button>
        </div>
        <div class="drawer-body">
          ${renderErrorBanner({
            title: 'Failed to load order evidence',
            error: state.orderError,
            retryAction: 'order-detail',
          })}
        </div>
      `;
      return;
    }

    const detail = state.orderDetail;
    if (!detail?.order) {
      els.drawerMount.innerHTML = '';
      return;
    }

    const order = detail.order;
    const decorated = getDecoratedOrders().find((o) => o.orderId === order.orderId);
    const statusBadge = decorated ? renderOrderSimBadge(decorated) : renderBadge(order.ready ? 'ready' : 'blocked', order.ready ? '✓' : '✕', order.ready ? 'READY' : 'BLOCKED');
    const pastDue = order.committedShipDate && order.committedShipDate < state.pickDay;
    const activeLines = (detail.lines || []).filter((l) => Number(l.remaining) > 0);
    const shippedLines = (detail.lines || []).filter((l) => Number(l.remaining) <= 0);
    const shortages = detail.shortages || [];
    const inTransitLinks = detail.inTransitLinks || [];

    els.drawerMount.innerHTML = `
      <div class="drawer-header">
        <div class="stack-sm" style="gap: 4px;">
          <div class="sim-group">
            <h2 class="section-title mono" id="drawer-title" tabindex="-1">${escapeHtml(shortId(order.orderId, 8))}</h2>
            <button type="button" class="inline-copy-btn" data-copy-text="${escapeHtml(order.orderId)}">Copy ID</button>
            ${statusBadge}
          </div>
          <div class="cell-secondary">
            <span class="mono">Rank #${formatInt(order.rank)} / ${formatInt(state.overview?.summary?.dueOrders)}</span>
            · ${escapeHtml(order.customerId || '')} ${escapeHtml(order.customerName || '')}
          </div>
          <div class="cell-secondary mono">
            Placed: ${escapeHtml(order.placedDate || '—')} | Commit Ship: ${escapeHtml(order.committedShipDate || '—')}
            ${pastDue ? renderBadge('blocked', '!', 'Past Due on Pick Day', 'badge-compact') : ''}
          </div>
        </div>
        <button type="button" class="btn-icon drawer-close-btn" data-close-drawer="1" aria-label="Close order drawer">✕</button>
      </div>

      <div class="drawer-body">
        <section class="drawer-section" aria-label="Missing components and BOM shortages">
          <h3 class="drawer-section-title">BOM Shortages</h3>
          ${
            shortages.length === 0
              ? `<p class="cell-secondary" style="margin: 0;">None — all BOM components are covered at baseline.</p>`
              : `<ul class="diff-order-list">
                  ${shortages
                    .map(
                      (s) => `
                    <li class="diff-order-item">
                      <div class="order-card-row">
                        <span class="mono cell-primary">${escapeHtml(s.itemId)} — ${escapeHtml(s.itemName || '')}</span>
                        ${renderBadge('blocked', '!', `Need ${formatNumber(s.quantity)}`, 'mono')}
                      </div>
                      <div>
                        <button type="button" class="link-btn" data-jump-fefo="${escapeHtml(s.itemId)}">Inspect in FEFO Lot Picker (${escapeHtml(s.itemId)}) →</button>
                      </div>
                    </li>
                  `,
                    )
                    .join('')}
                </ul>`
          }
        </section>

        <section class="drawer-section" aria-label="Conditional unlock preview">
          <h3 class="drawer-section-title">Conditional Unlock Preview (Read-Only)</h3>
          ${renderUnlockPreviewSection(order, shortages)}
        </section>

        <section class="drawer-section" aria-label="Candidate inbound supply verification">
          <h3 class="drawer-section-title">Candidate Inbound Supply</h3>
          <p class="cell-secondary" style="margin: 0 0 8px;">Pending dock confirmation — not counted in on-hand stock.</p>
          ${
            inTransitLinks.length === 0
              ? `<div class="empty-state">No open in-transit shipment found for missing SKU(s). Contact purchasing to place or expedite PO.</div>`
              : `<div class="stack-sm">
                  ${inTransitLinks.map((candidate, idx) => renderCandidateCard(candidate, idx)).join('')}
                </div>`
          }
        </section>

        <section class="drawer-section" aria-label="Remaining demand lines">
          <details class="inline-disclosure" ${shortages.length === 0 ? 'open' : ''}>
            <summary>Order lines (${formatInt(activeLines.length)} remaining${shippedLines.length > 0 ? `, ${formatInt(shippedLines.length)} shipped` : ''})</summary>
            <div class="inline-disclosure-body">
              ${
                activeLines.length === 0
                  ? '<p class="cell-secondary" style="margin: 0;">No active remaining lines.</p>'
                  : `<ul class="diff-order-list">
                      ${activeLines
                        .map(
                          (line) => `
                        <li class="diff-order-item">
                          <div class="order-card-row">
                            <span class="mono cell-primary">Line ${escapeHtml(line.lineNumber)} · ${escapeHtml(line.productId)}</span>
                            <span class="mono cell-primary">${formatNumber(line.remaining)} remaining</span>
                          </div>
                          <div class="cell-secondary">${escapeHtml(line.productName || '')} (Ordered ${formatNumber(line.ordered)}, Shipped ${formatNumber(line.shipped)})</div>
                        </li>
                      `,
                        )
                        .join('')}
                    </ul>`
              }
              ${
                shippedLines.length > 0
                  ? `<p class="cell-secondary" style="margin-top: 8px;">Already shipped by snapshot (0 remaining): ${escapeHtml(
                      shippedLines.map((l) => `Line ${l.lineNumber} ${l.productId}`).join(', '),
                    )}</p>`
                  : ''
              }
            </div>
          </details>
        </section>
      </div>
    `;

    if (shouldShowModalDrawer && typeof trapFocus === 'function') {
      if (typeof state.releaseFocusTrap === 'function') {
        state.releaseFocusTrap();
      }
      state.releaseFocusTrap = trapFocus(els.drawerPanel, closeDrawer);
    }

    if (focusDrawer) {
      const title = els.drawerMount.querySelector('#drawer-title');
      if (title) {
        title.focus();
      }
    }
  }

  function renderUnlockPreviewSection(order, shortages) {
    const activeSku = getTargetSkuForDetail(state.orderDetail);
    const activeLineId = getActiveShipmentLineId();
    const assumptionsHtml = `
      <div class="cell-secondary mono">
        Assumptions: SKU ${escapeHtml(activeSku)} | Available ${escapeHtml(state.availableDate)} | Expiration ${escapeHtml(state.expirationDate)}${
          activeLineId ? ` | Line ${escapeHtml(shortId(activeLineId, 12))}` : ''
        }
      </div>
    `;

    if (state.unlockLoading) {
      return `
        <div class="unlock-card">
          ${assumptionsHtml}
          ${state.unlockSlow
            ? `<div class="unlock-slow">
                 <div class="cell-primary">The preview is taking longer than expected.</div>
                 <div class="cell-secondary">The engine may be busy. You can retry this read-only request; the order and the pinned snapshot are unchanged.</div>
                 <button type="button" class="btn btn-secondary btn-sm" data-retry-action="unlock-preview">Retry preview</button>
               </div>`
            : `<div class="skeleton" style="width: 75%; height: 18px;"></div>`}
        </div>
      `;
    }

    if (state.unlockError) {
      return renderErrorBanner({
        title: 'Unlock preview unavailable',
        error: state.unlockError,
        retryAction: 'unlock-preview',
      });
    }

    if (order.ready && shortages.length === 0) {
      return `
        <div class="unlock-card">
          ${assumptionsHtml}
          <div>${renderBadge('ready', '✓', 'Already Ready Whole-Order at Baseline (+0)')}</div>
        </div>
      `;
    }

    const target =
      state.unlockPreview?.target ||
      (state.simulation?.target?.orderId === order.orderId ? state.simulation.target : null);

    if (shortages.length > 1 && (target?.minimumQualifiedQty === null || target?.minimumQualifiedQty === undefined)) {
      return `
        <div class="unlock-card is-joint-block">
          ${assumptionsHtml}
          <div>${renderBadge('neutral', '⊘', 'Not unlockable by single-SKU receipt alone')}</div>
          ${target?.reason ? `<div class="cell-secondary">${escapeHtml(target.reason)}</div>` : ''}
          <div class="cell-secondary">Joint shortages: ${escapeHtml(shortages.map((s) => `${s.itemId} (${formatNumber(s.quantity)})`).join(', '))}</div>
        </div>
      `;
    }

    if (!target || target.minimumQualifiedQty === null || target.minimumQualifiedQty === undefined) {
      return `
        <div class="unlock-card is-joint-block">
          ${assumptionsHtml}
          <div>${renderBadge('warn', '!', 'Minimum qualified receipt unavailable under stated conditions')}</div>
          <div class="cell-secondary">${escapeHtml(target?.reason || 'Single-SKU receipt under stated dates cannot unlock this order.')}</div>
        </div>
      `;
    }

    const minQty = Number(target.minimumQualifiedQty);
    const matchingShortage = shortages.find((s) => s.itemId === activeSku) || shortages[0] || null;
    const ownShortage = matchingShortage ? Number(matchingShortage.quantity) : null;
    const hasQueueAmplification = ownShortage !== null && minQty > ownShortage;

    return `
      <div class="unlock-card">
        <div class="cell-primary">Min. Qualified Receipt (Under Stated Conditions):</div>
        <div class="kpi-value mono" style="font-size: 20px; margin: 2px 0;">+${formatInt(minQty)} units of ${escapeHtml(activeSku)}</div>
        ${assumptionsHtml}
        <div class="cell-secondary">
          ${
            ownShortage !== null
              ? `Order shortage: <strong class="mono">${formatNumber(ownShortage)}</strong> units`
              : ''
          }
          ${hasQueueAmplification ? ` · Queue position (<strong class="mono">#${formatInt(order.rank)}</strong>) requires at least <strong class="mono">+${formatInt(minQty)}</strong> qualified units before this order unlocks.` : ''}
        </div>
        <div>
          <button
            type="button"
            class="btn btn-sim btn-sm"
            data-preview-min-qty="${escapeHtml(minQty)}"
            data-preview-sku="${escapeHtml(activeSku)}"
            data-preview-line="${escapeHtml(activeLineId)}"
          >Preview +${formatInt(minQty)} Impact</button>
        </div>
      </div>
    `;
  }

  function renderCandidateCard(candidate, idx) {
    const deliveredText = candidate.deliveredDate ? candidate.deliveredDate : 'Empty (Unconfirmed)';
    const coordText = candidate.coordinate || 'Not reported';

    return `
      <article class="candidate-card">
        <div class="order-card-row">
          ${renderBadge('info', '⛟', 'In-Transit (Not On-Hand)')}
          ${candidate.etaPastSnapshot ? renderBadge('warn', '!', 'ETA Past Snapshot · Delivery Unconfirmed') : ''}
        </div>

        <div class="kv-grid">
          <div class="kv-item">
            <span class="kv-label">Supplier</span>
            <span class="kv-value">${escapeHtml(candidate.supplierId || '—')} ${candidate.supplierName ? `(${escapeHtml(candidate.supplierName)})` : ''}</span>
          </div>
          <div class="kv-item">
            <span class="kv-label">In-Transit Qty &amp; Status</span>
            <span class="kv-value mono">${formatNumber(candidate.quantity)} × ${escapeHtml(candidate.itemId || '')} (${escapeHtml(candidate.status || 'Shipped')})</span>
          </div>
          <div class="kv-item">
            <span class="kv-label">ETA / Delivery Date</span>
            <span class="kv-value mono">${escapeHtml(candidate.eta || '—')} / ${escapeHtml(deliveredText)}</span>
          </div>
          <div class="kv-item">
            <span class="kv-label">Shipment ID</span>
            <span class="kv-value mono">${escapeHtml(shortId(candidate.shipmentId, 14))}</span>
          </div>
        </div>

        <details class="inline-disclosure">
          <summary>Shipment &amp; tracking details</summary>
          <div class="inline-disclosure-body">
            <div class="kv-grid">
              <div class="kv-item">
                <span class="kv-label">Full Shipment ID</span>
                <span class="kv-value mono">${escapeHtml(candidate.shipmentId || '—')}</span>
              </div>
              <div class="kv-item">
                <span class="kv-label">Shipment Line ID</span>
                <span class="kv-value mono">${escapeHtml(candidate.shipmentLineId || '—')}</span>
              </div>
              <div class="kv-item">
                <span class="kv-label">Purchase Order</span>
                <span class="kv-value mono">${escapeHtml(candidate.purchaseOrderId || '—')}</span>
              </div>
              <div class="kv-item">
                <span class="kv-label">Carrier</span>
                <span class="kv-value">${escapeHtml(candidate.carrierId || '—')} ${candidate.carrierName ? `(${escapeHtml(candidate.carrierName)})` : ''}</span>
              </div>
              <div class="kv-item">
                <span class="kv-label">Requested / Committed</span>
                <span class="kv-value mono">${escapeHtml(candidate.requestedDate || '—')} / ${escapeHtml(candidate.committedDate || '—')}</span>
              </div>
              <div class="kv-item">
                <span class="kv-label">Latest Coordinate</span>
                <span class="kv-value mono">${escapeHtml(coordText)}</span>
              </div>
            </div>
          </div>
        </details>

        <div class="sim-group">
          <button type="button" class="btn btn-secondary btn-sm" data-copy-chase-index="${idx}">Copy Chase Brief</button>
          <button
            type="button"
            class="btn btn-sim btn-sm"
            data-use-candidate-line="${escapeHtml(candidate.shipmentLineId || '')}"
            data-candidate-sku="${escapeHtml(candidate.itemId || state.sku)}"
          >Use in Read-Only Sim</button>
          ${
            candidate.supplierId
              ? `<button type="button" class="btn btn-secondary btn-sm" data-jump-supplier="${escapeHtml(candidate.supplierId)}">Inspect Supplier OTD →</button>`
              : ''
          }
        </div>
      </article>
    `;
  }

  async function handleCopyButton(button, text, announcement) {
    const ok = await copyText(text);
    if (!ok) {
      announcePolite('Clipboard write unavailable in this browser.');
      return;
    }
    const original = originalText(button);
    button.textContent = '✓ Copied';
    announcePolite(announcement);
    window.setTimeout(() => {
      if (button.isConnected) {
        button.textContent = original;
      }
    }, 2000);
  }

  function focusSearch() {
    if (els.searchInput) {
      els.searchInput.focus();
      els.searchInput.select();
    }
  }

  async function focusOrder(orderId, pickDay) {
    mount();
    if (!state.overview || (pickDay && state.pickDay !== pickDay)) {
      await load(pickDay || state.pickDay);
    }
    state.filter = 'all';
    if (els.searchInput) {
      els.searchInput.value = orderId;
      state.searchQuery = orderId;
    }
    renderQueue();
    await selectOrder(orderId, { openMobileDrawer: false });
    els.searchInput?.focus();
  }

  function stepQty(delta) {
    setSimulationQty(Math.max(0, state.extraQty + delta));
  }

  function resetQty() {
    state.compareMode = 'baseline';
    setSimulationQty(0);
  }

  function closeDrawerIfOpen() {
    if (state.mobileDrawerOpen) {
      closeDrawer();
      return true;
    }
    return false;
  }

  function getContextSummary() {
    const primary = getPrimaryBottleneck();
    return {
      context: state.simulation?.context || state.overview?.context || null,
      sku: primary?.itemId || state.sku,
      eligibleOnHand: primary?.eligibleOnHand ?? null,
      simulating: state.extraQty > 0,
      extraQty: state.extraQty,
      bottlenecks: state.overview?.bottlenecks || [],
    };
  }

  function getAskFocus() {
    const order = state.orderDetail?.order;
    if (!order) return null;
    const line = getActiveShipmentLineId();
    const scenario = state.extraQty > 0
      ? `Current read-only receipt simulation: +${state.extraQty} ${getTargetSkuForDetail(state.orderDetail)} available ${state.availableDate}, expiry ${state.expirationDate}.`
      : '';
    return {
      type: 'order',
      id: order.orderId,
      label: `order rank ${order.rank} (${order.customerName}, commit ${order.committedShipDate})`,
      orderId: order.orderId,
      shipmentLineId: line,
      sku: getTargetSkuForDetail(state.orderDetail),
      context: state.overview?.context || null,
      scenario,
      suggestions: [
        `What is the minimum qualified receipt for order rank ${order.rank}?`,
        `Which shortage blocks order rank ${order.rank}?`,
      ],
    };
  }

  return {
    mount,
    load,
    focusSearch,
    focusOrder,
    stepQty,
    resetQty,
    closeDrawerIfOpen,
    getContextSummary,
    getAskFocus,
  };
}
