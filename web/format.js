const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function escapeHtml(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseIsoDateUtc(iso) {
  if (!isValidIsoDate(iso)) {
    return null;
  }
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addCalendarDays(iso, days) {
  const ms = parseIsoDateUtc(iso);
  if (ms === null || !Number.isFinite(Number(days))) {
    return '';
  }
  const dt = new Date(ms + Math.trunc(Number(days)) * 86400000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffCalendarDays(fromIso, toIso) {
  const start = parseIsoDateUtc(fromIso);
  const end = parseIsoDateUtc(toIso);
  if (start === null || end === null) {
    return null;
  }
  return Math.round((end - start) / 86400000);
}

export function formatDateLabel(iso) {
  const ms = parseIsoDateUtc(iso);
  if (ms === null) {
    return iso ? String(iso) : '—';
  }
  const day = WEEKDAYS[new Date(ms).getUTCDay()];
  return `${iso} (${day})`;
}

export function formatShortDateLabel(iso) {
  const ms = parseIsoDateUtc(iso);
  if (ms === null) {
    return iso ? String(iso) : '—';
  }
  const date = new Date(ms);
  return `${WEEKDAYS[date.getUTCDay()]}, ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

export function formatTimestamp(ts) {
  if (!ts) {
    return '—';
  }
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) {
    return String(ts);
  }
  const stamp = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
    timeZone: 'UTC',
  }).format(date).replace(',', '');
  return `${stamp} UTC`;
}

export function formatInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return '—';
  }
  return Math.round(num).toLocaleString('en-US');
}

export function formatNumber(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return '—';
  }
  return Number.isInteger(num) ? num.toLocaleString('en-US') : num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function formatPct(numerator, denominator) {
  const num = Number(numerator);
  const den = Number(denominator);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) {
    return '—';
  }
  return `${((num / den) * 100).toFixed(1)}%`;
}

export function shortId(id, len = 8) {
  if (!id) {
    return '—';
  }
  const s = String(id);
  return s.length > len ? `${s.slice(0, len)}…` : s;
}

export async function copyText(text) {
  const content = String(text ?? '');
  if (!content) {
    return false;
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await Promise.race([
        navigator.clipboard.writeText(content),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Clipboard timeout')), 400)),
      ]);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = content;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function renderBadge(variant, icon, text, extraClass = '') {
  const safeVariant = ['ready', 'blocked', 'warn', 'info', 'sim', 'neutral'].includes(variant) ? variant : 'neutral';
  const classes = ['badge', `badge-${safeVariant}`, extraClass].filter(Boolean).join(' ');
  const iconHtml = icon ? `<span aria-hidden="true">${escapeHtml(icon)}</span>` : '';
  return `<span class="${classes}">${iconHtml}<span>${escapeHtml(text)}</span></span>`;
}

export function renderErrorBanner({ title = 'Unable to load live data', error, retryAction = '', extraButtonsHtml = '' }) {
  const code = error?.code || 'ERROR';
  const message = error?.message || 'Unexpected error occurred.';
  const isMismatch = Boolean(error?.isContextMismatch);
  const hint = isMismatch
    ? 'Baseline context or dataset version changed. Reload to synchronize snapshot, pick day, and rule version.'
    : 'No fallback placeholder data is shown. Verify backend service health and retry.';

  return `
    <div class="alert-box alert-error" role="alert">
      <div class="stack-sm" style="flex: 1 1 280px;">
        <div class="cell-primary">
          <span aria-hidden="true">✕</span>
          ${escapeHtml(title)}
          <span class="badge badge-blocked mono">${escapeHtml(code)}</span>
        </div>
        <div>${escapeHtml(message)}</div>
        <div class="cell-secondary" style="color: inherit;">${escapeHtml(hint)}</div>
      </div>
      <div class="sim-group">
        ${retryAction ? `<button type="button" class="btn btn-primary btn-sm" data-retry-action="${escapeHtml(retryAction)}">↻ Retry</button>` : ''}
        ${extraButtonsHtml}
      </div>
    </div>
  `;
}

export function renderSkeletonCards(count = 4) {
  return `
    <div class="kpi-grid" aria-busy="true" aria-label="Loading metrics">
      ${Array.from({ length: count })
        .map(
          () => `
        <div class="kpi-card">
          <div class="skeleton" style="width: 45%; height: 12px;"></div>
          <div class="skeleton" style="width: 65%; height: 26px; margin: 10px 0;"></div>
          <div class="skeleton" style="width: 80%; height: 12px;"></div>
        </div>
      `,
        )
        .join('')}
    </div>
  `;
}

export function renderSkeletonRows(rows = 6) {
  return `
    <div class="stack-sm" style="padding: 14px;" aria-busy="true" aria-label="Loading records">
      ${Array.from({ length: rows })
        .map(() => `<div class="skeleton" style="width: 100%; height: 24px;"></div>`)
        .join('')}
    </div>
  `;
}

export function normalizeDiffEntry(entry, orderMap = new Map()) {
  if (typeof entry === 'string') {
    const order = orderMap.get(entry);
    return {
      orderId: entry,
      rank: order?.rank ?? null,
      customerId: order?.customerId ?? '',
      customerName: order?.customerName ?? '',
      committedShipDate: order?.committedShipDate ?? '',
      shortages: Array.isArray(order?.shortages) ? order.shortages : [],
      displacedByOrderIds: [],
      reasonText: '',
    };
  }
  const orderId = entry?.orderId || entry?.id || '';
  const fallback = orderMap.get(orderId);
  const displacedBy = Array.isArray(entry?.displacedByOrderIds)
    ? entry.displacedByOrderIds.filter(Boolean)
    : Array.isArray(entry?.displacedBy)
      ? entry.displacedBy.filter(Boolean)
      : [];
  return {
    orderId,
    rank: entry?.rank ?? fallback?.rank ?? null,
    customerId: entry?.customerId || fallback?.customerId || '',
    customerName: entry?.customerName || fallback?.customerName || '',
    committedShipDate: entry?.committedShipDate || fallback?.committedShipDate || '',
    shortages: Array.isArray(entry?.shortages)
      ? entry.shortages
      : Array.isArray(fallback?.shortages)
        ? fallback.shortages
        : [],
    displacedByOrderIds: displacedBy,
    reasonText: entry?.reasonText || entry?.reason || '',
  };
}

export function normalizeShipmentRow(row) {
  const deliveredDate = row?.actualDate ?? row?.deliveredDate ?? row?.deliveryDate ?? row?.actualDeliveryDate ?? '';
  const committedDate = row?.committedDate ?? row?.committedDeliveryDate ?? '';
  const requestedDate = row?.requestedDate ?? row?.requestedDeliveryDate ?? '';
  const lineCount = row?.lineCount ?? row?.linesCount ?? row?.shipmentLineCount ?? null;
  const purchaseOrderId = Array.isArray(row?.purchaseOrderIds)
    ? row.purchaseOrderIds.join(', ')
    : row?.purchaseOrderId ?? row?.orderId ?? row?.poId ?? '';
  const status = row?.status || (deliveredDate ? (row?.onTime === false ? 'Late' : 'Delivered') : 'Shipped');

  return {
    shipmentId: row?.shipmentId || row?.id || '',
    purchaseOrderId,
    lineCount,
    deliveredDate,
    committedDate,
    requestedDate,
    eta: row?.eta || '',
    status,
    onTime: typeof row?.onTime === 'boolean' ? row.onTime : status === 'onTime' ? true : status === 'late' ? false : null,
    daysLate: row?.daysLate ?? row?.varianceDays ?? null,
    etaPastSnapshot: Boolean(row?.etaPastSnapshot),
    itemId: row?.itemId || '',
    quantity: row?.quantity ?? null,
    coordinate: row?.coordinate || '',
  };
}

export function normalizeStation(station) {
  if (!station) {
    return { id: '—', name: '' };
  }
  if (typeof station === 'string') {
    return { id: station, name: '' };
  }
  return {
    id: station.id || station.stationId || station.code || '—',
    name: station.name || station.stationName || '',
  };
}

export function buildChaseBrief({ context, order, shortages, candidate }) {
  const missingSummary = Array.isArray(shortages) && shortages.length > 0
    ? shortages.map((s) => `${s.itemId} (${s.itemName || s.itemId}): short ${s.quantity}`).join('; ')
    : `${candidate.itemId || 'Missing SKU'}`;

  const etaFlag = candidate.etaPastSnapshot ? ' [ETA Past Snapshot · Delivery Unconfirmed]' : '';
  const deliveredLabel = candidate.deliveredDate ? candidate.deliveredDate : 'Empty (Unconfirmed)';
  const coordLabel = candidate.coordinate ? candidate.coordinate : 'Not reported';

  return [
    `[INBOUND EXPEDITE BRIEF — READ-ONLY VERIFICATION]`,
    `Warehouse: ${context?.warehouseId || 'LOC-WARE-001'} | ERP Snapshot: ${context?.snapshotDate || '—'} | Pick Day: ${context?.pickDay || '—'}`,
    `Blocked Order: ${order?.orderId || '—'} (Rank #${order?.rank ?? '—'})`,
    `Customer: ${order?.customerId || '—'} ${order?.customerName || ''} | Commit Ship: ${order?.committedShipDate || '—'}`,
    `Order Shortage: ${missingSummary}`,
    `---`,
    `Candidate Supply Shipment: ${candidate.shipmentId || '—'} (Line: ${candidate.shipmentLineId || '—'})`,
    `Purchase Order: ${candidate.purchaseOrderId || '—'}`,
    `Supplier: ${candidate.supplierId || '—'} ${candidate.supplierName ? `(${candidate.supplierName})` : ''}`.trim(),
    `Carrier: ${candidate.carrierId || '—'} ${candidate.carrierName ? `(${candidate.carrierName})` : ''}`.trim(),
    `In-Transit Qty: ${candidate.quantity ?? '—'} x ${candidate.itemId || '—'} (Status: ${candidate.status || 'Shipped'} — Not On-Hand)`,
    `ETA: ${candidate.eta || '—'}${etaFlag}`,
    `Delivery Date: ${deliveredLabel} | Requested: ${candidate.requestedDate || '—'} | Committed: ${candidate.committedDate || '—'}`,
    `Latest Coordinate: ${coordLabel}`,
    `Action Requested: Confirm delivery status / dock ETA with carrier & supplier before accepting stock.`,
  ].join('\n');
}

// Only the Message section belongs in supplier-facing copy. Keep internal line facts in the desk.
export function parseChaseArtifact(artifact) {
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

export function draftText(draft) {
  if (!draft) return '';
  if (draft.kind === 'chase-message') {
    return `To: ${draft.to}\nSubject: ${draft.subject}\n\n${draft.body}`;
  }
  return draft.body || '';
}
