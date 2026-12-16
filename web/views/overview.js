import { fetchWarehouseOverview, isAbortError } from '../api.js';
import {
  addCalendarDays, escapeHtml as esc, formatInt as count, formatNumber, formatPct,
  renderErrorBanner, renderSkeletonCards,
} from '../format.js';

const tr = (en, zh) => document.documentElement.lang === 'zh-CN' ? zh : en;
function sku(row) {
  const name = row.itemName.replace(/\s*\(\d+ ct\)$/, '');
  return esc(tr(name, ({ 'Candy Canes': '拐杖糖', 'Gingerbread Cookies': '姜饼' })[name] || name));
}
const date = iso => new Date(iso.slice(0, 10) + 'T00:00:00Z').toLocaleDateString(
  tr('en-US', 'zh-CN'), { month: 'short', day: 'numeric', timeZone: 'UTC' });

function link(action, label, attrs = '') {
  return `<button type="button" class="wh-link" data-wh="${action}" ${attrs}>${label}<span aria-hidden="true">→</span></button>`;
}

function readiness({ context, dispatch: { dueOrders, baselineReady, blocked }, bottlenecks }) {
  const percent = formatPct(baselineReady, dueOrders);
  const gaps = bottlenecks.map(row => tr(
    `${sku(row)} <b>${count(row.shortfall)} short</b>`,
    `${sku(row)} <b>缺 ${count(row.shortfall)} 件</b>`,
  ));
  return `
    <section class="wh-card wh-hero" aria-labelledby="wh-priority">
      <div class="wh-current">
        <div class="wh-ring" style="--wh-ready: ${dueOrders ? percent : '0%'}">
          <div><strong>${count(baselineReady)}</strong><span>${tr(`of ${count(dueOrders)} ready`, `可履约 / ${count(dueOrders)}`)}</span></div>
        </div>
        <div class="wh-headline">
          <p class="wh-kicker">${tr(`Orders due by ${date(context.pickDay)}`, `截至 ${date(context.pickDay)} 应发货`)}</p>
          <h2 id="wh-priority">${blocked
            ? tr(`<em>${count(blocked)}</em> ${blocked === 1 ? 'order' : 'orders'} blocked`, `<em>${count(blocked)}</em> 单受阻`)
            : tr('No blocked orders', '没有受阻订单')}</h2>
          <p class="wh-gaps">${gaps.join('<br>') || tr('All materials covered', '物料已齐备')}</p>
        </div>
      </div>
      <div class="wh-next" aria-live="polite"></div>
    </section>`;
}

function followUp({ dispatch, context }, chase, unavailable) {
  if (!dispatch.blocked) return link('dispatch', tr('Open dispatch', '查看履约队列'));
  if (!chase) return unavailable
    ? `<p>${tr('Delivery recommendation unavailable.', '暂时无法获取催货建议。')}</p>${link('retry-chase', tr('Retry', '重试'))}`
    : `<p>${tr('Checking inbound deliveries…', '正在核对在途货运…')}</p>`;
  const { line, receipt } = chase;
  const candidates = chase.options.filter(row => row.itemId === line.itemId);
  const late = candidates.filter(row => row.etaPastSnapshot).length;
  const remaining = dispatch.dueOrders - receipt.recommendedReady;
  const qty = count(receipt.recommendedQty);
  const ready = count(receipt.recommendedReady);
  const ask = tr(`Ask ${esc(line.supplierName)} for ${qty} units`, `向 ${esc(line.supplierName)} 催货 ${qty} 件`);
  const effect = remaining
    ? tr(`Even if ${qty} eligible units arrive by ${date(context.pickDay)}, ${count(remaining)} orders remain blocked.`,
         `即使 ${qty} 件合格物料最迟于 ${date(context.pickDay)} 到仓，仍有 ${count(remaining)} 单受阻。`)
    : tr(`If ${qty} eligible units arrive by ${date(context.pickDay)}, all ${ready} orders can be filled before any hold.`,
         `若 ${qty} 件合格物料最迟于 ${date(context.pickDay)} 到仓且无暂扣，全部 ${ready} 单可履约。`);
  const source = tr(`${count(line.quantity)} in transit`, `在途 ${count(line.quantity)} 件`)
    + (line.eta ? ` · ETA ${date(line.eta)}` : '');
  return `
    <div class="wh-action">
      <div>
        <p class="wh-kicker">${tr(`${sku(line)} · ${late} of ${candidates.length} lines past ETA`, `${sku(line)} · ${candidates.length} 条供应线中 ${late} 条已过预计到货日`)}</p>
        <h3>${ask}</h3>
        <p>${effect}</p>
      </div>
      <div class="wh-cta">
        <button type="button" class="btn btn-primary" data-wh="chase">${tr('Review delivery', '复核到货方案')} <span aria-hidden="true">→</span></button>
        ${link('shipment', source, `data-id="${esc(line.shipmentLineId)}"`)}
      </div>
    </div>`;
}

