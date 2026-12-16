import { calculateJoint, fetchJointChoices, fetchPartnerArtifact, isAbortError } from '../api.js';
import { addCalendarDays, escapeHtml as esc } from '../format.js';
import { createShiftReview } from './shift.js';

export const tr = (en, zh) => document.documentElement.lang === 'zh-CN' ? zh : en;
const labels = {
  overdue: ['Protect overdue promises', '保护原已覆盖的逾期承诺'],
  current: ['Keep the current orders', '保留联合情景全部已覆盖订单'],
  maximum: ['Maximize count', '优先履约数量'],
  original: ['Keep the original orders', '保留原始全部已覆盖订单'],
  receipt: ['Keep receipt-only orders', '保留仅到货后的全部已覆盖订单'],
};
const nameOf = policy => tr(...labels[policy]);
const option = (val, label, chosen) => `<option value="${esc(val)}" ${val === chosen ? 'selected' : ''}>${esc(label)}</option>`;
const sku = row => row.itemName.replace(/\s*\(\d+ ct\)$/, '');
const shortDate = value => value?.slice(0, 10) || '—';
const source = line => `${line.supplierName} · ${line.capacity || line.quantity} · ${line.shipmentLineId.slice(0, 8)}`;
const icon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M4 5h3c4 0 4 7 8 7h5M4 19h3c4 0 4-7 8-7M16 8l4 4-4 4"/><circle cx="4" cy="5" r="1.4"/><circle cx="4" cy="19" r="1.4"/></svg>';

export function seedScenario(data, catalog, seed) {
  const { pickDay } = data.context;
  const { lines, lots } = catalog;
  const first = lines.find(r => r.shipmentLineId === seed.lineId);
  const lot = lots.find(r => r.lotId === data.decisions.find(d => d.id === 'gingerbread-hold')?.lot?.lotId);
  const distance = row => row.eta ? Math.abs(Date.parse(shortDate(row.eta)) - Date.parse(pickDay)) : Infinity;
  const extra = lines.filter(r => r.shipmentLineId !== seed.lineId && r.itemId === (lot?.itemId || 'PART004'))
    .sort((a, b) => distance(a) - distance(b)
      || a.shipmentLineId.localeCompare(b.shipmentLineId))[0];
  if (!first || !extra) throw new Error(tr('Two distinct inbound lines are required.', '需要两条不同的在途供应线。'));
  const dates = { availableDate: pickDay, expirationDate: addCalendarDays(pickDay, 31) };
  return {
    context: data.context, weatherMode: seed.weatherMode, holdLotId: lot?.lotId || null,
    receipt: { ...dates, lineId: first.shipmentLineId, itemId: first.itemId,
      quantity: Math.min(seed.qty, first.quantity), availableDate: seed.availableDate || pickDay },
    relief: { ...dates, lineId: extra.shipmentLineId, itemId: extra.itemId, limit: extra.quantity },
    policy: 'overdue', protectOrderIds: [], target: Math.ceil(data.situation.due * 0.96),
  };
}

