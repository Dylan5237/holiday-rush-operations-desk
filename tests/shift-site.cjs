'use strict';
// Three isolated browser profiles, a second tab and a real localhost TLS gateway.
// Only opaque test slots enter browser session storage. Never print or capture a ticket.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { launch, desk, root, note, events, errors, out, site } = require('./joint-plan.cjs');

if (!site) throw new Error('The site test requires a dedicated localhost HTTPS origin and test certificate.');
const shift = root + 'api/holiday-rush/shift';
const cmd = op => '[data-shift="' + op + '"]';
const click = (ui,op) => ui.click(cmd(op));
const status = (ui,label) => ui.at('.jp-shift-state:has-text("' + label + '")').waitFor();
async function selectedSnapshot(ui) {
  await ui.at('[data-jaudit]').check();
  await ui.at('.recommended code').waitFor();
  const id = await ui.text('.recommended code');
  assert.match(id,/HR2Minimum · [a-f\d-]{36}/i);
  return id;
}
const settled = ui => ui.at('.jp-shift[aria-busy="false"]').waitFor({ timeout:30000 });

async function clean(ui) {
  const secure = await ui.page.evaluate(() => {
    const data = JSON.stringify([sessionStorage,localStorage,location.href,document.cookie]);
    return !/HR-[OR]-|owner_[a-f0-9]{64}|read_[a-f0-9]{64}|__Secure-HRShift/.test(data)
      && !/HR-[OR]-[A-Za-z0-9_-]{32}/.test(document.body.innerText);
  });
  assert.ok(secure, 'No owner/reader credentials should appear in browser storage, URL or screen');
}

async function issue(ui,kind) {
  const count = await ui.page.evaluate(() => window.copies.length);
  if (kind === 'owner') {
    await click(ui,'move');
    assert.match(await ui.text('.jp-confirm'),/Keep this one-use code private/);
    await click(ui,'recovery');
  } else await click(ui,'copy');
  await ui.page.waitForFunction(n => window.copies.length > n,count);
  await settled(ui);
  const code = await ui.page.evaluate(() => window.copies.at(-1));
  assert.ok(kind === 'owner' ? /^HR-O-/.test(code) : /^HR-R-/.test(code));
  await clean(ui);
  assert.match(await ui.text('.jp-shift-message'),/Use once by/);
  return code;
}

async function redeem(ui,code,transfer=false) {
  if (transfer) await click(ui,'toggle');
  const field = ui.at('[data-shift-key]');
  assert.equal(await field.getAttribute('type'),'password');
  await field.fill(code);
  await click(ui,'recover');
  await settled(ui);
  await ui.at('.jp-next').waitFor();
  await clean(ui);
}

