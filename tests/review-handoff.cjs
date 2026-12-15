'use strict';
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tls = process.env.HR_TEST_CERT && process.env.HR_URL?.startsWith('https://localhost:') ?
  require('./joint-plan.cjs') : null;
const base = tls ? tls.root.slice(0,-1) : process.env.HR_URL || 'http://127.0.0.1:58174';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use an isolated local workbench');
const out = process.env.HR_OUTPUT;
const save = (name, data) => { if (out) fs.writeFileSync(path.join(out, name), data); };
const errors = [], events = [], network = [];
const note = (name, data = {}) => { events.push({ name, ...data }); console.log('PASS', name); };
const action = (id) => '[data-action="' + id + '"]';
const view = (id) => '[data-view="' + id + '"]';
const kit = (id) => '#actions-list [data-artifact-kind="' + id + '"]';
async function fence(context) {
  await context.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    const valid = url.origin === new URL(base).origin && !/\/(agent|partner)\/(brief|ask)(\/|$)/.test(url.pathname);
    if (!valid) {
      errors.push('Unexpected request ' + url.pathname);
      return route.abort();
    }
    if (url.pathname.includes('/api/')) network.push(req.method() + ' ' + url.pathname);
    return route.continue();
  });
  await context.addInitScript(() => {
    window.copies = [];
    Object.defineProperty(navigator,'clipboard',{ configurable:true, value:{ writeText: async text => { window.copies.push(text); } } });
  });
}