function inputs(s, catalog, r, expanded) {
  const lineFields = name => {
    const primary = name === 'receipt';
    const line = s[name];
    const other = s[primary ? 'relief' : 'receipt'].lineId;
    const active = catalog.lines.find(x => x.shipmentLineId === line.lineId);
    const amount = primary ? 'quantity' : 'limit';
    const label = primary ? tr('First receipt', '首批到货') : tr('Extra supply', '额外补货');
    return `<fieldset class="jp-source">
      <legend>${label}</legend>
      <label>${tr('Inbound line', '在途供应线')}
        <select data-jfield="${name}.lineId">${catalog.lines.filter(row => row.shipmentLineId !== other).map(row =>
          option(row.shipmentLineId, `${sku(row)} · ${source(row)}`, line.lineId)).join('')}</select>
      </label>
      <div class="jp-fields">
        <label>${primary ? tr('Assume', '假设收到') : tr('Limit', '补货上限')}
          <input type="number" min="0" max="${active.quantity}" step="1" value="${line[amount]}" data-jfield="${name}.${amount}">
        </label>
        <label>${tr('Available', '可用日期')}<input type="date" min="${s.context.snapshotDate}" value="${esc(line.availableDate)}" data-jfield="${name}.availableDate"></label>
        <label>${tr('Expires', '到期日期')}<input type="date" value="${esc(line.expirationDate)}" data-jfield="${name}.expirationDate"></label>
      </div>
      <small>ETA ${esc(shortDate(active.eta))} · ${tr('PO request', '采购要求')} ${esc(shortDate(active.requestedDate))} · ${tr('Committed', '供应承诺')} ${esc(shortDate(active.committedDate))} · ${tr('In transit', '尚在途中')}</small>
      <code>${esc(active.shipmentLineId)}</code>
    </fieldset>`;
  };
  return `<details class="jp-inputs" ${expanded ? 'open' : ''}>
    <summary>
      <b>${tr('Edit assumptions', '调整假设')}</b>
      <span>${r ? `+${r.receipt.usable} ${esc(sku(r.receipt))} · ${r.hold ? `−${r.hold.quantity} ${esc(sku(r.hold))}` : tr('No hold', '未暂扣')} · ${esc(r.relief.supplierName)} ≤ ${r.relief.usable}` : tr('Receipt, hold and supply limit', '到货、暂扣与补货上限')}</span>
    </summary>
    <div class="jp-sources">${lineFields('receipt')}${lineFields('relief')}</div>
    <label class="jp-hold">${tr('Conditional lot hold', '有条件暂扣批次')}
      <select data-jfield="holdLotId">${option('', tr('No hold', '不暂扣'), s.holdLotId || '')}
        ${catalog.lots.map(l => option(l.lotId, `${sku(l)} · ${l.quantity} · ${l.expirationDate} · ${l.lotId.slice(0,8)}`, s.holdLotId)).join('')}
      </select>
    </label>
    <p>${tr('Only assumed arrivals available by pick day with expiry strictly after', '仅计算拣货日或之前可用，且到期日晚于')} <b>${addCalendarDays(s.context.pickDay,21)}</b>${tr(' count. The hold depends on inspection.', ' 的假设到货。是否暂扣以现场检查为准。')}</p>
  </details>`;
}

function pathway(r) {
  const { basis, minimum: best } = r;
  const stages = [
    [tr('Original', '原始覆盖'), basis.original.length, 'original'],
    [tr('Receipt only', '仅首批到货'), basis.receipt.length, 'receipt'],
    [r.hold ? tr('Receipt + hold', '到货与暂扣同时发生') : tr('No hold', '未暂扣'), basis.current.length, 'current'],
    [tr('Selected plan', '所选方案'), best.plan?.ready ?? null, 'plan'],
  ];
  return `<div class="jp-path" aria-label="${tr('Whole orders covered', '完整覆盖订单数')}">${stages.map(([label, n, key], i) => {
    const diff = i && n != null ? n - stages[i-1][1] : null;
    return `<button type="button" class="jp-stage" data-jlist="${key}" ${n == null ? 'disabled' : ''}>
       <span>${label}</span><strong>${n ?? '—'}<small> / ${r.due}</small></strong>
       ${diff != null ? `<em class="${diff < 0 ? 'down' : ''}">${diff > 0 ? '+' : ''}${diff}</em>` : ''}
       <span class="jp-track"><i style="width:${100*(n || 0)/r.due}%"></i></span>
    </button>`;
  }).join('')}</div>`;
}

function shortOrder(r, key) {
  const o = r.orders[key];
  return `#${o.rank} ${esc(o.customerName)} · ${o.committedShipDate}`;
}

function interaction(r) {
  if (!r.hold || !r.receipt.usable) return '';
  const check = r.interaction;
  const count = r.basis.current.length;
  const solo = check.holdOnly.length;
  const rank = k => '#' + r.orders[k].rank;
  let note;
  if (count !== check.additiveCount) {
    note = tr(`Adding the two effects predicts ${check.additiveCount}. Only ${count} orders still have every component.`,
      `单项影响相加会得到 ${check.additiveCount} 单，按承诺顺序联合分配后实际为 ${count} 单。`);
  } else if (check.wronglyIncluded.length || check.wronglyExcluded.length) {
    const lost = check.wronglyIncluded.map(rank).join(', ');
    const gained = check.wronglyExcluded.map(rank).join(', ');
    const differences = [lost && tr(`include ${lost}`, `错保 ${lost}`), gained && tr(`miss ${gained}`, `漏掉 ${gained}`)].filter(Boolean);
    note = tr(`Same total, different orders. Combining lists would ${differences.join(' and ')}.`,
      `总量相同，订单不同。拼接名单会${differences.join('，')}。`);
  } else note = tr('Both effects align at this quantity. Order IDs also match.', '在当前数量下，单项影响相加与联合计算的数量和名单均一致。');
  return `<div class="jp-interaction">
    <button class="jp-link" data-jlist="holdOnly">${tr('Hold alone', '仅暂扣')} · ${solo} ↘</button>
    <span>${note}</span></div>`;
}