function blockedQueue({ blockedOrders, dispatch }) {
  const rows = blockedOrders.slice(0, 3);
  return `
    <section class="wh-card wh-orders" aria-labelledby="wh-queue">
      <div class="wh-heading">
        <h3 id="wh-queue">${tr('Earliest blocked orders', '最早受阻的订单')}</h3>
        ${rows.length ? link('blocked', tr(`View all ${count(dispatch.blocked)}`, `查看全部 ${count(dispatch.blocked)} 单`)) : ''}
      </div>
      ${!rows.length ? `<p>${tr('All due orders are covered.', '应发订单均可履约。')}</p>` : `
        <div class="wh-row wh-columns" aria-hidden="true">
          <span>${tr('Customer', '客户')}</span><span>${tr('Promised', '承诺发货')}</span><span>${tr('Short at pick', '拣货缺口')}</span>
        </div>
        ${rows.map(row => `
          <button class="wh-row" type="button" data-wh="order" data-id="${esc(row.orderId)}">
            <span class="wh-customer"><span class="wh-rank">#${count(row.rank)}</span> ${esc(row.customerName)}</span>
            <span class="wh-date">${date(row.committedShipDate)}</span>
            <span class="wh-items">${row.shortages.map(gap => `${count(gap.quantity)} × ${sku(gap)}`).join('<br>')}</span>
            <span class="wh-arrow" aria-hidden="true">›</span>
          </button>`).join('')}`}
    </section>`;
}

function holdImpact({ receiptReady, ready, lost, gained }) {
  if (!lost.length && !gained.length) {
    return tr(`<b>${count(ready)} still ready</b> · same orders`, `<b>仍可履约 ${count(ready)} 单</b> · 名单不变`);
  }
  const changes = gained.length
    ? tr(`${count(lost.length)} displaced, ${count(gained.length)} newly covered`,
        `${count(lost.length)} 单失去覆盖，新增覆盖 ${count(gained.length)} 单`)
    : tr(`${count(lost.length)} ${lost.length === 1 ? 'order loses' : 'orders lose'} coverage`,
        `${count(lost.length)} 单失去覆盖`);
  return `<b>${count(receiptReady)} → ${count(ready)} ${tr('ready', '单可履约')}</b> · ${changes}`;
}

