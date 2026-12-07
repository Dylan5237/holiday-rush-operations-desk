import { fetchInventoryFefo, isAbortError } from '../api.js';
import {
  addCalendarDays,
  copyText,
  diffCalendarDays,
  escapeHtml,
  formatDateLabel,
  formatNumber,
  isValidIsoDate,
  renderBadge,
  renderErrorBanner,
  renderSkeletonCards,
  renderSkeletonRows,
} from '../format.js';

const LOT_STATUS_META = {
  SELECTED: { variant: 'ready', icon: '✓', label: 'Pick First (FEFO)' },
  ELIGIBLE_BACKUP: { variant: 'info', icon: '•', label: 'Eligible Backup' },
  EXCLUDED_DAY_21: { variant: 'warn', icon: '⊘', label: 'Excluded: Exact Day-21 Cutoff' },
  EXCLUDED_SHORT_SHELF_LIFE: { variant: 'warn', icon: '⊘', label: 'Excluded: <= 21d Shelf Life' },
  EXCLUDED_EXPIRED: { variant: 'blocked', icon: '✕', label: 'Excluded: Expired' },
  SKIPPED_ZERO_QTY: { variant: 'neutral', icon: '—', label: 'Skipped: Zero Quantity (0)' },
};

export function createFefoView({ panel, announcePolite, onJumpToDispatch }) {
  const state = {
    itemId: 'PART004',
    pickDay: '2026-12-14',
    data: null,
    loading: false,
    error: null,
    compareData: null,
    compareLoading: false,
    compareError: null,
    mounted: false,
  };

  let els = {};

  function mount() {
    if (state.mounted) {
      return;
    }
    panel.innerHTML = `
      <div class="stack-md">
        <section class="section-card" aria-label="FEFO query controls">
          <div class="sim-row">
            <div>
              <h2 class="section-title">FEFO Lot Picker (First-Expired, First-Out)</h2>
              <p class="section-subtitle">Select earliest-expiring eligible lot strictly exceeding Pick Day + 21 calendar days.</p>
            </div>
            <div class="sim-group">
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
        </section>

        <div id="fefo-rule-mount"></div>
        <div id="fefo-compare-mount"></div>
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
      ruleMount: panel.querySelector('#fefo-rule-mount'),
      compareMount: panel.querySelector('#fefo-compare-mount'),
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

    els.resultMount.addEventListener('click', async (event) => {
      const retry = event.target.closest('[data-retry-action="fefo"]');
      if (retry) {
        load({ itemId: state.itemId, pickDay: state.pickDay });
        return;
      }
      const copyBtn = event.target.closest('[data-copy-text]');
      if (copyBtn) {
        const ok = await copyText(copyBtn.getAttribute('data-copy-text'));
        if (ok) {
          const prev = copyBtn.textContent;
          copyBtn.textContent = '✓ Copied';
          announcePolite('Lot ID copied to clipboard.');
          window.setTimeout(() => {
            if (copyBtn.isConnected) copyBtn.textContent = prev;
          }, 2000);
        }
        return;
      }
      if (event.target.closest('[data-jump-dispatch]')) {
        if (typeof onJumpToDispatch === 'function') {
          onJumpToDispatch();
        }
      }
    });
  }

  async function load({ itemId = state.itemId, pickDay = state.pickDay } = {}) {
    mount();
    state.itemId = itemId || 'PART004';
    state.pickDay = pickDay || '2026-12-14';
    syncControlValues();

    state.loading = true;
    state.error = null;
    render();

    try {
      const data = await fetchInventoryFefo({ itemId: state.itemId, pickDay: state.pickDay });
      state.data = data;
      state.loading = false;
      state.error = null;
      render();
    } catch (error) {
      if (isAbortError(error)) return;
      state.loading = false;
      state.error = error;
      state.data = null;
      render();
    }
  }

  async function runDateComparison() {
    mount();
    const itemId = els.itemInput.value.trim() || state.itemId || 'PART004';
    state.itemId = itemId;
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
  }

  function render() {
    syncControlValues();
    renderRuleBanner();
    renderCompare();

    if (state.loading && !state.data) {
      els.resultMount.innerHTML = `
        <div class="stack-md">
          ${renderSkeletonCards(1)}
          <section class="section-card">${renderSkeletonRows(5)}</section>
        </div>
      `;
      return;
    }

    if (state.error) {
      els.resultMount.innerHTML = renderErrorBanner({
        title: `Failed to evaluate FEFO lots for ${state.itemId}`,
        error: state.error,
        retryAction: 'fefo',
      });
      return;
    }

    if (!state.data) {
      els.resultMount.innerHTML = '';
      return;
    }

    const { itemId, itemName, cutoffDate, selectedLot, auditLots = [] } = state.data;
    const effectiveCutoff = cutoffDate || addCalendarDays(state.pickDay, 21);

    const recommendedHtml = selectedLot
      ? renderRecommendedLotCard(selectedLot, itemId, itemName, effectiveCutoff)
      : renderNoEligibleLotCard(itemId, itemName, effectiveCutoff, auditLots);

    els.resultMount.innerHTML = `
      <div class="stack-md">
        ${recommendedHtml}
        <section class="section-card" aria-label="Full lot audit table">
          <div class="sim-row" style="margin-bottom: 10px;">
            <div>
              <h3 class="section-title">Warehouse Lot Audit — ${escapeHtml(itemId)} ${itemName ? `(${escapeHtml(itemName)})` : ''}</h3>
              <p class="section-subtitle">All warehouse lots inspected against Pick Day ${escapeHtml(formatDateLabel(state.pickDay))} and strict cutoff &gt; ${escapeHtml(effectiveCutoff)}.</p>
            </div>
            <span class="badge badge-neutral mono">${auditLots.length} lots audited</span>
          </div>
          ${
            auditLots.length === 0
              ? `<div class="empty-state">No inventory lots returned for ${escapeHtml(itemId)} at warehouse ${escapeHtml(state.data?.context?.warehouseId || 'LOC-WARE-001')}.</div>`
              : renderAuditTable(auditLots, effectiveCutoff)
          }
        </section>
      </div>
    `;
  }

  function renderRuleBanner() {
    const cutoff = state.data?.cutoffDate || addCalendarDays(state.pickDay, 21);
    els.ruleMount.innerHTML = `
      <div class="alert-box alert-info">
        <div class="mono" style="font-size: 12px;">
          <strong>Pick Rule:</strong> Quantity &gt; 0 AND ExpirationDate &gt; Pick Day + 21 Calendar Days (Exact Day 21 Excluded)
          | <strong>Sort:</strong> ExpirationDate ASC, InventoryRowUID ASC
        </div>
        <span class="badge badge-info mono">Strict Cutoff: &gt; ${escapeHtml(cutoff)}</span>
      </div>
    `;
  }

  function renderRecommendedLotCard(lot, itemId, itemName, cutoffDate) {
    const daysToExp = diffCalendarDays(state.pickDay, lot.expirationDate);
    const safetyMargin = diffCalendarDays(cutoffDate, lot.expirationDate);

    return `
      <section class="fefo-result-card" aria-label="Recommended FEFO lot">
        <div class="sim-row">
          <div class="sim-group">
            ${renderBadge('ready', '✓', 'Pick First (FEFO)')}
            <span class="cell-primary mono">${escapeHtml(itemId)}</span>
            ${itemName ? `<span>${escapeHtml(itemName)}</span>` : ''}
          </div>
          <span class="cell-secondary mono">Pick Day: ${escapeHtml(formatDateLabel(state.pickDay))}</span>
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

  function renderNoEligibleLotCard(itemId, itemName, cutoffDate, auditLots) {
    const excludedCount = auditLots.filter((l) => Number(l.quantity) > 0 && l.status !== 'SELECTED' && l.status !== 'ELIGIBLE_BACKUP').length;
    const zeroCount = auditLots.filter((l) => Number(l.quantity) <= 0 || l.status === 'SKIPPED_ZERO_QTY').length;

    return `
      <section class="fefo-result-card is-empty" role="status" aria-label="No eligible FEFO lot">
        <div class="sim-row">
          <div class="sim-group">
            ${renderBadge('blocked', '✕', 'No Eligible Lot Available')}
            <span class="cell-primary mono">${escapeHtml(itemId)} ${itemName ? `— ${escapeHtml(itemName)}` : ''}</span>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-jump-dispatch="1">Check Inbound &amp; Dispatch →</button>
        </div>
        <div>
          No lot has <code>Quantity &gt; 0</code> and <code>ExpirationDate &gt; ${escapeHtml(cutoffDate)}</code> on ${escapeHtml(formatDateLabel(state.pickDay))}.
          (${excludedCount} positive-qty lot(s) excluded by expiration / Day-21 rule; ${zeroCount} zero-qty lot(s) skipped.)
        </div>
      </section>
    `;
  }

  function renderAuditTable(auditLots, cutoffDate) {
    return `
      <div class="table-wrap">
        <table class="data-table data-table-static">
          <thead>
            <tr>
              <th>Inventory Row UID (Lot ID)</th>
              <th>Quantity</th>
              <th>Expiration Date</th>
              <th>Days from Pick Day</th>
              <th>Cutoff (&gt; ${escapeHtml(cutoffDate)})</th>
              <th>Audit Status</th>
            </tr>
          </thead>
          <tbody>
            ${auditLots
              .map((lot) => {
                const days = lot.expirationDate ? diffCalendarDays(state.pickDay, lot.expirationDate) : null;
                const margin = lot.expirationDate ? diffCalendarDays(cutoffDate, lot.expirationDate) : null;
                const meta = LOT_STATUS_META[lot.status] || {
                  variant: 'neutral',
                  icon: '•',
                  label: lot.status || 'Unknown',
                };
                const isZero = lot.status === 'SKIPPED_ZERO_QTY' || Number(lot.quantity) <= 0;
                return `
                  <tr style="${isZero ? 'opacity: 0.7;' : ''}">
                    <td class="mono">
                      ${escapeHtml(lot.lotId)}
                      <button type="button" class="inline-copy-btn" data-copy-text="${escapeHtml(lot.lotId)}">Copy</button>
                    </td>
                    <td class="mono">${formatNumber(lot.quantity)}</td>
                    <td class="mono">${escapeHtml(lot.expirationDate || 'Missing')}</td>
                    <td class="mono">${days !== null ? `${days}d` : '—'}</td>
                    <td class="mono">${margin !== null ? (margin > 0 ? `+${margin}d eligible` : `${margin}d (excluded)`) : '—'}</td>
                    <td>${renderBadge(meta.variant, meta.icon, meta.label)}</td>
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
        <h3 class="section-title" style="margin-bottom: 10px;">Side-by-Side Cutoff Comparison — ${escapeHtml(state.itemId)}</h3>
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

  return {
    mount,
    load,
    focusSearch,
  };
}