function pin(r, key) {
  const pinned = r.scenario.protectOrderIds.includes(key);
  const automatic = r.locked.includes(key) && !pinned;
  return `<button type="button" class="jp-pin" data-jpin="${esc(key)}" aria-pressed="${pinned}" ${automatic ? 'disabled' : ''}>
    ${automatic ? tr('Protected', '已保护') : pinned ? tr('Unpin', '取消指定') : tr('Protect', '指定保护')} #${r.orders[key].rank}</button>`;
}

function choices(r) {
  const { scenario: s, tradeoffs } = r;
  return `<section class="jp-options">
    <div class="jp-subhead">
      <h3>${tr('What must we protect?', '必须保住哪些承诺？')}</h3>
      <label>${tr('Target', '目标')}
        <input data-jfield="target" min="1" step="1" max="${r.due}" type="number" value="${s.target}">
        / ${r.due}
      </label>
    </div>
    <div class="jp-choice jp-cols"><span>${tr('Priority', '优先保护对象')}</span><span>${tr('Protected', '已保护')}</span><span>${tr('Ready', '可履约')}</span><span>${tr('Min. extra', '最低追加')}</span></div>
    ${['maximum','overdue','current','original','receipt'].map(key => {
      const option = tradeoffs[key];
      return `<button type="button" class="jp-choice" data-jpolicy="${key}" aria-pressed="${key === s.policy}">
        <span>${nameOf(key)}</span><span>${option.locks}</span><span>${option.ready ?? '—'}</span>
        <b>${option.quantity == null ? tr('No fit', '不可行') : '+' + option.quantity}</b></button>`;
    }).join('')}
    <div class="jp-footnote">${s.protectOrderIds.length ? `${tr('Manual locks apply to every row', '每种策略都包含手动保护')} · ${s.protectOrderIds.map(k => pin(r,k)).join(' ')}` :
    tr('You can also protect a specific order below.', '也可在下方指定保护某笔订单。')}</div>
  </section>`;
}

function serviceLevels(r) {
  const points = r.frontier.filter(point => point.ready > 0);
  if (points.length < 2) return '';
  return `<section class="jp-levels">
    <div><h3>${tr('Change the goal', '调整履约目标')}</h3>
      <small>${tr('Orders / minimum extra', '履约单数 / 最低追加量')}</small></div>
    <div class="jp-scale">${points.map(point => `<button type="button" data-jgoal="${point.ready}"
        aria-label="${tr(`Cover ${point.ready} orders with ${point.quantity} extra`, `追加 ${point.quantity} 份覆盖 ${point.ready} 单`)}"
        aria-pressed="${point.quantity === r.minimum.quantity}">
      <b>${point.ready}</b><span>+${point.quantity}</span></button>`).join('')}</div>
  </section>`;
}

function advanceNotice(line, nameSupplier = false) {
  if (!line.advanceDays) return '';
  const day = esc(shortDate(line.committedDate));
  return `<small class="jp-early">${nameSupplier ? `${esc(line.supplierName)} · ` : ''}${tr(
    `Committed ${day}. Confirm delivery ${line.advanceDays} day${line.advanceDays === 1 ? '' : 's'} early by ${esc(line.availableDate)}.`,
    `供应承诺日为 ${day}，须确认能否提前 ${line.advanceDays} 天至 ${esc(line.availableDate)} 到货。`)}</small>`;
}

