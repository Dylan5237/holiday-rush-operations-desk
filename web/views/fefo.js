import { abortChannel, fetchDispatchLotHold, fetchInventoryFefo, isAbortError } from '../api.js';
import { originalText } from '../i18n.js';
import {
  addCalendarDays,
  copyText,
  diffCalendarDays,
  escapeHtml,
  formatDateLabel,
  formatInt,
  formatNumber,
  isValidIsoDate,
  renderBadge,
  renderErrorBanner,
  renderSkeletonCards,
  renderSkeletonRows,
  shortId,
} from '../format.js';
import {
  classifyLotHoldOutcome,
  formatSignedDelta,
  getLotHoldCounts,
  renderLotHoldEvidenceSections,
} from './lot-hold-ui.js';

const LOT_STATUS_META = {
  SELECTED: { variant: 'ready', icon: '✓', label: 'Pick First (FEFO)' },
  ELIGIBLE_BACKUP: { variant: 'eligible', icon: '•', label: 'Eligible Backup' },
  EXCLUDED_DAY_21: { variant: 'warn', icon: '⊘', label: 'Excluded: Exact Day-21 Cutoff' },
  EXCLUDED_SHORT_SHELF_LIFE: { variant: 'warn', icon: '⊘', label: 'Excluded: <= 21d Shelf Life' },
  EXCLUDED_EXPIRED: { variant: 'blocked', icon: '✕', label: 'Excluded: Expired' },
  SKIPPED_ZERO_QTY: { variant: 'neutral', icon: '—', label: 'Skipped: Zero Quantity (0)' },
};

