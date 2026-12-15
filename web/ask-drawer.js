import {
  askPartner,
  fetchAgentStatus,
  fetchDispatchLotHold,
  fetchDispatchOrder,
  fetchDispatchOverview,
  fetchDispatchSimulate,
  fetchDispatchUnlockPreview,
  fetchPartnerToday,
  fetchSuppliersOtd,
  isAbortError,
} from './api.js';
import { evidenceChip, renderAnswerCard } from './answer.js';
import { tr } from './views/joint.js';
import { escapeHtml, formatInt, formatNumber, formatPct } from './format.js';

const MAX_QUESTION = 500;

function listRows(rows) {
  return (rows || [])
    .map(
      (row) => `
      <li>
        <span class="det-rank mono">#${formatInt(row.rank ?? 0)}</span>
        <span class="det-order mono">${escapeHtml(String(row.orderId || '').slice(0, 8))}</span>
        <span class="det-customer">${escapeHtml(row.customerName || '')}</span>
        <span class="det-date mono">${escapeHtml(row.committedShipDate || '')}</span>
      </li>`,
    )
    .join('');
}

function deterministicCard({ title, subtitle, metrics = [], rows = [], rowsTitle = '', evidence = [], source = '' }) {
  return `
    <article class="det-answer">
      <div class="det-answer-head">
        <span class="det-badge">Deterministic tool query</span>
        <span class="det-source mono">${escapeHtml(source)}</span>
      </div>
      <h4 class="det-title">${escapeHtml(title)}</h4>
      ${subtitle ? `<p class="det-subtitle">${escapeHtml(subtitle)}</p>` : ''}
      ${
        metrics.length
          ? `<div class="det-metrics">${metrics
              .map(
                (item) => `<div><span>${escapeHtml(item.label)}</span><strong>${escapeHtml(String(item.value))}</strong>${
                  item.detail ? `<small>${escapeHtml(item.detail)}</small>` : ''
                }</div>`,
              )
              .join('')}</div>`
          : ''
      }
      ${
        rows.length
          ? `<div class="det-list-head">${escapeHtml(rowsTitle || 'Affected orders')} <span class="mono">${formatInt(rows.length)} shown</span></div>
             <ul class="det-list">${listRows(rows)}</ul>`
          : ''
      }
      ${evidence.length ? `<div class="brief-evidence">${evidence.map((item) => evidenceChip(item)).join('')}</div>` : ''}
      <p class="det-note">Computed by the Holiday Rush deterministic engine over the pinned snapshot. Read-only; no model was called.</p>
    </article>
  `;
}