function reasoning(r) {
  const { minimum: best, now, relief, receipt, holdImpact } = r;
  const less = best.atOneLess;
  const warnings = [receipt,relief].filter(l => !l.eligible).map(l =>
    `${esc(sku(l))} · ${l.exclusion === 'late' ? tr('available after pick day', '拣货日后才可用') : tr('fails the 21-day rule', '未满足严格效期要求')}`);
  const displaced = best.plan?.displaced || [];
  const risk = now.maximum.lostOverdue;
  return `<section class="jp-proof">
    <h3>${tr('What the plan requires', '方案前提与取舍')}</h3>
    ${warnings.length ? `<p class="jp-warning">${warnings.join(' · ')}</p>` : ''}
    <p>${[...r.materials].filter(m => m.short).map(m =>
      `<b>${esc(sku({itemName:m.name}))}</b> · ${tr(`${m.eligible} of ${m.demand} units available (short ${m.short})`, `可用 ${m.eligible} 份，需求 ${m.demand} 份，缺 ${m.short} 份`)}`).join('<br>') || tr('All materials are covered.', '物料足以覆盖所有订单。')}
    ${holdImpact.lost.length ? `<button class="jp-link" data-jlist="lost">${tr('Lost after hold', '暂扣后失去覆盖')} ${holdImpact.lost.length} ↘</button>` : ''}</p>
    <div class="jp-proof-point">${best.feasible ? `
      <b>${best.quantity ? `${esc(relief.supplierName)} · +${best.quantity} × ${esc(sku(relief))}` :
        tr('No additional receipt is needed.', '无需额外补货。')}</b>
      ${less ? `<div>${less.locksFeasible ?
        tr(`One fewer (+${less.quantity}) covers at most ${less.bestReady} orders.`, `少补一份（+${less.quantity}）最多履约 ${less.bestReady} 单。`) :
        tr(`With +${less.quantity}, some locked orders cannot be covered.`, `仅补 ${less.quantity} 份时，无法满足全部锁定订单。`)}</div>` : ''}
      ${best.quantity || receipt.usable ? `<small>${best.quantity ? tr('Extra line', '追加供应线') : tr('First receipt', '首批到货')} ${esc((best.quantity ? relief : receipt).lineId.slice(0,8))} · ${tr('Verify arrival and expiry', '须核实到货与效期')}</small>` : ''}
      ${receipt.usable ? advanceNotice(receipt) : ''}
      ${best.quantity ? advanceNotice(relief) : ''}` :
      `<b>${tr('Target infeasible on this line', '这条供应线无法满足目标')}</b>
      <div>${best.maxAtLimit == null ? tr('The protected promises exceed available capacity.', '现有资源无法覆盖全部锁定承诺。') :
        tr(`Even at the limit, at most ${best.maxAtLimit} orders fit.`, `补至上限也最多覆盖 ${best.maxAtLimit} 单。`)}</div>`}</div>
    ${best.plan?.lostOverdue.length ? `<button class="jp-link is-risk" data-jlist="overdueLost">
      ${tr('Overdue promises lost under this plan', '所选方案未保住的逾期承诺')} · ${best.plan.lostOverdue.length} ↘</button>` : ''}
    ${best.plan ? `<p><b>${displaced.length ? tr('Displaced', '失去覆盖') : tr('No current orders displaced', '当前覆盖名单全部保留')}</b>
      ${displaced.slice(0,2).map(k => `<span class="jp-risk-order">${shortOrder(r,k)} ${pin(r,k)}</span>`).join('')}
      ${displaced.length > 2 ? `<button class="jp-link" data-jlist="displaced">${tr('All', '全部')} ${displaced.length} ↘</button>` : ''}</p>` : ''}
    <div class="jp-footnote jp-counterfactual">
      ${tr('Comparison · No extra units or manual locks', '对照情景 · 不追加且不手动保护')}
      <div>${tr('Protect overdue', '保护逾期')} <b>${now.overdue?.ready ?? '—'}</b> · ${tr('Maximize count', '最大量')} <b>${now.maximum.ready}</b></div>
      ${risk.length ? `<button class="jp-link" data-jlist="risk">${tr('Maximizing would drop', '此时追求最大量会失去')} ${shortOrder(r,risk[0])}${risk.length > 1 ? ` +${risk.length-1}` : ''} ↘</button>` : ''}</div>
  </section>`;
}

function groups(r) {
  const plan = r.minimum.plan;
  return {
    lost: [tr('Lost after hold', '暂扣影响'), r.hold ? r.holdImpact.lost : null],
    entered: [tr('Entering', '新进入'), plan?.entered],
    displaced: [tr('Displaced', '退出'), plan?.displaced],
    retained: [tr('Retained', '继续覆盖'), plan?.retained],
    locked: [tr('Protected', '已保护'), r.locked],
    all: [tr('All due', '全部到期'), Object.keys(r.orders)],
    original: [tr('Original', '原始名单'), r.basis.original],
    holdOnly: [tr('Hold alone', '仅暂扣'), r.interaction.holdOnly],
    receipt: [tr('Receipt only', '仅首批到货'), r.basis.receipt],
    current: [tr('Joint list', '联合情景'), r.basis.current],
    plan: [tr('Selected', '所选方案'), plan ? [...plan.entered, ...plan.retained] : null],
    risk: [tr('Overdue at risk at maximum volume', '最大量下失去覆盖的逾期订单'), r.now.maximum.lostOverdue],
    overdueLost: [tr('Overdue lost', '未保住的逾期承诺'), plan?.lostOverdue],
    gained: [tr('Gained after hold', '暂扣后新进入'), r.holdImpact.gained],
  };
}

