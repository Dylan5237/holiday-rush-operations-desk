'use strict';
// HR_URL must be an isolated workbench. Never allow paid or off-origin requests.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const base = process.env.HR_URL;
const url = new URL(base);
const site = base === 'https://localhost:' + url.port && !!process.env.HR_TEST_CERT;
if ((!site && base !== 'http://127.0.0.1:' + url.port) || !url.port || ['58173','58174'].includes(url.port)) {
  throw new Error('Use an isolated loopback workbench.');
}
const root = base + (site ? '/holiday-rush/' : '/');
const rehearsal = process.env.HR_REHEARSAL === 'yes';
const out = process.env.HR_OUTPUT;
const events = [], errors = [];
function note(name) { console.log('PASS', name); events.push(name); }

async function launch() {
  const args = [];
  if (site) {
    // Trust only the test certificate's public key in this ephemeral browser.
    const { X509Certificate, createHash } = require('node:crypto');
    const cert = new X509Certificate(fs.readFileSync(process.env.HR_TEST_CERT));
    assert.equal(cert.checkHost('localhost'), 'localhost');
    const key = cert.publicKey.export({type:'spki',format:'der'});
    args.push('--ignore-certificate-errors-spki-list=' + createHash('sha256').update(key).digest('base64'));
  }
  return chromium.launch({ channel: process.env.HR_BROWSER || 'msedge', headless:true, args });
}

async function desk(browser, width = 1440, height = 920) {
  const ctx = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  await ctx.route('**/*', route => {
    const req = route.request(), u = new URL(req.url());
    if (['blob:', 'data:'].includes(u.protocol)) return route.continue();
    const unsafe = /\/agent\/(ask|brief)/.test(u.pathname)
      || (u.pathname.endsWith('/partner/ask') && !req.postDataJSON()?.focus?.topic)
      || (u.pathname === '/_local/rehearsal' && req.method() === 'POST' && !rehearsal);
    if (u.origin !== base || unsafe) {
      errors.push('Unexpected network call ' + u.pathname);
      return route.abort();
    }
    return route.continue();
  });
  await ctx.addInitScript(() => {
    window.copies = [];
    Object.defineProperty(navigator, 'clipboard', { configurable:true, value: {
      writeText: async text => { window.copies.push(text); },
    } });
  });
  const page = await ctx.newPage();
  page.on('pageerror', error => errors.push(error.stack));
  page.on('response', res => {
    if (res.status() >= 400) errors.push(res.status() + ' ' + new URL(res.url()).pathname);
  });
  page.setDefaultTimeout(8500);
  const at = sel => page.locator(sel).first();
  const click = sel => at(sel).click();
  const text = sel => at(sel).innerText();
  const field = name => at('[data-jfield="' + name + '"]');
  const shot = async name => {
    if (out) await page.screenshot({ path: path.join(out, name + '.png'), animations:'disabled' });
  };
  const result = async (q, count) => {
    await page.waitForFunction(([amount, n]) => {
      const header = document.querySelector('.jp-head h2')?.innerText || '';
      const supply = document.querySelector('.jp-requirement')?.innerText || '';
      const quantity = amount ? supply.startsWith(amount + ' extra unit') || supply.includes('追加 ' + amount + ' 份')
        : /No additional supply needed|无需追加补货/.test(supply);
      return quantity && (header.includes('Cover ' + n + ' orders') || header.includes('覆盖 ' + n + ' 单'));
    }, [q,count]);
  };
  const edit = async (name, value) => {
    const done = page.waitForResponse(res => res.url().endsWith('/dispatch/joint') && res.request().method() === 'POST');
    await field(name).fill(String(value));
    await field(name).press('Tab');
    const data = await (await done).json();
    await at('.jp-options').waitFor();
    return data;
  };
  const select = async (name, value) => {
    const done = page.waitForResponse(res => res.url().endsWith('/dispatch/joint') && res.request().method() === 'POST');
    await field(name).selectOption(value);
    const data = await (await done).json();
    await at('.jp-options').waitFor();
    return data;
  };
  const init = async () => {
    await page.goto(root + '#/brief');
    await click('.jp-entry');
    await result(1,135);
  };
  return {ctx, page, at, click, text, field, select, edit, shot, result, init};
}

