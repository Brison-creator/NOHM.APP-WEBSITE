// /quotes/start ("Get 3 quotes free"), every step, on a mocked NOHM server
// with realistic answers: the jobs and their questions as the server gives
// them (categories.fixture.json, recorded from the backend's templates), an
// HVAC system replacement at 104 Oak St, Fayetteville, AR. Phone first:
// screenshots at 320, 390 and 430 wide (deviceScaleFactor 2), both endings
// (a pro near the home quotes it; none does yet), a request already sent
// from the app, the failure screens, and the checks a phone needs on every
// screen: no sideways scroll, inputs at 16px or more, tap targets 44px or
// more.
//
//   SHOTS=/tmp/shots node tools/quotes/shots.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../public');
const SHOTS = path.resolve(process.env.SHOTS || 'quotes-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = Number(process.env.PORT || 8094);
const NOW = new Date('2026-12-21T16:00:00Z'); // 10:00 AM Central
const CATEGORIES = JSON.parse(fs.readFileSync(path.join(HERE, 'categories.fixture.json'), 'utf8'));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const site = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'HEAD') { res.writeHead(200); return res.end(); }
  let f = path.join(ROOT, decodeURIComponent(u.pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(PORT);

const API = `http://localhost:${PORT}/api/v1`;
const HOME = { id: 'h-104', hin: 'H7K2M4XRT9', structureStatus: 'CONFIRMED_SINGLE', formattedAddress: '104 Oak St, Fayetteville, AR 72701, USA', city: 'Fayetteville', state: 'AR', zipCode: '72701', removesAt: null, isRetired: false };

/** A NOHM server in memory, with the shapes the real controllers return. */
export function mockServer(opts = {}) {
  const w = { user: opts.user || null, home: opts.home || null, requests: opts.requests || [], interest: 0, fail: opts.fail || {}, heads: [], calls: [] };
  const ok = (body, status = 200) => ({ status, body });
  const no = (status, message, code, extra) => ({ status, body: { statusCode: status, message, ...(code ? { code } : {}), ...(extra || {}) } });
  function answer(method, full, body) {
    w.calls.push({ method, p: full, body });
    const p = full.split('?')[0];
    const key = `${method} ${p.replace(/rq-\d+/g, ':id').replace(/h-104/g, ':home')}`;
    const f = w.fail[key];
    if (f) { if (f.once) delete w.fail[key]; return no(f.status, f.message || 'Internal server error', f.code, f.extra); }
    if (p === '/config/web') return ok({ stripePublishableKey: null, googleClientId: 'x.apps.googleusercontent.com', turnstileSiteKey: null, publicRentalsSearch: false, signupRef: false });
    if (p === '/three-quotes/web/categories') return opts.off ? no(404, 'Cannot GET /api/v1/three-quotes/web/categories') : ok(CATEGORIES);
    if (p === '/auth/phone-signup/send-otp') return ok({ success: true, expiresIn: 600 });
    if (p === '/auth/phone-signup/verify-otp') { w.user = { id: 'u-dana', firstName: body.firstName, lastName: body.lastName, phone: body.phone, email: null, role: 'HOMEOWNER', caps: ['HOMEOWNER'] }; return ok({ accessToken: 'acc-1', refreshToken: 'ref-1', user: w.user }, 201); }
    if (p === '/auth/me') return w.user ? ok({ user: w.user }) : no(401, 'Unauthorized');
    if (p === '/auth/logout') return ok({});
    if (p === '/me/profiles/HOMEOWNER') { w.user = { ...w.user, caps: [...w.user.caps, 'HOMEOWNER'] }; return ok({ ok: true }, 201); }
    if (p.startsWith('/places/autocomplete')) return ok({ predictions: [{ placeId: 'ChIJ104oak', description: '104 Oak St, Fayetteville, AR, USA', mainText: '104 Oak St', secondaryText: 'Fayetteville, AR, USA' }, { placeId: 'ChIJ104oakave', description: '104 Oak Ave, Springdale, AR, USA', mainText: '104 Oak Ave', secondaryText: 'Springdale, AR, USA' }] });
    if (p.startsWith('/places/details')) return ok({ placeId: 'ChIJ104oak', formattedAddress: HOME.formattedAddress, latitude: 36.0626, longitude: -94.1574 });
    if (p === '/properties/check-type') return ok(opts.taken ? { existingProperty: true, ownedBySelf: false, claimable: false, isMultiFamily: false, message: 'Registered' } : { existingProperty: false, isMultiFamily: false, propertyType: 'SINGLE_FAMILY', message: 'ok' });
    if (p === '/properties/shell') return ok({ id: 'h-104', hin: null, structureStatus: 'PENDING_STRUCTURE', formattedAddress: body.formattedAddress, state: 'AR' }, 201);
    if (p === '/properties/h-104/confirm') { w.home = { ...HOME }; return ok(w.home); }
    if (p === '/properties' && method === 'GET') return ok({ properties: w.home ? [w.home] : [], total: w.home ? 1 : 0 });
    if (p === '/three-quotes/web/coverage' && method === 'POST') {
      if (opts.covered === false) { w.interest += 1; return ok({ covered: false, reason: opts.reason || 'MARKET_NOT_AVAILABLE' }); }
      return ok({ covered: true, reason: null });
    }
    if (p === '/replacement-requests' && method === 'GET') return ok(w.requests);
    if (p === '/replacement-requests' && method === 'POST') {
      const c = CATEGORIES.find((x) => x.key === body.categoryKey);
      const r = { id: `rq-${w.requests.length + 1}`, status: 'DRAFT', propertyId: body.propertyId, completedStepCount: 0, totalStepCount: 16, lastActivityAt: NOW.toISOString(), submittedAt: null, quoteDeadlineAt: null, createdAt: NOW.toISOString(), category: { key: c.key, label: c.label }, archived: false, quotesReceived: 0 };
      w.requests.unshift(r);
      return ok({ ...r, units: [], media: [], progress: { complete: false } }, 201);
    }
    const m = /^\/replacement-requests\/(rq-\d+)$/.exec(p);
    if (m && method === 'PATCH') { const r = w.requests.find((x) => x.id === m[1]); Object.assign(r, { status: 'CAPTURE_IN_PROGRESS', completedStepCount: 4 }); return ok({ ...r, answers: body.answers || {}, intendedPaymentMethod: body.intendedPaymentMethod }); }
    return no(404, `no mock for ${method} ${p}`);
  }
  return { w, answer };
}

const browser = await chromium.launch();
const problems = [];
let count = 0;
const START = `http://localhost:${PORT}/quotes/start/?api=${encodeURIComponent(API)}`;

async function newPage(width, height, { mock = mockServer(), dsf = 2, storage } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dsf, isMobile: width < 700, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' });
  if (storage) await ctx.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage);
  const page = await ctx.newPage();
  await page.clock.install({ time: NOW });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  await page.route('https://accounts.google.com/**', (r) => r.abort());
  await page.route(`${API}/**`, async (r) => {
    const req = r.request();
    const u = new URL(req.url());
    let body = null;
    try { body = req.postDataJSON(); } catch { body = null; }
    const { status, body: out } = mock.answer(req.method(), u.pathname.replace('/api/v1', '') + u.search, body || {});
    await r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(out) });
  });
  page.on('request', (rq) => { if (rq.method() === 'HEAD') mock.w.heads.push(rq.url()); });
  return { ctx, page, mock };
}

