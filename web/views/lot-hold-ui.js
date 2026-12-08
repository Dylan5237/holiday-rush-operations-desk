import {
  escapeHtml,
  formatInt,
  formatNumber,
  renderBadge,
  shortId,
} from '../format.js';

export function formatSignedDelta(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return '0';
  }
  if (num > 0) {
    return `+${formatInt(num)}`;
  }
  return formatInt(num);
}

export function getLotHoldCounts(result) {
  const summary = result?.summary || {};
  const blockedOrders = Array.isArray(result?.blockedOrders) ? result.blockedOrders : [];
  const reassignedOrders = Array.isArray(result?.reassignedOrders) ? result.reassignedOrders : [];
  const newlyReadyOrders = Array.isArray(result?.newlyReadyOrders) ? result.newlyReadyOrders : [];

  const baselineReady = Number(summary.baselineReady ?? 0);
  const simulatedReady = Number(summary.simulatedReady ?? baselineReady);
  const netChange = Number(summary.netChange ?? (simulatedReady - baselineReady));
  const baselineEligibleQty = Number(summary.baselineEligibleQty ?? 0);
  const simulatedEligibleQty = Number(summary.simulatedEligibleQty ?? baselineEligibleQty);
  const eligibleQtyRemoved = Number(
    summary.eligibleQtyRemoved ?? Math.max(0, baselineEligibleQty - simulatedEligibleQty),
  );

  const blockedCount = Number(summary.blockedCount ?? blockedOrders.length);
  const reassignedCount = Number(summary.reassignedCount ?? reassignedOrders.length);
  const newlyReadyCount = Number(summary.newlyReadyCount ?? newlyReadyOrders.length);
  const affectedTotal = blockedCount + reassignedCount + newlyReadyCount;

  return {
    baselineReady,
    simulatedReady,
    netChange,
    baselineEligibleQty,
    simulatedEligibleQty,
    eligibleQtyRemoved,
    blockedOrders,
    reassignedOrders,
    newlyReadyOrders,
    blockedCount,
    reassignedCount,
    newlyReadyCount,
    affectedTotal,
  };
}

export function classifyLotHoldOutcome(result, auditLot = null) {
  const lot = result?.lot || {};
  const counts = getLotHoldCounts(result);
  const rawEligibility = String(lot.eligibility || auditLot?.status || '');
  const qty = Number(lot.quantity ?? auditLot?.quantity ?? 0);

  if (/expired/i.test(rawEligibility)) {
    return {
      isNoOp: true,
      badgeVariant: 'neutral',
      badgeIcon: '○',
      badgeText: 'No-Op · Already Expired',
      title: 'No inventory deduction — lot is already expired',
      explanation:
        'This lot expires on or before the scenario pick day and is already excluded from eligible FEFO stock. Placing a hold removes 0 eligible units and leaves dispatch allocations unchanged.',
    };
  }

  if (/day_?21|cutoff/i.test(rawEligibility)) {
    return {
      isNoOp: true,
      badgeVariant: 'info',
      badgeIcon: '○',
      badgeText: 'No-Op · Day-21 Boundary',
      title: 'No inventory deduction — excluded by Day-21 cutoff',
      explanation:
        'This lot expires on the exact Pick Day + 21 calendar day cutoff and is already excluded under the strict > 21d shelf-life rule. Placing a hold removes 0 eligible units and causes no change.',
    };
  }

  if (/short|shelf/i.test(rawEligibility)) {
    return {
      isNoOp: true,
      badgeVariant: 'info',
      badgeIcon: '○',
      badgeText: 'No-Op · <= 21d Shelf Life',
      title: 'No inventory deduction — excluded by shelf-life rule',
      explanation:
        'This lot falls within the 21-day exclusion window and is already outside eligible pickable stock. Placing a hold removes 0 eligible units.',
    };
  }

  if (/zero/i.test(rawEligibility) || qty <= 0) {
    return {
      isNoOp: true,
      badgeVariant: 'neutral',
      badgeIcon: '—',
      badgeText: 'No-Op · Zero Stock',
      title: 'No inventory deduction — zero quantity on hand',
      explanation:
        'This lot currently carries 0 units on hand, so placing it on hold removes 0 eligible units and leaves dispatch allocations unchanged.',
    };
  }

  if (counts.eligibleQtyRemoved <= 0 && counts.affectedTotal === 0) {
    return {
      isNoOp: true,
      badgeVariant: 'neutral',
      badgeIcon: '○',
      badgeText: 'No-Op · Not in Eligible Pool',
      title: 'No inventory deduction — lot not in eligible pick pool',
      explanation:
        'Holding this lot removes 0 eligible units from the scenario pick pool and leaves ready and blocked orders unchanged.',
    };
  }

  return {
    isNoOp: false,
    badgeVariant: counts.blockedCount > 0 ? 'warn' : 'info',
    badgeIcon: '🔒',
    badgeText: `Read-Only Hold (-${formatNumber(counts.eligibleQtyRemoved)} eligible)`,
    title: '',
    explanation: '',
  };
}

