// End to end for /join and /join/renter in headless Chromium against
// the stub: node tools/book/stub-server.mjs 8787 &  node tools/join/e2e.mjs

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
const reset = (q = '') => fetch(`${BASE}/__reset${q}`).then((r) => r.json());
const log = () => fetch(`${BASE}/__log`).then((r) => r.json());
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
let n = 0;

const browser = await chromium.launch();
async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { throw new Error(`page error: ${e.message}`); });
  return { ctx, page };
}
async function snap(page, name) {
  const text = await page.textContent('main');
  assert.ok(!/\bnull\b|\bundefined\b/.test(text), `stray null/undefined on ${name}`);
  if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), fullPage: true }); }
}
async function signUp(page) {
  await page.waitForSelector('[data-key=signup]');
  await snap(page, 'account');
  await page.fill('#f-firstName', 'Ray');
  await page.fill('#f-lastName', 'Diaz');
  await page.fill('#f-email', 'ray@example.com');
  await page.fill('#f-phone', '501-555-0199');
  await page.fill('#f-password', 'longenough1');
  await page.click('[data-key=signup]');
  await page.waitForSelector('#f-code');
  await page.fill('#f-code', '123456');
  await page.click('[data-key=verify]');
}
async function phoneSignUp(page, { email } = {}) {
  await page.waitForSelector('[data-key=phone-signup]');
  await page.click('[data-key=phone-signup]');
  await page.waitForSelector('[data-key=phone-signup-send]');
  await page.fill('#f-firstName', 'Ray');
  await page.fill('#f-lastName', 'Diaz');
  await page.fill('#f-phone', '501-555-0199');
  if (email) await page.fill('#f-email', email);
  await page.click('[data-key=phone-signup-send]');
  await page.waitForSelector('#f-code');
  await page.fill('#f-code', '123456');
  await page.click('[data-key=verify]');
}
/** A request the page made carries the spam checks' formTrap, as a person leaves it: an empty decoy and time on screen. */
function assertTrap(entry, where) {
  assert.ok(entry && entry.formTrap, `${where} carries formTrap`);
  assert.deepEqual(Object.keys(entry.formTrap).sort(), ['hp', 'ms'], where);
  assert.equal(entry.formTrap.hp, '', `${where}: the decoy left empty`);
  assert.ok(Number.isInteger(entry.formTrap.ms) && entry.formTrap.ms > 0, `${where}: whole ms on screen (${entry.formTrap.ms})`);
}
/** The one decoy on the page: in the form, out of sight, out of the tab order, hidden from screen readers. */
async function assertDecoy(page, where) {
  const d = await page.$$eval('input[name=nohm_extra_field]', (els) => els.map((el) => {
    const wrap = el.closest('[aria-hidden="true"]');
    const r = el.getBoundingClientRect();
    return { inForm: Boolean(el.closest('form')), hidden: Boolean(wrap), display: wrap && getComputedStyle(wrap).display, right: r.right, tabindex: el.getAttribute('tabindex'), autocomplete: el.getAttribute('autocomplete'), label: el.closest('label').textContent };
  }));
  assert.equal(d.length, 1, `${where}: one decoy`);
  assert.deepEqual({ ...d[0], right: d[0].right <= 0 }, { inForm: true, hidden: true, display: 'block', right: true, tabindex: '-1', autocomplete: 'off', label: 'Leave this empty' }, where);
}

const tmp = path.join(os.tmpdir(), 'nohm-doc.png');
fs.writeFileSync(tmp, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));