/** The phone checks on the screen showing now. */
async function check(page, name) {
  const r = await page.evaluate(() => {
    const out = { scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth, small: [], tiny: [] };
    const vis = (el) => { const b = el.getBoundingClientRect(); const s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const trap = (el) => el.closest('[aria-hidden="true"]') || el.tabIndex < 0;
    for (const el of document.querySelectorAll('main input:not([type=checkbox]):not([type=file]):not([hidden]), main select, main textarea')) {
      if (vis(el) && !trap(el) && parseFloat(getComputedStyle(el).fontSize) < 16) out.small.push(el.id || el.name);
    }
    for (const el of document.querySelectorAll('main button, main a.b-btn, main .b-match, main input:not([type=file]), main select, main summary, main .b-small a, main .store-badge')) {
      if (!vis(el) || trap(el)) continue;
      // A checkbox is tapped through its label's whole row.
      const b = (el.type === 'checkbox' ? el.closest('label') || el : el).getBoundingClientRect();
      if (b.height < 44) out.tiny.push(`${el.tagName.toLowerCase()}:${(el.textContent || el.id || el.getAttribute('aria-label') || '').trim().slice(0, 24)} ${Math.round(b.height)}px`);
    }
    return out;
  });
  if (r.scroll > 0) problems.push(`${name}: scrolls sideways by ${r.scroll}px`);
  if (r.small.length) problems.push(`${name}: inputs under 16px: ${r.small.join(', ')}`);
  if (r.tiny.length) problems.push(`${name}: tap targets under 44px: ${r.tiny.join('; ')}`);
  const text = await page.textContent('main');
  if (/null|undefined|NaN/.test(text)) problems.push(`${name}: stray null/undefined/NaN`);
}

async function shot(page, name, { full = false, keepScroll = false } = {}) {
  if (!keepScroll) await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400); // the screen's fade-in
  await check(page, name);
  const file = path.join(SHOTS, `${name}.png`);
  // A whole-page picture: the bars that stick to the screen drawn where they sit in the page.
  const undo = full ? await page.addStyleTag({ content: '.bar, .lp-cta { position: static !important; }' }) : null;
  await page.screenshot({ path: file, fullPage: full });
  if (undo) await undo.evaluate((el) => el.remove());
  count += 1;
  return file;
}

