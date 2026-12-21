// End to end for the pro safety pledge on /join in headless Chromium
// against the stub: node tools/book/stub-server.mjs 8787 &
//   node tools/join/pledge-e2e.mjs        (SHOTS=dir keeps screenshots)
//
// Off: the walk is as before. On: the step after the agreement, the
// server's words, a No that goes on, a Yes that is explained (with an
// attachment) and gets the calm screen, a name the server refuses, and
// the screen at 320 wide and with large text.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }

const PORT = Number(process.env.PORT || 8787);
const BASE = `http://localhost:${PORT}`;
const api = `?api=${BASE}/api/v1`;
const reset = () => fetch(`${BASE}/__reset`).then((r) => r.json());
const log = () => fetch(`${BASE}/__log`).then((r) => r.json());
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
async function fresh(viewport = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { throw new Error(`page error: ${e.message}`); });
  return { ctx, page };
}
async function snap(page, name) {
  const text = await page.textContent('main');
  assert.ok(!/\bnull\b|\bundefined\b/.test(text), `stray null/undefined on ${name}`);
  if (!shots) return;
  // The whole page as one tall screen, so the bar at the top stays at the top.
  const was = page.viewportSize();
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: was.width, height: tall });
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
  await page.setViewportSize(was);
}
/** Nothing wider than the screen. */
async function assertFits(page, where) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(over <= 0, `${where}: scrolls sideways by ${over}px`);
}

const tmp = path.join(os.tmpdir(), 'nohm-pledge-doc.png');
fs.writeFileSync(tmp, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));