export function createAskDrawer({
  getPickDay,
  getWeatherMode,
  getPartner,
  onNavigate,
  announcePolite,
  trapFocus,
}) {
  const state = {
    open: false,
    status: null,
    statusError: null,
    statusLoading: false,
    thread: [],
    sessionId: '',
    asking: false,
    focus: null,
    releaseTrap: null,
    trigger: null,
    querying: false,
  };

  const backdrop = document.createElement('div');
  backdrop.className = 'ask-backdrop';
  backdrop.id = 'global-ask-backdrop';
  backdrop.hidden = true;

  const drawer = document.createElement('aside');
  drawer.className = 'ask-drawer global-ask';
  drawer.id = 'global-ask-drawer';
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-modal', 'true');
  drawer.setAttribute('aria-labelledby', 'global-ask-title');
  drawer.hidden = true;
  drawer.innerHTML = `
    <header class="ask-header">
      <div class="ask-header-copy">
        <div class="ask-title-row">
          <h2 class="ask-title" id="global-ask-title">Ask Partner</h2>
          <span class="ask-mode" id="global-ask-mode"></span>
        </div>
        <p class="cell-secondary ask-subtitle" id="global-ask-subtitle">Contextual questions over read-only tools. The current business object and scenario are attached.</p>
      </div>
      <button type="button" class="btn-icon ask-close" id="global-ask-close" aria-label="Close Ask Partner">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <div class="today-ask-context" id="global-ask-context" hidden></div>
    <div class="ask-thread" id="global-ask-thread"></div>
    <form class="ask-composer" id="global-ask-form">
      <label class="sr-only" for="global-ask-input">Question for the partner</label>
      <textarea id="global-ask-input" class="text-input ask-input" rows="2" maxlength="${MAX_QUESTION}" placeholder="Ask about this order, shipment, lot or policy…"></textarea>
      <div class="ask-composer-row">
        <span class="cell-secondary"><span id="global-ask-count">0</span>/${MAX_QUESTION} · read-only tools · no ERP changes</span>
        <button type="submit" class="btn btn-primary btn-sm" id="global-ask-send">Ask</button>
      </div>
    </form>
    <p class="today-ask-note" id="global-ask-note" hidden></p>
    <section class="det-queries" id="global-ask-queries">
      <div class="det-queries-head">
        <span>Deterministic tool queries</span>
        <span class="det-queries-hint">Read-only engine · no model</span>
      </div>
      <div class="det-query-list" id="global-ask-query-list"></div>
    </section>
  `;

  document.body.append(backdrop, drawer);

  const els = {
    mode: drawer.querySelector('#global-ask-mode'),
    subtitle: drawer.querySelector('#global-ask-subtitle'),
    close: drawer.querySelector('#global-ask-close'),
    context: drawer.querySelector('#global-ask-context'),
    thread: drawer.querySelector('#global-ask-thread'),
    form: drawer.querySelector('#global-ask-form'),
    input: drawer.querySelector('#global-ask-input'),
    count: drawer.querySelector('#global-ask-count'),
    send: drawer.querySelector('#global-ask-send'),
    note: drawer.querySelector('#global-ask-note'),
    queries: drawer.querySelector('#global-ask-queries'),
    queryList: drawer.querySelector('#global-ask-query-list'),
  };

  function live() {
    return state.status?.mode === 'live';
  }

  let generation = 0;

  function resetSession() {
    generation++;
    state.asking = state.querying = false;
    state.focus = null;
    state.sessionId = '';
    state.thread = [];
    els.input.value = '';
    updateCounter();
    renderContext();
    renderQueries();
    renderThread();
  }

  function focusPayload() {
    if (!state.focus) return null;
    if (state.focus.type === 'joint') {
      const { type, id, decisionId, scenario } = state.focus;
      return { type, id, decisionId, scenario, language: document.documentElement.lang };
    }
    const payload = { type: state.focus.type, id: state.focus.id };
    if (state.focus.scenario) payload.scenario = state.focus.scenario;
    return payload;
  }

  function suggestions() {
    if (state.focus?.type === 'joint') return queryDefinitions().map(q => q.label);
    const own = state.focus?.suggestions || [];
    const fallback = getPartner?.()?.partner?.suggestions || [];
    return [...new Set([...own, ...fallback])].slice(0, 4);
  }

  function renderMode() {
    const checking = state.statusLoading && !state.status && !state.statusError;
    const mode = state.status?.mode || 'disabled';
    const liveMode = mode === 'live';
    const label = checking
      ? 'Checking AI status…'
      : liveMode
        ? `Live AI · ${state.status?.model || 'model'}`
        : state.statusError
          ? 'Status unavailable'
          : 'No live AI';
    els.mode.className = `ask-mode ${liveMode ? 'is-live' : 'is-offline'}`;
    els.mode.textContent = label;
    els.note.hidden = false;
    els.note.textContent = checking
      ? 'Checking the server-side model configuration. The deterministic engine remains available below.'
      : liveMode
        ? 'Live model. The deterministic engine computes the numbers; the partner only plans, calls read-only tools and explains.'
        : state.statusError
          ? 'AI status could not be checked. The deterministic queries below still call the read-only engine.'
          : 'Live AI is not configured in this preview. The deterministic queries below call the same read-only engine and show raw results; they are not model answers.';
    els.note.classList.toggle('is-live', liveMode);
    els.input.disabled = checking || !liveMode;
    els.input.placeholder = liveMode
      ? 'Ask about this order, shipment, lot or policy…'
      : checking
        ? 'Checking model availability…'
        : 'Free-form AI is unavailable without a server-side model key';
    els.send.disabled = checking || !liveMode || state.asking;
    if (state.focus?.type === 'joint' && !checking) {
      els.note.textContent = liveMode
        ? tr('The model selects a read-only question. The engine verifies the plan and every order.',
          '模型仅选择只读查询，由引擎复算方案和订单。')
        : tr('Use the checks below. No model call is made.', '使用下方查询直接核算，不调用模型。');
      if (!liveMode) els.input.placeholder = tr('Free-form AI unavailable', '当前未启用自由问答');
    }
    els.send.hidden = checking || !liveMode;
    els.queries.hidden = false;
  }

  function renderContext() {
    if (!state.focus?.label) {
      els.context.hidden = true;
      return;
    }
    els.context.hidden = false;
    els.context.innerHTML = `
      <span class="today-ask-context-label">Context</span>
      <span>${escapeHtml(state.focus.label)}</span>
      ${state.focus.scenario ? `<span class="ask-context-scenario">${escapeHtml(state.focus.description || state.focus.scenario)}</span>` : ''}
    `;
  }

  function renderThread() {
    if (!state.thread.length) {
      const liveMode = live();
      els.thread.innerHTML = `
        <div class="today-ask-empty">
          <h3>${liveMode ? 'Ask about the selected decision' : 'Deterministic queries available'}</h3>
          <p>${state.focus?.type === 'joint' ? tr(
            'Check the receipt, hold and customer commitments as one plan. Change assumptions in Today to explore a new plan.',
            '用同一组假设核对到货、暂扣和客户承诺。可在今日工作台调整条件并重算。'
          ) : liveMode
            ? 'The partner plans with read-only tools and shows the records behind the answer. The current business object and simulation assumptions are attached.'
            : 'This candidate runs without a live model key. Use the deterministic queries below to inspect the same orders, shipments, lots and policies with the Holiday Rush engine. No keyword answers or recorded AI responses are substituted.'}</p>
          ${liveMode ? `<div class="ask-suggestions" role="group" aria-label="Suggested questions">
            ${suggestions().map((question) => `<button type="button" class="ask-suggestion" data-suggestion="${escapeHtml(question)}">${escapeHtml(question)}</button>`).join('')}
          </div>` : ''}
        </div>`;
      return;
    }
    els.thread.innerHTML = state.thread
      .map((turn) => {
        if (turn.role === 'user') return `<div class="ask-turn is-user"><div class="ask-bubble">${escapeHtml(turn.text)}</div></div>`;
        if (turn.role === 'query') return `<div class="ask-turn is-query"><div class="det-query-run"><span class="det-badge">Deterministic query</span><span>${escapeHtml(turn.text)}</span></div></div>`;
        if (turn.pending) return `<div class="ask-turn is-assistant"><div class="ask-thinking"><span class="brief-loading-dot"></span><span>Reading the pinned snapshot…</span></div></div>`;
        if (turn.deterministic) return `<div class="ask-turn is-assistant">${turn.deterministic}</div>`;
        if (turn.error) {
          return `<div class="ask-turn is-assistant"><div class="alert-box alert-error" role="alert"><div class="stack-sm"><div class="cell-primary">The query could not complete <span class="badge badge-blocked mono">${escapeHtml(turn.error.code || 'ERROR')}</span></div><div>${escapeHtml(turn.error.message || 'Unexpected error.')}</div></div></div></div>`;
        }
        return `<div class="ask-turn is-assistant">${renderAnswerCard(turn.answer)}</div>`;
      })
      .join('');
    const last = els.thread.lastElementChild;
    if (state.focus?.type === 'joint' && last?.querySelector('.ask-answer')) {
      els.thread.scrollTop += last.getBoundingClientRect().top - els.thread.getBoundingClientRect().top - 6;
    } else els.thread.scrollTop = els.thread.scrollHeight;
  }

  function queryDefinitions() {
    const focus = state.focus || {};
    if (focus.type === 'joint') {
      return [
        ['flow', tr('What changed when the two events coincided?', '两件事一起发生时，覆盖名单怎样变化？')],
        ['risk', tr('Which customers lose coverage after the hold?', '暂扣后哪些客户再次失去覆盖？')],
        ['tradeoffs', tr('Whose overdue promise does maximum volume break?', '只追求数量会牺牲哪笔逾期承诺？')],
        ['minimum', tr('Why is this the minimum extra supply?', '为什么这是最低补货量？')],
      ].map(([topic, label]) => ({
        id: 'joint-' + topic, label, joint: true,
        run: () => askPartner({ question: label, pickDay: getPickDay(), weatherMode: getWeatherMode(),
          focus: { ...focusPayload(), topic } }, 'joint-query'),
      }));
    }
    const list = [];
    if (focus.type === 'shipment' && focus.orderId) {
      list.push({
        id: 'receipt-sim',
        label: 'Run receipt what-if at current assumptions',
        run: async () => {
          const result = await fetchDispatchSimulate({
            pickDay: getPickDay(),
            orderId: focus.orderId,
            shipmentLineId: focus.id,
            sku: focus.sku,
            extraQty: focus.qty || 1,
            availableDate: focus.availableDate,
            expirationDate: focus.expirationDate,
            compareToExtra: 1,
            context: focus.context,
          });
          const summary = result.summary || {};
          return deterministicCard({
            title: 'Read-only receipt simulation',
            subtitle: `${formatInt(focus.qty || 1)} units on ${focus.availableDate || getPickDay()} · compared with a 1-unit receipt`,
            metrics: [
              { label: 'Ready', value: `${formatInt(summary.comparisonReady ?? 0)} → ${formatInt(summary.simulatedReady ?? 0)}`, detail: 'whole-order queue' },
              { label: 'Entered', value: formatInt(summary.enteredCount ?? 0) },
              { label: 'Displaced', value: formatInt(summary.displacedCount ?? 0) },
              { label: 'Target', value: result.target?.ready ? 'Ready' : 'Blocked', detail: result.target?.minimumQualifiedQty != null ? `minimum ${formatInt(result.target.minimumQualifiedQty)}` : '' },
            ],
            rows: [...(result.enteredOrders || []), ...(result.displacedOrders || [])],
            rowsTitle: 'Entered and displaced orders',
            evidence: [
              { type: 'shipment', id: focus.id, label: 'Selected shipment line' },
              ...(result.target?.orderId ? [{ type: 'order', id: result.target.orderId, label: 'Target order' }] : []),
            ],
            source: 'POST /dispatch/simulate',
          });
        },
      });
      list.push({
        id: 'unlock-preview',
        label: 'Find the minimum qualified receipt',
        run: async () => {
          const result = await fetchDispatchUnlockPreview({
            orderId: focus.orderId,
            pickDay: getPickDay(),
            shipmentLineId: focus.id,
            sku: focus.sku,
            availableDate: focus.availableDate,
            expirationDate: focus.expirationDate,
            context: focus.context,
          });
          const target = result.target || {};
          return deterministicCard({
            title: 'Minimum qualified receipt for the target order',
            subtitle: target.reason || 'Calculated under the current receipt, arrival and shelf-life assumptions.',
            metrics: [
              { label: 'Minimum units', value: target.minimumQualifiedQty != null ? formatInt(target.minimumQualifiedQty) : 'Not reachable' },
              { label: 'Target order', value: target.ready ? 'Ready now' : 'Blocked' },
            ],
            evidence: [
              { type: 'order', id: focus.orderId, label: 'Target order' },
              { type: 'shipment', id: focus.id, label: 'Selected shipment line' },
            ],
            source: 'GET /dispatch/orders/:id/unlock-preview',
          });
        },
      });
    }
    if (focus.type === 'lot') {
      list.push({
        id: 'lot-hold',
        label: 'Run read-only lot hold impact',
        run: async () => {
          const result = await fetchDispatchLotHold({
            lotId: focus.id,
            pickDay: getPickDay(),
            context: focus.context,
          });
          const summary = result.summary || {};
          return deterministicCard({
            title: `Read-only hold impact — ${result.lot?.itemName || 'lot'}`,
            subtitle: `${formatInt(result.lot?.quantity ?? 0)} units · expires ${result.lot?.expirationDate || '—'} · native stock unchanged`,
            metrics: [
              { label: 'Ready', value: `${formatInt(summary.baselineReady ?? 0)} → ${formatInt(summary.simulatedReady ?? 0)}` },
              { label: 'Reassigned', value: formatInt(summary.reassignedCount ?? 0) },
              { label: 'Blocked', value: formatInt(summary.blockedCount ?? 0) },
              { label: 'Newly ready', value: formatInt(summary.newlyReadyCount ?? 0) },
            ],
            rows: result.blockedOrders || [],
            rowsTitle: 'Orders losing coverage',
            evidence: [{ type: 'lot', id: focus.id, label: 'Held lot' }],
            source: 'GET /dispatch/lot-hold',
          });
        },
      });
    }
    if (focus.type === 'order') {
      list.push({
        id: 'order-detail',
        label: 'Show order shortages and inbound links',
        run: async () => {
          const result = await fetchDispatchOrder({ orderId: focus.id, pickDay: getPickDay() });
          const order = result.order || {};
          return deterministicCard({
            title: `Order rank ${formatInt(order.rank ?? 0)} — ${order.customerName || ''}`,
            subtitle: `Commit ${order.committedShipDate || '—'} · ${formatNumber(order.remainingBaskets ?? 0)} baskets remaining`,
            metrics: (result.shortages || []).map((row) => ({
              label: row.itemName || row.itemId,
              value: formatNumber(row.quantity),
              detail: 'units short',
            })),
            evidence: [{ type: 'order', id: focus.id, label: `Rank ${order.rank ?? ''}` }],
            source: 'GET /dispatch/orders/:id',
          });
        },
      });
    }
    if (focus.type === 'policy') {
      list.push({
        id: 'policy-compare',
        label: 'Show the real policy comparison',
        run: async () => {
          const today = getPartner?.() || await fetchPartnerToday({ pickDay: getPickDay(), weatherMode: getWeatherMode() });
          const decision = (today.decisions || []).find((row) => row.id === 'policy');
          const plans = decision?.options || [];
          return deterministicCard({
            title: 'Promise-date versus count-first plans',
            subtitle: decision?.recommendationDetail || '',
            metrics: plans.map((row) => ({ label: row.name, value: formatInt(row.ready), detail: `${row.overdueDisplaced} overdue displaced` })),
            evidence: (decision?.evidence || []).map((item) => item),
            source: 'GET /partner/today',
          });
        },
      });
    }
    if (focus.type === 'supplier') {
      list.push({
        id: 'supplier-otd',
        label: 'Show supplier OTD and delivered shipments',
        run: async () => {
          const basis = focus.basis === 'requested' ? 'requested' : 'committed';
          const report = await fetchSuppliersOtd({ basis, supplierId: focus.id }, 'ask-supplier-otd');
          const supplier = report.suppliers?.find(row => row.supplierId === focus.id);
          if (!supplier || report.basis !== basis) {
            throw new Error(tr('Check the selected supplier and date basis.', '请重新核对供应商和日期口径。'));
          }
          return deterministicCard({
            title: supplier.supplierName || focus.id,
            subtitle: basis === 'requested'
              ? tr('Delivered shipments · PO requested date', '已交付货运 · 采购单要求日')
              : tr('Delivered shipments · supplier committed date', '已交付货运 · 供应商承诺日'),
            metrics: [
              { label: 'OTD', value: formatPct(supplier.onTime, supplier.delivered) },
              { label: 'On time', value: formatInt(supplier.onTime), detail: `of ${formatInt(supplier.delivered)}` },
              { label: 'Late', value: formatInt(supplier.late ?? 0) },
              { label: 'In transit', value: formatInt(supplier.inTransit ?? 0) },
            ],
            evidence: [{ type: 'supplier', id: focus.id, label: supplier.supplierName || focus.id }],
            source: 'GET /suppliers/otd',
          });
        },
      });
    }
    list.push({
      id: 'dispatch-summary',
      label: 'Show the blocked-order and bottleneck summary',
      run: async () => {
        const report = await fetchDispatchOverview({ pickDay: getPickDay() });
        const summary = report.summary || {};
        const bottleneck = (report.bottlenecks || [])[0];
        return deterministicCard({
          title: 'Dispatch baseline',
          subtitle: `${formatInt(summary.dueOrders ?? 0)} due orders · ${formatInt(summary.baselineReady ?? 0)} ready · ${formatInt(summary.blocked ?? 0)} blocked`,
          metrics: bottleneck
            ? [
                { label: bottleneck.itemName || bottleneck.itemId, value: `${formatNumber(bottleneck.eligibleOnHand)} / ${formatNumber(bottleneck.demand)}`, detail: `${formatNumber(bottleneck.shortfall)} units short` },
                { label: 'Baskets', value: formatNumber(summary.totalBaskets ?? 0) },
              ]
            : [],
          rows: (report.orders || []).filter((row) => !row.ready).slice(0, 10),
          rowsTitle: 'Blocked orders',
          evidence: bottleneck ? [{ type: 'item', id: bottleneck.itemId, label: bottleneck.itemName || bottleneck.itemId }] : [],
          source: 'GET /dispatch/overview',
        });
      },
    });
    return list;
  }

  function renderQueries() {
    const definitions = queryDefinitions();
    els.queryList.innerHTML = definitions
      .map(
        (query) => `
        <button type="button" class="det-query" data-query="${escapeHtml(query.id)}" ${state.querying || state.asking ? 'disabled' : ''}>
          <span class="det-query-label">${escapeHtml(query.label)}</span>
          <span class="det-query-arrow" aria-hidden="true">→</span>
        </button>`,
      )
      .join('');
    els.queryList.querySelectorAll('[data-query]').forEach((button) => {
      button.addEventListener('click', () => runQuery(button.getAttribute('data-query')));
    });
  }

  async function runQuery(id) {
    if (state.querying || state.asking) return;
    const definition = queryDefinitions().find((query) => query.id === id);
    if (!definition) return;
    state.querying = true;
    const token = generation;
    state.thread.push({ role: 'query', text: definition.label });
    state.thread.push({ role: 'assistant', pending: true });
    renderThread();
    renderQueries();
    try {
      const card = await definition.run();
      if (token !== generation) return;
      if (definition.joint && card.decisionId !== state.focus?.decisionId) throw new Error('This plan changed.');
      state.thread[state.thread.length - 1] = definition.joint
        ? { role: 'assistant', answer: card }
        : { role: 'assistant', deterministic: card };
    } catch (error) {
      if (token !== generation) return;
      if (isAbortError(error)) {
        state.thread.pop();
      } else {
        state.thread[state.thread.length - 1] = { role: 'assistant', error: { code: error?.code, message: error?.message } };
      }
    }
    state.querying = false;
    renderThread();
    renderQueries();
  }

  async function ensureStatus() {
    if (state.status || state.statusError || state.statusLoading) return;
    state.statusLoading = true;
    renderMode();
    try {
      state.status = await fetchAgentStatus();
    } catch (error) {
      state.statusError = error;
    }
    state.statusLoading = false;
    renderMode();
    renderThread();
    if (state.open && live() && (document.activeElement === els.close || document.activeElement === document.body)) {
      els.input.focus();
    }
  }

  function open({ focus = null, trigger = null } = {}) {
    if ((focus?.type === 'joint' || state.focus?.type === 'joint') && focus?.decisionId !== state.focus?.decisionId) resetSession();
    if (state.focus?.type === 'supplier' && focus?.type === 'supplier'
        && (focus.id !== state.focus.id || focus.basis !== state.focus.basis)) resetSession();
    state.focus = focus;
    state.trigger = trigger || document.activeElement;
    state.open = true;
    backdrop.hidden = false;
    drawer.hidden = false;
    document.body.classList.add('ask-open');
    renderContext();
    renderMode();
    renderQueries();
    renderThread();
    if (typeof trapFocus === 'function') state.releaseTrap = trapFocus(drawer, close);
    ensureStatus();
    window.requestAnimationFrame(() => {
      if (live()) els.input.focus();
      else els.close.focus();
    });
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    backdrop.hidden = true;
    drawer.hidden = true;
    document.body.classList.remove('ask-open');
    if (typeof state.releaseTrap === 'function') {
      state.releaseTrap();
      state.releaseTrap = null;
    }
    if (state.trigger?.focus) state.trigger.focus();
  }

  function updateCounter() {
    els.count.textContent = String(els.input.value.length || 0);
  }

  async function submitAsk(questionText) {
    const question = String(questionText ?? els.input.value ?? '').trim();
    if (!live() || !question || state.asking || state.querying || question.length > MAX_QUESTION) return;
    const token = generation;
    state.asking = true;
    state.thread.push({ role: 'user', text: question });
    state.thread.push({ role: 'assistant', pending: true });
    els.input.value = '';
    updateCounter();
    renderThread();
    renderQueries();
    els.send.disabled = true;
    try {
      const answer = await askPartner({
        question,
        pickDay: getPickDay(),
        weatherMode: getWeatherMode(),
        sessionId: state.sessionId,
        focus: focusPayload(),
      });
      if (token !== generation) return;
      if (state.focus?.type === 'joint' && answer.decisionId !== state.focus.decisionId) throw new Error('This plan changed.');
      if (answer.sessionId) state.sessionId = answer.sessionId;
      state.thread[state.thread.length - 1] = { role: 'assistant', answer };
      announcePolite?.('The partner answered with grounded evidence.');
    } catch (error) {
      if (token !== generation) return;
      if (isAbortError(error)) state.thread.pop();
      else state.thread[state.thread.length - 1] = { role: 'assistant', error: { code: error?.code, message: error?.message } };
    }
    state.asking = false;
    renderThread();
    renderQueries();
    els.send.disabled = !live();
    els.input.focus();
  }

  els.form.addEventListener('submit', (event) => {
    event.preventDefault();
    submitAsk();
  });
  els.input.addEventListener('input', updateCounter);
  els.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitAsk();
    }
  });
  els.close.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  drawer.addEventListener('click', (event) => {
    const suggestion = event.target.closest('[data-suggestion]');
    if (suggestion) {
      submitAsk(suggestion.getAttribute('data-suggestion') || '');
      return;
    }
    const evidence = event.target.closest('[data-evidence-type]');
    if (evidence) {
      const type = evidence.getAttribute('data-evidence-type');
      const id = evidence.getAttribute('data-evidence-id');
      const itemId = evidence.getAttribute('data-evidence-item');
      if (type && id && typeof onNavigate === 'function') {
        close();
        onNavigate({ type, id, itemId });
      }
    }
  });

  ensureStatus();

  return {
    open,
    close,
    resetSession,
    invalidateDecision(id) {
      if (state.focus?.decisionId === id) {
        close();
        resetSession();
      }
    },
    isOpen: () => state.open,
  };
}
