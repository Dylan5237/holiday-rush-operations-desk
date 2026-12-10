import { fetchSuppliersOtd, isAbortError } from '../api.js';
import { originalText } from '../i18n.js';
import {
  copyText,
  escapeHtml,
  formatInt,
  formatPct,
  normalizeShipmentRow,
  renderBadge,
  renderErrorBanner,
  renderSkeletonCards,
  renderSkeletonRows,
} from '../format.js';

export function createSuppliersView({ panel, announcePolite }) {
  const state = {
    basis: 'committed', // 'committed' | 'requested'
    selectedSupplierId: '',
    focusShipmentId: '',
    focusLineId: '',
    shipmentFilter: 'all', // 'all' | 'ontime' | 'late' | 'intransit'
    shipmentSearch: '',
    data: null,
    loading: false,
    error: null,
    mounted: false,
  };

  let els = {};

  function mount() {
    if (state.mounted) {
      return;
    }
    panel.innerHTML = `
      <div class="stack-md">
        <section class="section-card" aria-label="Supplier OTD basis controls">
          <div class="sim-row">
            <div>
              <h2 class="section-title">Suppliers &amp; On-Time Delivery (OTD)</h2>
              <p class="section-subtitle">
                Unit: Deduplicated Delivered Supply Shipments (In-Transit excluded from OTD).
              </p>
              <details class="inline-disclosure" style="margin-top: 6px;">
                <summary>Cube alignment &amp; deduplication note</summary>
                <div class="inline-disclosure-body mono">
                  Multi-line SupplyShipment.UIDs count once; actualTimeOfArrival aligns to deliveredDateTime for delivered rows.
                </div>
              </details>
            </div>

            <div class="sim-group">
              <span class="control-label">OTD Basis</span>
              <div class="segmented-group" id="otd-basis-group" role="radiogroup" aria-label="Supplier OTD comparison basis">
                <button
                  type="button"
                  role="radio"
                  class="seg-btn is-active"
                  data-otd-basis="committed"
                  aria-checked="true"
                  tabindex="0"
                >vs. Supplier Committed Date</button>
                <button
                  type="button"
                  role="radio"
                  class="seg-btn"
                  data-otd-basis="requested"
                  aria-checked="false"
                  tabindex="-1"
                >vs. PO Requested Date</button>
              </div>
            </div>
          </div>
        </section>

        <div id="suppliers-error-mount"></div>
        <div id="suppliers-summary-mount"></div>
        <div id="suppliers-main-mount"></div>
        <div id="suppliers-drilldown-mount"></div>
      </div>
    `;

    els = {
      basisGroup: panel.querySelector('#otd-basis-group'),
      errorMount: panel.querySelector('#suppliers-error-mount'),
      summaryMount: panel.querySelector('#suppliers-summary-mount'),
      mainMount: panel.querySelector('#suppliers-main-mount'),
      drilldownMount: panel.querySelector('#suppliers-drilldown-mount'),
    };

    bindListeners();
    state.mounted = true;
  }

  function bindListeners() {
    els.basisGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-otd-basis]');
      if (!btn) return;
      setBasis(btn.getAttribute('data-otd-basis'));
    });

    els.basisGroup.addEventListener('keydown', (event) => {
      const buttons = Array.from(els.basisGroup.querySelectorAll('[data-otd-basis]'));
      const idx = buttons.indexOf(document.activeElement);
      if (idx === -1) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const next = buttons[(idx + 1) % buttons.length];
        next.focus();
        setBasis(next.getAttribute('data-otd-basis'));
      }
    });

    els.errorMount.addEventListener('click', (event) => {
      if (event.target.closest('[data-retry-action="suppliers"]')) {
        load({ basis: state.basis, supplierId: state.selectedSupplierId });
      }
    });

    els.mainMount.addEventListener('click', (event) => {
      const target = event.target.closest('[data-supplier-id]');
      if (!target) return;
      const supplierId = target.getAttribute('data-supplier-id');
      load({ basis: state.basis, supplierId });
    });

    els.summaryMount.addEventListener('click', (event) => {
      if (!event.target.closest('[data-clear-shipment-focus]')) return;
      state.focusShipmentId = '';
      state.focusLineId = '';
      renderSummary();
    });

    els.mainMount.addEventListener('keydown', (event) => {
      const row = event.target.closest('tr[data-supplier-id]');
      if (!row) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        load({ basis: state.basis, supplierId: row.getAttribute('data-supplier-id') });
      }
    });

    els.drilldownMount.addEventListener('click', async (event) => {
      const filterBtn = event.target.closest('[data-shipment-filter]');
      if (filterBtn) {
        state.shipmentFilter = filterBtn.getAttribute('data-shipment-filter');
        renderDrilldown();
        return;
      }
      const copyBtn = event.target.closest('[data-copy-text]');
      if (copyBtn) {
        const ok = await copyText(copyBtn.getAttribute('data-copy-text'));
        if (ok) {
          const prev = originalText(copyBtn);
          copyBtn.textContent = '✓ Copied';
          announcePolite('Shipment ID copied to clipboard.');
          window.setTimeout(() => {
            if (copyBtn.isConnected) copyBtn.textContent = prev;
          }, 2000);
        }
      }
    });

    els.drilldownMount.addEventListener('input', (event) => {
      if (event.target.id === 'suppliers-search') {
        state.shipmentSearch = event.target.value.trim();
        renderDrilldownTableBody();
      }
    });
  }

  function setBasis(basis) {
    if (basis !== 'committed' && basis !== 'requested') return;
    if (state.basis === basis && state.data) return;
    state.basis = basis;
    load({ basis, supplierId: state.selectedSupplierId });
  }

  async function load({ basis = state.basis, supplierId = state.selectedSupplierId, shipmentId = state.focusShipmentId, lineId = state.focusLineId } = {}) {
    mount();
    state.basis = basis === 'requested' ? 'requested' : 'committed';
    state.selectedSupplierId = supplierId || '';
    state.focusShipmentId = shipmentId || '';
    state.focusLineId = lineId || '';
    syncBasisToggle();

    state.loading = true;
    state.error = null;
    render();

    try {
      const data = await fetchSuppliersOtd({
        basis: state.basis,
        supplierId: state.selectedSupplierId || undefined,
      });
      state.data = data;
      state.loading = false;
      state.error = null;
      render();
      if (state.focusShipmentId) {
        window.requestAnimationFrame(() => {
          const row = els.drilldownMount?.querySelector(`tbody tr[data-shipment-id="${state.focusShipmentId}"]`);
          if (row) {
            row.classList.add('is-focused-shipment');
            row.scrollIntoView({ block: 'center', behavior: 'smooth' });
          }
        });
      }
    } catch (error) {
      if (isAbortError(error)) return;
      state.loading = false;
      state.error = error;
      render();
    }
  }

  function syncBasisToggle() {
    for (const btn of els.basisGroup.querySelectorAll('[data-otd-basis]')) {
      const active = btn.getAttribute('data-otd-basis') === state.basis;
      btn.setAttribute('aria-checked', String(active));
      btn.classList.toggle('is-active', active);
      btn.tabIndex = active ? 0 : -1;
    }
  }

  function getSortedSuppliers() {
    const list = Array.isArray(state.data?.suppliers) ? [...state.data.suppliers] : [];
    return list.sort((a, b) => {
      const delA = Number(a.delivered) || 0;
      const delB = Number(b.delivered) || 0;
      const rateA = delA > 0 ? Number(a.onTime) / delA : 999;
      const rateB = delB > 0 ? Number(b.onTime) / delB : 999;
      if (rateA !== rateB) return rateA - rateB;
      return String(a.supplierId || '').localeCompare(String(b.supplierId || ''));
    });
  }

  function render() {
    syncBasisToggle();

    els.errorMount.innerHTML = state.error
      ? renderErrorBanner({
          title: 'Failed to load Supplier OTD metrics',
          error: state.error,
          retryAction: 'suppliers',
        })
      : '';

    if (state.loading && !state.data) {
      els.summaryMount.innerHTML = renderSkeletonCards(4);
      els.mainMount.innerHTML = `<section class="section-card">${renderSkeletonRows(6)}</section>`;
      els.drilldownMount.innerHTML = '';
      return;
    }

    if (!state.data) {
      els.summaryMount.innerHTML = '';
      els.mainMount.innerHTML = '';
      els.drilldownMount.innerHTML = '';
      return;
    }

    renderSummary();
    renderPerformance();
    renderDrilldown();
  }

  function renderSummary() {
    const overall = state.data.overall || {};
    const basisLabel = state.basis === 'requested' ? 'vs. PO Requested Date' : 'vs. Supplier Committed Date';
    const sorted = getSortedSuppliers();
    const lowest = sorted.find((s) => Number(s.delivered) > 0) || sorted[0] || null;
    const overallDelivered = Number(overall.delivered) || 0;
    const overallRate = overallDelivered > 0 ? (Number(overall.onTime) / overallDelivered) * 100 : 0;
    const overallRateTone = overallDelivered === 0 ? '' : overallRate < 58 ? 'is-danger' : overallRate < 63 ? 'is-warning' : 'is-positive';

    els.summaryMount.innerHTML = `
      ${state.focusShipmentId ? `
        <div class="supplier-focus-banner">
          <span class="badge badge-info">Focus</span>
          <div>
            <strong>Shipment <span class="mono">${escapeHtml(state.focusShipmentId)}</span></strong>
            <span>${state.focusLineId ? `Line ${escapeHtml(state.focusLineId.slice(0, 8))} · ` : ''}${state.selectedSupplierId ? `supplier ${escapeHtml(state.selectedSupplierId)} · ` : ''}delivered rows are highlighted below. In-transit lines are excluded from the OTD denominator.</span>
          </div>
          <button type="button" class="today-link" data-clear-shipment-focus>Clear focus</button>
        </div>` : ''}
      <div class="kpi-grid">
        <article class="kpi-card">
          <div class="kpi-label"><span>Delivered OTD Rate</span><span class="mono">${escapeHtml(basisLabel)}</span></div>
          <div class="kpi-value mono ${overallRateTone}">${escapeHtml(formatPct(overall.onTime, overall.delivered))}</div>
          <div class="kpi-meta mono">${formatInt(overall.onTime)} / ${formatInt(overall.delivered)} delivered shipments</div>
        </article>

        <article class="kpi-card">
          <div class="kpi-label"><span>Late Delivered</span><span class="mono">Snapshot ${escapeHtml(state.data.snapshotDate || '—')}</span></div>
          <div class="kpi-value mono">${formatInt(overall.late)}</div>
          <div class="kpi-meta">
            ${
              lowest
                ? `Lowest OTD: <strong class="mono">${escapeHtml(lowest.supplierId)}</strong> (${escapeHtml(formatPct(lowest.onTime, lowest.delivered))})`
                : 'All suppliers within threshold'
            }
          </div>
        </article>

        <article class="kpi-card">
          <div class="kpi-label"><span>In-Transit / Pending Verification</span></div>
          <div class="kpi-value mono">${formatInt(overall.inTransit)}</div>
          <div class="kpi-meta">${renderBadge('info', '⛟', 'Excluded from Delivered OTD Denominator')}</div>
        </article>

        <article class="kpi-card">
          <div class="kpi-label"><span>Unclassified / Missing Dates</span></div>
          <div class="kpi-value mono">${formatInt(overall.unclassified)}</div>
          <div class="kpi-meta">Separated from OTD rate for auditability</div>
        </article>
      </div>
    `;
  }

  function renderPerformance() {
    const suppliers = getSortedSuppliers();
    if (suppliers.length === 0) {
      els.mainMount.innerHTML = `<div class="empty-state">No supplier OTD rows returned for the selected basis.</div>`;
      return;
    }

    const basisLabel = state.basis === 'requested' ? 'vs. PO Requested Date' : 'vs. Supplier Committed Date';

    const barsHtml = suppliers
      .map((s) => {
        const del = Number(s.delivered) || 0;
        const onTime = Number(s.onTime) || 0;
        const pctNum = del > 0 ? (onTime / del) * 100 : 0;
        const pctLabel = formatPct(onTime, del);
        const fillClass = pctNum < 58 ? 'is-low' : pctNum < 63 ? 'is-mid' : '';
        const selected = s.supplierId === state.selectedSupplierId;

        return `
          <button
            type="button"
            class="bar-row-btn ${selected ? 'is-selected' : ''}"
            data-supplier-id="${escapeHtml(s.supplierId)}"
            aria-pressed="${String(selected)}"
          >
            <div class="bar-row-header">
              <span><span class="mono">${escapeHtml(s.supplierId)}</span> — ${escapeHtml(s.supplierName || '')}</span>
              <span class="mono">${formatInt(onTime)} / ${formatInt(del)} (${escapeHtml(pctLabel)})</span>
            </div>
            <div class="bar-track" aria-hidden="true">
              <div class="bar-fill ${fillClass}" style="width: ${Math.max(0, Math.min(100, pctNum)).toFixed(1)}%;"></div>
            </div>
          </button>
        `;
      })
      .join('');

    const tableRowsHtml = suppliers
      .map((s) => {
        const selected = s.supplierId === state.selectedSupplierId;
        const pct = formatPct(s.onTime, s.delivered);
        const delivered = Number(s.delivered) || 0;
        const rateNum = delivered > 0 ? (Number(s.onTime) / delivered) * 100 : 0;
        const rateTone = delivered === 0 ? '' : rateNum < 58 ? 'is-danger' : rateNum < 63 ? 'is-warning' : 'is-positive';
        return `
          <tr
            class="${selected ? 'is-selected' : ''}"
            data-supplier-id="${escapeHtml(s.supplierId)}"
            tabindex="0"
            aria-selected="${String(selected)}"
          >
            <td>
              <div class="mono cell-primary">${escapeHtml(s.supplierId)}</div>
              <div class="cell-secondary">${escapeHtml(s.supplierName || '')}</div>
            </td>
            <td class="mono cell-primary ${rateTone}">${escapeHtml(pct)}</td>
            <td class="mono">${formatInt(s.onTime)} / ${formatInt(s.delivered)}</td>
            <td class="mono">${formatInt(s.late)}</td>
            <td class="mono">${formatInt(s.inTransit)}</td>
            <td class="mono">${formatInt(s.unclassified)}</td>
          </tr>
        `;
      })
      .join('');

    els.mainMount.innerHTML = `
      <div class="otd-split">
        <section class="section-card" aria-label="Supplier OTD comparison bar chart">
          <h3 class="section-title">OTD Comparison (${escapeHtml(basisLabel)})</h3>
          <p class="section-subtitle">Sorted lowest OTD first. Select any supplier to inspect deduplicated shipments.</p>
          <div class="bar-chart-list">${barsHtml}</div>
        </section>

        <section class="section-card" aria-label="Supplier OTD comparison table">
          <h3 class="section-title">Supplier Breakdown Table (${escapeHtml(basisLabel)})</h3>
          <p class="section-subtitle">Accessible numeric view with explicit delivered, late, in-transit, and unclassified counts.</p>
          <div class="table-wrap" style="margin-top: 10px;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th>OTD %</th>
                  <th>On-Time / Deliv</th>
                  <th>Late</th>
                  <th>In-Transit</th>
                  <th>Unclassified</th>
                </tr>
              </thead>
              <tbody>${tableRowsHtml}</tbody>
            </table>
          </div>
        </section>
      </div>
    `;
  }

  function renderDrilldown() {
    if (!state.selectedSupplierId) {
      els.drilldownMount.innerHTML = `
        <section class="section-card">
          <div class="empty-state">
            Select a supplier row or chart bar above to load deduplicated shipment evidence (including multi-line counts and in-transit exceptions).
          </div>
        </section>
      `;
      return;
    }

    const supplier = (state.data?.suppliers || []).find((s) => s.supplierId === state.selectedSupplierId);
    const title = supplier
      ? `${supplier.supplierId} — ${supplier.supplierName || ''}`
      : state.selectedSupplierId;

    const existingSearch = els.drilldownMount.querySelector('#suppliers-search');
    const searchHadFocus = existingSearch && document.activeElement === existingSearch;

    els.drilldownMount.innerHTML = `
      <section class="section-card" aria-label="Selected supplier shipment drilldown">
        <div class="queue-toolbar-row" style="margin-bottom: 10px;">
          <div>
            <h3 class="section-title">Deduplicated Shipments — <span class="mono">${escapeHtml(title)}</span></h3>
            <p class="section-subtitle">
              Multi-line shipments display their line count and count exactly once in OTD.
              ${supplier ? `<span class="mono">Delivered OTD: ${formatInt(supplier.onTime)} / ${formatInt(supplier.delivered)} (${escapeHtml(formatPct(supplier.onTime, supplier.delivered))})</span>` : ''}
            </p>
          </div>
          <div class="search-wrap">
            <label class="sr-only" for="suppliers-search">Filter shipments by ID or PO</label>
            <input
              id="suppliers-search"
              type="search"
              class="text-input"
              placeholder="Search Shipment or PO (/)"
              value="${escapeHtml(state.shipmentSearch)}"
            >
          </div>
        </div>

        <div class="filter-chips" style="margin-bottom: 10px;">
          ${[
            { id: 'all', label: 'All Returned' },
            { id: 'ontime', label: 'On-Time' },
            { id: 'late', label: 'Late' },
            { id: 'intransit', label: 'In-Transit / Pending Verification' },
          ]
            .map(
              (f) => `
            <button
              type="button"
              class="chip-btn ${state.shipmentFilter === f.id ? 'is-active' : ''}"
              data-shipment-filter="${f.id}"
            >${escapeHtml(f.label)}</button>
          `,
            )
            .join('')}
        </div>

        <div id="suppliers-drilldown-table"></div>
      </section>
    `;

    if (searchHadFocus) {
      const nextSearch = els.drilldownMount.querySelector('#suppliers-search');
      if (nextSearch) nextSearch.focus();
    }

    renderDrilldownTableBody();
  }

  function renderDrilldownTableBody() {
    const mountTarget = els.drilldownMount.querySelector('#suppliers-drilldown-table');
    if (!mountTarget) return;

    if (state.loading) {
      mountTarget.innerHTML = renderSkeletonRows(4);
      return;
    }

    const rawShipments = Array.isArray(state.data?.shipments) ? state.data.shipments : [];
    const shipments = rawShipments.map(normalizeShipmentRow);
    const snapshotDate = state.data?.snapshotDate || '';

    const filtered = shipments.filter((s) => {
      const isInTransit = /shipped|transit/i.test(s.status);
      const isLate = s.onTime === false || /late/i.test(s.status);
      const isOnTime = s.onTime === true || s.status === 'Delivered';

      if (state.shipmentFilter === 'ontime' && !isOnTime) return false;
      if (state.shipmentFilter === 'late' && !isLate) return false;
      if (state.shipmentFilter === 'intransit' && !isInTransit) return false;

      if (state.shipmentSearch) {
        const hay = `${s.shipmentId} ${s.purchaseOrderId} ${s.itemId}`.toLowerCase();
        if (!hay.includes(state.shipmentSearch.toLowerCase())) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      mountTarget.innerHTML = `
        <div class="empty-state">
          No shipments match the active filter for ${escapeHtml(state.selectedSupplierId)}.
        </div>
      `;
      return;
    }

    mountTarget.innerHTML = `
      <div class="table-wrap">
        <table class="data-table data-table-static">
          <thead>
            <tr>
              <th>Shipment UID</th>
              <th>Purchase Order</th>
              <th>Lines</th>
              <th>Delivered Date</th>
              <th>Committed Date</th>
              <th>Requested Date</th>
              <th>ETA</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map((s) => {
                const isInTransit = /shipped|transit/i.test(s.status);
                const isLate = s.onTime === false || /late/i.test(s.status);
                const etaPast = s.etaPastSnapshot || (isInTransit && s.eta && snapshotDate && s.eta < snapshotDate);
                const statusBadge = isInTransit
                  ? renderBadge('info', '⛟', 'In-Transit (Excluded from OTD)')
                  : isLate
                    ? renderBadge('blocked', '!', s.daysLate ? `Late (+${s.daysLate}d)` : 'Late')
                    : s.onTime === true || s.status === 'Delivered'
                      ? renderBadge('ready', '✓', 'On-Time')
                      : renderBadge('neutral', '•', 'Unclassified');

                return `
                  <tr data-shipment-id="${escapeHtml(s.shipmentId)}">
                    <td class="mono">
                      ${escapeHtml(s.shipmentId)}
                      <button type="button" class="inline-copy-btn" data-copy-text="${escapeHtml(s.shipmentId)}">Copy</button>
                    </td>
                    <td class="mono">${escapeHtml(s.purchaseOrderId || '—')}</td>
                    <td class="mono">${s.lineCount !== null && s.lineCount !== undefined ? formatInt(s.lineCount) : '1'}</td>
                    <td class="mono">${escapeHtml(s.deliveredDate || 'Empty (Unconfirmed)')}</td>
                    <td class="mono">${escapeHtml(s.committedDate || '—')}</td>
                    <td class="mono">${escapeHtml(s.requestedDate || '—')}</td>
                    <td class="mono">
                      ${escapeHtml(s.eta || '—')}
                      ${etaPast ? renderBadge('warn', '!', 'ETA Past Snapshot', 'badge-compact') : ''}
                    </td>
                    <td>${statusBadge}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function focusSearch() {
    const search = els.drilldownMount?.querySelector('#suppliers-search');
    if (search) {
      search.focus();
      search.select();
    }
  }

  function getAskFocus() {
    if (!state.selectedSupplierId || !state.data) return null;
    const supplier = (state.data.suppliers || []).find((row) => row.supplierId === state.selectedSupplierId);
    return {
      type: 'supplier',
      id: state.selectedSupplierId,
      label: supplier?.name || state.selectedSupplierId,
      suggestions: [
        `How reliable is ${supplier?.name || state.selectedSupplierId}?`,
        'Which past-ETA line should we chase first?',
      ],
    };
  }

  return {
    mount,
    load,
    focusSearch,
    getAskFocus,
  };
}