// ── Pro ───────────────────────────────────────────────────────────
{
  await reset();
  const { ctx, page } = await fresh();
  await page.goto(`${BASE}/join/${api}`);
  await signUp(page);

  // The optional invite step, once the pro account exists: the server found an invite for this phone.
  await page.waitForSelector('[data-key=invite-lookup]');
  await page.waitForFunction(() => document.getElementById('f-proInviteCode').value === 'ckinvray0001');
  assert.match(await page.textContent('.b-line'), /Kristi M invited you/);
  await snap(page, 'pro-invite');
  // Someone else's code: previewed, then refused by the server in its own words.
  await page.fill('#f-proInviteCode', 'ckinvother002');
  await page.click('[data-key=invite-lookup]');
  await page.waitForSelector('[data-key=invite-accept]');
  assert.match(await page.textContent('.b-preview'), /From Kristi M/);
  await page.click('[data-key=invite-accept]');
  await page.waitForFunction(() => /sent to a different phone number/.test(document.querySelector('p.b-err').textContent));
  // A code that doesn't exist: the server's 404 message.
  await page.fill('#f-proInviteCode', 'nope1234');
  await page.click('[data-key=invite-lookup]');
  await page.waitForFunction(() => /Invite code not found/.test(document.querySelector('p.b-err').textContent));
  assert.equal(await page.$('[data-key=invite-accept]'), null);
  await page.fill('#f-proInviteCode', ' ckinvray0001 ');
  await page.click('[data-key=invite-lookup]');
  await page.waitForSelector('[data-key=invite-accept]');
  await page.click('[data-key=invite-accept]');

  await page.waitForSelector('#f-businessName');
  await snap(page, 'pro-profile');
  await page.click('[data-key=next]');
  await page.waitForSelector('.b-field.bad');
  assert.equal(await page.textContent('#e-businessName'), '2 to 40 characters', 'problems are named per field before anything is sent');
  await page.fill('#f-businessName', 'Diaz Plumbing');
  await page.selectOption('#f-primaryTradeId', 't-plumb');
  await page.fill('#f-baseZip', '72011');
  await page.click('[data-radius="30"]');
  await page.fill('#f-yearsExperience', '11');
  await page.fill('#f-licenseNumber', 'MP-4471');
  await page.fill('#f-serviceCallFeeRange', '$89');
  await page.click('[data-key=next]');

  await page.waitForSelector('[data-doc=HEADSHOT]');
  await snap(page, 'pro-documents');
  assert.ok(await page.$('[data-doc=TRADE_LICENSE]'), 'plumbing needs a trade license');
  await page.setInputFiles('#f-doc-HEADSHOT', tmp);
  await page.waitForFunction(() => document.querySelector('[data-doc=HEADSHOT]').classList.contains('on'));
  await page.setInputFiles('#f-doc-DRIVERS_LICENSE', tmp);
  await page.waitForFunction(() => document.querySelector('[data-doc=DRIVERS_LICENSE]').classList.contains('on'));
  await page.click('[data-key=next]');

  await page.waitForSelector('[data-key=stripe]');
  await snap(page, 'pro-payouts');
  const [popup] = await Promise.all([ctx.waitForEvent('page'), page.click('[data-key=stripe]')]);
  // The tab opens inside the tap (blank), then goes to the link once the server returns it.
  await popup.waitForURL(/\/stripe\/return\//, { timeout: 10000 });
  await popup.close();
  await fetch(`${BASE}/__stripe-done`); // Stripe finished; the page polls status
  await page.waitForSelector('#f-attestedName', { timeout: 15000 });

  await snap(page, 'pro-agreement');
  assert.ok((await page.textContent('.b-standard')).includes('Price before work'), 'the Standard list is the site’s');
  await page.fill('#f-attestedName', 'R'); // the server wants 2 to 100 characters
  await page.click('[data-key=agree]');
  await page.waitForSelector('#e-attestedName:not(:empty)');
  await page.fill('#f-attestedName', 'Ray Diaz');
  await page.click('[data-key=agree]');

  await page.waitForSelector('[data-key=submit]');
  await snap(page, 'pro-review');
  assert.match(await page.textContent('.b-card'), /Diaz Plumbing/);
  assert.match(await page.textContent('.b-card'), /72011 · 30 miles/);
  assert.match(await page.textContent('.b-card'), /Stripe connected/);
  assert.match(await page.textContent('.b-card'), /2 to upload/);
  await page.click('[data-key=submit]');
  await page.waitForFunction(() => document.body.textContent.includes('Under review'));
  await snap(page, 'pro-status');
  // Both photos in: nothing more is asked for, and the rest can still be added.
  assert.equal(await page.locator('[data-photos=needed]').count(), 0);
  // Under review without them: asked for, and added from here.
  const noPhotos = async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (body.checklist) Object.assign(body.checklist, { headshot: false, driversLicense: false });
    await route.fulfill({ response: res, json: body });
  };
  await page.route('**/contractors/dashboard*', noPhotos);
  await page.reload();
  assert.match(await page.textContent('[data-photos=needed]'), /your headshot and your driver’s license/);
  await snap(page, 'pro-status-photos-needed');
  await page.click('[data-key=docs]');
  await page.waitForFunction(() => document.body.textContent.includes('Your documents'));
  await page.unroute('**/contractors/dashboard*', noPhotos);

  // A reload lands on status, from the server's dashboard, not from anything saved here.
  await page.reload();
  await page.waitForFunction(() => document.body.textContent.includes('Under review'));

  const calls = await log();
  const prof = calls.find((c) => c.method === 'PATCH' && c.path === '/contractors/profile').body;
  assert.deepEqual(prof, { firstName: 'Ray', lastName: 'Diaz', businessName: 'Diaz Plumbing', baseZip: '72011', serviceRadius: 30, primaryTradeId: 't-plumb', licenseNumber: 'MP-4471', yearsExperience: 11, serviceCallFeeRange: '$89' });
  const verify = calls.find((c) => c.path === '/auth/email-signup/verify-otp').body;
  assert.equal(verify.role, 'CONTRACTOR');
  const inv = calls.map((c) => `${c.method} ${c.path} ${c.status}`).filter((x) => x.includes('/contractor-invites/'));
  assert.deepEqual(inv, ['GET /contractor-invites/check-phone 200', 'GET /contractor-invites/code/ckinvother002 200', 'POST /contractor-invites/accept 403', 'GET /contractor-invites/code/nope1234 404', 'GET /contractor-invites/code/ckinvray0001 200', 'POST /contractor-invites/accept 201']);
  assert.deepEqual(calls.filter((c) => c.path === '/contractor-invites/accept').map((c) => c.body), [{ inviteCode: 'ckinvother002' }, { inviteCode: 'ckinvray0001' }], 'only { inviteCode }, trimmed, case kept');
  assert.equal(verify.phone, '+15015550199');
  const docs = calls.filter((c) => c.path === '/contractors/documents' && c.method === 'POST');
  assert.deepEqual(docs.map((d) => d.body._fields.docType), ['HEADSHOT', 'DRIVERS_LICENSE']);
  const seq = calls.map((c) => `${c.method} ${c.path}`).filter((x) => /stripe|attestation|video|submit-review/.test(x));
  assert.deepEqual(seq.slice(0, 2), ['GET /stripe/connect/status', 'GET /stripe/connect/status']);
  assert.ok(seq.includes('POST /stripe/connect/create'));
  assert.ok(seq.indexOf('POST /contractors/attestation') < seq.indexOf('POST /contractors/submit-review'));
  assert.ok(!seq.includes('POST /contractors/video-complete'), 'no video was shown, so none is marked watched');
  console.log('✓ Pro: sign-up → invite code (server refusal shown, then accepted) → profile+trades → documents → Stripe (new tab, polled) → agreement → submit → under review, survives reload');
  await ctx.close();
}