async function run(browser) {
  const context = await browser.newContext({ viewport:{width:1440,height:900}, acceptDownloads:true });
  await fence(context);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(response.status() + ' ' + new URL(response.url()).pathname); });
  page.setDefaultTimeout(12000);
  const at = sel => page.locator(sel).first();
  const click = sel => at(sel).click();
  const act = name => click(action(name));
  const show = name => click(view(name));
  const primary = name => click('.today-review-primary' + action(name));
  const value = sel => at(sel).inputValue();
  const shot = async name => { if (out) await page.screenshot({ path:path.join(out, name + '.png') }); };
  const sources = () => page.locator('#actions-editor [data-evidence-id]').evaluateAll(rows => rows.map(el => el.dataset.evidenceId));
  const brief = () => value('#today-review-brief');
  const editor = () => value('#actions-body');
  const checkCopy = async (id, expected) => {
    const before = await page.evaluate(() => window.copies.length);
    await act(id);
    assert.deepEqual(await page.evaluate(n => window.copies.slice(n), before), [expected]);
  };
  const checkDownload = async (id, expected) => {
    const download = page.waitForEvent('download');
    await act(id);
    const file = await download;
    assert.equal(fs.readFileSync(await file.path(), 'utf8'), expected);
    assert.match(file.suggestedFilename(), /\.md$/);
  };
  const navigate = async () => {
    await page.goto(base + '/#/brief', {waitUntil:'domcontentloaded'});
    await at(action('review-start')).waitFor();
  };
  const initial = async () => {
    assert.match(await at('.today-recommendation').innerText(), /Cocoa Ridge Chocolatiers for 50 units/);
    await act('review-start');
    assert.match(await at('.today-test-target').innerText(), /#92 Main Street Market.*2 units needed by pick day/s);
    assert.equal(await value('#today-sim-qty'), '2');
    await primary('review-simulate');
    assert.match(await at('.today-partial').innerText(), /2 of 50 units/);
    await primary('review-to-draft');
    await at('#today-draft-body').waitFor();
    assert.equal(await value('#today-draft-qty'), '2');
    assert.match(await value('#today-draft-subject'), /Delivery follow-up for PO 2f68421d/);
    const manual = 'Please confirm the dock ETA before 10 a.m.';
    await at('#today-draft-body').fill((await value('#today-draft-body')) + '\n\n' + manual);
    const chase = 'To: ' + await value('#today-draft-to') + '\nSubject: ' + await value('#today-draft-subject') + '\n\n' + await value('#today-draft-body');
    await primary('review-mark');
    await act('hold-run');
    await at('.today-hold-result').waitFor();
    await primary('review-to-draft');
    await primary('review-mark');
    await primary('review-to-draft');
    await primary('review-mark-summary');
    return chase;
  };
  const checkBrief = async (label, expected, supplierId) => {
    assert.equal(await brief(), expected);
    await checkCopy('review-summary-copy', expected);
    await checkCopy('standup-copy', expected);
    await act('review-summary-actions');
    assert.equal(await editor(), expected);
    await checkCopy('copy', expected);
    await checkDownload('download', expected);
    const list = await at('#actions-list').innerText();
    assert.doesNotMatch(list, /Cocoa Ridge|50-unit ask|Harvest Hollow/);
    const ids = await sources();
    const purchaseLinks = ids.filter(id => id.startsWith('SUP-'));
    assert.deepEqual(purchaseLinks, supplierId ? [supplierId] : []);
    if (supplierId) assert(ids.some(id => id.startsWith(supplierId === 'SUP-0003' ? 'd9882c88' : '5b2b1e26')));
    else assert(!ids.some(id => /^(d9882c88|5b2b1e26)/.test(id)));
    save(label + '.md', expected);
    note(label + ' · Summary, both Today copies, Action Kit, clipboard, downloaded file and links', {ids});
  };
  const checkChase = async (label, expected, supplierId) => {
    await click(kit('chase-message'));
    assert.equal(await editor(), expected);
    await checkCopy('copy', expected);
    await checkDownload('download', expected);
    const ids = await sources();
    assert.deepEqual(ids.filter(id => id.startsWith('SUP-')), [supplierId]);
    save(label + '.md',expected);
    note(label + ' · edited message, clipboard, .md and evidence agree', {ids});
  };
  try {
    await navigate();
    await show('actions');
    await at('#actions-body').waitFor();
    await at('#actions-body').fill('Prior standalone notes');
    await show('brief');
    const message = await initial();
    const first = await brief();
    for (const phrase of ['3/3 reviewed','Cocoa Ridge','2f68421d','Confirm 2u','50u','Riverbend Pharmacy','118 → 118']) assert(first.includes(phrase),phrase);
    await shot('01-reviewed');
    await checkBrief('01-reviewed',first,'SUP-0003');
    assert.equal(await page.locator('.actions-previous pre').textContent(),'Prior standalone notes');
    await checkChase('02-reviewed-chase',message,'SUP-0003');
    await click(kit('standup-brief'));
    const edits = first + '\nFloor lead will call at 09:30.';
    await at('#actions-body').fill(edits);
    await show('brief');
    assert.equal(await brief(),edits);
    const manualBrief = edits + '\nPreserve this manual edit.';
    await at('#today-review-brief').fill(manualBrief);
    await checkCopy('standup-copy', manualBrief);
    await click(action('review-open-item')+'[data-review-id="candy-canes"][data-review-tab="decision"]');
    await click(action('compare-lines'));
    await click('button[data-line-id^="5b2b1e26"]');
    await click('.today-review-summary-link');
    const pending = await brief();
    assert.match(pending,/2\/3 reviewed/);
    assert.doesNotMatch(pending,/3\/3 reviewed|Cocoa Ridge|2f68421d|Harvest Hollow|c14fb3be|Procurement|440u|Preserve this/);
    assert.equal(await page.locator('.today-review-stale-copy pre').textContent(),manualBrief);
    assert(await at(action('review-summary-copy')).isDisabled());
    assert(await at(action('standup-copy')).isDisabled());
    assert(!(await at('#today-review-brief').isEditable()));
    await shot('03-preserved-edit');
    await act('review-summary-actions');
    assert.equal(await editor(),pending);
    assert(await at(action('copy')).isDisabled());
    assert(await at(action('download')).isDisabled());
    await click(kit('chase-message'));
    assert.equal(await page.locator('#actions-body').count(),0);
    assert.equal(await page.locator('#actions-editor [data-action="download"]').count(),0);
    await show('brief');
    page.once('dialog', dialog => dialog.dismiss());
    await act('review-summary-regenerate');
    assert.equal(await page.locator('.today-review-stale-copy pre').textContent(),manualBrief);
    note('Incoming changes preserve edits, block stale exports and respect cancellation');
    page.once('dialog', dialog => dialog.accept());
    await act('review-summary-regenerate');
    assert.equal(await page.locator('.today-review-stale-copy pre').count(),0);
    await checkBrief('04-recheck',pending,null);
    await show('brief');
    await click(action('review-open-item')+'[data-review-id="candy-canes"]');
    await primary('review-simulate');
    await primary('review-to-draft');
    assert.match(await value('#today-draft-body'),/before 10 a.m./);
    assert(await at(action('draft-copy')).isDisabled());
    await primary('review-draft-regenerate');
    assert.match(await value('#today-draft-body'),/before 10 a.m./);
    await primary('review-draft-regenerate');
    await at('.today-review-primary'+action('review-mark-summary')).waitFor();
    assert.match(await value('#today-draft-subject'),/Delivery follow-up for PO c14fb3be/);
    assert.doesNotMatch(await value('#today-draft-subject'),/Past-due/);
    const harvest = 'To: ' + await value('#today-draft-to') + '\nSubject: ' + await value('#today-draft-subject') + '\n\n' + await value('#today-draft-body');
    await primary('review-mark-summary');
    const next = await brief();
    assert.match(next,/3\/3 reviewed/);
    assert.match(next,/Harvest Hollow[\s\S]*280u[\s\S]*c14fb3be[\s\S]*2026-12-16[\s\S]*Confirm 2u/);
    assert.doesNotMatch(next,/2f68421d|Cocoa Ridge|440u|Preserve this/);
    await shot('05-harvest');
    await checkBrief('05-harvest',next,'SUP-0004');
    await checkChase('06-harvest-chase',harvest,'SUP-0004');
    await shot('06-harvest-chase');
    await act('open-draft');
    await at('#today-draft-body').waitFor();
    await at('#today-draft-body').fill((await value('#today-draft-body')) + '\nConfirm using the revised gate.');
    assert(await at(action('draft-download')).isDisabled());
    await show('actions');
    await click(kit('standup-brief'));
    assert.doesNotMatch(await editor(), /Procurement|Cocoa Ridge|Harvest Hollow|c14fb3be|2f68421d/);
    await click(kit('chase-message'));
    assert.equal(await page.locator('#actions-body').count(), 0);
    note('A later manual edit reopens the step and direct navigation cannot export the previous draft');
    await show('brief');
    await page.reload({waitUntil:'domcontentloaded'});
    await act('review-start');
    await act('review-defer');
    await click('.today-review-summary-link');
    const deferred = await brief();
    assert.match(deferred,/1 deferred/);
    assert.doesNotMatch(deferred,/Procurement|440u|c14fb3be|2f68421d|Cocoa Ridge|Harvest Hollow/);
    await checkBrief('07-deferred',deferred,null);
    await click(kit('chase-message'));
    assert.equal(await page.locator('#actions-body').count(),0);
    await shot('07-deferred');
    assert.deepEqual(errors, []);
    note('Deferred step has no procurement material or leaked PO');
  } catch (e) {
    await shot('failed');
    console.error(await page.locator('#today-queue-head,.today-review-primary,#actions-editor h3').allTextContents(),errors);
    throw e;
  } finally {
    save('results.json', JSON.stringify({events, errors, network},null,2));
    console.log('Checks recorded', events.length);
  }
}
(async () => {
  const browser = tls ? await tls.launch() : await chromium.launch({ channel:'msedge', headless:true });
  try {await run(browser);} finally {await browser.close();}
})().catch(e => {console.error(e);process.exitCode=1});
