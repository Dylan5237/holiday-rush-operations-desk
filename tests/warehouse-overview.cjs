'use strict';
// The same isolated-origin and no-model network guard as joint-plan.cjs.
const assert = require('node:assert/strict');
const { launch, desk, root, note, errors, site } = require('./joint-plan.cjs');

async function warehouse(browser) {
  const { ctx, page, at, text, click, result, edit } = await desk(browser, 1366, 768);
  const button = name => '[data-wh="' + name + '"]';
  const home = async () => {
    await click('[data-view="overview"]');
    await at('.wh-if').waitFor();
  };
  const pick = day => page.selectOption('#ctx-pick-day', '2026-12-' + day);
  const chooseWeather = mode => page.selectOption('#ctx-weather-mode', mode);
  const check = async (sel, content) => {
    await page.waitForFunction(([selector, expected]) =>
      document.querySelector(selector)?.innerText.includes(expected), [sel, content]);
  };
  const fit = async (width, height) => {
    await page.setViewportSize({width, height});
    const layout = await at('.wh-layout').evaluate(el => {
      const panel = el.closest('.view-panel');
      const ring = el.querySelector('.wh-ring span');
      return {
        fits: el.scrollWidth <= panel.clientWidth + 1 && [...el.querySelectorAll('.wh-card, button')]
          .every(x => x.scrollWidth <= x.clientWidth + 1),
        ringHeight: ring.clientHeight / parseFloat(getComputedStyle(ring).lineHeight),
        bottom: el.querySelector('.wh-suppliers').getBoundingClientRect().bottom,
      };
    });
    assert.ok(layout.fits && layout.ringHeight < 1.2, width + ' ' + JSON.stringify(layout));
    if (width >= 1366) assert.ok(layout.bottom <= height, JSON.stringify(layout));
  };

  try {
    const health = page.waitForResponse(r => r.url().endsWith('/health'));
    const baseline = page.waitForResponse(r => r.url().includes('/warehouse/overview?'));
    const partner = page.waitForResponse(r => r.url().includes('/partner/today?'));
    await page.goto(root);
    await at('[data-view="overview"][aria-current="page"]').waitFor();
    assert.equal(new URL(page.url()).hash, '#/overview');
    const report = await (await baseline).json();
    const data = await (await partner).json();
    const gateway = (await health).headers()['x-hr-local-gateway'];
    await check('.wh-if', '140 → 131');
    await check('.wh-condition', '88%');
    assert.match(await text('.wh-ring'), /117\s*of 140 ready/);
    assert.match(await text('.wh-next'), /Cocoa Ridge Chocolatiers for 50 units/);
    assert.match(await text('.wh-next'), /4 of 10 lines past ETA/);
    assert.match(await text('.wh-next'), /If 50 eligible units arrive by Dec 14, all 140 orders can be filled before any hold/);
    assert.match(await text('.wh-if'), /9 orders lose coverage/);
    assert.equal(await text('[data-badge="suppliers"]'), '59.6%');
    assert.match(await text('.wh-life'), /65 of 120 lots \(54\.2%\)/);
    assert.match(await text('.wh-life'), /expiry after Jan 4/);
    assert.match(await text('.wh-suppliers'), /59\.6%[\s\S]+994 of 1,667[\s\S]+48 of 110/);
    assert.deepEqual(await page.locator(button('order')).evaluateAll(rows => rows.map(row => row.dataset.id)),
      report.blockedOrders.slice(0,3).map(row => row.orderId));
    for (const [w,h] of [[1920,1080],[1440,900],[1366,768],[1152,768],[1024,768],[390,844]]) await fit(w,h);
    await fit(1366,768);
    await at('.wh-references summary').press('Enter');
    assert.match(await text('.wh-references'),/38 forecast rows and 24 reorder thresholds/);
    await click('[data-language-toggle]');
    await check('.wh-hero','拐杖糖');
    await check('.wh-next','50 件合格物料');
    await check('#side-source-text','SCO 已连接');
    assert.match(await text('.wh-if'), /9 单失去覆盖/);
    assert.equal(await at('.wh-references').evaluate(el=>el.open),true);
    await at('.wh-references summary').press('Enter');
    await fit(1366,768);
    await click('[data-language-toggle]');
    await at(button('sco')).press('Enter');
    await at('#modal-sco-body summary').click();
    assert.match(await text('#modal-sco-body'), /HolidayRushWarehouse\.dashboard/);
    const portal = page.locator('#modal-sco-body a[href*="UtilHome"]');
    if (site || !gateway) assert.equal(await portal.count(),0);
    else assert.equal(await portal.getAttribute('href'), gateway + '/csp/sys/UtilHome.csp');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.wh),'sco');
    note('Snapshot, shelf-life rule, shipment denominators, layout, language and verification dialog');

    await page.setViewportSize({width:1152,height:768});
    await click(button('order'));
    await check('#panel-dispatch [role=dialog]',report.blockedOrders[0].customerName);
    await page.keyboard.press('Escape');
    await at('#panel-dispatch .drawer-panel.is-open').waitFor({state:'hidden'});
    await page.setViewportSize({width:1366,height:768});
    await home();
    const order = report.blockedOrders[1];
    await page.locator(button('order')).nth(1).press('Enter');
    await check('#dispatch-drawer-mount',order.customerName);
    assert.equal(await at('#panel-dispatch input[type=search]').inputValue(),order.orderId);
    await home();
    await click(button('blocked'));
    await at('[data-queue-filter=blocked].is-active').waitFor();
    await page.waitForFunction(() => document.querySelectorAll('#dispatch-queue-body tr[data-order-id]').length === 23);
    assert.equal(await at('#panel-dispatch input[type=search]').inputValue(),'');
    assert.deepEqual(await page.locator('#dispatch-queue-body tr[data-order-id]').evaluateAll(rows =>
      rows.map(row => row.dataset.orderId)), report.blockedOrders.map(row => row.orderId));
    await home();
    await click(button('shipment'));
    const [chase, hold] = data.decisions;
    await at('tr.is-focused-shipment[data-shipment-id="' + chase.line.shipmentId + '"]').waitFor();
    assert.equal(new URL(page.url()).hash.includes(chase.line.shipmentLineId),true);
    await home();
    await click(button('suppliers'));
    await at('#panel-suppliers .bar-row-btn').waitFor();
    assert.ok(!page.url().includes(chase.line.shipmentLineId));
    await home();
    await click(button('fefo'));
    await at('tr.is-focused-lot[data-lot-row="' + hold.lot.lotId + '"]').waitFor();
    await home();
    const issue = await at(button('humidity')).getAttribute('data-id');
    assert.ok(issue);
    await click(button('humidity'));
    await check('#panel-humidity', issue);
    note('Exact customer, full blocked queue, supplier line, gingerbread lot and linked inspection issue');

    await home();
    await click(button('joint'));
    await result(1,135);
    assert.match(await text('.jp-head'), /82 overdue promises \(due before Dec 11\)/);
    await click('.jp-inputs summary');
    await edit('receipt.quantity',10);
    await home();
    await check(button('joint'),'Resume edited plan');
    await click(button('joint'));
    assert.equal(await at('[data-jfield="receipt.quantity"]').inputValue(),'10');
    await home();
    await chooseWeather('recorded');
    await check('.wh-quality','One high reading');
    assert.equal(await at(button('humidity')).getAttribute('data-id'),'');
    assert.doesNotMatch(await text('.wh-quality'),/88%|View SCO issue/);
    await chooseWeather('demo');
    await check('.wh-quality','View SCO issue');
    note('Arrival plus hold, edited inputs, non-triggered weather and replay kept separate');

    for (const [day,qty,ready] of [[11,8,97],[15,62,134],[18,104,144]]) {
      await pick(day);
      await check('.wh-action', 'for ' + qty + ' units');
      await check('.wh-if',day === 11 ? '97 still ready · same orders' : '→ ' + ready + ' ready');
    }
    await check('.wh-gaps','28 short');
    await check('.wh-action','Even if 104 eligible units arrive by Dec 18, 12 orders remain blocked.');
    assert.doesNotMatch(await text('.wh-action'), /Full delivery/);
    await check('.wh-cta','440 in transit');
    await click(button('chase'));
    await check('.today-ws-head','51 orders blocked across 2 shortages');
    await check('.today-impact','169');
    assert.doesNotMatch(await text('.today-impact'), /clears all|Minimum ask/);
    await click('[data-action="primary"]');
    await at('#today-draft-qty').waitFor();
    assert.equal(await at('#today-draft-qty').inputValue(),'104');
    const message = await at('#today-draft-body').inputValue();
    assert.match(await text('.today-partial'), /12 orders blocked/);
    assert.match(message, /104 units of Candy Canes .* on 2026-12-18/);
    assert.match(message, /lot expiry date/);
    assert.doesNotMatch(message, /blocked|orders|Internal coverage check/);
    const external = 'To: ' + await at('#today-draft-to').inputValue()
      + '\nSubject: ' + await at('#today-draft-subject').inputValue() + '\n\n' + message;
    // A fast switch while the standup is still loading must open the selected message.
    let allowBrief;
    const deferred = new Promise(resolve => { allowBrief = resolve; });
    await page.route('**/partner/artifact', async route => { await deferred; await route.continue(); }, {times:1});
    const brief = page.waitForRequest(req => req.url().endsWith('/partner/artifact'));
    await click('[data-view="actions"]');
    await brief;
    await click('#actions-list [data-artifact-kind="chase-message"]');
    allowBrief();
    await page.waitForFunction(() => document.querySelector('#actions-body')?.value.startsWith('To:'));
    assert.equal(await at('#actions-body').inputValue(),external);
    await click('#panel-actions [data-action="copy"]');
    await page.waitForFunction(value => window.copies.at(-1) === value,external);
    await click('.actions-sources summary');
    assert.match(await text('.actions-sources'), /12 orders blocked/);
    note('Four pick days, two shortages and internal figures kept out of supplier copy');

    await home();
    const delay = '**/warehouse/overview?pickDay=2026-12-11';
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(delay, async route => { await gate; await route.continue(); }, {times:1});
    const slow = page.waitForRequest(req => req.url().endsWith('warehouse/overview?pickDay=2026-12-11'));
    await pick(11);
    await slow;
    await pick(15);
    await check('.wh-hero','28 orders blocked');
    release();
    await check('.wh-if','151 → 134');
    assert.doesNotMatch(await text('.wh-hero'), /104 units|8 units/);
    const failOnce = pattern => page.route(pattern, route => route.abort('failed'), {times:1});
    await failOnce('**/warehouse/overview?*');
    await pick(14);
    await at('[data-retry-action="overview"]').waitFor();
    assert.equal(await at('.wh-next').count(),0);
    await click('[data-retry-action="overview"]');
    await check('.wh-if','140 → 131');
    await failOnce('**/partner/today?*');
    await failOnce('**/weather/humidity?*');
    await chooseWeather('recorded');
    await at(button('retry-chase')).waitFor();
    await at(button('retry-weather')).waitFor();
    assert.doesNotMatch(await text('.wh-layout'),/Cocoa Ridge|88%|140 → 131|View SCO issue/);
    assert.equal(await page.locator(button('order')).count(),3);
    // A successful response for the wrong weather source must not restore prior advice.
    await page.route('**/partner/today?*', route => route.fulfill({json:data}), {times:1});
    await click(button('retry-chase'));
    await at(button('retry-chase')).waitFor();
    assert.equal(await at('.wh-if').count(), 0);
    await click(button('retry-weather'));
    await check('.wh-quality','One high reading');
    await click(button('retry-chase'));
    await check('.wh-if','140 → 131');
    note('Rapid date changes, independent request failures, no stale guidance and retry');
    // Link and history navigation must still open Today directly and return to the overview.
    await page.goto(root + '#/brief');
    await at('#panel-brief .today-ws-head').waitFor();
    await page.goBack();
    await at('#panel-overview .wh-next').waitFor();
    await page.reload();
    await check('.wh-if', '140 → 131');
    assert.deepEqual(errors,[]);
  } finally {
    await ctx.close();
  }
}

(async () => {
  const browser = await launch();
  try { await warehouse(browser); }
  finally { await browser.close(); }
})().catch(error => {
  console.error(error, errors);
  process.exitCode = 1;
});