// ── Pro without an invite: skip it; a returning pro can still find it from the profile ──
{
  await reset();
  const { ctx, page } = await fresh();
  await page.goto(`${BASE}/join/${api}`);
  await phoneSignUp(page);
  await page.waitForSelector('[data-key=invite-skip]');
  await page.click('[data-key=invite-skip]');
  await page.waitForSelector('#f-businessName');
  await page.click('[data-key=have-invite]');
  await page.waitForSelector('[data-key=invite-lookup]');
  await page.click('[data-key=invite-skip]');
  await page.waitForSelector('#f-businessName');
  const calls = await log();
  assert.ok(!calls.some((c) => c.path === '/contractor-invites/accept'), 'skipping sends nothing');
  assert.equal(calls.find((c) => c.path === '/auth/phone-signup/verify-otp').body.role, 'CONTRACTOR');
  console.log('✓ Pro: phone sign-up, invite step skipped, reachable again from the profile');
  await ctx.close();
}

// ── An existing pro who starts a sign-up, then signs in instead: no invite step ──
{
  await reset();
  await fetch(`${BASE}/__role?r=CONTRACTOR`); // the account that signs in is a pro's
  const { ctx, page } = await fresh();
  await page.goto(`${BASE}/join/${api}`);
  await page.waitForSelector('[data-key=signup]');
  await page.fill('#f-firstName', 'Ray'); await page.fill('#f-lastName', 'Diaz'); await page.fill('#f-email', 'ray@example.com'); await page.fill('#f-phone', '501-555-0199'); await page.fill('#f-password', 'longenough1');
  await page.click('[data-key=signup]');
  await page.waitForSelector('#f-code');
  await page.click('text=Change my details');
  await page.waitForSelector('.b-tab');
  await page.click('.b-tab:nth-child(2)');
  await page.fill('#f-email', 'ava@example.com');
  await page.fill('#f-password', 'password1');
  await page.click('[data-key=signin]');
  await page.waitForSelector('#f-businessName');
  assert.equal(await page.$('[data-key=invite-lookup]'), null);
  const calls = await log();
  assert.ok(!calls.some((c) => c.path.startsWith('/contractor-invites/')), 'a sign-in never opens the invite step');
  console.log('✓ Pro: a sign-up dropped for Sign in goes straight to the pro’s step, no invite step');
  await ctx.close();
}