function quality(weather, failed, preview, resume) {
  const observation = weather?.observations?.at(-1);
  const high = weather?.state === 'high';
  const tone = high || weather?.state === 'awaitingSecondObservation'
    ? 'wh-high' : weather?.state === 'belowThreshold' ? '' : 'wh-unknown';
  const value = observation?.humidity == null ? '—' : `${formatNumber(observation.humidity)}%`;
  const basis = {
    demo: tr('Synthetic replay', '模拟回放'),
    recorded: tr('Recorded NWS', 'NWS 历史观测'),
    live: tr('Live NWS', 'NWS 实时观测'),
  }[weather?.mode] || '';
  const labels = {
    high: tr('Check indoor humidity and inspect the gingerbread.', '复核仓内湿度并检查姜饼。'),
    awaitingSecondObservation: tr('One high reading. Check the next observation before escalating.', '仅一次高湿观测，等待复测再决定是否升级。'),
    belowThreshold: tr('Below the outdoor alert threshold.', '室外湿度低于告警阈值。'),
    stale: tr('Outdated reading. Check conditions on site.', '观测已过期，请现场核实。'),
    missing: tr('No reading. Check conditions on site.', '缺少观测，请现场核实。'),
  };
  const instruction = failed ? tr('Weather unavailable. Check conditions on site.', '无法读取天气，请现场核实。')
    : !weather ? tr('Checking outdoor humidity…', '正在核对室外湿度…')
    : labels[weather.state] || tr('Check the latest observation.', '请核实最新观测。');
  const issue = weather?.issueId && weather?.issueState === 'linked';
  return `
    <div class="wh-heading">
      <h3 id="wh-quality">${tr('Quality check', '质量巡检')}</h3>
      ${link('humidity', issue ? tr('View SCO issue', '查看 SCO 事项') : tr('Humidity &amp; alerts', '湿度与告警'), `data-id="${esc(issue ? weather.issueId : '')}"`)}
    </div>
    <div class="wh-condition">
      <div class="wh-rh ${tone}"><strong>${failed ? '—' : value}</strong> ${tr('outdoor RH', '室外湿度')}</div>
      <span>${basis}</span>
    </div>
    <strong class="wh-instruction">${instruction}</strong>
    ${high ? `<p>${tr('Outdoor humidity alone cannot confirm a defect.', '仅凭室外湿度无法判定产品缺陷。')}</p>` : ''}
    ${failed ? link('retry-weather', tr('Retry weather', '重试天气观测')) : ''}
    ${preview ? `
      <div class="wh-if">
        <div>
          <span>${tr('If QC holds the gingerbread lot after delivery', '若到货后质检暂扣该批姜饼')}</span>
          <div>${holdImpact(preview)}</div>
          ${resume ? `<p>${tr(`Based on the recommended ${count(preview.quantity)} units. Your edits are preserved.`,
            `此处按建议量 ${count(preview.quantity)} 件试算，已保留手动调整。`)}</p>` : ''}
        </div>
        ${link('joint', resume ? tr('Resume edited plan', '继续已调整的方案') : tr('Open joint plan', '查看联合决策'))}
      </div>` : ''}
  `;
}

function shelfLife({ stock, context }) {
  const eligible = stock.ELIGIBLE_BACKUP ?? 0;
  const short = (stock.EXCLUDED_DAY_21 ?? 0) + (stock.EXCLUDED_SHORT_SHELF_LIFE ?? 0);
  const expired = stock.EXCLUDED_EXPIRED ?? 0;
  const empty = stock.SKIPPED_ZERO_QTY ?? 0;
  const total = eligible + short + expired + empty;
  const cutoff = date(addCalendarDays(context.pickDay, 21));
  const excluded = short + expired;
  const groups = [
    ['eligible', eligible, tr('Eligible', '可用')],
    ['short', short, tr('≤ 21 days', '剩余 ≤ 21 天')],
    ['expired', expired, tr('Expired', '已过期')],
    ['empty', empty, tr('Empty', '空批次')],
  ];
  return `
    <section class="wh-card wh-life" aria-labelledby="wh-stock">
      <div class="wh-heading">
        <h3 id="wh-stock">${tr('Inventory shelf life', '库存保质期')}</h3>
        ${link('fefo', tr('Gingerbread lots', '核查姜饼批次'))}
      </div>
      <div class="wh-stat">
        <strong>${count(eligible)}<small> / ${count(total)}</small></strong>
        <span>${tr(`lots eligible · expiry after ${cutoff}`, `批次可用 · 到期日须晚于 ${cutoff}`)}</span>
      </div>
      <div class="wh-bar" aria-hidden="true">${groups.map(([key, n]) => n
        ? `<i class="wh-${key}" style="flex:${Number(n)}"></i>` : '').join('')}</div>
      <div class="wh-key">${groups.map(([key, n, label]) => `
        <span title="${formatPct(n, total)}"><i class="wh-${key}" aria-hidden="true"></i>${label} <b>${count(n)}</b></span>`).join('')}</div>
      <p class="wh-excluded">${tr(
        `${count(excluded)} of ${count(total)} lots (${formatPct(excluded, total)}) expired or have 21 days or less left.`,
        `${count(total)} 个批次中 ${count(excluded)} 个已过期或剩余不超过 21 天（${formatPct(excluded, total)}）。`)}</p>
    </section>`;
}