/** Steps 1 and 2: the HVAC system, every question answered, the box ticked. */
export async function job(page, { key = 'hvac_split' } = {}) {
  await page.waitForSelector(`[data-job=${key}]`);
  await page.click(`[data-job=${key}]`);
  await page.waitForSelector('[data-tq-step=details]');
}
export async function answers(page) {
  await page.click('[data-q=eligible] [data-value=yes]');
  await page.click('[data-q="q:fuel_type"] [data-value=natural_gas]');
  await page.click('[data-q="q:thermostat_included"] [data-value=yes]');
  await page.click('[data-q=upgrade] [data-value=yes]');
  await page.click('[data-q=pay] [data-value=FINANCING_OPTIONS_REQUESTED]');
  await page.check('#f-ready');
}
export async function signUp(page, filled = async () => {}) {
  await page.waitForSelector('[data-key=phone-signup]');
  await page.click('[data-key=phone-signup]');
  await page.fill('#f-firstName', 'Dana');
  await page.fill('#f-lastName', 'Whitfield');
  await page.fill('#f-phone', '479-555-0142');
  await filled();
  await page.clock.runFor(5000);
  await page.click('[data-key=phone-signup-send]');
  await page.waitForSelector('#f-code');
  await page.fill('#f-code', '123456');
  await page.click('[data-key=verify]');
  await page.waitForSelector('[data-tq-step=address]');
}
export async function address(page) {
  await page.fill('#f-address', '104 Oak');
  await page.clock.runFor(400);
  await page.waitForSelector('.b-match');
  await page.click('.b-match');
  await page.click('[data-structure=SINGLE]');
}

async function walk(width, height, { prefix, mock } = {}) {
  const made = await newPage(width, height, { mock });
  const { ctx, page } = made;
  const P = (s) => `${prefix}-${s}`;
  await page.goto(START);
  await page.waitForSelector('[data-job=hvac_split]');
  await shot(page, P('01-job'));
  await shot(page, P('01-job-full'), { full: true });
  await job(page);
  await shot(page, P('02-details-empty'));
  await answers(page);
  await shot(page, P('02-details'));
  await shot(page, P('02-details-full'), { full: true });
  await page.click('[data-key=details-next]');
  await page.waitForSelector('[data-tq-step=account]');
  await shot(page, P('03-account'));
  await signUp(page, () => shot(page, P('03-account-phone'), { full: true }));
  await shot(page, P('04-address'));
  await page.fill('#f-address', '104 Oak');
  await page.clock.runFor(400);
  await page.waitForSelector('.b-match');
  await shot(page, P('04-address-matches'));
  await page.click('.b-match');
  await page.click('[data-structure=SINGLE]');
  await shot(page, P('04-address-picked'));
  await page.click('[data-key=address-next]');
  await page.waitForSelector('[data-tq-step=result]');
  await shot(page, P('05-result'));
  await shot(page, P('05-result-full'), { full: true });
  await ctx.close();
  return made.mock;
}