function renderLotPills(lots, heldLotId, emptyLabel) {
  if (!Array.isArray(lots) || lots.length === 0) {
    return `<span class="lot-pill is-empty">${escapeHtml(emptyLabel)}</span>`;
  }
  return lots
    .map((lot) => {
      const isHeld = heldLotId && lot.lotId === heldLotId;
      const simTag = lot.simulated ? ' · sim' : '';
      const expText = lot.expirationDate ? ` · Exp ${lot.expirationDate}` : '';
      return `
        <span class="lot-pill mono ${isHeld ? 'is-held' : ''}" title="${escapeHtml(lot.lotId || '')}">
          ${escapeHtml(lot.itemId || '')} ${escapeHtml(shortId(lot.lotId, 8))} × ${formatNumber(lot.quantity)}${escapeHtml(expText)}${escapeHtml(simTag)}
        </span>
      `;
    })
    .join('');
}

export function renderLotAllocationDiff(order, heldLotId) {
  const baselineLots = Array.isArray(order?.baselineLots) ? order.baselineLots : [];
  const simulatedLots = Array.isArray(order?.simulatedLots) ? order.simulatedLots : [];

  return `
    <div class="lot-diff-grid">
      <div class="lot-diff-col">
        <span class="lot-diff-label">Before (Baseline Lots)</span>
        <div class="lot-pill-row">${renderLotPills(baselineLots, heldLotId, 'None (Unallocated)')}</div>
      </div>
      <div class="lot-diff-col">
        <span class="lot-diff-label">After (Simulated Lots)</span>
        <div class="lot-pill-row">${renderLotPills(simulatedLots, heldLotId, 'None (Shortage)')}</div>
      </div>
    </div>
  `;
}

export function renderHoldOrderEvidenceList(
  orders,
  { kind, heldLotId, emptyText, expanded = false, limit = 50 },
) {
  if (!Array.isArray(orders) || orders.length === 0) {
    return `<p class="cell-secondary" style="margin: 4px 0 0;">${escapeHtml(emptyText)}</p>`;
  }

  const visibleOrders = expanded ? orders : orders.slice(0, limit);
  const remaining = Math.max(0, orders.length - visibleOrders.length);

  const itemsHtml = visibleOrders
    .map((order) => {
      const rankLabel = order?.rank !== null && order?.rank !== undefined ? `#${formatInt(order.rank)}` : 'Rank —';
      const orderId = order?.orderId || '';
      const customerLabel = [order?.customerId, order?.customerName].filter(Boolean).join(' · ');
      const basketsLabel =
        order?.remainingBaskets !== null && order?.remainingBaskets !== undefined
          ? `${formatNumber(order.remainingBaskets)} bskt`
          : '';
      const shortages = Array.isArray(order?.shortages) ? order.shortages : [];
      const shortageText = shortages.length
        ? shortages.map((s) => `${formatNumber(s.quantity)} × ${s.itemId}`).join(', ')
        : '';

      const statusBadge =
        kind === 'blocked'
          ? renderBadge('blocked', '✕', 'Blocked')
          : kind === 'newlyReady'
            ? renderBadge('ready', '▲', 'Newly Ready')
            : renderBadge('info', '⇄', 'Reassigned · Ready');

      return `
        <li class="diff-order-item hold-order-item">
          <div class="order-card-row">
            <div class="sim-group">
              <span class="mono cell-primary">${escapeHtml(rankLabel)} · ${escapeHtml(shortId(orderId, 8))}</span>
              ${orderId ? `<button type="button" class="inline-copy-btn" data-copy-text="${escapeHtml(orderId)}">Copy</button>` : ''}
            </div>
            <div class="sim-group">
              ${statusBadge}
            </div>
          </div>
          <div class="order-card-row cell-secondary">
            <span>${escapeHtml(customerLabel || '—')}</span>
            <span class="mono">
              ${order?.committedShipDate ? `Commit ${escapeHtml(order.committedShipDate)}` : ''}
              ${basketsLabel ? ` · ${escapeHtml(basketsLabel)}` : ''}
            </span>
          </div>
          ${
            shortageText
              ? `<div class="cell-secondary mono hold-shortage-line">Shortage: ${escapeHtml(shortageText)}</div>`
              : ''
          }
          ${renderLotAllocationDiff(order, heldLotId)}
        </li>
      `;
    })
    .join('');

  return `
    <ul class="diff-order-list">${itemsHtml}</ul>
    ${
      remaining > 0
        ? `<div style="margin-top: 8px;">
            <button type="button" class="btn btn-secondary btn-xs" data-expand-hold-list="${escapeHtml(kind)}">
              Show all ${formatInt(orders.length)} orders (${formatInt(remaining)} more)
            </button>
          </div>`
        : ''
    }
  `;
}