function deliveries({ supplierOtd: m, context }) {
  return `
    <section class="wh-card wh-suppliers" aria-labelledby="wh-otd">
      <div class="wh-heading">
        <h3 id="wh-otd">${tr('Supplier deliveries', '供应商交付')}</h3>
        ${link('suppliers', tr('View suppliers', '查看供应商'))}
      </div>
      <div class="wh-stat">
        <strong>${formatPct(m.onTime, m.delivered)}</strong>
        <span>${tr(`on time · ${count(m.onTime)} of ${count(m.delivered)} delivered shipments`,
          `按承诺日期准时交付 · 已交付 ${count(m.delivered)} 票中 ${count(m.onTime)} 票准时`)}</span>
      </div>
      <div class="wh-transit">
        <span>${tr(`<b>${count(m.etaPastSnapshot)} of ${count(m.inTransit)}</b> in transit past ETA`,
          `在途 ${count(m.inTransit)} 票中 <b>${count(m.etaPastSnapshot)} 票</b> 已超过预计到货日`)}</span>
        <span>${tr(`As of ${date(context.snapshotDate)}`, `截至 ${date(context.snapshotDate)}`)}</span>
      </div>
      <p class="wh-excluded">${tr('In-transit shipments are excluded from the on-time rate.', '在途货运不计入已交付准时率。')}</p>
    </section>`;
}

function references({ stock, references: refs, context }) {
  const issues = stock.activeIssues;
  return `
    <footer class="wh-footer">
      <details class="wh-references">
        <summary>${tr('Planning references &amp; data sources', '计划参考与数据来源')}</summary>
        <div>
          <p>${tr(`${count(refs.forecastRows)} forecast rows and ${count(refs.thresholdRows)} reorder thresholds are excluded from order demand and available stock.`,
            `${count(refs.forecastRows)} 条预测与 ${count(refs.thresholdRows)} 条补货阈值不计入订单需求和可用库存。`)}</p>
          <p>${tr('Frozen ERP snapshot', 'ERP 冻结快照')} · ${esc(context.snapshotDate)} · ${esc(context.warehouseId)}
            ${issues == null ? '' : tr(` · ${count(issues)} active SCO issue${issues === 1 ? '' : 's'} in total`, ` · SCO 共 ${count(issues)} 个活动事项`)}</p>
          <code>${esc(context.ruleVersion)} · ${esc(context.datasetVersion)}</code>
        </div>
      </details>
      <button type="button" class="btn btn-secondary" data-wh="sco">${tr('Verify in SCO', '核验 SCO')}</button>
    </footer>`;
}