// ── A pro whose account was deleted, on a reload: signed out with the server's message ──
{
  await reset();
  const { ctx, page } = await fresh();
  await page.goto(`${BASE}/join/${api}`);
  await phoneSignUp(page);
  await page.waitForSelector('[data-key=invite-skip]');
  await fetch(`${BASE}/__account-stop?code=ACCOUNT_DELETED&at=request`);
  await page.reload();
  await page.waitForSelector('[data-key=stopped-ok]');
  assert.match(await page.textContent('.b-sub'), /account was deleted/);
  assert.equal(await page.evaluate(() => localStorage.getItem('nohm.book.tokens')), null);
  await page.click('[data-key=stopped-ok]');
  await page.waitForSelector('[data-key=signup]');
  console.log('✓ Pro: ACCOUNT_DELETED signs out with the server’s message, then the sign-in screen');
  await ctx.close();
}

// ── The old live server (stub legacy mode): no phone sign-up offered; email sign-up works ──
{
  await reset();
  await fetch(`${BASE}/__legacy/on`);
  const { ctx, page } = await fresh();
  await page.goto(`${BASE}/join/${api}`);
  await page.waitForSelector('.b-google-off');
  await page.waitForTimeout(200);
  assert.equal(await page.isVisible('[data-key=phone-signup]'), false);
  await signUp(page);
  await page.waitForSelector('[data-key=invite-lookup]');
  const calls = await log();
  assert.equal(calls.find((c) => c.path === '/config/web').status, 404);
  assert.ok(!calls.some((c) => c.path.startsWith('/auth/phone-signup')));
  console.log('✓ Pro on the old server: no phone sign-up button, email sign-up works');
  await ctx.close();
}