/** A new pro, through to the agreement signed. */
async function toAgreementSigned(page, ctx) {
  await page.goto(`${BASE}/join/${api}`);
  await page.waitForSelector('[data-key=signup]');
  await page.fill('#f-firstName', 'Ray');
  await page.fill('#f-lastName', 'Diaz');
  await page.fill('#f-email', 'ray@example.com');
  await page.fill('#f-phone', '501-555-0199');
  await page.fill('#f-password', 'longenough1');
  await page.click('[data-key=signup]');
  await page.waitForSelector('#f-code');
  await page.fill('#f-code', '123456');
  await page.click('[data-key=verify]');
  await page.waitForSelector('[data-key=invite-lookup]');
  await page.click('.b-foot .b-btn.sec'); // skip the invite
  await page.waitForSelector('#f-businessName');
  await page.fill('#f-businessName', 'Diaz Plumbing');
  await page.selectOption('#f-primaryTradeId', 't-plumb');
  await page.fill('#f-baseZip', '72011');
  await page.click('[data-radius="30"]');
  await page.click('[data-key=next]');
  await page.waitForSelector('[data-doc=HEADSHOT]');
  await page.click('[data-key=next]');
  await page.waitForSelector('[data-key=stripe]');
  const [popup] = await Promise.all([ctx.waitForEvent('page'), page.click('[data-key=stripe]')]);
  await popup.waitForURL(/\/stripe\/return\//, { timeout: 10000 });
  await popup.close();
  await fetch(`${BASE}/__stripe-done`);
  await page.waitForSelector('#f-attestedName', { timeout: 15000 });
  await page.fill('#f-attestedName', 'Ray Diaz');
  await page.click('[data-key=agree]');
}

// ── Off (the default): no step, nothing asked ─────────────────────
{
  await reset();
  const { ctx, page } = await fresh();
  await toAgreementSigned(page, ctx);
  await page.waitForSelector('[data-key=submit]');
  assert.equal(await page.$('[data-pledge]'), null);
  assert.ok(!(await page.textContent('main')).includes('Safety'), 'no pledge row or step while off');
  const calls = (await log()).map((c) => `${c.method} ${c.path}`);
  assert.ok(!calls.includes('GET /contractors/safety-pledge'), 'not even asked for while off');
  await ctx.close();
  console.log('✓ Off: the walk goes agreement → submit, the pledge is never fetched');
}

// ── On: answer No ─────────────────────────────────────────────────
{
  await reset();
  await fetch(`${BASE}/__pledge?on=1`);
  const { ctx, page } = await fresh();
  await toAgreementSigned(page, ctx);
  await page.waitForSelector('[data-pledge=ask]');
  const text = await page.textContent('main');
  for (const words of ['Safety pledge', 'NOHM pros work inside people’s homes. Answer truthfully.', 'Have you ever been convicted of, or pleaded guilty or no contest to, any of these?', 'Burglary, home invasion, or theft or fraud against a customer', 'No, none of these', 'I swear that my answer is true and complete.'])
    assert.ok(text.includes(words), `the server's words are shown: ${words}`);
  assert.ok(!/background check/i.test(text), 'never claims a background check');
  assert.equal(await page.getAttribute('#f-pledgeName', 'autocomplete'), 'name');
  const px = await page.$eval('#f-pledgeName', (el) => parseFloat(getComputedStyle(el).fontSize));
  assert.ok(px >= 16, `the name field is ${px}px`);
  const tall = await page.$$eval('.b-choice', (els) => els.map((el) => el.getBoundingClientRect().height));
  assert.ok(tall.every((t) => t >= 56), `big answer buttons (${tall})`);
  assert.ok(await page.isHidden('.b-pledge-yes'), 'the explanation shows only after Yes');
  await assertFits(page, 'pledge at 390');
  await snap(page, 'web-pledge');

  // Nothing is sent until there's an answer and a full name.
  await page.click('[data-key=pledge-sign]');
  assert.match(await page.textContent('.b-choices + .b-err'), /Choose an answer/);
  await page.click('[data-answer=NO]');
  assert.equal(await page.getAttribute('[data-answer=NO]', 'aria-checked'), 'true');
  // A name that isn't the account's: the server's own words, under the field.
  await page.fill('#f-pledgeName', 'Ray Smith');
  await page.click('[data-key=pledge-sign]');
  await page.waitForFunction(() => /last name must match/.test(document.getElementById('e-pledgeName').textContent));
  await page.fill('#f-pledgeName', 'Ray Diaz');
  await page.click('[data-key=pledge-sign]');
  await page.waitForSelector('[data-key=submit]');
  assert.match(await page.textContent('.b-card'), /Safety pledge\s*Answered/);
  await page.click('[data-key=submit]');
  await page.waitForFunction(() => document.body.textContent.includes('Under review'));
  const calls = await log();
  const signed = calls.filter((c) => c.method === 'POST' && c.path === '/contractors/safety-pledge').pop();
  assert.deepEqual(signed.body, { version: 'v2', answer: 'NO', typedName: 'Ray Diaz' });
  assert.deepEqual(calls.find((c) => c.path === '/contractors/submit-review').body, { safetyPledge: true });
  await ctx.close();
  console.log('✓ On, No: the server’s words, a mismatched name refused in the server’s words, signed, submitted');
}

// ── On: answer Yes, explained, with an attachment ─────────────────
{
  await reset();
  await fetch(`${BASE}/__pledge?on=1`);
  const { ctx, page } = await fresh();
  await toAgreementSigned(page, ctx);
  await page.waitForSelector('[data-pledge=ask]');
  await page.click('[data-answer=YES]');
  await page.waitForSelector('.b-pledge-yes:not([hidden])');
  assert.match(await page.textContent('.b-pledge-prompt'), /Please explain, and attach any relevant information, for a case-by-case review\./);
  assert.equal(await page.textContent('.b-count'), '0 / 2,000');
  await page.fill('#f-pledgeName', 'Ray Diaz');
  await page.fill('#f-pledgeExplanation', 'Too short');
  await page.click('[data-key=pledge-sign]');
  assert.match(await page.textContent('#e-pledgeExplanation'), /at least 20 characters/);
  await page.fill('#f-pledgeExplanation', 'In 2011 I pleaded no contest to a burglary charge. I finished probation in 2013.');
  assert.equal(await page.textContent('.b-count'), '80 / 2,000');
  await page.setInputFiles('.b-pledge-yes input[type=file]', tmp);
  await page.waitForSelector('.b-files li');
  await assertFits(page, 'pledge (Yes) at 390');
  await snap(page, 'web-pledge-yes');
  await page.click('[data-key=pledge-sign]');
  await page.waitForSelector('[data-pledge=REVIEW_NEEDED]');
  const after = await page.textContent('main');
  assert.ok(after.includes('Thank you for being honest.'));
  assert.ok(after.includes('NOHM will review your answer and get back to you.'));
  assert.ok(after.includes('Questions? Write to support@nohm.app.'));
  assert.ok(!after.includes('can’t approve'), 'a Yes is reviewed, not ended');
  await snap(page, 'web-pledge-after-yes');
  const sent = (await log()).filter((c) => c.method === 'POST' && c.path === '/contractors/safety-pledge').pop();
  assert.deepEqual(sent.body._fields, { version: 'v2', answer: 'YES', typedName: 'Ray Diaz', explanation: 'In 2011 I pleaded no contest to a burglary charge. I finished probation in 2013.' });
  assert.deepEqual(sent.body._files.map((f) => [f.field, f.type]), [['files', 'image/png']]);
  // They can still send the application; it waits on the review.
  await page.click('[data-key=next]');
  await page.waitForSelector('[data-key=submit]');
  await page.click('[data-key=submit]');
  await page.waitForSelector('[data-pledge=REVIEW_NEEDED]');
  assert.ok((await page.textContent('[data-pledge=REVIEW_NEEDED]')).includes('NOHM will review your answer'));
  await ctx.close();
  console.log('✓ On, Yes: explanation (20 to 2,000, counted) and an attachment sent as a form, the calm screen, still able to submit');
}

// ── 320 wide, and large text ──────────────────────────────────────
for (const [name, viewport, zoom] of [['320', { width: 320, height: 640 }, 1], ['large-text', { width: 390, height: 844 }, 1.5]]) {
  await reset();
  await fetch(`${BASE}/__pledge?on=1`);
  const { ctx, page } = await fresh(viewport);
  await toAgreementSigned(page, ctx);
  await page.waitForSelector('[data-pledge=ask]');
  // Large text: the reader's own bigger default size.
  if (zoom !== 1) await page.addStyleTag({ content: `html { font-size: ${zoom * 100}% !important; } body, .b-choice, .b-field input, .b-field textarea, .b-pledge-items, .b-pledge-oath { font-size: ${zoom * 16}px !important; }` });
  await page.click('[data-answer=YES]');
  await page.fill('#f-pledgeName', 'Ray Diaz');
  await assertFits(page, `pledge at ${name}`);
  const clipped = await page.$$eval('.b-choice, .b-pledge-items li, .b-pledge-oath, .b-pledge-prompt', (els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length);
  assert.equal(clipped, 0, `${name}: no words cut off`);
  await snap(page, `web-pledge-${name}`);
  await ctx.close();
  console.log(`✓ ${name}: nothing sideways, nothing cut off`);
}

await browser.close();
console.log('All safety pledge runs passed.');