export function createOverviewView({ panel, signals, openView, openSco, retryChase, retryWeather }) {
  let data = null;
  let selectedDay;
  let version = 0;
  let lastAdvice, lastChecks;

  function renderSignals() {
    if (!data) return;
    const { partner, partnerError, weather, weatherError, mode, resume } = signals();
    const current = partner?.scenario?.weatherMode === mode
      && ['datasetVersion', 'snapshotDate', 'pickDay', 'warehouseId', 'ruleVersion']
        .every(key => partner.context?.[key] === data.context[key]);
    const chase = current ? partner.decisions.find(row => row.id === 'candy-canes') : null;
    const next = panel.querySelector('.wh-next');
    const qualityPanel = panel.querySelector('.wh-quality');
    const advice = followUp(data, chase, partnerError || (partner && !chase));
    const checks = quality(weather?.mode === mode ? weather : null, weatherError, chase?.receipt.withHold, resume);
    // Let slower signal requests finish without replacing unrelated controls or order rows.
    if (lastAdvice !== advice) next.innerHTML = advice;
    if (lastChecks !== checks) {
      const focused = qualityPanel.contains(document.activeElement) ? document.activeElement.dataset.wh : null;
      qualityPanel.innerHTML = checks;
      if (focused) qualityPanel.querySelector(`[data-wh="${focused}"]`)?.focus({ preventScroll: true });
    }
    lastAdvice = advice;
    lastChecks = checks;
  }

  function render() {
    if (!data) return;
    const expanded = panel.querySelector('details')?.open;
    panel.innerHTML = `
      <div class="wh-layout">
        ${readiness(data)}
        ${blockedQueue(data)}
        <section class="wh-card wh-quality" aria-labelledby="wh-quality" aria-live="polite"></section>
        ${shelfLife(data)}
        ${deliveries(data)}
        ${references(data)}
      </div>`;
    lastAdvice = lastChecks = null;
    if (expanded) panel.querySelector('details').open = true;
    renderSignals();
  }

  async function load(pickDay) {
    const request = ++version;
    selectedDay = pickDay;
    data = null;
    panel.innerHTML = renderSkeletonCards(4);
    panel.setAttribute('aria-busy', 'true');
    try {
      const result = await fetchWarehouseOverview({ pickDay });
      if (request !== version) return;
      if (result.context?.pickDay !== pickDay || result.blockedOrders?.length !== result.dispatch?.blocked
        || !Array.isArray(result.bottlenecks)) throw new Error(tr('Reload the current warehouse snapshot.', '请重新载入当前仓库快照。'));
      data = result;
      render();
    } catch (error) {
      if (request !== version || isAbortError(error)) return;
      data = null;
      panel.innerHTML = renderErrorBanner({ title: 'Failed to load Warehouse Overview', error, retryAction: 'overview' });
    } finally {
      if (request === version) panel.removeAttribute('aria-busy');
    }
  }

  panel.addEventListener('click', event => {
    if (event.target.closest('[data-retry-action="overview"]')) return load(selectedDay);
    const button = event.target.closest('[data-wh]');
    if (!data || !button) return;
    const { wh, id } = button.dataset;
    const { partner } = signals();
    const lot = partner?.decisions.find(row => row.id === 'gingerbread-hold')?.lot;
    switch (wh) {
      case 'dispatch': return openView('dispatch', { filter: 'all' });
      case 'blocked': return openView('dispatch', { filter: 'blocked' });
      case 'order': return openView('dispatch', { order: id });
      case 'chase': return openView('brief', { decision: 'candy-canes', tab: 'decision' });
      case 'shipment': {
        const line = partner?.decisions.find(row => row.id === 'candy-canes')?.line;
        if (id === line?.shipmentLineId) openView('suppliers', { basis: 'committed', supplier: line.supplierId, shipment: line.shipmentId, line: id });
        return;
      }
      case 'humidity': return openView('humidity', id ? { issue: id } : {});
      case 'joint': return openView('brief', { tab: 'joint' });
      case 'fefo': return openView('fefo', { item: lot?.itemId || 'PART004', lot: lot?.lotId });
      case 'suppliers': return openView('suppliers', { basis: 'committed' });
      case 'sco': return openSco(button);
      case 'retry-chase': return retryChase();
      case 'retry-weather': return retryWeather();
    }
  });
  document.addEventListener('desk-language', render);
  return { load, renderSignals };
}