async function run(browser) {
  const ui = await desk(browser);
  const { page, at, click, text, result, field, edit, select, shot, init } = ui;
  try {
    await init();
    assert.deepEqual(await page.locator('.jp-stage strong').allTextContents(),['117 / 140','140 / 140','131 / 140','135 / 140']);
    assert.deepEqual(await page.locator('[data-jpolicy] b').allTextContents(),['+0','+1','+4','+6','+19']);
    assert.match(await text('.jp-proof'), /#74 Hilltop General Store/);
    assert.equal(await page.locator('.jp-proof .is-risk').count(),0);
    assert.match(await text('.jp-counterfactual'), /Maximizing would drop #74/);
    assert.equal(await at('.jp-row code').isVisible(),false);
    await at('[data-jids]').check();
    assert.match(await text('.jp-row code'),/^[a-f\d-]{36}$/i);
    await at('[data-jids]').uncheck();
    assert.match(await text('.jp-proof'), /#113 Main Street Market/);
    assert.match(await text('.jp-early'), /2026-12-17.*2026-12-14/);
    assert.match(await text('.jp-interaction'), /predicts 139.*131/);
    assert.match(await text('.jp-head h2'), /Keep 82 overdue promises/);
    assert.match(await text('.jp-requirement'), /1 extra unit of Gingerbread Cookies needed by 2026-12-14/);
    await shot('joint-monday');
    assert.deepEqual(await page.locator('[data-jgoal] span').allTextContents(),['+0','+1','+4','+7','+11','+15','+19']);
    await click('[data-jgoal="136"]');
    await result(4,136);
    await click('[data-jgoal="135"]');
    await result(1,135);
    await click('[data-jpolicy="maximum"]');
    await result(0,135);
    assert.match(await text('.jp-head h2'), /Maximize count/);
    assert.ok(await at('.jp-proof .is-risk[data-jlist="overdueLost"]').isVisible());
    await click('[data-jlist="overdueLost"]');
    assert.match(await text('.jp-orders'),/#74.*Hilltop General Store/s);
    await click('[data-jpolicy="overdue"]');
    await result(1,135);
    note('Actual commitment date, marginal cost and selected overdue losses');
    await click('.jp-inputs summary');
    const sameTotal = await edit('receipt.quantity',10);
    assert.equal(sameTotal.basis.current.length,121);
    assert.match(await text('.jp-interaction'), /Same total.*#129.*#139/);
    await click('[data-jlist="current"]');
    await at('[data-jsearch]').fill('#139');
    assert.match(await text('.jp-orders'),/#139/);
    await at('[data-jsearch]').fill('#129');
    assert.equal(await page.locator('.jp-row').count(),0);
    await at('[data-jsearch]').fill('');
    await at('.jp-head').scrollIntoViewIfNeeded();
    await shot('same-total');
    await edit('receipt.quantity',50);
    await click('.jp-inputs summary');
    await field('target').fill('141');
    await field('target').press('Tab');
    assert.ok(await at('[data-jact="prepare"]').isDisabled());
    assert.ok(await at('.jp-shift, .jp-ledger').isHidden());
    await click('[data-jact="back"]');
    await click('.jp-entry');
    await result(1,135);
    await click('[data-jlist="lost"]');
    note('Same total with different orders, invalid input and re-entry');
    await click('.jp-proof [data-jpin]');
    await result(2,135);
    assert.match(await text('.jp-proof'), /#121 Corner Pantry/);
    const rev = (await text('.jp-head span')).split(' · ').pop();
    await click('[data-jact="ask"]');
    await click('[data-query="joint-minimum"]');
    await at('.ask-answer').waitFor();
    for (const word of [rev,'#121 Corner Pantry','Golden Oven Bakery','134']) {
      assert.ok((await text('.ask-answer')).includes(word),word);
    }
    assert.ok(await page.locator('.ask-answer .brief-action-detail').count() >= 2);
    assert.ok((await at('.jp-id-toggle input').boundingBox()).width <= 24);
    await shot('joint-ask');
    await click('.ask-answer [data-evidence-type="shipment"]');
    const shipment = '83cec37e-62fb-4075-854b-37ca435dac44';
    await at('tr.is-focused-shipment[data-shipment-id="' + shipment + '"]').waitFor();
    assert.ok(page.url().includes('supplier=SUP-0002') && page.url().includes('line=' + shipment + '-10'));
    for (const [basis,rate,count] of [['committed','56.5%','165'],['requested','63.7%','186']]) {
      await click('[data-otd-basis="' + basis + '"]');
      await at('.bar-row-btn[data-supplier-id="SUP-0002"]:has-text("' + rate + '")').waitFor();
      await click('#btn-global-ask');
      await click('[data-query="supplier-otd"]');
      await at('.det-answer .det-title:has-text("Golden Oven Bakery")').waitFor();
      const stats = await text('.det-answer');
      for (const word of [rate,count,'292','21']) assert.ok(stats.includes(word),word);
      await shot('supplier-' + basis);
      await page.keyboard.press('Escape');
    }
    await click('[data-view="brief"]');
    await result(2,135);
    note('Joint timeline links to the actual shipment and the selected supplier on both date bases');
    await click('[data-jact="prepare"]');
    await at('.jp .jp-summary').waitFor();
    await click('[data-jact="prepare"]');
    const editor = at('#actions-body');
    await editor.waitFor();
    for (const kind of ['standup-brief','chase-message','customer-impact','hold-notice','policy-memo']) {
      await click('[data-artifact-kind="' + kind + '"]');
      const body = await editor.inputValue();
      assert.ok(body.includes(rev),kind);
      assert.ok(await editor.evaluate(el => el.readOnly));
      if (kind === 'chase-message') {
        assert.match(body, /Golden Oven Bakery/);
        assert.match(body, /2 units/);
        assert.doesNotMatch(body, /Corner Pantry/);
      }
      if (kind === 'customer-impact') assert.match(body, /#121 Corner Pantry/);
    }
    await click('[data-artifact-kind="standup-brief"]');
    const full = await editor.inputValue();
    const download = page.waitForEvent('download');
    await click('#actions-editor [data-action="download"]');
    assert.equal(fs.readFileSync(await (await download).path(), 'utf8'), full);
    let reloads = 0;
    const countToday = req => { if (req.url().includes('/partner/today')) reloads++; };
    page.on('request', countToday);
    await click('#actions-editor [data-action="open-decision"]');
    await result(2,135);
    await click('[data-action="review-start"]');
    await click('[data-action="review-summary"]');
    assert.equal(await at('#today-review-brief').inputValue(),full);
    page.off('request', countToday);
    assert.equal(reloads,0,'Returning to the same decision must not reload over a later review click');
    await click('[data-action="review-summary-copy"]');
    assert.equal(await page.evaluate(() => window.copies.at(-1)),full);
    note('Pin #113, Ask, all five materials, standup and download share one decision');
    await click('.jp-entry');
    await click('.jp-footnote [data-jpin]');
    await result(1,135);
    assert.ok(await at('[data-action="standup-copy"]').isDisabled());
    await click('[data-jact="ask"]');
    assert.equal(await page.locator('.ask-answer').count(),0);
    await page.keyboard.press('Escape');
    await click('[data-view="actions"]');
    await at('#actions-editor .today-empty').waitFor();
    assert.equal(await page.locator('#actions-body').count(),0);
    await click('#actions-editor [data-action="open-decision"]');
    await result(1,135);
    await click('.jp [data-action="joint-unlink"]');
    note('Changed inputs block the superseded brief, exports and prior Ask thread');
    await click('[data-jact="prepare"]');
    await at('.jp .jp-summary').waitFor();
    await click('[data-jact="prepare"]');
    await at('#actions-body').waitFor();
    for (const day of ['2026-12-15','2026-12-14']) {
      await at('#ctx-pick-day').selectOption(day);
      await at('#actions-editor .today-empty').waitFor();
      assert.equal(await page.locator('#actions-body').count(),0);
    }
    await click('#actions-editor [data-action="open-decision"]');
    await result(1,135);
    await click('.jp [data-action="joint-unlink"]');
    note('Switching days and back in Action Kit does not re-approve the previous brief');
    await click('[data-jpolicy="current"]');
    await result(4,135);
    await edit('target',140);
    await result(19,140);
    await click('.jp-inputs summary');
    let data = await edit('relief.limit',18);
    assert.equal(data.minimum.feasible,false);
    assert.equal(data.minimum.maxAtLimit,139);
    assert.ok(await at('[data-jact="prepare"]').isDisabled());
    await edit('relief.limit',130);
    data = await edit('relief.expirationDate','2027-01-04');
    assert.equal(data.minimum.reason,'shelf-life');
    assert.match(await text('.jp-inputs summary'), /Golden Oven Bakery ≤ 0/);
    assert.match(await text('.jp-proof'), /fails the 21-day rule/);
    await edit('relief.expirationDate','2027-01-05');
    data = await edit('receipt.availableDate','2026-12-15');
    assert.equal(data.receipt.usable,0);
    assert.ok((await text('.jp-inputs summary')).includes('+0 Candy Canes'));
    assert.match(await text('.jp-proof'), /available after pick day/);
    await edit('receipt.availableDate','2026-12-14');
    data = await select('holdLotId','');
    assert.equal(data.minimum.quantity,0);
    await result(0,140);
    assert.match(await text('.jp-path'), /No hold/);
    assert.match(await text('.jp-proof-point'), /No additional receipt is needed/);
    assert.doesNotMatch(await text('.jp-proof-point'), /Golden Oven/);
    assert.equal(await page.locator('.jp-tabs [data-jlist="lost"]').count(),0);
    data = await select('holdLotId','258f96f8-0007-4008-9ec4-00623a2778ea');
    const line = '5b2b1e26-e10d-48fc-90d2-22e30e4f4551-20';
    data = await select('receipt.lineId',line);
    assert.equal(data.receipt.shipmentLineId,line);
    await result(19,140);
    await shot('joint-inputs');
    note('Target, capacity, expiry boundary, late arrival, no hold and alternate shipment recompute');
    await at('#ctx-pick-day').selectOption('2026-12-15');
    await at('.jp-head:has-text("2026-12-15")').waitFor();
    await at('.jp-options').waitFor();
    assert.equal(await field('receipt.quantity').inputValue(),'62');
    await click('[data-jpolicy="current"]');
    await at('[data-jpolicy="current"][aria-pressed="true"]').waitFor();
    await edit('target',151);
    await result(38,151);
    assert.match(await text('.jp-path'),/134/);
    await shot('joint-tuesday');
    await at('#ctx-pick-day').selectOption('2026-12-14');
    await result(1,135);
    await click('button[aria-label="切换为简体中文"]');
    await at('.jp-head:has-text("追加 1 份")').waitFor();
    await shot('joint-zh');
    for (const [width,height] of [[1280,720],[1024,768],[390,844]]) {
      await page.setViewportSize({width,height});
      await at('.jp-head').scrollIntoViewIfNeeded();
      const overflow = await at('.jp').evaluate(el => el.scrollWidth - el.clientWidth);
      if (overflow > 1) console.error('Layout outside joint desk', await at('.jp').evaluate(el =>
        [...el.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right > el.getBoundingClientRect().right + 1)
          .map(n=>[n.tagName,n.className]).slice(0,10)));
      assert.ok(overflow <= 1, 'Horizontal overflow ' + width + ' ' + overflow);
      await shot('joint-' + width);
    }
    note('Tuesday, localized desk and split-screen layout');
    if (rehearsal) await nativeHandoff(browser);
    assert.deepEqual(errors,[]);
  } catch (error) {
    await shot('joint-failed');
    console.error('Browser errors', errors);
    console.error((await page.locator('.jp-head,.jp-error,.jp-shift-state,#actions-editor h3').allTextContents()).join(' ').trim().slice(0,380));
    throw error;
  } finally {
    await ui.ctx.close();
  }
}
async function nativeHandoff(browser) {
  const owner = await desk(browser);
  const other = await desk(browser);
  const { at, click, page, shot } = owner;
  try {
    await owner.init();
    await click('[data-shift="start"]');
    await at('[data-shift="check"]').waitFor();
    await other.init();
    assert.equal(await other.at('[data-shift="check"]').count(),0);
    await page.reload();
    await click('.jp-entry');
    await at('[data-shift="check"]').waitFor();
    for (let tries=0; tries<20; tries++) {
      await click('[data-shift="check"]');
      await at('.jp-shift-state').waitFor();
      if (await at('[data-shift="confirm"]').count()) break;
      if (!(await owner.text('.jp-shift-state')).includes('Queued')) throw new Error('Unexpected native state');
      await new Promise(resolve => setTimeout(resolve,3000));
    }
    await at('[data-shift="confirm"]').waitFor();
    assert.deepEqual(await page.locator('.jp-native-options b').allTextContents(),
      ['+1 → 135 / 140','+4 → 135 / 140','+19 → 140 / 140']);
    assert.deepEqual(await page.locator('.jp-native-options small').allTextContents(),
      ['Displaced 1 · Overdue lost 0','Displaced 0 · Overdue lost 0','Displaced 0 · Overdue lost 0']);
    await click('[data-shift="confirm"]');
    await at('[data-shift="copy"]').waitFor();
    await at('.jp-shift').scrollIntoViewIfNeeded();
    await shot('native-approved');
    await owner.at('[data-jaudit]').check();
    const chosen = await owner.text('.recommended code');
    await click('[data-shift="copy"]');
    await page.waitForFunction(() => window.copies.length > 0);
    const code = await page.evaluate(() => window.copies.at(-1));
    assert.ok(/^read_[a-f0-9]{64}$/.test(code));
    await other.at('[data-shift-key]').fill(code);
    await other.click('[data-shift="recover"]');
    await owner.at('[data-jaudit]').check();
    await other.at('[data-jaudit]').check();
    await other.at('.recommended code').waitFor();
    assert.equal(await other.text('.recommended code'),chosen);
    assert.equal(await other.text('.jp-next'), await owner.text('.jp-next'));
    assert.match(await other.text('.jp-next'),/Cocoa Ridge.*Golden Oven.*258f96f8.*Main Street Market/s);
    assert.equal(await other.at('[data-shift="confirm"]').count(),0);
    assert.equal(await other.at('[data-shift="withdraw"]').count(),0);
    assert.ok(!other.page.url().includes(code));
    await other.at('.jp-shift').scrollIntoViewIfNeeded();
    await other.shot('native-recovered');
    await other.click('[data-jpolicy="current"]');
    await other.result(4,135);
    assert.match(await other.text('.jp-shift-state'),/Different inputs/);
    assert.equal(await other.page.locator('.jp-next').count(),0);
    await other.click('[data-jpolicy="overdue"]');
    await other.result(1,135);
    assert.match(await other.text('.jp-shift-state'),/Check SCO again/);
    assert.equal(await other.page.locator('.jp-next').count(),0);
    await other.click('[data-jpolicy="current"]');
    await other.result(4,135);
    await other.click('[data-shift="restore"]');
    await other.result(1,135);
    await other.at('.jp-next').waitFor();
    await click('[data-shift="withdraw"]');
    await at('.jp-shift-state:has-text("Withdrawn")').waitFor();
    await other.click('[data-shift="check"]');
    await other.at('.jp-shift-state:has-text("Withdrawn")').waitFor();
    note('Reload, separate browser, private SCO recommendation, read-only restore and withdrawal');
  } finally {
    await owner.ctx.close();
    await other.ctx.close();
  }
}

module.exports = { launch, desk, root, note, events, errors, out, site };
if (require.main === module) (async () => {
  const browser = await launch();
  try { await run(browser); }
  finally {
    if (out) fs.writeFileSync(path.join(out,'results.json'), JSON.stringify({ events, errors },null,2));
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode=1; });
