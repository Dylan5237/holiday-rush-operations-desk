import { originalText } from '../i18n.js';
import { abortChannel, fetchLotHoldDemoCase, fetchDispatchLotHold, isAbortError } from '../api.js';
import {
  copyText,
  escapeHtml,
  formatDateLabel,
  formatInt,
  formatNumber,
  renderErrorBanner,
  renderSkeletonRows,
  shortId,
} from '../format.js';
import {
  classifyLotHoldOutcome,
  getLotHoldCounts,
  renderHoldOrderEvidenceList,
  renderLotHoldEvidenceSections,
} from './lot-hold-ui.js';

export function createLotHoldDemoModal({
  modalEl,
  getWorkbenchPickDay,
  announcePolite,
  trapFocus,
  onJumpToFefo,
}) {
  const dialogEl = modalEl.querySelector('[role="dialog"]');
  const body = dialogEl.querySelector('.modal-body');
  const title = dialogEl.querySelector('h2');
  let requestSequence = 0;
  let triggerEl = null;
  let releaseTrap = null;
  let result = null;

  function renderScenario({ context, lot }) {
    const scenario = `Simulate a quality hold on a lot of ${formatNumber(lot.quantity)} units of ${lot.itemName || lot.itemId}.`;
    const workbenchPickDay = getWorkbenchPickDay();
    return `
      <div>
        <p class="section-subtitle">${escapeHtml(scenario)}</p>
        <p class="modal-subtitle">
          Fixed Scenario Pick Day: <strong class="mono">${escapeHtml(formatDateLabel(context.pickDay))}</strong>
          ${workbenchPickDay !== context.pickDay
            ? `<span class="mono"> · Workbench stays on ${escapeHtml(workbenchPickDay)}</span>`
            : ''}
        </p>
      </div>
    `;
  }

  function renderResult() {
    const { lot, context } = result;
    const counts = getLotHoldCounts(result);
    const outcome = classifyLotHoldOutcome(result);
    const pauseDecision = counts.blockedCount > 0
      ? `Previously ready orders to pause and review: ${formatInt(counts.blockedCount)}.`
      : 'Every previously ready order can still be packed.';
    const replacementDecision = counts.reassignedCount > 0
      ? `Orders that can be packed using other lots: ${formatInt(counts.reassignedCount)}.`
      : 'No ready orders need a different lot.';

    return `
      ${renderScenario(result)}
      <div class="lot-hold-demo-metrics" aria-label="Live lot-hold summary metrics">
        <article class="kpi-card">
          <div class="kpi-label">Ready Orders</div>
          <div class="kpi-value mono">${formatInt(counts.baselineReady)} → ${formatInt(counts.simulatedReady)}</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label">Eligible Stock</div>
          <div class="kpi-value mono">${formatNumber(counts.baselineEligibleQty)} → ${formatNumber(counts.simulatedEligibleQty)}</div>
          <div class="kpi-meta mono">${escapeHtml(lot.itemId)}</div>
        </article>
      </div>
      <section class="section-card">
        <h3 class="section-title">What the warehouse should do</h3>
        <p class="section-subtitle">${escapeHtml(outcome.isNoOp ? outcome.explanation : pauseDecision)}</p>
        ${outcome.isNoOp ? '' : `<p class="section-subtitle">${escapeHtml(replacementDecision)}</p>`}
      </section>
      <section class="stack-sm">
        <div class="order-card-row">
          <h3 class="section-title">Affected orders and lots</h3>
          <button type="button" class="link-btn" data-demo-jump-fefo>Try another lot in FEFO →</button>
        </div>
        ${renderLotHoldEvidenceSections(result, { idPrefix: 'demo-hold' })}
      </section>
      <details class="evidence-disclosure">
        <summary class="evidence-summary">Lot and snapshot details</summary>
        <div class="evidence-body">
          <dl class="kv-grid">
            <div class="kv-item">
              <dt class="kv-label">Target Lot ID</dt>
              <dd class="kv-value mono">${escapeHtml(shortId(lot.lotId, 14))}
                <button type="button" class="inline-copy-btn" data-copy-text="${escapeHtml(lot.lotId)}">Copy</button>
              </dd>
            </div>
            <div class="kv-item">
              <dt class="kv-label">Expiration Date</dt>
              <dd class="kv-value mono">${escapeHtml(lot.expirationDate || '—')}</dd>
            </div>
            <div class="kv-item">
              <dt class="kv-label">ERP Snapshot / Warehouse</dt>
              <dd class="kv-value mono">${escapeHtml(context.snapshotDate)} · ${escapeHtml(context.warehouseId)}</dd>
            </div>
          </dl>
        </div>
      </details>
    `;
  }

  async function runSimulation() {
    const sequence = ++requestSequence;
    const isCurrent = () => sequence === requestSequence && !modalEl.hidden;
    result = null;
    title.focus();
    body.innerHTML = `
      <p class="section-subtitle" role="status">Calculating the impact of holding this lot…</p>
      ${renderSkeletonRows(4)}
    `;
    try {
      const { context, lot } = await fetchLotHoldDemoCase();
      if (!isCurrent()) return;
      const simulation = await fetchDispatchLotHold({
        lotId: lot.lotId,
        pickDay: context.pickDay,
        context,
      }, 'lot-hold-demo-result');
      if (!isCurrent()) return;
      result = simulation;
      body.innerHTML = renderResult();
      const counts = getLotHoldCounts(result);
      announcePolite(`Hold simulation complete: ${formatInt(counts.baselineReady)} to ${formatInt(counts.simulatedReady)} ready orders, ${formatInt(counts.blockedCount)} blocked, ${formatInt(counts.reassignedCount)} reassigned.`);
    } catch (error) {
      if (isAbortError(error) || !isCurrent()) return;
      body.innerHTML = renderErrorBanner({
        title: 'Lot hold simulation failed',
        error,
        retryAction: 'lot-hold-demo',
      });
      if (document.activeElement === title) body.querySelector('[data-retry-action]')?.focus();
    }
  }

  function open(trigger) {
    triggerEl = trigger;
    modalEl.hidden = false;
    releaseTrap = trapFocus(dialogEl, close);
    runSimulation();
  }

  function close() {
    if (modalEl.hidden) return;
    requestSequence += 1;
    abortChannel('lot-hold-demo-case');
    abortChannel('lot-hold-demo-result');
    modalEl.hidden = true;
    releaseTrap();
    triggerEl.focus();
  }

  modalEl.addEventListener('click', async (event) => {
    if (event.target === modalEl || event.target.closest('[data-close-hold-demo]')) {
      close();
      return;
    }
    if (event.target.closest('[data-retry-action="lot-hold-demo"]')) {
      runSimulation();
      return;
    }
    if (event.target.closest('[data-demo-jump-fefo]') && result) {
      const { lot, context } = result;
      close();
      onJumpToFefo({ itemId: lot.itemId, pickDay: context.pickDay });
      return;
    }
    const expandBtn = event.target.closest('[data-expand-hold-list]');
    if (expandBtn && result) {
      const kind = expandBtn.dataset.expandHoldList;
      const evidence = expandBtn.closest('.evidence-disclosure');
      evidence.querySelector('.evidence-body').innerHTML = renderHoldOrderEvidenceList(result[`${kind}Orders`], {
        kind,
        heldLotId: result.lot.lotId,
        expanded: true,
      });
      evidence.querySelector('summary').focus();
      return;
    }
    const copyBtn = event.target.closest('[data-copy-text]');
    if (copyBtn && await copyText(copyBtn.dataset.copyText)) {
      const prev = originalText(copyBtn);
      copyBtn.textContent = '✓ Copied';
      announcePolite('ID copied to clipboard.');
      window.setTimeout(() => {
        if (copyBtn.isConnected) copyBtn.textContent = prev;
      }, 2000);
    }
  });

  return { open, close, isOpen: () => !modalEl.hidden };
}