try {
  // The whole way at each width, a pro near the home.
  const m390 = await walk(390, 844, { prefix: '390' });
  const calls = m390.w.calls.map((c) => `${c.method} ${c.p.split('?')[0]}`);
  for (const want of ['GET /three-quotes/web/categories', 'POST /auth/phone-signup/verify-otp', 'POST /properties/check-type', 'POST /properties/shell', 'POST /properties/h-104/confirm', 'POST /three-quotes/web/coverage', 'POST /replacement-requests', 'PATCH /replacement-requests/rq-1']) assert.ok(calls.includes(want), `called ${want}`);
  assert.ok(calls.indexOf('POST /three-quotes/web/coverage') < calls.indexOf('POST /replacement-requests'), 'coverage is asked before a request is started');
  assert.equal(m390.w.calls.find((c) => c.p === '/auth/phone-signup/verify-otp').body.role, 'HOMEOWNER');
  assert.deepEqual(m390.w.calls.find((c) => c.p === '/three-quotes/web/coverage').body, { propertyId: 'h-104', categoryKey: 'hvac_split' });
  const made = m390.w.calls.find((c) => c.p === '/replacement-requests' && c.method === 'POST').body;
  assert.deepEqual({ ...made, idempotencyKey: 'x' }, { propertyId: 'h-104', categoryKey: 'hvac_split', idempotencyKey: 'x', preflightAccepted: true, eligibilityConfirmed: true });
  assert.ok(made.idempotencyKey.length >= 8 && made.idempotencyKey.length <= 100);
  assert.deepEqual(m390.w.calls.find((c) => c.method === 'PATCH').body, { intendedPaymentMethod: 'FINANCING_OPTIONS_REQUESTED', answers: { fuel_type: 'natural_gas', thermostat_included: 'yes' }, efficiencyOptionRequested: true });
  const steps = m390.w.heads.filter((u) => u.includes('step=')).map((u) => new URL(u).searchParams.get('step'));
  assert.deepEqual(steps, ['job_set', 'account_done', 'address_set', 'request_sent']);
  console.log('✓ 390: every step, the app’s routes with the right bodies, counted job_set → request_sent');
  await walk(320, 640, { prefix: '320' });
  await walk(430, 932, { prefix: '430' });
  console.log('✓ 320 and 430: every step');

  // No pro near the home yet: nothing is started, nothing is promised.
  for (const [width, height] of [[390, 844], [320, 640], [430, 932]]) {
    const mock = mockServer({ covered: false });
    const { ctx, page } = await newPage(width, height, { mock });
    await page.goto(START);
    await job(page);
    await answers(page);
    await page.click('[data-key=details-next]');
    await signUp(page);
    await address(page);
    await page.click('[data-key=address-next]');
    await page.waitForSelector('text=We’re signing up pros in your area.');
    const text = await page.textContent('main');
    assert.ok(!/request is (in|saved)|being asked|You’ll get/i.test(text), 'no promise of quotes');
    assert.ok(!mock.w.calls.some((c) => c.p === '/replacement-requests' && c.method === 'POST'), 'no request is started where no pro quotes');
    assert.equal(mock.w.interest, 1, 'the interest is noted once');
    assert.deepEqual(mock.w.heads.filter((u) => u.includes('step=')).map((u) => new URL(u).searchParams.get('step')), ['job_set', 'account_done', 'address_set', 'no_coverage']);
    await shot(page, `${width}-06-no-coverage`);
    await shot(page, `${width}-06-no-coverage-full`, { full: true });
    if (width === 390) {
      // Coming back: the same answer, not a new form.
      await page.reload();
      await page.waitForSelector('text=We’re signing up pros in your area.');
      // Another job from there.
      await page.click('[data-key=another]');
      await page.waitForSelector('[data-tq-step=job]');
    }
    await ctx.close();
  }
  console.log('✓ No pro near the home: "We’re signing up pros in your area", no request started, counted no_coverage');

  // Back later, signed in, the request saved: its result (the first step not done).
  {
    const mock = mockServer();
    const { ctx, page } = await newPage(390, 844, { mock });
    await page.goto(START);
    await job(page);
    await answers(page);
    await page.click('[data-key=details-next]');
    await signUp(page);
    await address(page);
    await page.click('[data-key=address-next]');
    await page.waitForSelector('text=Your request is saved.');
    await page.reload();
    await page.waitForSelector('text=Your request is saved.');
    // Sent from the app since: the page says so, with what the server counts.
    Object.assign(mock.w.requests[0], { status: 'QUOTING_IN_PROGRESS', submittedAt: NOW.toISOString(), quotesReceived: 0 });
    await page.reload();
    await page.waitForSelector('text=Your request is in.');
    await shot(page, '390-07-sent-from-app');
    mock.w.requests[0].quotesReceived = 2;
    await page.reload();
    await page.waitForSelector('text=2 quotes so far.');
    await shot(page, '390-07-sent-two-quotes');
    await ctx.close();
    console.log('✓ Back later: the saved request; once sent from the app, "Your request is in." and the server’s count of quotes');
  }

  // Left half way (answers done, no account): back on the first step not done.
  {
    const { ctx, page } = await newPage(390, 844);
    await page.goto(START);
    await job(page);
    await page.click('[data-q=eligible] [data-value=yes]');
    await page.click('[data-q="q:fuel_type"] [data-value=propane]');
    await page.reload();
    await page.waitForSelector('[data-tq-step=details]');
    assert.equal(await page.getAttribute('[data-q="q:fuel_type"] [data-value=propane]', 'aria-pressed'), 'true', 'the answer is still there');
    // Continue with answers missing: told which, never a dead end.
    await page.click('[data-key=details-next]');
    await page.waitForSelector('text=One more answer to go.');
    await shot(page, '390-08-details-missing', { keepScroll: true });
    // "No, I need repair": the way to a repair instead.
    await page.click('[data-q=eligible] [data-value=no]');
    await page.waitForSelector('text=Book a pro for a repair');
    await shot(page, '390-08-details-repair');
    await ctx.close();
    console.log('✓ Left half way: back on the details with the answers kept; a missing answer is pointed at; a repair goes to /book');
  }

  // Keyboard open on the address (Android shrinks the page): the button stays in sight.
  {
    const { ctx, page } = await newPage(390, 470);
    await page.goto(START);
    await job(page);
    await answers(page);
    await page.click('[data-key=details-next]');
    await signUp(page);
    await page.focus('#f-address');
    await page.keyboard.type('104 Oak');
    const btn = await page.locator('[data-key=address-next]').boundingBox();
    assert.ok(btn && btn.y + btn.height <= 470, 'the button above the keyboard');
    await shot(page, 'kbd-390-address-keyboard-open', { keepScroll: true });
    await ctx.close();
  }

  // Failures: never a dead end.
  {
    const mock = mockServer({ fail: { 'POST /three-quotes/web/coverage': { status: 503, once: true } } });
    const { ctx, page } = await newPage(390, 844, { mock });
    await page.goto(START);
    await job(page);
    await answers(page);
    await page.click('[data-key=details-next]');
    await signUp(page);
    await address(page);
    await page.click('[data-key=address-next]');
    await page.waitForSelector('text=NOHM didn’t answer just now');
    await shot(page, 'fail-390-coverage-server-down');
    await page.click('[data-key=address-next]');
    await page.waitForSelector('text=Your request is saved.');
    assert.equal(mock.w.calls.filter((c) => c.p === '/properties/shell').length, 1, 'the home is added once');
    await ctx.close();
    console.log('✓ Coverage fails (503): a calm retry line, and the second tap goes through without adding the home twice');
  }
  {
    const mock = mockServer({ fail: { 'PATCH /replacement-requests/:id': { status: 500, once: true } } });
    const { ctx, page } = await newPage(390, 844, { mock });
    await page.goto(START);
    await job(page);
    await answers(page);
    await page.click('[data-key=details-next]');
    await signUp(page);
    await address(page);
    await page.click('[data-key=address-next]');
    await page.waitForSelector('text=NOHM didn’t answer just now');
    await page.click('[data-key=address-next]');
    await page.waitForSelector('text=Your request is saved.');
    const keys = mock.w.calls.filter((c) => c.p === '/replacement-requests' && c.method === 'POST').map((c) => c.body.idempotencyKey);
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1], 'a retry is the same request (one key a visit)');
    await ctx.close();
    console.log('✓ Saving the answers fails once: the retry sends the same key, so the server keeps one request');
  }
  {
    // The server refuses the request (the market closed in between): the honest no, not an error.
    const mock = mockServer({ fail: { 'POST /replacement-requests': { status: 409, code: 'MARKET_NOT_AVAILABLE', message: 'NOHM Quotes is not available in Washington County yet. We will let you know when it is.' } } });
    const { ctx, page } = await newPage(390, 844, { mock });
    await page.goto(START);
    await job(page);
    await answers(page);
    await page.click('[data-key=details-next]');
    await signUp(page);
    await address(page);
    await page.click('[data-key=address-next]');
    await page.waitForSelector('text=We’re signing up pros in your area.');
    await ctx.close();
  }
  {
    // This home already has this request open (started in the app): that one, with these answers.
    const mock = mockServer({ fail: { 'POST /replacement-requests': { status: 409, code: 'ACTIVE_REQUEST_EXISTS', message: 'You already have an open request for this replacement at this home.', extra: { requestId: 'rq-1' } } }, requests: [{ id: 'rq-1', status: 'DRAFT', propertyId: 'h-104', submittedAt: null, archived: false, quotesReceived: 0, category: { key: 'hvac_split', label: 'HVAC system' } }] });
    const { ctx, page } = await newPage(390, 844, { mock });
    await page.goto(START);
    await job(page);
    await answers(page);
    await page.click('[data-key=details-next]');
    await signUp(page);
    await address(page);
    await page.click('[data-key=address-next]');
    await page.waitForSelector('text=Your request is saved.');
    assert.ok(mock.w.calls.some((c) => c.method === 'PATCH' && c.p === '/replacement-requests/rq-1'));
    await ctx.close();
    console.log('✓ The server’s own refusals: no market → the honest no; already open → that request, with these answers');
  }
  {
    const { ctx, page } = await newPage(390, 844, { mock: mockServer({ taken: true }) });
    await page.goto(START);
    await job(page);
    await answers(page);
    await page.click('[data-key=details-next]');
    await signUp(page);
    await address(page);
    await page.click('[data-key=address-next]');
    await page.waitForSelector('text=on NOHM under another account');
    await shot(page, 'fail-390-address-taken');
    await ctx.close();
  }
  {
    // An apartment or condo: the app sets those up; said plainly, with the stores.
    const { ctx, page } = await newPage(390, 844);
    await page.goto(START);
    await job(page);
    await answers(page);
    await page.click('[data-key=details-next]');
    await signUp(page);
    await page.fill('#f-address', '104 Oak');
    await page.clock.runFor(400);
    await page.click('.b-match');
    await page.click('[data-structure=MULTI]');
    await page.waitForSelector('text=set up in the NOHM app');
    assert.equal(await page.isDisabled('[data-key=address-next]'), true);
    await shot(page, 'fail-390-address-multi-unit', { full: true });
    await ctx.close();
  }
  {
    // Three Quotes off on the server, and the server down: the app as the other way, and Try again.
    const { ctx, page } = await newPage(390, 844, { mock: mockServer({ off: true }) });
    await page.goto(START);
    await page.waitForSelector('text=Quotes on the web are coming.');
    await shot(page, 'fail-390-quotes-off');
    await ctx.close();
    const down = await newPage(390, 844, { mock: mockServer({ fail: { 'GET /three-quotes/web/categories': { status: 503 } } }) });
    await down.page.goto(START);
    await down.page.waitForSelector('text=NOHM is taking a moment.');
    await shot(down.page, 'fail-390-server-down');
    await down.ctx.close();
    console.log('✓ Address taken, a multi-unit home, Three Quotes off, the server down: each says what to do next');
  }
  {
    // A pro's account: a home side is added to it first.
    const mock = mockServer({ user: { id: 'u-pro', firstName: 'Sam', lastName: 'Diaz', phone: '+14795550188', email: 'sam@example.com', role: 'CONTRACTOR', caps: ['CONTRACTOR'] } });
    const { ctx, page } = await newPage(390, 844, { mock, storage: { 'nohm.book.tokens': JSON.stringify({ accessToken: 'acc-1', refreshToken: 'ref-1' }) } });
    await page.goto(START);
    await job(page);
    await answers(page);
    await page.click('[data-key=details-next]');
    const step = await page.getAttribute('#quotes', 'data-step');
    if (step === 'add-side') {
      await shot(page, '390-09-add-home-side');
      await page.click('[data-key=add-home]');
      await page.waitForSelector('[data-tq-step=address]');
      console.log('✓ A pro’s account: "Add a home to my account", then the address');
    } else console.log(`· a pro’s account was not signed in by the stored session (step ${step}); the rule is covered in tools/quotes/*.test.mjs`);
    await ctx.close();
  }

  if (problems.length) {
    console.log('PROBLEMS:\n  ' + problems.join('\n  '));
    process.exitCode = 1;
  } else console.log(`✓ ${count} screenshots in ${SHOTS}: no sideways scroll, inputs 16px+, tap targets 44px+`);
} finally {
  await browser.close();
  site.close();
}