export function renderLotHoldEvidenceSections(
  result,
  { idPrefix = 'hold-ev', openBuckets = {}, expandedLists = {}, activeBucket = '' } = {},
) {
  const counts = getLotHoldCounts(result);
  const heldLotId = result?.lot?.lotId || '';

  const showNetMismatchNote =
    counts.reassignedCount > 0 || (counts.blockedCount > 0 && counts.newlyReadyCount > 0);

  const netNoteHtml = showNetMismatchNote
    ? `
      <div class="hold-impact-note" role="note">
        <strong>${formatInt(counts.affectedTotal)} orders changed allocation.</strong>
        Ready orders changed by <span class="mono">${escapeHtml(formatSignedDelta(counts.netChange))}</span>.
      </div>
    `
    : '';

  const sections = [
    {
      id: `${idPrefix}-blocked`,
      kind: 'blocked',
      title: 'Blocked orders (previously ready, now short)',
      count: counts.blockedCount,
      badgeVariant: counts.blockedCount > 0 ? 'blocked' : 'neutral',
      orders: counts.blockedOrders,
      emptyText: 'No previously ready orders became blocked under this lot hold.',
      open: Boolean(openBuckets.blocked),
      expanded: Boolean(expandedLists.blocked),
      highlighted: activeBucket === 'blocked',
    },
    {
      id: `${idPrefix}-reassigned`,
      kind: 'reassigned',
      title: 'Reassigned ready orders (replacement lot or qty shifted)',
      count: counts.reassignedCount,
      badgeVariant: counts.reassignedCount > 0 ? 'info' : 'neutral',
      orders: counts.reassignedOrders,
      emptyText: 'No ready orders changed lot assignments.',
      open: Boolean(openBuckets.reassigned),
      expanded: Boolean(expandedLists.reassigned),
      highlighted: activeBucket === 'reassigned',
    },
    {
      id: `${idPrefix}-newly-ready`,
      kind: 'newlyReady',
      title: 'Newly ready orders (unlocked after reallocation)',
      count: counts.newlyReadyCount,
      badgeVariant: counts.newlyReadyCount > 0 ? 'ready' : 'neutral',
      orders: counts.newlyReadyOrders,
      emptyText: 'No previously blocked orders became newly ready after reallocation.',
      open: Boolean(openBuckets.newlyReady),
      expanded: Boolean(expandedLists.newlyReady),
      highlighted: activeBucket === 'newlyReady',
    },
  ];

  return `
    ${netNoteHtml}
    <div class="stack-sm">
      ${sections
        .map(
          (sec) => `
          <details
            class="evidence-disclosure ${sec.highlighted ? 'is-target-flash' : ''}"
            id="${escapeHtml(sec.id)}"
            data-hold-bucket="${escapeHtml(sec.kind)}"
            ${sec.open ? 'open' : ''}
          >
            <summary class="evidence-summary">
              <span class="evidence-title">${escapeHtml(sec.title)}</span>
              <span class="badge badge-${sec.badgeVariant} badge-compact mono">${formatInt(sec.count)}</span>
            </summary>
            <div class="evidence-body">
              ${renderHoldOrderEvidenceList(sec.orders, {
                kind: sec.kind,
                heldLotId,
                emptyText: sec.emptyText,
                expanded: sec.expanded,
              })}
            </div>
          </details>
        `,
        )
        .join('')}
    </div>
  `;
}