function rows(r, list, filter) {
  const plan = r.minimum.plan;
  const keys = [...(groups(r)[list]?.[1] || [])].sort((a,b) => r.orders[a].rank - r.orders[b].rank);
  const matches = keys.filter(k => {
    const row = r.orders[k];
    return /^#?\d+$/.test(filter) ? row.rank === Number(filter.replace('#',''))
      : `${row.customerName} ${row.customerId} ${k}`.toLowerCase().includes(filter.toLowerCase());
  });
  return matches.map(k => {
    const o = r.orders[k];
    const state = !plan ? 'none' : plan.entered.includes(k) ? 'in' : plan.displaced.includes(k) ? 'out'
      : plan.retained.includes(k) ? 'kept' : 'waiting';
    return `<div class="jp-row"><b>#${o.rank}</b>
      <span>${esc(o.customerName)}<code>${esc(k)}</code></span>
      <span>${esc(o.committedShipDate)}</span>
      <span class="jp-condition ${state}">${({ in:tr('Entering','新进入'), out:tr('Displaced','退出'), kept:tr('Kept','保留'), waiting:tr('Waiting','待履约'),none:'—' })[state]}</span>
      ${pin(r,k)}</div>`;
  }).join('') || `<p>${tr('No orders in this selection.', '当前筛选没有订单。')}</p>`;
}

function orderList(r, list, filter) {
  const catalog = groups(r);
  const plan = r.minimum.plan;
  return `<section class="jp-ledger">
    <div class="jp-subhead">
      <h3>${tr('Customer promises', '客户承诺')}</h3>
      <label class="jp-id-toggle"><input type="checkbox" data-jids> ${tr('Show order IDs', '显示订单编号')}</label>
      <input type="search" data-jsearch placeholder="${tr('Rank, customer or order ID', '顺位、客户或订单号')}" aria-label="${tr('Find in selected list', '在所选名单查找')}" value="${esc(filter)}">
    </div>
    <div class="jp-tabs">${Object.entries(catalog).filter(([k,[,keys]]) => keys && (['lost','entered','displaced','retained','locked','all',list].includes(k) || (k==='gained' && keys.length)))
      .map(([k, [label, keys]]) => `<button type="button" data-jlist="${k}" aria-pressed="${k===list}">${label} <b>${keys.length}</b></button>`).join('')}</div>
    <div class="jp-orders">${rows(r, list, filter)}</div>
    <div class="jp-footnote">${tr('Changes are measured against the current allocation. Overdue means due before the snapshot.', '进出对照联合分配后的名单。逾期指承诺日早于快照日。')}</div>
    ${plan ? `<details class="jp-audit"><summary>${tr('Inspect FEFO lot use and decision inputs', '核对按效期先出的批次用量与决策输入')}</summary>
      <p>${tr('All components per order · earliest eligible expiry first', '逐单校验完整物料清单 · 有效批次按效期先出')}</p>
      <code>${tr('First receipt','首批到货')} · ${esc(r.receipt.lineId)}</code>
      <code>${tr('Extra supply','追加补货')} · ${esc(r.relief.lineId)}</code>
      ${r.hold ? `<code>${tr('Conditional hold','有条件暂扣')} · ${esc(r.hold.lotId)}</code>` : ''}
      ${Object.entries(plan.lotUse).map(([k,v]) => `<div><code>${esc(k)}</code> × ${v}</div>`).join('')}
      <code>${r.version} · ${r.decisionId}</code><code>${r.scenario.context.ruleVersion} · ${r.scenario.context.datasetVersion}</code>
    </details>` : ''}
  </section>`;
}