export function createFefoView({ panel, announcePolite, onJumpToDispatch, getContext }) {
  const state = {
    itemId: 'PART004',
    pickDay: '2026-12-14',
    focusLotId: '',
    data: null,
    loading: false,
    error: null,
    compareData: null,
    compareLoading: false,
    compareError: null,
    holdLotId: '',
    holdAuditLot: null,
    holdData: null,
    holdLoading: false,
    holdError: null,
    holdSeq: 0,
    holdOpenBuckets: { blocked: false, reassigned: false, newlyReady: false },
    holdExpandedLists: { blocked: false, reassigned: false, newlyReady: false },
    mounted: false,
  };

  let els = {};

  function mount() {
    if (state.mounted) {
      return;
    }
    panel.innerHTML = `
      <div class="stack-md view-fill">
        <section class="section-card" aria-label="FEFO query controls">
          <div class="sim-row">
            <div>
              <h2 class="section-title">FEFO Lot Picker (First-Expired, First-Out)</h2>
              <p class="section-subtitle">Select earliest-expiring eligible lot strictly exceeding Pick Day + 21 calendar days, or test any listed lot on read-only hold.</p>
            </div>
            <div class="sim-group">
              <span class="badge badge-info mono" id="fefo-cutoff-pill">Strict Cutoff: &gt; ${escapeHtml(addCalendarDays(state.pickDay, 21))}</span>
              <button type="button" class="btn btn-secondary btn-sm" id="fefo-compare-btn">Compare 12-11 vs 12-14</button>
            </div>
          </div>

          <form id="fefo-query-form" class="sim-row" style="margin-top: 12px;">
            <div class="sim-group">
              <label class="control-label" for="fefo-item-input">Item SKU</label>
              <input id="fefo-item-input" type="text" class="text-input mono" value="PART004" autocomplete="off">
              <div class="segmented-group" id="fefo-quick-skus" aria-label="Quick SKU presets">
                <button type="button" class="seg-btn mono is-active" data-fefo-sku="PART004">PART004</button>
                <button type="button" class="seg-btn mono" data-fefo-sku="PART001">PART001</button>
              </div>
            </div>

            <div class="sim-group">
              <span class="control-label">Pick Day</span>
              <div class="segmented-group" id="fefo-quick-dates" aria-label="Quick pick day toggles">
                <button type="button" class="seg-btn mono" data-fefo-date="2026-12-11">2026-12-11 (Fri)</button>
                <button type="button" class="seg-btn mono is-active" data-fefo-date="2026-12-14">2026-12-14 (Mon)</button>
              </div>
              <label class="sr-only" for="fefo-date-input">Custom pick day</label>
              <input id="fefo-date-input" type="date" class="text-input mono" value="2026-12-14">
              <button type="submit" class="btn btn-primary btn-sm">Run FEFO Query</button>
            </div>
          </form>

          <details class="inline-disclosure" style="margin-top: 10px;">
            <summary>FEFO rule &amp; sort order</summary>
            <div class="inline-disclosure-body mono">
              Pick Rule: Quantity &gt; 0 AND ExpirationDate &gt; Pick Day + 21 Calendar Days (Exact Day 21 Excluded) · Sort: ExpirationDate ASC, InventoryRowUID ASC
            </div>
          </details>
        </section>

        <div id="fefo-error-mount"></div>
        <div id="fefo-compare-mount"></div>
        <div id="fefo-lot-hold-mount"></div>
        <div id="fefo-result-mount"></div>
      </div>
    `;

    els = {
      form: panel.querySelector('#fefo-query-form'),
      itemInput: panel.querySelector('#fefo-item-input'),
      quickSkus: panel.querySelector('#fefo-quick-skus'),
      quickDates: panel.querySelector('#fefo-quick-dates'),
      dateInput: panel.querySelector('#fefo-date-input'),
      compareBtn: panel.querySelector('#fefo-compare-btn'),
      cutoffPill: panel.querySelector('#fefo-cutoff-pill'),
      errorMount: panel.querySelector('#fefo-error-mount'),
      compareMount: panel.querySelector('#fefo-compare-mount'),
      lotHoldMount: panel.querySelector('#fefo-lot-hold-mount'),
      resultMount: panel.querySelector('#fefo-result-mount'),
    };

    bindListeners();
    state.mounted = true;
  }

  function bindListeners() {
    els.form.addEventListener('submit', (event) => {
      event.preventDefault();
      const itemId = els.itemInput.value.trim() || 'PART004';
      const pickDay = isValidIsoDate(els.dateInput.value) ? els.dateInput.value : state.pickDay;
      load({ itemId, pickDay });
    });

    els.quickSkus.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-fefo-sku]');
      if (!btn) return;
      const itemId = btn.getAttribute('data-fefo-sku');
      els.itemInput.value = itemId;
      load({ itemId, pickDay: state.pickDay });
    });

    els.quickDates.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-fefo-date]');
      if (!btn) return;
      const pickDay = btn.getAttribute('data-fefo-date');
      els.dateInput.value = pickDay;
      load({ itemId: els.itemInput.value.trim() || state.itemId, pickDay });
    });

    els.compareBtn.addEventListener('click', () => {
      runDateComparison();
    });

    els.errorMount.addEventListener('click', (event) => {
      if (event.target.closest('[data-retry-action="fefo"]')) {
        load({ itemId: state.itemId, pickDay: state.pickDay });
      }
    });

    els.compareMount.addEventListener('click', (event) => {
      if (event.target.closest('[data-hide-compare]')) {
        state.compareData = null;
        state.compareError = null;
        renderCompare();
      }
    });

    els.lotHoldMount.addEventListener('click', async (event) => {
      if (event.target.closest('[data-restore-lot-hold]')) {
        clearLotHold();
        return;
      }
      if (event.target.closest('[data-retry-action="fefo-lot-hold"]') && state.holdLotId) {
        simulateLotHold(state.holdLotId);
        return;
      }
      const expandBtn = event.target.closest('[data-expand-hold-list]');
      if (expandBtn) {
        const kind = expandBtn.getAttribute('data-expand-hold-list');
        if (kind && Object.prototype.hasOwnProperty.call(state.holdExpandedLists, kind)) {
          state.holdExpandedLists[kind] = true;
          state.holdOpenBuckets[kind] = true;
          renderLotHoldPanel();
        }
        return;
      }
      const copyBtn = event.target.closest('[data-copy-text]');
      if (copyBtn) {
        await handleCopy(copyBtn, copyBtn.getAttribute('data-copy-text'), 'ID copied to clipboard.');
      }
    });

    els.lotHoldMount.addEventListener('toggle', (event) => {
      const detailsEl = event.target;
      if (!(detailsEl instanceof HTMLDetailsElement)) return;
      const bucket = detailsEl.getAttribute('data-hold-bucket');
      if (bucket && Object.prototype.hasOwnProperty.call(state.holdOpenBuckets, bucket)) {
        state.holdOpenBuckets[bucket] = detailsEl.open;
      }
    }, true);

    els.resultMount.addEventListener('click', async (event) => {
      const restoreBtn = event.target.closest('[data-restore-lot-hold]');
      if (restoreBtn) {
        clearLotHold();
        return;
      }
      const simBtn = event.target.closest('[data-simulate-hold]');
      if (simBtn) {
        const lotId = simBtn.getAttribute('data-simulate-hold');
        if (lotId) {
          simulateLotHold(lotId);
        }
        return;
      }
      const copyBtn = event.target.closest('[data-copy-text]');
      if (copyBtn) {
        await handleCopy(copyBtn, copyBtn.getAttribute('data-copy-text'), 'Lot ID copied to clipboard.');
        return;
      }
      if (event.target.closest('[data-jump-dispatch]')) {
        if (typeof onJumpToDispatch === 'function') {
          onJumpToDispatch();
        }
      }
    });
  }

  async function handleCopy(button, text, announcement) {
    const ok = await copyText(text);
    if (ok) {
      const prev = originalText(button);
      button.textContent = '✓ Copied';
      announcePolite(announcement);
      window.setTimeout(() => {
        if (button.isConnected) button.textContent = prev;
      }, 2000);
    }
  }

  function clearLotHold({ silent = false } = {}) {
    abortChannel('fefo-lot-hold');
    state.holdSeq += 1;
    state.holdLotId = '';
    state.holdAuditLot = null;
    state.holdData = null;
    state.holdLoading = false;
    state.holdError = null;
    state.holdOpenBuckets = { blocked: false, reassigned: false, newlyReady: false };
    state.holdExpandedLists = { blocked: false, reassigned: false, newlyReady: false };
    if (state.mounted) {
      render();
      if (!silent) {
        announcePolite('Restored original dispatch plan.');
      }
    }
  }

  async function simulateLotHold(lotId) {
    mount();
    if (!lotId || !canHoldCurrentLots()) return;

    const auditLots = state.data?.auditLots || [];
    const auditLot =
      auditLots.find((l) => l.lotId === lotId) ||
      (state.data?.selectedLot?.lotId === lotId ? state.data.selectedLot : null);

    const reqSeq = ++state.holdSeq;
    const reqItem = state.itemId;
    const reqPickDay = state.pickDay;

    state.holdLotId = lotId;
    state.holdAuditLot = auditLot;
    state.holdData = null;
    state.holdLoading = true;
    state.holdError = null;
    state.holdOpenBuckets = { blocked: false, reassigned: false, newlyReady: false };
    state.holdExpandedLists = { blocked: false, reassigned: false, newlyReady: false };
    renderLotHoldPanel();
    renderResultHighlight();

    try {
      const ctx = state.data?.context || (typeof getContext === 'function' ? getContext() : null);
      const data = await fetchDispatchLotHold(
        {
          lotId,
          pickDay: reqPickDay,
          context: ctx,
        },
        'fefo-lot-hold',
      );
      if (
        reqSeq !== state.holdSeq ||
        state.holdLotId !== lotId ||
        state.itemId !== reqItem ||
        state.pickDay !== reqPickDay
      ) {
        return;
      }
      state.holdData = data;
      state.holdLoading = false;
      state.holdError = null;
      const counts = getLotHoldCounts(data);
      const outcome = classifyLotHoldOutcome(data, auditLot);
      state.holdOpenBuckets = {
        blocked: !outcome.isNoOp && counts.blockedCount > 0 && counts.blockedCount <= 5,
        reassigned: false,
        newlyReady: false,
      };
      renderLotHoldPanel();
      renderResultHighlight();
      announcePolite(
        outcome.isNoOp
          ? `${outcome.badgeText}: ${outcome.title}`
          : `Lot hold trial ready: ${counts.baselineReady} to ${counts.simulatedReady} ready orders (${formatSignedDelta(counts.netChange)} net).`,
      );
    } catch (error) {
      if (isAbortError(error) || reqSeq !== state.holdSeq || state.holdLotId !== lotId) {
        return;
      }
      state.holdLoading = false;
      state.holdError = error;
      renderLotHoldPanel();
      renderResultHighlight();
    }
  }

  async function load({ itemId = state.itemId, pickDay = state.pickDay, lotId = '' } = {}) {
    mount();
    clearLotHold({ silent: true });
    state.itemId = itemId || 'PART004';
    state.pickDay = pickDay || '2026-12-14';
    state.focusLotId = lotId || '';
    syncControlValues();

    state.loading = true;
    state.error = null;
    render();

    try {
      const data = await fetchInventoryFefo({ itemId: state.itemId, lotId: state.focusLotId, pickDay: state.pickDay });
      state.data = data;
      if (data.itemId) state.itemId = data.itemId;
      state.loading = false;
      state.error = null;
      syncControlValues();
      render();
      if (state.focusLotId) focusLotRow(state.focusLotId);
    } catch (error) {
      if (isAbortError(error)) return;
      state.loading = false;
      state.error = error;
      render();
    }
  }

  function focusLotRow(lotId) {
    window.requestAnimationFrame(() => {
      const row = els.resultMount?.querySelector(`tr[data-lot-row="${lotId}"]`);
      if (!row) return;
      row.classList.add('is-focused-lot');
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      row.focus?.();
    });
  }

  async function runDateComparison() {
    mount();
    const itemId = els.itemInput.value.trim() || state.itemId || 'PART004';
    state.compareLoading = true;
    state.compareError = null;
    renderCompare();

    try {
      const [fri, mon] = await Promise.all([
        fetchInventoryFefo({ itemId, pickDay: '2026-12-11' }, 'fefo-cmp-fri'),
        fetchInventoryFefo({ itemId, pickDay: '2026-12-14' }, 'fefo-cmp-mon'),
      ]);
      state.compareData = { fri, mon };
      state.compareLoading = false;
      renderCompare();
    } catch (error) {
      if (isAbortError(error)) return;
      state.compareLoading = false;
      state.compareError = error;
      renderCompare();
    }
  }

  function canHoldCurrentLots() {
    return !state.loading && state.data?.itemId === state.itemId &&
      state.data?.context?.pickDay === state.pickDay;
  }

  function syncControlValues() {
    if (document.activeElement !== els.itemInput) {
      els.itemInput.value = state.itemId;
    }
    if (document.activeElement !== els.dateInput) {
      els.dateInput.value = state.pickDay;
    }
    for (const btn of els.quickSkus.querySelectorAll('[data-fefo-sku]')) {
      btn.classList.toggle('is-active', btn.getAttribute('data-fefo-sku') === state.itemId);
    }
    for (const btn of els.quickDates.querySelectorAll('[data-fefo-date]')) {
      btn.classList.toggle('is-active', btn.getAttribute('data-fefo-date') === state.pickDay);
    }
    const cutoff = addCalendarDays(state.pickDay, 21);
    if (els.cutoffPill) {
      els.cutoffPill.textContent = `Strict Cutoff: > ${cutoff}`;
    }
  }

  function renderResultHighlight() {
    if (!els.resultMount) return;
    for (const row of els.resultMount.querySelectorAll('tr[data-lot-row]')) {
      const lotId = row.getAttribute('data-lot-row');
      const isHeld = Boolean(state.holdLotId && lotId === state.holdLotId);
      row.classList.toggle('is-held-sim', isHeld);
    }
    for (const btn of els.resultMount.querySelectorAll('[data-lot-hold-btn]')) {
      const lotId = btn.getAttribute('data-lot-hold-btn');
      const isHeld = Boolean(state.holdLotId && lotId === state.holdLotId);
      if (isHeld) {
        btn.textContent = 'Restore';
        btn.setAttribute('data-restore-lot-hold', '1');
        btn.removeAttribute('data-simulate-hold');
        btn.className = 'btn btn-sim btn-xs';
      } else {
        btn.textContent = 'Hold Sim';
        btn.setAttribute('data-simulate-hold', lotId);
        btn.removeAttribute('data-restore-lot-hold');
        btn.className = 'btn btn-secondary btn-xs';
      }
    }
  }

  function renderLotHoldPanel() {
    if (!els.lotHoldMount) return;

    if (!state.holdLotId && !state.holdLoading && !state.holdError && !state.holdData) {
      els.lotHoldMount.innerHTML = '';
      return;
    }

    if (state.holdLoading) {
      els.lotHoldMount.innerHTML = `
        <section class="section-card lot-hold-panel" aria-busy="true" aria-label="Lot hold simulation loading">
          <div class="sim-row">
            <div class="sim-group">
              ${renderBadge('sim', '🔒', `Simulating Hold · ${shortId(state.holdLotId, 10)}`)}
              <span class="cell-secondary">Calculating read-only dispatch &amp; lot replacement impact…</span>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-restore-lot-hold="1">Restore Original Plan</button>
          </div>
        </section>
      `;
      return;
    }

    if (state.holdError) {
      els.lotHoldMount.innerHTML = `
        <section class="stack-sm" aria-label="Lot hold simulation error">
          ${renderErrorBanner({
            title: `Lot-hold trial failed for ${shortId(state.holdLotId, 10)}`,
            error: state.holdError,
            retryAction: 'fefo-lot-hold',
            extraButtonsHtml: '<button type="button" class="btn btn-secondary btn-sm" data-restore-lot-hold="1">Restore Original Plan</button>',
          })}
        </section>
      `;
      return;
    }

    const result = state.holdData;
    if (!result) {
      els.lotHoldMount.innerHTML = '';
      return;
    }

    const lot = result.lot || {};
    const outcome = classifyLotHoldOutcome(result, state.holdAuditLot);
    const counts = getLotHoldCounts(result);

    const bodyHtml = outcome.isNoOp
      ? `
        <div class="lot-hold-noop" role="status">
          <div class="cell-primary">${escapeHtml(outcome.title)}</div>
          <p class="cell-secondary" style="margin: 4px 0 0;">${escapeHtml(outcome.explanation)}</p>
          <div class="sim-group" style="margin-top: 8px;">
            <span class="badge badge-neutral mono">Eligible Stock: ${formatNumber(counts.baselineEligibleQty)} → ${formatNumber(counts.simulatedEligibleQty)} (0 removed)</span>
            <span class="badge badge-neutral mono">Ready Orders Unchanged: ${formatInt(counts.baselineReady)} → ${formatInt(counts.simulatedReady)}</span>
          </div>
        </div>
      `
      : `
        <div class="lot-hold-kpi-grid" aria-label="Lot hold trial metrics">
          <article class="kpi-card">
            <div class="kpi-label"><span>Ready Orders</span><span class="mono ${counts.netChange < 0 ? 'is-danger' : counts.netChange > 0 ? 'is-positive' : ''}">${escapeHtml(formatSignedDelta(counts.netChange))} net</span></div>
            <div class="kpi-value mono">${formatInt(counts.baselineReady)} → <span class="${counts.netChange < 0 ? 'is-danger' : counts.netChange > 0 ? 'is-positive' : ''}">${formatInt(counts.simulatedReady)}</span></div>
            <div class="kpi-meta mono">Read-only dispatch</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-label"><span>Eligible Stock</span><span class="mono">-${formatNumber(counts.eligibleQtyRemoved)}</span></div>
            <div class="kpi-value mono">${formatNumber(counts.baselineEligibleQty)} → <span class="${counts.simulatedEligibleQty < counts.baselineEligibleQty ? 'is-warning' : ''}">${formatNumber(counts.simulatedEligibleQty)}</span></div>
            <div class="kpi-meta mono">${escapeHtml(lot.itemId || state.itemId)}</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-label"><span>Blocked Orders</span></div>
            <div class="kpi-value mono ${counts.blockedCount > 0 ? 'is-danger' : 'is-positive'}">${formatInt(counts.blockedCount)}</div>
            <div class="kpi-meta">Previously ready, now short</div>
          </article>
          <article class="kpi-card">
            <div class="kpi-label"><span>Reassigned / Newly Ready</span></div>
            <div class="kpi-value mono"><span class="is-brand">${formatInt(counts.reassignedCount)}</span> / <span class="${counts.newlyReadyCount > 0 ? 'is-positive' : ''}">${formatInt(counts.newlyReadyCount)}</span></div>
            <div class="kpi-meta">Replacement lot shifts</div>
          </article>
        </div>

        ${renderLotHoldEvidenceSections(result, {
          idPrefix: 'fefo-hold-ev',
          openBuckets: state.holdOpenBuckets,
          expandedLists: state.holdExpandedLists,
        })}
      `;

    els.lotHoldMount.innerHTML = `
      <section class="section-card lot-hold-panel ${outcome.isNoOp ? 'is-noop' : ''}" aria-label="Read-only lot-hold trial result">
        <div class="sim-row">
          <div class="sim-group">
            ${renderBadge(outcome.badgeVariant, outcome.badgeIcon, outcome.badgeText)}
            <span class="mono cell-primary">${escapeHtml(lot.itemId || state.itemId)} ${lot.itemName ? `— ${escapeHtml(lot.itemName)}` : ''}</span>
            <span class="badge badge-neutral mono">Lot ${escapeHtml(shortId(lot.lotId, 10))}</span>
            <span class="badge badge-eligible mono">SCO stock unchanged</span>
            <button type="button" class="inline-copy-btn" data-copy-text="${escapeHtml(lot.lotId || '')}">Copy</button>
          </div>
          <div class="sim-group">
            <button type="button" class="btn btn-secondary btn-sm" data-restore-lot-hold="1">Restore Original Plan</button>
          </div>
        </div>

        <div class="cell-secondary mono">
          Pick Day: ${escapeHtml(result.context?.pickDay || state.pickDay)} ·
          Lot Qty: ${formatNumber(lot.quantity)} ·
          Exp: ${escapeHtml(lot.expirationDate || 'Missing')} ·
          Eligibility: ${escapeHtml(lot.eligibility || '—')} ·
          Read-Only (SCO inventory untouched)
        </div>

        ${bodyHtml}
      </section>
    `;
  }

  function render() {
    syncControlValues();
    renderCompare();
    renderLotHoldPanel();

    els.errorMount.innerHTML = state.error
      ? renderErrorBanner({
          title: `Failed to evaluate FEFO lots for ${state.itemId}`,
          error: state.error,
          retryAction: 'fefo',
        })
      : '';

    if (state.loading && !state.data) {
      els.resultMount.innerHTML = `
        <div class="stack-md">
          ${renderSkeletonCards(1)}
          <section class="section-card">${renderSkeletonRows(5)}</section>
        </div>
      `;
      return;
    }

    if (!state.data) {
      els.resultMount.innerHTML = '';
      return;
    }

    const { context, itemId, itemName, cutoffDate, selectedLot, auditLots = [] } = state.data;
    const resultPickDay = context.pickDay;
    const effectiveCutoff = cutoffDate || addCalendarDays(resultPickDay, 21);
    const showPrevious = itemId !== state.itemId || resultPickDay !== state.pickDay;

    const recommendedHtml = selectedLot
      ? renderRecommendedLotCard(selectedLot, itemId, itemName, resultPickDay, effectiveCutoff)
      : renderNoEligibleLotCard(itemId, itemName, resultPickDay, effectiveCutoff, auditLots);

    els.resultMount.innerHTML = `
      <div class="stack-md fefo-result-stack">
        ${showPrevious ? `<p class="section-subtitle" role="status">Showing the previous results for ${escapeHtml(itemId)} on ${escapeHtml(formatDateLabel(resultPickDay))}.</p>` : ''}
        ${recommendedHtml}
        <section class="section-card fefo-audit" aria-label="Full lot audit table">
          <div class="sim-row" style="margin-bottom: 10px;">
            <div>
              <h3 class="section-title">Warehouse Lot Audit — ${escapeHtml(itemId)} ${itemName ? `(${escapeHtml(itemName)})` : ''}</h3>
              <p class="section-subtitle">Click <strong>Simulate Hold</strong> on any known lot row to evaluate read-only dispatch impact without mutating stock.</p>
            </div>
            <span class="badge badge-neutral mono">${auditLots.length} lots audited</span>
          </div>
          ${
            auditLots.length === 0
              ? `<div class="empty-state">No inventory lots returned for ${escapeHtml(itemId)} at warehouse ${escapeHtml(state.data?.context?.warehouseId || 'LOC-WARE-001')}.</div>`
              : renderAuditTable(auditLots, resultPickDay, effectiveCutoff)
          }
        </section>
      </div>
    `;
  }

  function renderRecommendedLotCard(lot, itemId, itemName, pickDay, cutoffDate) {
    const daysToExp = diffCalendarDays(pickDay, lot.expirationDate);
    const safetyMargin = diffCalendarDays(cutoffDate, lot.expirationDate);
    const isHeld = Boolean(state.holdLotId && lot.lotId === state.holdLotId);

    return `
      <section class="fefo-result-card fefo-recommended" aria-label="Recommended FEFO lot">
        <div class="sim-row">
          <div class="sim-group">
            ${renderBadge('ready', '✓', 'Pick First (FEFO)')}
            <span class="cell-primary mono">${escapeHtml(itemId)}</span>
            ${itemName ? `<span>${escapeHtml(itemName)}</span>` : ''}
          </div>
          <div class="sim-group">
            <span class="cell-secondary mono">Pick Day: ${escapeHtml(formatDateLabel(pickDay))}</span>
            <button
              type="button"
              class="btn ${isHeld ? 'btn-sim' : 'btn-secondary'} btn-xs"
              data-lot-hold-btn="${escapeHtml(lot.lotId)}"
              ${isHeld ? 'data-restore-lot-hold="1"' : `data-simulate-hold="${escapeHtml(lot.lotId)}"`}
              ${canHoldCurrentLots() ? '' : 'disabled'}
            >${isHeld ? 'Restore' : 'Hold Sim'}</button>
          </div>
        </div>

        <div class="kv-grid" style="grid-template-columns: repeat(4, minmax(0, 1fr));">
          <div class="kv-item">
            <span class="kv-label">Inventory Row UID (Lot ID)</span>
            <span class="kv-value mono">${escapeHtml(lot.lotId)}</span>
            <button type="button" class="inline-copy-btn" data-copy-text="${escapeHtml(lot.lotId)}">Copy Lot ID</button>
          </div>
          <div class="kv-item">
            <span class="kv-label">Available Quantity</span>
            <span class="kv-value mono">${formatNumber(lot.quantity)} units</span>
          </div>
          <div class="kv-item">
            <span class="kv-label">Expiration Date</span>
            <span class="kv-value mono">${escapeHtml(lot.expirationDate || '—')}</span>
          </div>
          <div class="kv-item">
            <span class="kv-label">Shelf-Life Margin vs Cutoff</span>
            <span class="kv-value mono">
              ${daysToExp !== null ? `${daysToExp}d from Pick Day` : '—'}
              ${safetyMargin !== null ? ` (+${safetyMargin}d above cutoff)` : ''}
            </span>
          </div>
        </div>
      </section>
    `;
  }

  function renderNoEligibleLotCard(itemId, itemName, pickDay, cutoffDate, auditLots) {
    const excludedCount = auditLots.filter((l) => Number(l.quantity) > 0 && l.status !== 'SELECTED' && l.status !== 'ELIGIBLE_BACKUP').length;
    const zeroCount = auditLots.filter((l) => Number(l.quantity) <= 0 || l.status === 'SKIPPED_ZERO_QTY').length;

    return `
      <section class="fefo-result-card is-empty fefo-recommended" role="status" aria-label="No eligible FEFO lot">
        <div class="sim-row">
          <div class="sim-group">
            ${renderBadge('blocked', '✕', 'No Eligible Lot Available')}
            <span class="cell-primary mono">${escapeHtml(itemId)} ${itemName ? `— ${escapeHtml(itemName)}` : ''}</span>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-jump-dispatch="1">Check Inbound &amp; Dispatch →</button>
        </div>
        <div>
          No lot has <code>Quantity &gt; 0</code> and <code>ExpirationDate &gt; ${escapeHtml(cutoffDate)}</code> on ${escapeHtml(formatDateLabel(pickDay))}.
          (${excludedCount} positive-qty lot(s) excluded by expiration / Day-21 rule; ${zeroCount} zero-qty lot(s) skipped.)
        </div>
      </section>
    `;
  }

  function renderAuditTable(auditLots, pickDay, cutoffDate) {
    return `
      <div class="table-wrap fefo-audit-table">
        <table class="data-table data-table-static fefo-audit-grid">
          <colgroup>
            <col style="width: 22%">
            <col style="width: 7%">
            <col style="width: 12%">
            <col style="width: 12%">
            <col style="width: 14%">
            <col style="width: 17%">
            <col style="width: 16%">
          </colgroup>
          <thead>
            <tr>
              <th>Inventory Row UID (Lot ID)</th>
              <th>Quantity</th>
              <th>Expiration Date</th>
              <th>Days from Pick Day</th>
              <th>Cutoff (&gt; ${escapeHtml(cutoffDate)})</th>
              <th>Audit Status</th>
              <th>Lot-Hold Trial</th>
            </tr>
          </thead>
          <tbody>
            ${auditLots
              .map((lot) => {
                const days = lot.expirationDate ? diffCalendarDays(pickDay, lot.expirationDate) : null;
                const margin = lot.expirationDate ? diffCalendarDays(cutoffDate, lot.expirationDate) : null;
                const meta = LOT_STATUS_META[lot.status] || {
                  variant: 'neutral',
                  icon: '•',
                  label: lot.status || 'Unknown',
                };
                const isZero = lot.status === 'SKIPPED_ZERO_QTY' || Number(lot.quantity) <= 0;
                const isHeld = Boolean(state.holdLotId && lot.lotId === state.holdLotId);
                return `
                  <tr data-lot-row="${escapeHtml(lot.lotId)}" class="${isHeld ? 'is-held-sim' : lot.status === 'SELECTED' ? 'is-fefo-selected' : ''}" style="${isZero && !isHeld ? 'opacity: 0.72;' : ''}">
                    <td class="mono">
                      <span title="${escapeHtml(lot.lotId)}">${escapeHtml(shortId(lot.lotId, 14))}</span>
                      <button type="button" class="inline-copy-btn" data-copy-text="${escapeHtml(lot.lotId)}">Copy</button>
                    </td>
                    <td class="mono">${formatNumber(lot.quantity)}</td>
                    <td class="mono">${escapeHtml(lot.expirationDate || 'Missing')}</td>
                    <td class="mono">${days !== null ? `${days}d` : '—'}</td>
                    <td class="mono">${margin !== null ? (margin > 0 ? `+${margin}d eligible` : `${margin}d (excluded)`) : '—'}</td>
                    <td>${renderBadge(meta.variant, meta.icon, meta.label, 'badge-wrap')}</td>
                    <td>
                      <button
                        type="button"
                        class="btn ${isHeld ? 'btn-sim' : 'btn-secondary'} btn-xs"
                        data-lot-hold-btn="${escapeHtml(lot.lotId)}"
                        ${isHeld ? 'data-restore-lot-hold="1"' : `data-simulate-hold="${escapeHtml(lot.lotId)}"`}
                        ${canHoldCurrentLots() ? '' : 'disabled'}
                      >${isHeld ? 'Restore' : 'Hold Sim'}</button>
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderCompare() {
    if (state.compareLoading) {
      els.compareMount.innerHTML = `<section class="section-card" aria-busy="true">Comparing 2026-12-11 (Fri) vs 2026-12-14 (Mon)…</section>`;
      return;
    }
    if (state.compareError) {
      els.compareMount.innerHTML = renderErrorBanner({
        title: 'Comparison fetch failed',
        error: state.compareError,
      });
      return;
    }
    if (!state.compareData) {
      els.compareMount.innerHTML = '';
      return;
    }

    const { fri, mon } = state.compareData;
    const renderCol = (label, res) => {
      const lot = res?.selectedLot;
      return `
        <div class="diff-list-box">
          <div class="order-card-row" style="margin-bottom: 6px;">
            <strong class="mono">${escapeHtml(label)}</strong>
            <span class="badge badge-info mono">Cutoff &gt; ${escapeHtml(res?.cutoffDate || '—')}</span>
          </div>
          ${
            lot
              ? `<div class="mono cell-primary">${escapeHtml(lot.lotId)}</div>
                 <div class="cell-secondary mono">Qty: ${formatNumber(lot.quantity)} | Exp: ${escapeHtml(lot.expirationDate)}</div>`
              : renderBadge('blocked', '✕', 'No Eligible Lot Available')
          }
        </div>
      `;
    };

    els.compareMount.innerHTML = `
      <section class="section-card" aria-label="Pick Day FEFO comparison">
        <div class="sim-row" style="margin-bottom: 10px;">
          <h3 class="section-title">Side-by-Side Cutoff Comparison — ${escapeHtml(fri?.itemId || mon?.itemId || state.itemId)}</h3>
          <button type="button" class="btn btn-secondary btn-xs" data-hide-compare="1">Hide</button>
        </div>
        <div class="two-col-grid">
          ${renderCol('2026-12-11 (Fri)', fri)}
          ${renderCol('2026-12-14 (Mon)', mon)}
        </div>
      </section>
    `;
  }

  function focusSearch() {
    if (els.itemInput) {
      els.itemInput.focus();
      els.itemInput.select();
    }
  }

  function getAskFocus() {
    const lotId = state.focusLotId || state.holdLotId;
    const lot = lotId
      ? (state.data?.auditLots || []).find((row) => row.lotId === lotId) || (state.holdData?.lot || null)
      : null;
    if (lotId && lot) {
      return {
        type: 'lot',
        id: lotId,
        label: `${lot.itemName || state.data?.itemName || 'Lot'} · ${formatInt(lot.quantity ?? state.holdData?.lot?.quantity ?? 0)} units`,
        itemId: lot.itemId || state.data?.itemId,
        context: state.data?.context || null,
        suggestions: [
          `What happens if we hold ${lotId}?`,
          'Which orders lose coverage under this hold?',
        ],
      };
    }
    return {
      type: 'decision',
      id: 'gingerbread-hold',
      label: `${state.data?.itemName || state.itemId} lot audit · Pick Day ${state.pickDay}`,
      context: state.data?.context || null,
    };
  }

  return {
    mount,
    load,
    focusSearch,
    getAskFocus,
  };
}