// ── Renter ────────────────────────────────────────────────────────
{
  await reset();
  const { ctx, page } = await fresh();
  await page.goto(`${BASE}/join/renter/${api}`);
  await phoneSignUp(page, { email: 'Ray@Example.com' });
  await page.waitForSelector('[data-invite="482913"]');
  await snap(page, 'renter-invite');
  assert.match(await page.textContent('[data-invite="482913"]'), /11008 Chambers Rd, Bauxite.*\$1,250 on the 1st/s);
  // The typed path first: a wrong code is refused before any call.
  await page.fill('#f-inviteCode', '12');
  await page.click('[data-key=next]');
  await page.waitForSelector('#e-inviteCode:not(:empty)');
  await page.click('[data-invite="482913"]');
  await page.waitForSelector('#f-otpCode');
  await snap(page, 'renter-confirm');
  await page.fill('#f-otpCode', '000000');
  await page.click('[data-key=accept]');
  await page.waitForSelector('#e-otpCode:not(:empty)');
  await page.fill('#f-otpCode', '123456');
  await page.click('[data-key=accept]');
  await page.waitForFunction(() => document.body.textContent.includes('Your lease is on NOHM'));
  await snap(page, 'renter-done');
  assert.match(await page.textContent('.b-card'), /Home ID •••• HNKY/);
  assert.doesNotMatch(await page.textContent('.b-card'), /7QW/);
  await page.reload();
  await page.waitForFunction(() => document.body.textContent.includes('Your lease is on NOHM'));

  const calls = await log();
  const seq = calls.map((c) => `${c.method} ${c.path}`).filter((x) => x.includes('/tenants/'));
  assert.deepEqual(seq.slice(0, 5), ['GET /tenants/my-property', 'GET /tenants/my-invites', 'GET /tenants/invite/482913', 'POST /tenants/invite/482913/send-otp', 'POST /tenants/invite/482913/accept']);
  assert.equal(calls.filter((c) => c.path.endsWith('/accept')).length, 2, 'the wrong code was sent once and refused');
  const wrong = calls.find((c) => c.path.endsWith('/accept'));
  assert.equal(wrong.status, 401, 'the server answers a wrong code with a 401 (INVALID_CODE)');
  assert.ok(!calls.some((c) => c.path === '/auth/refresh'), 'a wrong code is not a reason to refresh and send it again');
  assert.deepEqual(calls.find((c) => c.path === '/auth/phone-signup/send-otp').body, { phone: '+15015550199', role: 'TENANT' });
  assertTrap(calls.find((c) => c.path === '/auth/phone-signup/send-otp'), 'renter phone sign-up send-otp');
  assert.ok(!calls.some((c) => c.formTrap && c.path !== '/auth/phone-signup/send-otp'), 'no other call carries formTrap');
  const pv = calls.find((c) => c.path === '/auth/phone-signup/verify-otp').body;
  assert.deepEqual([pv.role, pv.email, pv.phone], ['TENANT', 'ray@example.com', '+15015550199']);
  assert.ok(calls.some((c) => c.path === '/auth/check-exists'), 'a given email is checked before the code is spent');
  console.log('✓ Renter: phone sign-up (with email) → invite (listed and typed) → text code → lease linked, survives reload; only the send-otp carries formTrap');
  await ctx.close();
}