export function createJointDesk({ host, getSeed, getData, onChange, onBack, onAsk, onKit, onResetAsk }) {
  let visible = false, busy = false, expanded = false, serial = 0, debounce = null;
  let result = null, scenario = null, catalog = null, failure = '', linked = null, preparing = false;
  let list = 'lost', filter = '', seedKey = '';
  const shift = createShiftReview({ tr, advanceNotice, refresh: render, current: () => result, restore, host });
  const language = () => document.documentElement.lang;
  const dayValid = () => {
    const seed = getSeed();
    return seed?.pickDay === scenario?.context?.pickDay && seed?.weatherMode === scenario?.weatherMode;
  };
  const live = () => !!result && !busy && dayValid();
  const attached = () => !!linked && live() && linked.artifact.decisionId === result.decisionId;

  function entry() {
    const label = live() ? `${result.basis.current.length} → ${result.minimum.plan?.ready ?? '—'} / ${result.due}` :
      tr('Receipt + hold + promises', '到货 + 暂扣 + 客户承诺');
    return `<button type="button" class="jp-entry" data-action="joint-open" aria-pressed="${visible}">
      ${icon}<span><b>${tr('Plan together', '联合决策')}</b><small>${label}</small></span><span>→</span></button>`;
  }

  function summary() {
    if (!linked) return `<button class="jp-summary" data-action="joint-open">${icon}
      ${tr('These are separate scenarios. Check both events together before standup', '下方是单项结果。晨会前联合核对到货和暂扣')} →</button>`;
    return `<div class="jp-summary">
      ${attached() ? `${icon}<strong>${tr('Joint plan', '联合决策')} · ${result.decisionId.slice(0,10)}</strong> ${result.minimum.plan.ready}/${result.due} · +${result.minimum.quantity} ${esc(sku(result.relief))}` :
      tr('Joint plan out of date. Review the changed inputs before sharing.', '联合方案已过期，交接前请重新复核变更条件。')}
      <button class="jp-link" data-action="joint-open">${tr('Review plan', '查看方案')} →</button>
      <button class="jp-link" data-action="joint-unlink">${tr('Use separate reviews', '回到单项复核')}</button></div>`;
  }

  function material(kind) {
    if (!linked) return null;
    if (!attached()) return { joint: true, blocked: tr('Joint plan out of date. Recalculate and choose it again in Today.', '联合方案已过期，请在今日工作台重算并重新选用。') };
    if (kind === 'standup-brief' || kind === 'joint-plan') return linked;
    const part = linked.artifact.parts[kind];
    if (!part) return null;
    return { joint: true, body: part.body, artifact: { ...linked.artifact, ...part,
      filename: `${kind}-${linked.artifact.filename}`, kind } };
  }

  function focus() {
    if (!live()) return null;
    return {
      type: 'joint', id: result.decisionId, decisionId: result.decisionId, language: language(),
      label: `${tr('Joint plan','联合决策')} · ${result.decisionId.slice(0,10)}`,
      scenario: result.scenario, description: `${nameOf(result.scenario.policy)} · ${tr('Target','目标')} ${result.scenario.target}`,
    };
  }

  function invalidate() {
    clearTimeout(debounce);
    debounce = null;
    if (result) {
      onResetAsk?.(result.decisionId);
      shift.invalidate(result.decisionId);
    }
    result = null;
    preparing = false;
    busy = false;
    failure = '';
    if (linked) linked = { stale: true, artifact: {} };
    serial++;
  }

  function reset() {
    invalidate();
    leave();
    scenario = catalog = null;
    seedKey = filter = '';
    visible = expanded = false;
    list = 'lost';
  }

  function leave() {
    if (host.classList.contains('jp-pending')) invalidate();
    visible = false;
    shift.pause();
    host.classList.remove('jp-active', 'jp-pending');
  }

  async function open(force = false) {
    const seed = getSeed(), data = getData();
    if (!seed || !data) return;
    const key = JSON.stringify(seed);
    visible = true;
    host.scrollTop = 0;
    if (!force && scenario && dayValid() && seedKey === key) {
      if (!result && !busy) return compute();
      render();
      onChange();
      return;
    }
    invalidate();
    seedKey = key;
    scenario = catalog = null;
    filter = '';
    list = 'lost';
    expanded = false;
    busy = true;
    render();
    onChange();
    const token = serial;
    try {
      const rows = await fetchJointChoices(data.context);
      if (token !== serial) return;
      catalog = rows;
      scenario = seedScenario(data, rows, seed);
      await compute();
    } catch (error) {
      if (token !== serial) return;
      busy = false;
      failure = error.message;
      render();
    }
  }

  async function compute(expected = '') {
    invalidate();
    busy = true;
    const token = serial;
    render();
    onChange();
    try {
      const response = await calculateJoint(scenario);
      if (token !== serial) return;
      if (!dayValid()) return reset();
      if (expected && response.decisionId !== expected) throw new Error(tr('This handover is out of date.', '交接记录已过期。'));
      result = response;
      scenario = structuredClone(result.scenario);
      if (!result.hold && list === 'lost') list = 'current';
      if (!groups(result)[list]?.[1]) list = 'all';
    } catch (error) {
      if (token !== serial) return;
      failure = error.message;
      expanded = true;
    }
    if (token !== serial) return;
    busy = false;
    render();
    onChange();
  }

  function restore(record) {
    if (record.scenario.context.pickDay !== getSeed().pickDay || record.scenario.weatherMode !== getSeed().weatherMode) {
      throw new Error(tr('Select the handover pick day and weather basis first.', '请先切换至交接记录的拣货日和天气来源。'));
    }
    scenario = structuredClone(record.scenario);
    list = 'displaced';
    filter = '';
    return compute(record.decisionId);
  }

  async function prepare() {
    if (!live() || !result.minimum.feasible || preparing) return;
    const token = serial;
    const params = focus();
    preparing = true;
    failure = '';
    render();
    try {
      const artifact = await fetchPartnerArtifact({ kind: 'joint-plan', params,
        pickDay: scenario.context.pickDay, weatherMode: scenario.weatherMode }, 'joint-brief');
      if (serial !== token || !live() || artifact.decisionId !== result.decisionId) return;
      linked = { joint: true, artifact, body: artifact.body, edited: false };
      onChange();
    } catch (error) {
      if (serial === token && !isAbortError(error)) failure = error.message;
    } finally {
      if (serial === token) {
        preparing = false;
        render();
      }
    }
  }

  function planTitle(r) {
    const count = r.minimum.plan.ready;
    const { policy, protectOrderIds } = r.scenario;
    const pins = protectOrderIds.length;
    const overdue = r.basis.overdue.length;
    const snapshot = new Date(r.scenario.context.snapshotDate + 'T00:00:00Z').toLocaleDateString(
      tr('en-US', 'zh-CN'), { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const label = policy === 'overdue' && overdue && !pins
      ? tr(`Keep ${overdue} overdue promises (due before ${snapshot})`, `保住 ${overdue} 笔逾期承诺（早于 ${snapshot} 到期）`)
      : pins ? tr(`Protect ${r.locked.length} orders`, `保护 ${r.locked.length} 单`) : nameOf(policy);
    return tr(`Cover ${count} orders · ${label}`, `覆盖 ${count} 单 · ${label}`);
  }

  function render() {
    if (!visible) return;
    host.classList.add('jp-active');
    host.classList.remove('has-review-footer', 'jp-pending');
    const r = result, best = r?.minimum, canUse = live() && best?.feasible;
    const heading = !r ? tr('Joint dispatch plan', '联合履约决策') : canUse ?
      planTitle(r) :
      tr('Target beyond this supply limit', '当前补货条件无法达到目标');
    const edit = host.querySelector('.jp-inputs');
    if (edit && !failure) expanded = edit.open;
    const previous = host.scrollTop;
    const showIds = host.querySelector('[data-jids]')?.checked;
    host.innerHTML = `<div class="jp">
      <header class="jp-head">
        <div><button class="jp-link" data-jact="back">← ${tr('Back', '返回')}</button>
          <span>${tr('Joint plan', '联合决策')} · ${esc(getSeed().pickDay)} · ${r ? r.decisionId.slice(0,10) : '…'}</span>
          <h2>${heading}</h2>
          ${canUse ? `<p class="jp-requirement">${best.quantity ? tr(
            `${best.quantity} extra unit${best.quantity === 1 ? '' : 's'} of ${esc(sku(r.relief))} needed by ${esc(r.relief.availableDate)}`,
            `需在 ${esc(r.relief.availableDate)} 前追加 ${best.quantity} 份${esc(sku(r.relief))}`) :
            tr('No additional supply needed', '无需追加补货')}</p>` : ''}</div>
        <div class="jp-buttons">
          ${r ? shift.shortcut() : ''}
          <button class="btn btn-secondary btn-sm" data-jact="ask" ${live() ? '' : 'disabled'}>${tr('Ask Partner','询问助手')}</button>
          <button class="btn btn-primary btn-sm" data-jact="prepare" ${!canUse || preparing ? 'disabled' : ''}>
            ${preparing ? tr('Preparing…','准备中…') : attached() ? tr('Open joint brief →','打开联合简报 →') : tr('Use in standup','选入晨会')}</button>
        </div>
      </header>
      ${linked ? summary() : ''}
      ${scenario && catalog ? inputs(scenario,catalog,r,expanded) : ''}
      ${failure ? `<div role="alert" class="jp-error">${esc(failure)}
        <button class="btn btn-secondary btn-sm" data-jact="reset">${tr('Restore Today inputs','恢复今日默认条件')}</button></div>` : ''}
      ${busy ? `<p class="jp-loading">${tr('Checking full orders and eligible lots…', '正在逐单核对物料和合格批次…')}</p>` : ''}
      ${r ? `${pathway(r)}${interaction(r)}
        <div class="jp-grid">${choices(r)}${reasoning(r)}</div>
        ${serviceLevels(r)}
        ${orderList(r,list,filter)}
        ${shift.html(r)}
        <footer>${tr('Simulation only. Verify arrivals and the indoor inspection before acting. No ERP records changed.',
          '仅作演练。执行前须核实到货并完成室内检查。原始业务数据未变更。')}</footer>` : ''}
    </div>`;
    shift.restoreCode();
    const ids = host.querySelector('[data-jids]');
    if (ids && showIds) ids.checked = true;
    host.scrollTop = previous;
  }

  function editField(input) {
    if (!visible || !scenario || !host.contains(input)) return;
    const bad = [...host.querySelectorAll('[data-jfield]')].find(el =>
      (el.tagName === 'INPUT' && !el.value) || !el.validity.valid);
    if (bad) {
      bad.required = true;
      bad.reportValidity();
      return;
    }
    const [key, field] = input.dataset.jfield.split('.');
    const value = input.type === 'number' ? input.valueAsNumber : input.value;
    if (field === 'lineId') {
      const line = catalog.lines.find(r => r.shipmentLineId === value);
      Object.assign(scenario[key], { lineId: value, itemId: line.itemId });
      if (key === 'receipt') scenario.receipt.quantity = Math.min(scenario.receipt.quantity, line.quantity);
      else scenario.relief.limit = line.quantity;
    } else if (field) scenario[key][field] = value;
    else scenario[key] = value || null;
    if (key === 'target') expanded = false;
    // Replacing a focused date field can synchronously fire a second change.
    input.dataset.committed = 'true';
    compute();
  }

  function input(node) {
    if (node.hasAttribute('data-jsearch')) {
      if (!live()) return;
      filter = node.value.trim();
      host.querySelector('.jp-orders').innerHTML = rows(result,list,filter);
    } else if (node.hasAttribute('data-jfield')) {
      invalidate();
      busy = true;
      host.classList.add('jp-pending');
      host.querySelector('.jp-requirement')?.remove();
      host.querySelector('.jp-head h2').textContent = tr('Check the new inputs', '正在核对新条件');
      host.querySelectorAll('.jp-buttons button, .jp-grid button').forEach(el => { el.disabled = true; });
      host.querySelectorAll('.jp-ledger, .jp-shift').forEach(el => { el.inert = true; });
      const prior = host.querySelector('.jp-summary');
      if (prior) prior.outerHTML = summary();
      onChange();
      debounce = setTimeout(() => { if (visible && node.isConnected) editField(node); }, 420);
    }
  }

  function change(node) {
    if (!node.hasAttribute('data-jfield') || node.dataset.committed) return;
    clearTimeout(debounce);
    editField(node);
  }

  function click(node) {
    const button = node.closest('button');
    if (!button || !host.contains(button)) return;
    const { jact, jpin, jpolicy, jlist, jgoal, shift: op } = button.dataset;
    if (jact === 'back') { leave(); onBack(); return; }
    if (jact === 'reset') return open(true);
    if (!live()) return;
    if (jact === 'review') {
      const panel = host.querySelector('.jp-shift');
      panel?.focus({ preventScroll: true });
      panel?.scrollIntoView({ block: 'start' });
      return;
    }
    if (jact === 'ask') return onAsk(focus(), button);
    if (jact === 'prepare') return attached() ? onKit('standup-brief') : prepare();
    if (op) return shift.handle(op);
    if (jgoal) {
      if (Number(jgoal) === scenario.target) return;
      scenario.target = Number(jgoal);
      return compute();
    }
    if (jpolicy) {
      if (scenario.policy === jpolicy) return;
      scenario.policy = jpolicy;
      return compute();
    }
    if (jpin) {
      const pins = scenario.protectOrderIds;
      scenario.protectOrderIds = pins.includes(jpin) ? pins.filter(k => k !== jpin) : [...pins,jpin];
      return compute();
    }
    if (jlist) {
      list = jlist;
      filter = '';
      render();
      host.querySelector('.jp-ledger')?.scrollIntoView({ block: 'nearest' });
    }
  }

  return { open, leave, reset, entry, render, summary, material, focus, click, input, change,
    isOpen: () => visible, isLinked: () => !!linked,
    getScenario: () => dayValid() ? scenario : null,
    line: id => live() ? [result.receipt, result.relief].find(row => row.lineId === id) : null,
    unlink() { linked = null; },
    seedChanged() { if (seedKey && seedKey !== JSON.stringify(getSeed())) reset(); },
  };
}
