import { fetchWarehouseOverview, isAbortError } from '../api.js';
import {
  escapeHtml,
  formatDateLabel,
  formatInt,
  formatPct,
  renderBadge,
  renderErrorBanner,
  renderSkeletonCards,
  renderSkeletonRows,
} from '../format.js';

export function createOverviewView({ panel, onJumpToFefo, onJumpToSuppliers, onOpenSco }) {
  const state = {
    pickDay: '2026-12-14',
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
        <div id="overview-error-mount"></div>
        <div id="overview-content-mount"></div>
      </div>
    `;

    els = {
      errorMount: panel.querySelector('#overview-error-mount'),
      contentMount: panel.querySelector('#overview-content-mount'),
    };

    els.errorMount.addEventListener('click', (event) => {
      if (event.target.closest('[data-retry-action="overview"]')) {
        load(state.pickDay);
      }
    });

    els.contentMount.addEventListener('click', (event) => {
      if (event.target.closest('[data-jump-fefo]')) {
        if (typeof onJumpToFefo === 'function') {
          onJumpToFefo({ itemId: 'PART004', pickDay: state.pickDay });
        }
        return;
      }
      if (event.target.closest('[data-jump-suppliers]')) {
        if (typeof onJumpToSuppliers === 'function') {
          onJumpToSuppliers({});
        }
        return;
      }
      if (event.target.closest('[data-open-sco]')) {
        if (typeof onOpenSco === 'function') {
          onOpenSco();
        }
      }
    });

    state.mounted = true;
  }

  async function load(pickDay = state.pickDay) {
    mount();
    state.pickDay = pickDay || '2026-12-14';
    state.loading = true;
    state.error = null;
    render();

    try {
      const data = await fetchWarehouseOverview({ pickDay: state.pickDay });
      state.data = data;
      state.loading = false;
      state.error = null;
      render();
    } catch (error) {
      if (isAbortError(error)) return;
      state.loading = false;
      state.error = error;
      render();
    }
  }

  function render() {
    els.errorMount.innerHTML = state.error
      ? renderErrorBanner({
          title: 'Failed to load Warehouse Overview',
          error: state.error,
          retryAction: 'overview',
        })
      : '';

    if (state.loading && !state.data) {
      els.contentMount.innerHTML = `
        <div class="stack-md">
          ${renderSkeletonCards(4)}
          <section class="section-card">${renderSkeletonRows(5)}</section>
        </div>
      `;
      return;
    }

    if (!state.data) {
      els.contentMount.innerHTML = '';
      return;
    }

    const { context = {}, dispatch = {}, supplierOtd = {}, stock = {}, references = {} } = state.data;
    const dueOrders = dispatch.dueOrders ?? dispatch.totalDue;
    const readyOrders = dispatch.ready ?? dispatch.baselineReady ?? dispatch.readyOrders;
    const blockedOrders = dispatch.blocked ?? dispatch.blockedOrders ?? (dueOrders !== undefined && readyOrders !== undefined ? Number(dueOrders) - Number(readyOrders) : undefined);

    const otdMetrics = normalizeOtdSummary(supplierOtd);
    const otdPct = Number.parseFloat(otdMetrics.primaryPct);
    const otdTone = Number.isFinite(otdPct) ? (otdPct < 58 ? 'is-danger' : otdPct < 63 ? 'is-warning' : 'is-positive') : '';
    const stockStats = normalizeStockStats(stock);
    const totalLots = stockStats.totalLots;
    const expiredOrShort =
      stockStats.expired !== null && stockStats.shortShelfLife !== null
        ? stockStats.expired + stockStats.shortShelfLife
        : stockStats.expired;

    const forecastRows = references.forecastRows;
    const thresholdRows = references.thresholdRows;

    els.contentMount.innerHTML = `
      <div class="stack-md view-fill overview-content">
        <div class="kpi-grid" aria-label="Executive warehouse summary KPIs">
          <article class="kpi-card">
            <div class="kpi-label"><span>Open &amp; PartialShip Due</span><span class="mono">${escapeHtml(formatDateLabel(context.pickDay || state.pickDay))}</span></div>
            <div class="kpi-value mono">${formatInt(dueOrders)}</div>
            <div class="kpi-meta mono">${formatInt(readyOrders)} Ready / ${formatInt(blockedOrders)} Blocked</div>
          </article>

          <article class="kpi-card">
            <div class="kpi-label"><span>Expiring &amp; Expired Stock</span><span class="mono">Day-21 Rule</span></div>
            <div class="kpi-value mono ${totalLots && expiredOrShort > 0 ? 'is-warning' : ''}">${totalLots ? escapeHtml(formatPct(expiredOrShort, totalLots)) : '—'}</div>
            <div class="kpi-meta mono">${formatInt(stockStats.expired)} expired · ${formatInt(stockStats.shortShelfLife)} &lt;= 21d excluded</div>
          </article>

          <article class="kpi-card">
            <div class="kpi-label"><span>Delivered OTD Rate</span><span class="mono">${escapeHtml(otdMetrics.basisLabel)}</span></div>
            <div class="kpi-value mono ${otdTone}">${escapeHtml(otdMetrics.primaryPct)}</div>
            <div class="kpi-meta">
              <span class="mono">${escapeHtml(otdMetrics.secondaryText)}</span>
              <button type="button" class="link-btn" data-jump-suppliers="1">Details →</button>
            </div>
          </article>

          <article class="kpi-card">
            <div class="kpi-label"><span>Active Warehouse Lots</span><span class="mono">${escapeHtml(context.warehouseId || 'LOC-WARE-001')}</span></div>
            <div class="kpi-value mono">${formatInt(stockStats.eligible)} / ${formatInt(totalLots)}</div>
            <div class="kpi-meta">
              <span>Eligible &gt; 21d lots</span>
              ${stockStats.activeIssues !== null ? renderBadge('info', '!', `${formatInt(stockStats.activeIssues)} SCO Issues`, 'badge-compact') : ''}
            </div>
          </article>
        </div>

        <section class="section-card" aria-label="Inventory shelf-life health breakdown">
          <div class="sim-row" style="margin-bottom: 10px;">
            <div>
              <h2 class="section-title">Inventory Shelf-Life Health Distribution</h2>
              <p class="section-subtitle">Evaluated against Pick Day ${escapeHtml(formatDateLabel(context.pickDay || state.pickDay))} using strict &gt; 21 calendar day shelf-life rule.</p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" data-jump-fefo="1">Inspect in FEFO Lot Picker →</button>
          </div>
          ${renderHealthBar(stockStats)}
        </section>

        <section class="isolated-ref-card" aria-label="Isolated demand forecast and inventory thresholds">
          <div class="sim-row" style="margin-bottom: 12px;">
            <div>
              <h2 class="section-title">Isolated Planning References</h2>
              <p class="section-subtitle">
                Demand Forecast and Inventory Reorder Thresholds are displayed for reference only and are <strong>NOT</strong> added to open sales order demand or available on-hand stock.
              </p>
            </div>
            <span class="badge badge-neutral mono">Strictly Isolated</span>
          </div>

          <div class="two-col-grid">
            <details class="evidence-disclosure">
              <summary class="evidence-summary">
                <span class="evidence-title">Demand Forecast (Separate from Open Orders)</span>
                <span class="badge badge-neutral badge-compact mono">${formatRowCount(forecastRows)} rows</span>
              </summary>
              <div class="evidence-body">
                ${renderReferenceBody(forecastRows, ['productId', 'locationId', 'startDate', 'periodLength', 'quantity'])}
              </div>
            </details>

            <details class="evidence-disclosure">
              <summary class="evidence-summary">
                <span class="evidence-title">Inventory Reorder Thresholds (Separate from On-Hand)</span>
                <span class="badge badge-neutral badge-compact mono">${formatRowCount(thresholdRows)} rows</span>
              </summary>
              <div class="evidence-body">
                ${renderReferenceBody(thresholdRows, ['productId', 'locationId', 'minQty', 'maxQty', 'reorderPoint'])}
              </div>
            </details>
          </div>
        </section>

        <footer class="section-card" aria-label="SCO context readback footer">
          <div class="sim-row">
            <div class="sim-group">
              <span class="badge badge-neutral mono">Warehouse: ${escapeHtml(context.warehouseId || '—')}</span>
              <span class="badge badge-neutral mono">ERP Snapshot: ${escapeHtml(context.snapshotDate || '—')}</span>
              <span class="badge badge-neutral mono">Pick Day: ${escapeHtml(context.pickDay || state.pickDay)}</span>
              ${context.datasetVersion ? `<span class="badge badge-neutral mono">Dataset: ${escapeHtml(context.datasetVersion)}</span>` : ''}
              ${context.ruleVersion ? `<span class="badge badge-neutral mono">Rules: ${escapeHtml(context.ruleVersion)}</span>` : ''}
            </div>
            <button type="button" class="btn btn-primary btn-sm" data-open-sco="1">Verify in SCO ↗</button>
          </div>
        </footer>
      </div>
    `;
  }

  function normalizeOtdSummary(otd) {
    const committed = otd?.committed || otd;
    const requested = otd?.requested || null;
    const pct =
      committed?.ratePct !== undefined
        ? `${Number(committed.ratePct).toFixed(1)}%`
        : committed?.onTime !== undefined && committed?.delivered
          ? formatPct(committed.onTime, committed.delivered)
          : otd?.committedPct !== undefined
            ? `${Number(otd.committedPct).toFixed(1)}%`
            : '—';

    const secondaryParts = [];
    if (committed?.onTime !== undefined && committed?.delivered !== undefined) {
      secondaryParts.push(`${formatInt(committed.onTime)} / ${formatInt(committed.delivered)} committed`);
    }
    if (requested?.onTime !== undefined && requested?.delivered !== undefined) {
      secondaryParts.push(`${formatPct(requested.onTime, requested.delivered)} requested`);
    } else if (otd?.requestedPct !== undefined) {
      secondaryParts.push(`${Number(otd.requestedPct).toFixed(1)}% requested`);
    }
    if (otd?.inTransit !== undefined) {
      secondaryParts.push(`${formatInt(otd.inTransit)} in-transit`);
    }

    return {
      basisLabel: requested ? 'Committed / Requested' : otd?.basis || 'Committed',
      primaryPct: pct,
      secondaryText: secondaryParts.join(' · ') || 'Deduplicated delivered shipments',
    };
  }

  function normalizeStockStats(stock) {
    const nativeCounts = Object.keys(stock || {}).some((key) => /^[A-Z_]+$/.test(key));
    const expired = toNullableNum(nativeCounts ? stock.EXCLUDED_EXPIRED ?? 0 : stock?.expired ?? stock?.expiredLots);
    const shortShelfLife = toNullableNum(nativeCounts
      ? (stock.EXCLUDED_DAY_21 ?? 0) + (stock.EXCLUDED_SHORT_SHELF_LIFE ?? 0)
      : stock?.expiringSoon ?? stock?.excludedDay21 ?? stock?.shortShelfLife ?? stock?.excludedShort);
    const eligible = toNullableNum(nativeCounts ? stock.ELIGIBLE_BACKUP ?? 0 : stock?.eligible ?? stock?.eligibleLots);
    const zeroQty = toNullableNum(nativeCounts ? stock.SKIPPED_ZERO_QTY ?? 0 : stock?.zeroQty ?? stock?.zeroLots);
    const rawTotal = toNullableNum(stock?.totalLots ?? stock?.totalRows ?? stock?.total);
    const sumKnown = [expired, shortShelfLife, eligible, zeroQty].every((n) => n !== null)
      ? expired + shortShelfLife + eligible + zeroQty
      : null;

    return {
      expired,
      shortShelfLife,
      eligible,
      zeroQty,
      totalLots: rawTotal ?? sumKnown,
      activeIssues: toNullableNum(stock?.activeIssues ?? stock?.issuesCount),
    };
  }

  function toNullableNum(val) {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function renderHealthBar(stats) {
    const segments = [
      { key: 'expired', label: 'Expired', count: stats.expired ?? 0, cls: 'health-seg-expired', dot: 'var(--status-blocked-fg)' },
      { key: 'short', label: 'Expiring <= 21d (Excluded)', count: stats.shortShelfLife ?? 0, cls: 'health-seg-short', dot: 'var(--status-warn-fg)' },
      { key: 'eligible', label: 'Eligible > 21d', count: stats.eligible ?? 0, cls: 'health-seg-eligible', dot: 'var(--status-ready-fg)' },
      { key: 'zero', label: 'Zero Qty', count: stats.zeroQty ?? 0, cls: 'health-seg-zero', dot: 'var(--text-secondary)' },
    ];
    const total = segments.reduce((acc, seg) => acc + seg.count, 0) || stats.totalLots || 0;

    return `
      <div>
        <div class="health-bar-track" role="img" aria-label="Inventory shelf-life breakdown">
          ${
            total > 0
              ? segments
                  .filter((seg) => seg.count > 0)
                  .map(
                    (seg) =>
                      `<div class="${seg.cls}" style="width: ${((seg.count / total) * 100).toFixed(2)}%;" title="${escapeHtml(seg.label)}: ${seg.count}"></div>`,
                  )
                  .join('')
              : ''
          }
        </div>
        <div class="health-legend">
          ${segments
            .map(
              (seg) => `
            <div class="legend-item">
              <span class="legend-dot" style="background: ${seg.dot};" aria-hidden="true"></span>
              <span>${escapeHtml(seg.label)}:</span>
              <strong class="mono">${formatInt(seg.count)}</strong>
              <span class="cell-secondary mono">(${escapeHtml(formatPct(seg.count, total))})</span>
            </div>
          `,
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function formatRowCount(rows) {
    if (Array.isArray(rows)) return formatInt(rows.length);
    if (typeof rows === 'number') return formatInt(rows);
    return '0';
  }

  function renderReferenceBody(rows, preferredCols) {
    if (typeof rows === 'number') {
      return `<p class="cell-secondary">Backend reported <strong class="mono">${formatInt(rows)}</strong> isolated reference record(s).</p>`;
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      return `<div class="empty-state">No reference rows returned.</div>`;
    }
    const keys = preferredCols.filter((k) => Object.prototype.hasOwnProperty.call(rows[0], k));
    const cols = keys.length > 0 ? keys : Object.keys(rows[0]).slice(0, 5);
    const previewRows = rows.slice(0, 8);

    return `
      <div class="table-wrap">
        <table class="data-table data-table-static">
          <thead>
            <tr>${cols.map((c) => `<th class="mono">${escapeHtml(c)}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${previewRows
              .map(
                (r) => `
              <tr>${cols.map((c) => `<td class="mono">${escapeHtml(r[c] ?? '—')}</td>`).join('')}</tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
      ${rows.length > previewRows.length ? `<p class="cell-secondary" style="margin: 8px 0 0;">Showing first ${previewRows.length} of ${formatInt(rows.length)} reference rows.</p>` : ''}
    `;
  }

  return {
    mount,
    load,
  };
}