async function run(browser) {
  const owner = await desk(browser), reader = await desk(browser), next = await desk(browser);
  const all = [owner,reader,next];
  const actions = [];
  let submitted;
  for (const ui of all) {
    ui.page.on('request',req => {
      const url = new URL(req.url());
      if (/HR-[OR]-|owner_|read_/.test(url.search)) errors.push('credential in request URL');
      if (req.url() === shift && req.method() === 'POST') {
        const {action,decisionId} = req.postDataJSON();
        actions.push(action);
        if (action === 'start') submitted = decisionId;
      }
    });
  }
  try {
    await owner.init();
    assert.equal(await owner.text('.today-readonly-note'),'ERP read-only');
    await owner.at('[data-jact="review"]').focus();
    await owner.page.keyboard.press('Enter');
    await owner.at('.jp-shift:focus').waitFor();
    assert.equal(actions.length,0);
    await owner.shot('01-start');
    await click(owner,'start');
    await status(owner,'Queued');
    await clean(owner);
    assert.match(await owner.text('.jp-records'),/Pick day 2026-12-14/);
    await owner.shot('02-queued');
    const cookies = (await owner.ctx.cookies(shift)).filter(c => c.name.startsWith('__Secure-HRShift'));
    assert.equal(cookies.length,1);
    assert.ok(cookies.every(c=>c.secure && c.httpOnly && c.sameSite==='Strict' && c.path === new URL(shift).pathname));
    const tab = await owner.ctx.newPage();
    await tab.goto(root+'#/brief');
    await tab.locator('.jp-entry').first().click();
    await tab.locator(cmd('start')).waitFor();
    assert.equal(await tab.locator(cmd('check')).count(),0);
    await tab.close();
    const popup = owner.page.waitForEvent('popup');
    await owner.page.evaluate(href => { window.open(href, '_blank'); },root + '#/brief');
    const inherited = await popup;
    await inherited.locator('.jp-entry').first().click();
    await inherited.locator(cmd('start')).waitFor();
    assert.equal(await inherited.locator(cmd('check')).count(),0);
    await inherited.close();
    await owner.page.reload();
    await owner.click('.jp-entry');
    await click(owner,'check');
    await settled(owner);
    await reader.init();
    await reader.at(cmd('start')).waitFor();
    await next.init();
    await next.at(cmd('start')).waitFor();
    assert.equal(actions.filter(a=>a==='start').length,1);
    note('Explicit native start, scoped HttpOnly cookie, reload and independent tab');
    await owner.at(cmd('confirm')).waitFor({timeout:90000});
    await owner.click('[data-jact="review"]');
    await owner.at('.jp-shift[aria-busy="false"] .recommended').waitFor();
    assert.deepEqual(await owner.page.locator('.jp-native-options b').allTextContents(),
      ['+1 → 135 / 140','+4 → 135 / 140','+19 → 140 / 140']);
    assert.equal(await owner.at('.recommended code').isVisible(),false);
    assert.match(await owner.text('.jp-shift .jp-early'), /Golden Oven Bakery.*Committed 2026-12-17.*3 days early by 2026-12-14/);
    const snapshot = await selectedSnapshot(owner);
    assert.match(await owner.text('.jp-native-proof'),/With \+0, SCO can cover at most 134.*135 required/);
    assert.match(await owner.text('.jp-native-proof code'),/Rejected snapshot/);
    assert.match(await owner.text('.jp-shift-state .jp-warning'),/#113 Main Street Market/);
    await owner.shot('03-options');
    await click(owner,'confirm');
    await owner.at(cmd('copy')).waitFor();
    assert.match(await owner.text('.jp-next'),/Cocoa Ridge.*Golden Oven.*258f96f8.*Main Street Market/s);
    assert.match(await owner.text('.jp-next'),/Committed 2026-12-17.*3 days early/);
    assert.ok(await owner.at('.jp-next .jp-early').isVisible());
    await owner.shot('04-confirmed');
    await owner.page.route(shift,route=>route.abort(),{times:1});
    await click(owner,'check');
    await owner.at('.jp-shift [role="alert"]').waitFor();
    assert.equal(await owner.at('.jp-next').count(),0);
    assert.equal(await owner.at(cmd('leave')).count(),0);
    assert.equal(await owner.at(cmd('copy')).count(),0);
    assert.equal(await owner.at(cmd('withdraw')).count(),1);
    await click(owner,'check');
    await owner.at('.jp-next').waitFor();
    assert.equal(await selectedSnapshot(owner),snapshot);
    note('Interrupted check hides unverified evidence and preserves owner withdrawal authority');
    // Inject one stale response without altering the underlying SCO inspection.
    await owner.page.route(shift,route=>route.fulfill({
      status:200,json:{state:'stale',decisionId:submitted,role:'owner',version:2},
    }),{times:1});
    await click(owner,'check');
    await status(owner,'Recheck first');
    assert.equal(await owner.at('.jp-next').count(),0);
    assert.equal(await owner.at(cmd('copy')).count(),0);
    assert.ok(await owner.at(cmd('withdraw')).isVisible());
    assert.ok(await owner.at(cmd('check')).isVisible());
    await click(owner,'check');
    await owner.at('.jp-next').waitFor();
    assert.equal(await selectedSnapshot(owner),snapshot);
    note('A stale response offers a fresh check without reviving a prior approval');
    await owner.page.evaluate(() => {
      window.normalCopy = navigator.clipboard.writeText;
      navigator.clipboard.writeText = async () => { throw new Error('Clipboard disabled'); };
      document.execCommand = () => false;
    });
    await click(owner,'copy');
    await owner.at('.jp-code').waitFor();
    await owner.page.evaluate(() => {
      navigator.clipboard.writeText = window.normalCopy;
      delete document.execCommand;
      window.manualCode = document.querySelector('.jp-code').value;
    });
    for (const label of ['切换为简体中文','Switch to English']) {
      await owner.click('button[aria-label="' + label + '"]');
      assert.ok(await owner.page.evaluate(() => /^HR-R-/.test(window.manualCode)
        && document.querySelector('.jp-code')?.value === window.manualCode
        && !document.querySelector('.jp-code')?.getAttribute('value')));
      await clean(owner);
    }
    await owner.page.evaluate(() => { delete window.manualCode; });
    const ticket = await issue(owner,'reader');
    assert.equal(await owner.at('.jp-code').count(),0);
    note('Manual copy survives language changes and clears on replacement without storing a code');
    await redeem(reader,ticket);
    assert.equal(await reader.text('.jp-next'),await owner.text('.jp-next'));
    assert.equal(await selectedSnapshot(reader),snapshot);
    assert.equal(await selectedSnapshot(owner),snapshot);
    assert.equal(await reader.text('.jp-next'),await owner.text('.jp-next'));
    await reader.click('.jp-next [data-jlist="entered"]');
    assert.equal(await reader.page.locator('.jp-orders .jp-row').count(),5);
    await reader.click('[data-jact="review"]');
    assert.equal(await reader.page.locator([cmd('confirm'),cmd('withdraw'),cmd('copy'),cmd('move')].join(',')).count(),0);
    await reader.shot('05-next-shift');
    note('Three native snapshots, pending inspection and matching read-only checklist');
    await reader.click('[data-jpolicy="current"]');
    await reader.result(4,135);
    await status(reader,'Different inputs');
    assert.match(await reader.text('.jp-shift-state'),/new tab/);
    assert.match(await reader.text(cmd('restore')),/Restore saved inputs/);
    assert.equal(await reader.at('.jp-next').count(),0);
    await reader.click('[data-jpolicy="overdue"]');
    await reader.result(1,135);
    await status(reader,'Check SCO again');
    await click(reader,'check');
    await reader.at('.jp-next').waitFor();
    await reader.click('[data-jpolicy="current"]');
    await reader.result(4,135);
    await click(reader,'restore');
    await reader.result(1,135);
    await reader.at('.jp-next').waitFor();
    assert.equal(await selectedSnapshot(reader),snapshot);
    note('Changed assumptions block old actions and restoration recomputes the decision');
    const transfer = await issue(owner,'owner');
    await redeem(next,transfer,true);
    assert.equal(await selectedSnapshot(next),snapshot);
    await next.at(cmd('copy')).waitFor();
    for (const ui of [owner,reader]) {
      await click(ui,'check');
      await ui.at('.jp-shift [role="alert"]').waitFor();
      assert.match(await ui.text('.jp-shift [role="alert"]'),/Access expired/);
      assert.equal(await ui.at('.jp-next').count(),0);
      if (ui === owner) {
        await ui.page.route(shift,route=>route.fulfill({
          status:503,json:{error:{code:'SHIFT_BUSY'}},
        }),{times:1});
        await click(ui,'leave');
        await ui.at('.jp-shift [role="alert"]:has-text("Could not verify SCO")').waitFor();
        assert.ok(await ui.at(cmd('leave')).isVisible());
        assert.equal(await ui.at('.jp-next').count(),0);
      }
      await click(ui,'leave');
      await ui.at(cmd('start')).waitFor();
      assert.equal((await ui.ctx.cookies(shift)).filter(c=>c.name.startsWith('__Secure-HRShift')).length,0);
    }
    assert.deepEqual(errors.splice(0),[403,503,403].map(code=>code+' '+new URL(shift).pathname));
    note('After revocation, a failed sign-out can be retried and clears the cookie');
    note('Explicit owner takeover revokes both prior clients');
    // Advance only this page's elapsed time, leaving native clocks and access grants untouched.
    await click(next,'move');
    await next.page.evaluate(() => {
      const start = performance.now.bind(performance);
      performance.now = () => start() + 61000;
    });
    await click(next,'cancel');
    await status(next,'Check SCO again');
    assert.equal(await next.at('.jp-next').count(),0);
    assert.equal(await next.at(cmd('copy')).count(),0);
    await next.page.evaluate(() => { delete performance.now; });
    await click(next,'check');
    await next.at('.jp-next').waitFor();
    note('Cancelling a transfer cannot renew a minute-old approval without a server check');
    const updated = await issue(next,'reader');
    await redeem(reader,updated);
    await reader.click('button[aria-label="切换为简体中文"]');
    await status(reader,'已确认交接');
    assert.match(await reader.text('.jp-records'),/拣货日 2026-12-14/);
    assert.equal(await reader.text('.today-readonly-note'),'ERP 只读');
    assert.match(await reader.text('.jp-native-proof'),/最多覆盖 134 单/);
    for (const [width,height] of [[1280,720],[1024,768],[390,844]]) {
      await reader.page.setViewportSize({width,height});
      await reader.click('[data-jact="review"]');
      if (width <= 1080) {
        await reader.page.waitForFunction(() => document.querySelector('.side-nav').getBoundingClientRect().right <= 1);
      }
      const overflow = await reader.at('.jp-shift').evaluate(el => el.scrollWidth - el.clientWidth);
      assert.ok(overflow <= 1,'Shift overflow at ' + width);
      if (width >= 1024) {
        const queue = await reader.at('.jp-entry').boundingBox();
        assert.ok(queue && queue.y >= 0 && queue.y + queue.height <= height, 'Priority queue must remain reachable');
      }
      await reader.shot('06-reader-zh-' + width);
    }
    await click(next,'withdraw');
    await click(next,'cancel');
    await next.at('.jp-next').waitFor();
    await click(next,'withdraw');
    await click(next,'end');
    await status(next,'Withdrawn');
    await next.shot('07-withdrawn');
    await click(reader,'check');
    await status(reader,'已撤回');
    assert.equal(await reader.at('.jp-next').count(),0);
    await clean(reader);
    note('Localized checklist, narrow windows, cancellation and withdrawal visible on refresh');
    assert.equal(actions.filter(a=>a==='confirm').length,1);
    assert.equal(actions.filter(a=>a==='withdraw').length,1);
    for (const ui of [next,reader]) {
      await click(ui,'leave');
      await ui.at(cmd('start')).waitFor();
      assert.equal((await ui.ctx.cookies(shift)).filter(c=>c.name.startsWith('__Secure-HRShift')).length,0);
    }
    // Inject admission failures only. Open and leave still use the real session.
    const reset = new Date(Math.ceil((Date.now()+60000)/60000)*60000).toISOString();
    const clock = await owner.page.evaluate(t => {
      const d = new Date(t);
      return [d.getHours(),d.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':');
    },reset);
    for (const [code, hint, retryAt] of [['SHIFT_QUEUE','No run was added'],
      ['SHIFT_RATE','Try again at '+clock,reset], ['SHIFT_RATE','try again shortly','invalid'],
      [null,'try again shortly'], ['SHIFT_LIMIT','Native analysis limit reached']]) {
      const limit = route => route.request().postDataJSON()?.action === 'start'
        ? route.fulfill(code ? {status:429,json:{error:{code,retryAt}}} : {status:429,body:'Too many requests'})
        : route.continue();
      await owner.page.route(shift,limit);
      await click(owner,'start');
      await owner.at('.jp-shift:has-text("'+hint+'")').waitFor();
      await owner.page.unroute(shift,limit);
      assert.equal(await owner.at(cmd('start')).count(),code === 'SHIFT_LIMIT' ? 0 : 1);
      assert.ok(await owner.at(cmd('recover')).isVisible());
      assert.deepEqual(errors.splice(0),['429 '+new URL(shift).pathname]);
      await owner.shot('limit-'+(retryAt === reset ? 'timed' : code || 'gateway'));
    }
    await owner.click('[data-jpolicy="current"]');
    await owner.result(4,135);
    assert.equal(await owner.at(cmd('start')).count(),0);
    note('Queue, temporary throttling, gateway 429 and exhausted capacity preserve recovery and planning');
    await owner.page.route(shift,route=>route.abort());
    await owner.page.reload();
    await owner.click('.jp-entry');
    await owner.result(1,135);
    await owner.click('[data-jpolicy="current"]');
    await owner.result(4,135);
    assert.equal(await owner.at('.jp-shift').count(),0);
    note('Sign-out clears exercise cookies and loss of handover leaves a usable desk');
    assert.deepEqual(errors,[]);
  } catch (error) {
    for (const ui of all) {
      console.error((await ui.page.locator('.jp-shift-state,.jp-shift [role="alert"]').allTextContents())
        .join(' ').trim().slice(0,120));
    }
    throw error;
  } finally {
    if (out) fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({events,errors,actions},null,2));
    await Promise.all(all.map(ui => ui.ctx.close()));
  }
}

(async () => {
  const browser = await launch();
  try { await run(browser); } finally { await browser.close(); }
})().catch(e => {
  console.error(String(e.stack || e).replace(/HR-[OR]-[A-Za-z0-9_-]{32}/g,'[private]'));
  process.exitCode = 1;
});