// ── nohm.app/pro (the supply-house flyer) → /join, filled in ──────
{
  await reset();
  const { ctx, page } = await fresh();
  await page.goto(`${BASE}/pro/${api}&from=flyer`);
  await page.waitForSelector('[data-key=pro-continue]');
  await snap(page, 'pro-page');
  await assertDecoy(page, '/pro');
  await page.click('[data-key=pro-continue]');
  await page.waitForSelector('.b-field.bad');
  assert.equal(await page.textContent('#e-tradeId'), 'Pick your main trade', 'problems are named per field before anything is sent');
  assert.equal(await page.textContent('#e-zip'), 'Your 5-digit ZIP');
  assert.ok(!(await log()).some((c) => c.path === '/recruit/interest'), 'nothing sent with problems');
  await page.fill('#f-firstName', 'Dale');
  await page.fill('#f-lastName', 'Smith');
  await page.fill('#f-phone', '(501) 555-0142');
  await page.fill('#f-email', 'dale@abcair.com');
  await page.selectOption('#f-tradeId', 't-hvac');
  await page.fill('#f-zip', '72015');
  await page.fill('#f-businessName', 'ABC Air');
  await page.click('[data-key=pro-continue]');

  // On /join: phone sign-up first, with what they typed.
  await page.waitForURL(/\/join\/\?from=pro/);
  await page.waitForSelector('[data-key=phone-signup-send]');
  assert.equal(await page.inputValue('#f-firstName'), 'Dale');
  assert.equal(await page.inputValue('#f-lastName'), 'Smith');
  assert.equal(await page.inputValue('#f-phone'), '(501) 555-0142');
  assert.equal(await page.inputValue('#f-email'), 'dale@abcair.com');
  await snap(page, 'pro-page-join');
  await page.click('[data-key=phone-signup-send]');
  await page.waitForSelector('#f-code');
  await page.fill('#f-code', '123456');
  await page.click('[data-key=verify]');
  await page.waitForSelector('[data-key=invite-skip]');
  await page.click('[data-key=invite-skip]');
  await page.waitForSelector('#f-businessName');
  assert.equal(await page.inputValue('#f-businessName'), 'ABC Air');
  assert.equal(await page.inputValue('#f-primaryTradeId'), 't-hvac');
  assert.equal(await page.inputValue('#f-baseZip'), '72015');
  await snap(page, 'pro-page-profile');

  const calls = await log();
  const lead = calls.find((c) => c.method === 'POST' && c.path === '/recruit/interest');
  assert.equal(lead.status, 200);
  assert.deepEqual(lead.body, { firstName: 'Dale', lastName: 'Smith', phone: '+15015550142', tradeId: 't-hvac', zip: '72015', source: 'flyer', email: 'dale@abcair.com', businessName: 'ABC Air' });
  assertTrap(lead, '/pro POST /recruit/interest');
  assertTrap(calls.find((c) => c.path === '/auth/phone-signup/send-otp'), '/join phone sign-up send-otp');
  const verify = calls.find((c) => c.path === '/auth/phone-signup/verify-otp').body;
  assert.equal(verify.role, 'CONTRACTOR');
  assert.equal(verify.phone, '+15015550142');
  assert.ok(!calls.find((c) => c.path === '/auth/phone-signup/verify-otp').formTrap, 'verify-otp carries no formTrap');
  console.log('✓ /pro: short form → lead sent → /join phone sign-up filled in → profile starts with business, trade and ZIP; the lead and the send-otp carry formTrap (empty decoy, ms on screen)');
  await ctx.close();
}

