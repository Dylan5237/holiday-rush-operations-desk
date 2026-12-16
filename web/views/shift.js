import { escapeHtml as esc, copyText } from '../format.js';
import { shiftSession } from './shift-session.js';

export function createShiftReview({ tr, advanceNotice, refresh, current, restore, host }) {
  const session = shiftSession();
  const site = session.secure;
  let enabled = false, record = null, waiting = false, needsCheck = false;
  let checkedUntil = 0, accessLost = false, exhausted = false;
  let mode = '', error = '', message = '', manual = '', timer = null, checks = 0, generation = 0;
  session.discover().then(value => {
    enabled = value;
    if (enabled && current()) refresh();
  }).catch(() => {}); // The ordinary desk is usable with no handover service.

  function shortcut() {
    if (!enabled) return '';
    return `<button class="btn btn-secondary btn-sm" type="button" data-jact="review" aria-controls="jp-shift">
      ${tr('SCO review ↓','SCO 复核 ↓')}</button>`;
  }

  function localTime(when) {
    return new Date(when).toLocaleString(document.documentElement.lang, {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
    });
  }

  const button = (name, text, main = false) =>
    `<button type="button" class="btn btn-${main ? 'primary' : 'secondary'} btn-sm" data-shift="${name}" ${waiting ? 'disabled' : ''}>${text}</button>`;

  function nextShift(r) {
    const plan = r.minimum.plan, displaced = plan.displaced;
    const check = (line, qty) => qty ? `<li><b>${esc(line.supplierName)} · ${qty} × ${esc(line.itemName)}</b>
      · ${tr('Confirm by', '确认到货截止日')} ${esc(line.availableDate)} · ${tr('expiry after', '到期日须晚于')} ${r.cutoff}
      ${advanceNotice(line)}
      <code class="jp-native-id">${esc(line.lineId)}</code></li>` : '';
    const names = displaced.slice(0, 2).map(k => `#${r.orders[k].rank} ${esc(r.orders[k].customerName)}`).join(' · ');
    return `<section class="jp-next">
      <h3>${tr('Next shift · still to verify', '下一班仍需核验')}</h3>
      <p>${tr('Covered orders', '覆盖订单')} ·
        <button class="jp-link" data-jlist="retained">${plan.retained.length} ${tr('retained','继续覆盖')}</button> +
        <button class="jp-link" data-jlist="entered">${plan.entered.length} ${tr('entering','新进入')}</button> =
        <button class="jp-link" data-jlist="plan">${plan.ready} ${tr('total','单')}</button>
      </p>
      <ol>
        ${check(r.receipt, r.receipt.usable)}${check(r.relief, r.minimum.quantity)}
        <li>${tr('Inspect indoor humidity and lot condition. No lot has been placed on hold.',
          '检查室内湿度和实物状态。尚未实际暂扣任何批次。')}
          ${r.hold ? `<span>${esc(r.hold.itemName)} × ${r.hold.quantity} · ${tr('Lot','批次')} ${esc(r.hold.lotId.slice(0,8))}</span>
          <code class="jp-native-id">${esc(r.hold.lotId)}</code>` : ''}</li>
        ${displaced.length ? `<li><button class="jp-link" data-jlist="displaced">
          ${tr('Review displaced orders', '复核退出订单')} (${displaced.length}) ↗</button> · ${names}</li>` : ''}
      </ol>
      <small>${tr('Only valid for these assumptions. Recalculate after a change. No order was released.',
        '仅适用于这组条件。条件变更后请重新计算，尚未放行任何订单。')}</small>
    </section>`;
  }

  function welcome(allowed) {
    const transfer = site && mode === 'transfer';
    const label = transfer ? tr('Owner recovery code', '负责人恢复码') : tr('Read-only handover code','只读交接码');
    return `<div class="jp-shift-actions">
      ${exhausted ? `<strong class="jp-capacity" role="status">${esc(explain('SHIFT_LIMIT'))}</strong>` : allowed ? button('start',tr('Run in SCO','在 SCO 中复算'),true) :
        `<span>${tr('Choose a feasible plan in Synthetic replay to run SCO.', '请选择合成回放中的可行方案。')}</span>`}
      <input type="password" autocomplete="off" spellcheck="false" data-shift-key placeholder="${label}" aria-label="${label}" maxlength="80">
      ${button('recover',transfer ? tr('Take over','接管演练') : tr('Open read-only handover','打开只读交接'))}
    </div>
    ${site ? `<div class="jp-transfer">
      <small>${transfer ? tr('Taking over ends access on the previous device and cancels earlier reader access.',
        '接管后，原设备和此前的接班人都将失去访问权。') :
        tr('One exercise per tab. Save an owner recovery code before closing the tab.', '每个标签页独立演练。关闭前请保存负责人恢复码。')}</small>
      <button type="button" class="jp-link" data-shift="toggle" ${waiting ? 'disabled' : ''}>
        ${transfer ? tr('Use read-only code','改用只读交接码') : tr('Resume as owner','恢复负责人身份')}</button>
    </div>` : ''}`;
  }

  function actions(owner, same, matching, state, selected) {
    const inactive = ['withdrawn','stale'].includes(state);
    const approved = state === 'confirmed';
    const usable = same && (state === 'ready' || approved);
    const controls = [
      state !== 'withdrawn' && button('check',tr('Check status','刷新状态')),
      owner && same && selected && state === 'ready' && button('confirm',tr(`Confirm +${selected.extra} for next shift`, `确认追加 ${selected.extra} 份并交接`),true),
      owner && same && approved && button('copy',tr('Copy read-only code','复制只读交接码'),site),
      !owner && same && approved && `<span>${tr('Read only · recheck status before using', '只读 · 使用前请刷新状态')}</span>`,
      !matching && (approved || state === 'ready') && button('restore',tr('Restore saved inputs','恢复已保存的条件')),
      site && owner && (usable || (same && state === 'pending')) && button('move',tr('Move to another device','换设备')),
      owner && record?.decisionId && state !== 'withdrawn' && button('withdraw',tr('Withdraw handover','撤回交接')),
      ((!owner && record) || state === 'withdrawn' || (!site && (inactive || !record)) || accessLost) &&
        button('leave',tr('Leave exercise','退出演练')),
    ].filter(Boolean).join('');
    const note = mode === 'move' ? tr('Keep this one-use code private. It gives the holder control for the rest of this exercise.',
      '请私下保管一次性恢复码。持码人可接管本次演练直至到期。') :
      mode === 'withdraw' ? tr('This ends access for the next shift. It cannot be undone.',
        '撤回将终止下一班的访问权限，无法撤销。') : '';
    return `<div class="jp-shift-actions">${controls}</div>
      ${site && note ? `<div class="jp-shift-actions jp-confirm" role="group" aria-label="${note}">
        <span>${note}</span>
        ${mode === 'move' ? button('recovery',tr('Copy owner code','复制负责人恢复码'),true) :
          button('end',tr('Confirm withdrawal','确认撤回'))}
        ${button('cancel',tr('Cancel','取消'))}
      </div>` : ''}
      ${site && usable && owner && approved ?
        `<small>${tr('Each new read-only code replaces the previous reader and invitation.',
          '每次生成只读交接码都会取消上一次的接班人权限和交接码。')}</small>` : ''}`;
  }

  function risk(r) {
    const plan = r.minimum.plan;
    const lost = plan.lostOverdue.length ? plan.lostOverdue : plan.displaced;
    if (!lost.length) return '';
    const first = r.orders[lost[0]];
    const name = `#${first.rank} ${esc(first.customerName)}`;
    return `<p class="jp-warning">
      ${plan.lostOverdue.length ? tr('This plan drops overdue commitments.', '此方案会失去原已覆盖的逾期承诺。') :
        tr('The recommendation would displace a current order.', '推荐方案会使当前覆盖的订单退出。')}
      <button class="jp-link is-risk" data-jlist="${plan.lostOverdue.length ? 'overdueLost' : 'displaced'}">
        ${name}${lost.length > 1 ? ` +${lost.length-1}` : ''} ↗</button>
    </p>`;
  }

  function proof(r) {
    if (!record.nativeProof) return '';
    const lower = record.nativeProof.atOneLess;
    const reason = !lower ? tr('No extra supply needed. Zero is the lower bound.', '无需追加补货，零份已是下界。') :
      lower.locksFeasible ?
        tr(`With +${lower.quantity}, SCO can cover at most ${lower.bestReady} of the ${r.scenario.target} required.`,
          `少补一份（+${lower.quantity}），SCO 最多覆盖 ${lower.bestReady} 单，达不到 ${r.scenario.target} 单目标。`) :
        tr(`With +${lower.quantity}, SCO cannot keep all protected orders.`,
          `少补一份（+${lower.quantity}），SCO 无法保留全部受保护订单。`);
    return `<div class="jp-native-proof">
      <b>${tr('Why this minimum?', '为什么这是最低补货量？')}</b> ${reason}
      ${lower ? `<code class="jp-native-id">${tr('Rejected snapshot','未通过的快照')} · ${esc(lower.snapshotId)}</code>` : ''}
    </div>`;
  }

  function html(r) {
    if (!enabled) return '';
    const owner = session.isOwner(record);
    const state = record?.state;
    const matching = record?.decisionId === r.decisionId;
    const same = matching && !needsCheck && !(site && waiting);
    const pending = state === 'pending';
    const final = state === 'confirmed';
    const stale = record && !same && !['withdrawn','stale'].includes(state);
    const allowed = r.minimum.feasible && r.scenario.weatherMode === 'demo';
    const selected = record?.options?.find(row => row.snapshotId === record.snapshotId);
    return `<section id="jp-shift" class="jp-shift" tabindex="-1" aria-busy="${waiting}" aria-labelledby="jp-shift-title">
      <div class="jp-subhead"><h3 id="jp-shift-title">${tr('SCO Scenario Analysis','SCO 原生情景分析')}</h3>
        <span class="jp-tag">${site ? tr('Isolated rehearsal', '隔离演练') : tr('Private local rehearsal', '本机私有演练')}</span></div>
      ${!record || (same && state === 'ready') ? `<p>${tr('SCO compares separate snapshots. Confirmation saves a handover only. The inspection issue stays open.',
        '在 SCO 独立快照中比较追加数量。确认仅保存交接决策，现场检查事项保持开放。')}</p>` : ''}
      ${record?.expiresAt ? `<div class="jp-access"><b>${owner ? tr('Owner','负责人') : tr('Read only','只读')}</b> ·
        ${tr('Access ends','权限到期')} ${esc(localTime(record.expiresAt))}</div>` : ''}
      ${!session.bound() ? welcome(allowed) : ''}
      ${record ? `<div class="jp-shift-state" role="status">
        <strong class="jp-state-title${stale || ['withdrawn','stale'].includes(state) ? ' is-warning' : ''}">${site && waiting ? tr('Checking SCO…', '正在核对 SCO…') :
        state === 'withdrawn' ? tr('Withdrawn. This handover cannot be used.', '已撤回，原交接记录已失效。') :
        state === 'stale' ? tr('The source data or inspection changed. Recheck first.', '数据或事项状态已变化，需重新核对。') :
        stale && matching ? tr('Check SCO again before using this handover.', '请刷新 SCO 状态后再使用这份交接。') :
        stale ? tr('Different inputs. This plan is unapproved. Restore the saved inputs or explore changes in a new tab.',
          '条件已变，当前方案未获确认。若要保留原交接，请在新标签页中设置新条件并复核。') :
        pending ? tr('Queued in SCO. You can review the plan while you wait. Keep this tab open.',
          '已进入 SCO 队列，等待期间可继续查看方案。请保留当前标签页。') :
        final ? tr('Confirmed for handover · inspection still pending', '已确认交接 · 现场检查仍待完成') :
        state === 'ready' ? tr('Ready for your review · no changes made to ERP', '可人工复核 · 业务数据未变更') :
        tr('SCO did not verify the plan. Confirmation blocked.', '原生核验未通过，禁止确认。')}</strong>
        ${record.runId && same ? `<div class="jp-records">
          <span>${esc(record.nativeStatus)} · ${tr('Pick day','拣货日')} ${esc(record.scenario.context.pickDay)} · ${esc(record.decisionId.slice(0,10))}</span>
          <label><input type="checkbox" data-jaudit> ${tr('Show SCO record IDs', '显示 SCO 记录编号')}</label>
          <code class="jp-native-id">SCO ${esc(record.runId)} · ${esc(record.decisionId)}</code>
        </div>` : ''}
        ${same && pending ? `<p>${tr(
          `Checking ${r.locked.length} protected orders and a target of ${r.scenario.target}. Testing +${r.minimum.quantity} and the lower bound in separate snapshots.`,
          `本次保护 ${r.locked.length} 单，目标 ${r.scenario.target} 单。SCO 正在独立快照中核验追加 ${r.minimum.quantity} 份的方案及其下界。`)}</p>` : ''}
        ${same && selected && (final || state === 'ready') ? `<div class="jp-native-options">${[...record.options].sort((a,b) => a.extra-b.extra).map(o =>
          `<div class="${o===selected ? 'recommended' : ''}">
          <strong>${o===selected ? (record.selection === 'sole' ? tr('Only feasible tested option', '参评方案中唯一可行') : tr('SCO recommendation','SCO 推荐'))
            : o.rule === 'HR2Preserve' ? tr('Keep every current order','保留当前覆盖的每一单') : tr('Highest coverage','最高履约量')}</strong>
          <b>+${o.extra} → ${o.ready} / ${r.due}</b>
          <small>${tr('Displaced', '退出')} ${o.displaced} · ${tr('Overdue lost', '逾期失保')} ${o.lateLost}</small>
          <code class="jp-native-id">${esc(o.rule)} · ${esc(o.snapshotId)}</code></div>`).join('')}</div>
          ${proof(r)}
          ${!final && r.receipt.usable ? advanceNotice(r.receipt, true) : ''}
          ${!final && r.minimum.quantity ? advanceNotice(r.relief, true) : ''}
          ${state === 'ready' || r.minimum.plan.lostOverdue.length ? risk(r) : ''}
          <small>${tr('Order IDs matched · Inspection issue open', '订单名单一致 · 检查事项保持开放')}
            ${record.confirmedAt ? ` · ${tr('Confirmed', '确认于')} ${esc(localTime(record.confirmedAt))}` : ''}</small>
          <code class="jp-native-id">${esc(record.issueId)} · ${tr('Open','开放')} ${esc(record.confirmedAt || '')}</code>
          ${final && record.approval ? nextShift(r) : ''}` : ''}
      </div>` : ''}
      ${session.bound() ? actions(owner,same,matching,state,selected) : ''}
      ${waiting && !record ? `<span role="status">${tr('Checking SCO…','正在核对 SCO…')}</span>` : ''}
      ${message ? `<p role="status" class="jp-shift-message">${esc(message)}</p>` : ''}
      ${manual && same ? `<input class="jp-code" readonly autocomplete="off" aria-label="${tr('Select and copy code','选中并复制交接码')}">` : ''}
      ${error ? `<p role="alert" class="jp-warning">${esc(error)}</p>` : ''}
    </section>`;
  }

  function explain(code, retryAt) {
    if (code === 'SHIFT_QUEUE') return tr('SCO is busy. No run was added. Try again later or use the joint plan now.',
      'SCO 队列已满，本次未提交。可稍后再试，或直接使用当前联合测算。');
    if (code === 'SHIFT_RATE' && Number.isFinite(retryAt)) {
      const local = new Date(retryAt).toLocaleTimeString(tr('en-GB','zh-CN'), {
        hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZoneName:'short',
      });
      return tr(`Temporary request limit. Try again at ${local}.`, `请求暂时受限，请于 ${local} 重试。`);
    }
    if (code === 'SHIFT_RATE') return tr('Temporary request limit. Please try again shortly.',
      '请求暂时受限，请稍后重试。');
    if (code === 'SHIFT_LIMIT') return tr('Native analysis limit reached. Joint planning remains available.',
      '本实例的原生分析名额已用完，仍可使用联合决策。');
    if (code === 'CONFLICT' || code === 'STALE_DECISION' || code === 'WITHDRAWN') {
      return tr('The decision or access changed. Check status before continuing.', '决策或权限已变化，请先刷新状态。');
    }
    if (code === 'SHIFT_DENIED' || code === 'NO_EXERCISE') {
      return tr('Access expired, was replaced, or the code is invalid.', '权限已到期、已转移，或交接码无效。');
    }
    if (code === 'NOT_READY') return tr('The comparison is still pending.', 'SCO 仍在复核，请稍后刷新。');
    return tr('Could not verify SCO. Check status before retrying. Joint planning is still available.',
      '暂时无法核验 SCO，请先刷新状态再重试。联合测算仍可使用。');
  }

  function pause() {
    clearTimeout(timer);
    generation++;
    mode = manual = message = error = '';
    if (site && record) needsCheck = true;
  }

  function schedule() {
    clearTimeout(timer);
    if (!site || !record || !current() || needsCheck || !host.classList.contains('jp-active')) return;
    const interval = [8000,12000,15000,20000,20000,25000,30000,30000][checks];
    // Opening and cancelling a dialog must never extend an old verification.
    const timeLeft = Math.min(checkedUntil - performance.now(), Date.parse(record.expiresAt) - Date.now());
    if (!mode && record.state === 'pending' && interval && timeLeft > interval) {
      timer = setTimeout(() => {
        checks++;
        if (!mode && !document.hidden && !waiting) handle('check',true);
      },interval);
    } else if (['ready','pending','confirmed'].includes(record.state)) {
      // Limit the time a disconnected or backgrounded tab can display a previous approval.
      timer = setTimeout(() => { pause(); refresh(); },Math.max(0,timeLeft));
    }
  }

  function restoreCode() {
    // A language change rebuilds the DOM. Keep the code out of HTML and web storage.
    const field = host.querySelector('.jp-code');
    if (manual && field) field.value = manual;
  }

  function repaint(focus = false) {
    if (!current()) return; // Never replace an input while it is being edited.
    refresh();
    const field = host.querySelector('.jp-code');
    if (manual && field) {
      field.select();
    } else if (focus) {
      const target = mode === 'transfer' ? '[data-shift-key]' : ['move','withdraw'].includes(mode) ?
        '.jp-confirm button' : '.jp-shift';
      host.querySelector(target)?.focus({ preventScroll:true });
      host.querySelector('.jp-shift')?.scrollIntoView({ block:'nearest' });
    }
  }

  async function deliver(ticket, until, owner, turn) {
    const copied = await copyText(ticket);
    if (generation !== turn) return;
    if (!copied) manual = ticket;
    const kind = owner ? tr('Owner recovery code','负责人恢复码') : tr('Read-only code','只读交接码');
    const hint = copied ? tr('copied','已复制') : tr('select and copy below','请在下方选中并复制');
    message = `${kind} · ${hint}`;
    if (until) message += ` · ${tr('Use once by','仅限使用一次，有效至')} ${localTime(until)}`;
    message += owner ? tr('. Keep it private.', '。请勿分享。') : tr('. Give it only to the next shift.', '。请仅交给下一班。');
  }

  async function handle(op, automatic = false) {
    const result = current();
    if (!result || !enabled || waiting) return;
    const turn = ++generation;
    const transfer = mode === 'transfer';
    manual = message = error = '';
    if (op === 'toggle' || op === 'move' || op === 'cancel' || (site && op === 'withdraw')) {
      mode = op === 'toggle' ? (transfer ? '' : 'transfer') : op === 'cancel' ? '' : op;
      repaint(true);
      schedule();
      return;
    }
    clearTimeout(timer);
    mode = '';
    const action = { recover: transfer ? 'takeover' : 'read', restore:'check', copy:site ? 'invite' : 'check', end:'withdraw' }[op] || op;
    const body = { action };
    if (op === 'recover') {
      body.ticket = host.querySelector('[data-shift-key]').value.trim();
      const pattern = !site ? /^read_[0-9a-f]{64}$/ : transfer ? /^HR-O-[a-zA-Z0-9_-]{32}$/ : /^HR-R-[a-zA-Z0-9_-]{32}$/;
      if (!pattern.test(body.ticket)) {
        mode = transfer ? 'transfer' : '';
        error = transfer ? tr('Enter an owner recovery code.', '请输入负责人恢复码。') :
          tr('Enter a read-only code.', '请输入只读交接码。');
        return repaint(true);
      }
    }
    if (['confirm','invite','recovery'].includes(action) && (needsCheck || record?.decisionId !== result.decisionId)) return;
    if (['start','confirm'].includes(action)) Object.assign(body,{ decisionId:result.decisionId, scenario:result.scenario });
    if (action === 'confirm') Object.assign(body,{ version:record.version, snapshotId:record.snapshotId });
    if (['withdraw','invite','recovery'].includes(action)) {
      if (!record?.decisionId) return;
      Object.assign(body,{ version:record.version, decisionId:record.decisionId });
      if (action !== 'withdraw') body.accessVersion = record.accessVersion;
    }
    if (action === 'start') checks = 0;
    waiting = true;
    repaint();
    try {
      const data = await session.request(body);
      const ticket = data?.ticket || data?.readKey;
      if (data) { delete data.ticket; delete data.readKey; }
      accessLost = false;
      record = data;
      checkedUntil = performance.now() + 60000;
      needsCheck = generation !== turn || current()?.decisionId !== result.decisionId;
      if (needsCheck || !record) return;
      if (op === 'restore' && ['ready','confirmed'].includes(record.state)) {
        await restore(record);
        needsCheck = current()?.decisionId !== record.decisionId;
      } else if (['copy','recovery'].includes(op) && ticket && record.decisionId === result.decisionId) {
        await deliver(ticket,record.validUntil,op === 'recovery',turn);
      }
    } catch (err) {
      // A failed sign-out cannot restore a grant the server already revoked.
      if (site && err.status === 403 && err.message === 'SHIFT_DENIED') accessLost = true;
      if (!site || accessLost) record = null;
      // A lost reply is not a sign-out. Hide the evidence until a fresh server check.
      if (site) needsCheck = true;
      if (generation === turn) {
        if (op === 'start' && err.message === 'SHIFT_LIMIT') exhausted = true;
        else error = op === 'restore' && !err.status ? err.message : explain(err.message, err.retryAt);
        if (transfer) mode = 'transfer';
      }
    } finally {
      waiting = false;
      repaint(!automatic && generation === turn);
      schedule();
    }
  }

  function invalidate(id) {
    if (record?.decisionId === id || site) {
      pause();
      needsCheck = true;
    }
  }
  if (site) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (record || waiting)) { pause(); repaint(); }
    });
    window.addEventListener('pagehide',pause);
    window.addEventListener('pageshow',event => { if (event.persisted) repaint(); });
  }
  return { html, handle, invalidate, shortcut, pause, restoreCode };
}