// ── /pro with the "I'm human" box on: nothing goes until it's ticked ──
{
  await reset();
  await fetch(`${BASE}/__webconfig?mode=human`);
  const { ctx, page } = await fresh();
  await page.route('https://challenges.cloudflare.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: 'window.turnstile = { render(el, o) { window.__ts = o; return 1; }, reset() {} };' }));
  await page.goto(`${BASE}/pro/${api}`);
  await page.waitForSelector('[data-key=pro-continue]');
  await page.fill('#f-firstName', 'Dale'); await page.fill('#f-lastName', 'Smith'); await page.fill('#f-phone', '5015550142');
  await page.selectOption('#f-tradeId', 't-plumb'); await page.fill('#f-zip', '72015');
  await page.waitForFunction(() => window.__ts);
  await page.click('[data-key=pro-continue]');
  await page.waitForFunction(() => /Confirm you’re human/.test(document.querySelector('#pro-form p.b-err').textContent));
  assert.ok(!(await log()).some((c) => c.path === '/recruit/interest'));
  await page.evaluate(() => window.__ts.callback('tok-human'));
  await page.click('[data-key=pro-continue]');
  await page.waitForURL(/\/join\//);
  const lead = (await log()).find((c) => c.path === '/recruit/interest');
  assert.equal(lead.status, 200);
  assert.equal(lead.body.source, 'pro-page');
  console.log('✓ /pro: with the human check on, sent only once ticked');
  await ctx.close();
}

// ── Wrong account type ───────────────────────────────────────────
{
  await reset();
  const { ctx, page } = await fresh();
  await page.goto(`${BASE}/book/${api}`);
  await page.waitForSelector('[data-trade=PLUMBING]');
  await page.click('[data-trade=PLUMBING]');
  await page.click('.b-choice');
  await page.fill('#f-description', 'Leak under the sink, cabinet is wet.');
  await page.click('[data-key=next]');
  await page.click('[data-tier=EXPRESS]');
  await page.waitForSelector('[data-key=signup]');
  await page.fill('#f-firstName', 'Ava'); await page.fill('#f-lastName', 'Ng'); await page.fill('#f-email', 'ava@example.com'); await page.fill('#f-phone', '5125550123'); await page.fill('#f-password', 'longenough1');
  await page.click('[data-key=signup]');
  await page.waitForSelector('#f-code'); await page.fill('#f-code', '123456'); await page.click('[data-key=verify]');
  await page.waitForSelector('#f-address');
  await page.goto(`${BASE}/join/${api}`);
  await page.waitForFunction(() => document.body.textContent.includes('different kind of account'));
  await snap(page, 'wrong-role');
  console.log('✓ A homeowner on /join is told it’s a different kind of account');

  // The same homeowner, invited to rent: renting is added right here and
  // the landlord's invitation opens (owner, 2026-11-03: a renter who
  // already had NOHM "basically doesnt give you the option to do anything").
  await page.goto(`${BASE}/join/renter/${api}`);
  await page.waitForSelector('[data-key=add-renter]');
  assert.match(await page.textContent('main'), /You already have a NOHM account\./);
  await snap(page, 'renter-has-account');
  await page.click('[data-key=add-renter]');
  await page.waitForSelector('[data-invite="482913"]');
  await snap(page, 'renter-has-account-invite');
  const calls = await log();
  const added = calls.filter((c) => c.method === 'POST' && c.path === '/me/profiles/TENANT');
  assert.deepEqual(added.map((c) => c.status), [201], 'renting is added once');
  // Reloaded, the account rents now: straight to the invitation.
  await page.reload();
  await page.waitForSelector('[data-invite="482913"]');
  assert.equal((await log()).filter((c) => c.path === '/me/profiles/TENANT').length, 1);
  console.log('✓ A homeowner invited to rent: “Go to my landlord’s invite” → the landlord’s invitation, and it stays after a reload');
  await ctx.close();
}

// ── Landlord: the first screen, the account from a name and an email, their cell, the rental ──
// The first screen itself is tools/join/first-screen-e2e.mjs; the setup is run against mocked
// answers in landlord-shots.mjs and against a real local server in landlord-server-e2e.mjs.
{
  await reset();
  const { ctx, page } = await fresh();
  await page.goto(`${BASE}/join/landlord/${api}&from=lp-hero`);
  await page.waitForSelector('[data-key=start-create]');
  await page.fill('#f-fullName', 'Pat Lee');
  await page.fill('#f-email', 'pat@example.com');
  await page.check('#f-terms');
  await snap(page, 'landlord-first-screen');
  await page.click('[data-key=start-create]');
  await page.waitForSelector('[data-ll-step=cell]');
  await page.fill('#f-phone', '501-555-0123');
  await page.click('[data-key=verify-send]');
  await page.waitForSelector('#f-code');
  await page.fill('#f-code', '123456');
  await page.click('[data-key=verify-check]');
  await page.waitForSelector('[data-ll-step=address]');
  assert.match(await page.textContent('main'), /Set up your rental \(optional\): step 1 of 4/);
  await snap(page, 'landlord-address');
  // Signed in, a landlord who comes back is at the first step not done.
  await page.goto(`${BASE}/join/landlord/${api}&from=lp-hero`);
  await page.waitForSelector('[data-ll-step=address]');
  console.log('✓ Landlord: a name and an email → their cell and its code → “Add your rental” (setup, step 1 of 4); back later, the same step');
  await ctx.close();
}

// ── A landlord who already has an account: "Sign in" on the first screen ──
{
  await reset();
  const { ctx, page } = await fresh();
  await page.goto(`${BASE}/join/landlord/${api}`);
  await page.click('[data-key=have-account]');
  await page.waitForSelector('[data-key=signin]');
  const text = await page.textContent('main');
  assert.match(text, /Welcome back/);
  assert.doesNotMatch(text, /Step \d of \d/, 'signing in is not a numbered step');
  await snap(page, 'landlord-sign-in');
  // "New to NOHM" is the first screen again.
  await page.click('[role=tab]:has-text("New to NOHM")');
  await page.waitForSelector('[data-key=start-create]');
  console.log('✓ Landlord with an account: “Already have an account? Sign in” goes straight to sign-in, and back');
  await ctx.close();
}

await browser.close();
console.log('all join e2e runs passed');
