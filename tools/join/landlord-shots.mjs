// /join/landlord, the first screen, the account, the phone and the web setup,
// every step, on a mocked NOHM server with
// realistic answers (104 Oak St, Fayetteville, AR; about $245,000;
// Arkansas's rules as the server's law pack words them; the plan view as
// GET /rentals/plans gives it, its terms word for word). Phone first:
// screenshots at 320, 390 and 430 wide (deviceScaleFactor 2), one with the
// keyboard open, one at 200% zoom, the failure screens, and the checks a
// phone needs on every screen: no sideways scroll, inputs at 16px or more,
// tap targets 44px or more.
//
//   SHOTS=/tmp/shots node tools/join/landlord-shots.mjs
//
// The clock is held at Monday, December 21, 2026, 10:00 AM Central, so
// the free week reads "until Wednesday, January 20, 2027". Stripe.js is
// stood in for by a small fake (no network to js.stripe.com): the card
// field is drawn as a plain box and "confirms" at once.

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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const SHOTS = path.resolve(process.env.SHOTS || 'landlord-shots');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = Number(process.env.PORT || 8093);
const NOW = new Date('2026-12-21T16:00:00Z'); // 10:00 AM Central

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
const TERMS = [
  'Free: add and keep rentals, publish listings, receive inquiries and applications, invite tenants, maintenance requests, messages and emergency reports. No monthly charge.',
  'NOHM Rental plan: $7.99 a month per account, for as many rentals as you add. Includes Financial Management on every rental you enroll: rent collection and tracking, ledgers and financial records, payment reminders and financial reporting. One account fee, nothing more per rental.',
  'NOHM Autopilot: $19.99 a month for each Autopilot rental, optional. Includes Financial Management on that rental.',
  'You choose which rentals to enroll. Rentals you do not enroll stay free.',
  'Your first 7 days are free, once per account. Your card is charged $7.99 when the 30-day free week ends, then every month on that date. Cancel before it ends and you are never charged.',
  'Founding price: if you start your plan before March 20, 2027, it is $7.99 a month for 24 months from your start date. After that it is $14.99 a month. NOHM emails you at least 30 days before your price changes. You can cancel any time.',
  'Putting a rental on NOHM Autopilot, or taking it off, changes your next charge by the part of the month it applied.',
  'When no rental is enrolled, the monthly charges stop.',
  'Cancel any time in Fees & billing. Nothing more is charged after the month you already paid for, and your rentals stay on NOHM on Free.',
  'Screenings, repairs and other one-time services are charged only when you use them, at the price shown then.',
];
// Arkansas, as GET /landlord-law/states/AR words it (prisma/landlord-law/states/AR.json).
const AR = {
  code: 'AR', name: 'Arkansas', disclaimer: 'General information, not legal advice.',
  topics: [
    { key: 'securityDeposit', title: 'Security deposits', numbers: [{ label: 'Deposit limit', value: "2 months' rent" }, { label: 'Return deadline', value: '60 days after the tenancy ends and the unit is returned' }] },
    { key: 'rentIncrease', title: 'Rent increases & rent control', numbers: [{ label: 'Statewide rent cap', value: 'None' }] },
    { key: 'lateFees', title: 'Late fees & grace periods', numbers: [{ label: 'Grace period', value: 'Not set by state law' }, { label: 'Late fee cap', value: 'Not set by state law' }] },
    { key: 'endingTenancy', title: 'Ending a lease or month-to-month', numbers: [{ label: 'Month-to-month notice (either side)', value: '30 days, in writing' }] },
  ],
};

const YEARLY_TERMS = [
  'NOHM Rental plan, yearly: $79 a year per account, for as many rentals as you add. That comes to $6.58 a month; paid by the month the plan is $7.99 a month.',
  'Your card is charged $79 the day you start the yearly plan, then every year on that date, until you cancel. The yearly plan has no free days.',
  'Cancel any time in Fees & billing. Your plan stays on to the end of the year you paid for, and nothing more is charged. The year already paid for is not refunded.',
];

/** A NOHM server in memory, with the shapes the real controllers return. */
function mockServer(opts = {}) {
  const w = { role: 'PROPERTY_MANAGER', user: null, rental: null, planned: null, listing: null, card: false, enrolled: false, fail: opts.fail || {}, heads: [], calls: [] };
  const ok = (body, status = 200) => ({ status, body });
  const no = (status, message, code) => ({ status, body: { statusCode: status, message, ...(code ? { code } : {}) } });
  const plansView = () => ({
    enabled: true, pricingModel: 'PLANS_V2', canChange: true,
    prices: { baseCents: 799, financialPerRentalCents: 0, autopilotPerRentalCents: 1999 },
    foundingPartner: null, storePlan: { enabled: false, active: false }, foundingPrice: null,
    rentals: w.rental ? [{ propertyId: w.rental.id, name: '104 Oak St', plan: w.enrolled ? 'FINANCIAL' : 'FREE', collectingRent: false, entitlements: { financial: w.enrolled, autopilot: false, reason: w.enrolled ? null : 'NOT_ENROLLED' } }] : [],
    terms: { version: 'rental-plans-2026-12-15', lines: TERMS, acceptedVersion: w.enrolled ? 'rental-plans-2026-12-15' : null, acceptedAt: null, current: w.enrolled },
    hasRentalCard: w.card, subscription: w.enrolled ? { status: 'trialing', paidUp: true, nextChargeAt: '2027-01-20T16:00:00.000Z', endsAt: null } : null,
    cancelRequested: false, cancellation: null,
    // The plan paid by the year, as the server offers it to an account with no plan yet.
    yearly: w.enrolled ? (w.yearly ? { offered: false, on: true, paidCents: 7900, yearlyCents: 7900, perMonthCents: 658, monthlyCents: 799, monthsFree: 2, terms: null } : null) : { offered: true, on: false, paidCents: null, yearlyCents: 7900, perMonthCents: 658, monthlyCents: 799, monthsFree: 2, terms: { version: 'rental-plans-yearly-2026-12-31', lines: YEARLY_TERMS } },
  });
  function answer(method, full, body) {
    w.calls.push({ method, p: full, body });
    const p = full.split('?')[0];
    const f = w.fail[`${method} ${p.replace(/r-104/g, ':id')}`];
    if (f) { if (f.once) delete w.fail[`${method} ${p.replace(/r-104/g, ':id')}`]; return no(f.status, f.message || 'Internal server error'); }
    if (p === '/config/web') return ok({ stripePublishableKey: opts.noStripe ? null : 'pk_test_webplay', googleClientId: 'x.apps.googleusercontent.com', turnstileSiteKey: null, publicRentalsSearch: false, signupRef: false });
    if (p === '/config/features') return ok({ webAppleSignIn: true, landlordQuickSignup: true });
    if (p === '/auth/landlord-signup') { w.user = { id: 'u-jordan', firstName: 'Jordan', lastName: 'Avery', phone: opts.phoneOnFile || null, email: body.email, role: 'PROPERTY_MANAGER', caps: ['PROPERTY_MANAGER'], contactUnproven: true }; return ok({ accessToken: 'acc-1', refreshToken: 'ref-1', user: w.user }); }
    if (p === '/auth/send-phone-otp' || p === '/users/me/email/send-code') return ok({ success: true });
    if (p === '/auth/verify-phone-otp' || p === '/users/me/email/verify') { if (body.code !== '123456') return no(400, 'That code is wrong or has expired. Send a new one.', 'CODE_INVALID'); w.user = { ...w.user, phone: body.phoneNumber || null, contactUnproven: false }; return ok({ verified: true, user: w.user }); }
    // The real server's guard (common/unproven-account): an account that has proven nothing.
    if (w.user && w.user.contactUnproven && method !== 'GET' && !/^\/(auth|users\/me)\/|^\/properties|planned-rent$|^\/stripe\/customer\/(setup-intent|confirm-card)/.test(p)) return no(403, 'Verify your phone number first. Open Home and tap Verify phone number.', 'VERIFY_PHONE_FIRST');
    if (p === '/auth/phone-signup/send-otp') return ok({ success: true, expiresIn: 600 });
    if (p === '/auth/phone-signup/verify-otp') { w.user = { id: 'u-jordan', firstName: body.firstName, lastName: body.lastName, phone: body.phone, email: null, role: 'PROPERTY_MANAGER', caps: ['PROPERTY_MANAGER'] }; return ok({ accessToken: 'acc-1', refreshToken: 'ref-1', user: w.user }, 201); }
    if (p === '/auth/me') return w.user ? ok({ user: w.user }) : no(401, 'Unauthorized');
    if (p === '/auth/logout') return ok({});
    if (p.startsWith('/places/autocomplete')) return ok({ predictions: [{ placeId: 'ChIJ104oak', description: '104 Oak St, Fayetteville, AR, USA', mainText: '104 Oak St', secondaryText: 'Fayetteville, AR, USA' }, { placeId: 'ChIJ104oakave', description: '104 Oak Ave, Springdale, AR, USA', mainText: '104 Oak Ave', secondaryText: 'Springdale, AR, USA' }] });
    if (p.startsWith('/places/details')) return ok({ placeId: 'ChIJ104oak', formattedAddress: '104 Oak St, Fayetteville, AR 72701, USA', latitude: 36.0626, longitude: -94.1574 });
    if (p === '/properties/check-type') return ok(opts.taken ? { existingProperty: true, ownedBySelf: false, claimable: false, isMultiFamily: false, message: 'Registered' } : { existingProperty: false, isMultiFamily: false, propertyType: 'SINGLE_FAMILY', message: 'ok' });
    if (p === '/properties/shell') return ok({ id: 'r-104', hin: null, structureStatus: 'PENDING_STRUCTURE', formattedAddress: body.formattedAddress, state: 'AR' }, 201);
    if (p === '/properties/r-104/confirm') { w.rental = { id: 'r-104', hin: 'H7K2M4XRT9', structureStatus: 'CONFIRMED_SINGLE', formattedAddress: '104 Oak St, Fayetteville, AR 72701, USA', unit: null, city: 'Fayetteville', state: 'AR', zipCode: '72701', createdAt: NOW.toISOString(), removesAt: null, isRetired: false }; return ok(w.rental); }
    if (p === '/properties' && method === 'GET') return ok({ properties: w.rental ? [{ ...w.rental, plannedRentCents: w.planned ? w.planned.rentCents : null, plannedRentDueDay: w.planned ? w.planned.dueDay : null, plannedRentStartsOn: w.planned ? w.planned.startsOn : null }] : [], total: w.rental ? 1 : 0 });
    if (p === '/rentals/r-104/planned-rent' && method === 'GET') return ok(w.planned || { propertyId: 'r-104', rentCents: null, dueDay: null, startsOn: null, setAt: null });
    if (p === '/rentals/r-104/planned-rent' && method === 'PUT') { w.planned = { propertyId: 'r-104', rentCents: body.rentCents, dueDay: body.dueDay, startsOn: body.startsOn, setAt: NOW.toISOString() }; return ok(w.planned); }
    if (p === '/rentals/listings/property/r-104' && method === 'GET') return ok({ zillow: false, listing: w.listing, lastLeased: null });
    if (p === '/rentals/listings/property/r-104' && method === 'POST') { w.listing = { id: 'l-1', status: 'DRAFT', photos: [], ...(w.listing || {}), ...body }; return ok(w.listing, 201); }
    if (p === '/rentals/listings/l-1/photos') { w.listing.photos = [...w.listing.photos, 'https://example.com/p.jpg']; return ok(w.listing, 201); }
    if (p === '/rentals/portfolio-value') return ok({ totalCents: 24500000, counted: 1, leftOut: 0, rentals: [{ propertyId: 'r-104', valueCents: opts.noValue ? null : 24500000, method: opts.noValue ? null : 'RENT', how: 'From the rent.' }], note: 'An estimate, not an appraisal.' });
    if (p === '/landlord-law/states/AR') return opts.noLaw ? no(404, 'Not found') : ok(AR);
    if (p === '/rentals/plans' && method === 'GET') return ok(plansView());
    if (p.startsWith('/rentals/plans/preview')) return ok({ current: { monthlyTotalCents: 0 }, after: { monthlyTotalCents: 799 }, needs: { agreement: true, card: !w.card } });
    if (p === '/rentals/plans' && method === 'POST') { if (!w.card) return no(400, 'Add the card for your rentals before enrolling a rental.', 'RENTAL_CARD_REQUIRED'); w.enrolled = true; w.yearly = body.yearly === true; return ok({ ...plansView(), applied: [{ propertyId: 'r-104', from: 'FREE', to: 'FINANCIAL', direction: 'UPGRADE' }], subscriptionStatus: 'trialing' }); }
    if (p.startsWith('/stripe/customer/setup-intent')) return ok({ clientSecret: 'seti_webplay_secret', ephemeralKey: 'ek', customerId: 'cus_webplay' });
    if (p.startsWith('/stripe/customer/confirm-card')) { w.card = true; return ok({ last4: '4242', brand: 'visa' }); }
    return no(404, `no mock for ${method} ${p}`);
  }
  return { w, answer };
}

// Stripe.js stand-in: a card box that's complete once tapped.
const FAKE_STRIPE = `window.Stripe = function () { return {
  elements: function () { return { create: function () { var cbs = []; var el; return {
    mount: function (host) { el = document.createElement('div'); el.className = 'fake-card'; el.style.cssText = 'display:flex;justify-content:space-between;gap:8px;font:16px Manrope, Arial, sans-serif;color:#171a20';
      var a = document.createElement('span'); a.textContent = '💳  4242 4242 4242 4242'; var b = document.createElement('span'); b.style.color = '#6e6e73'; b.textContent = '12 / 29   123   72701';
      el.append(a, b); host.appendChild(el); setTimeout(function () { cbs.forEach(function (f) { f({ complete: true }); }); }, 50); },
    on: function (ev, f) { if (ev === 'change') cbs.push(f); }, destroy: function () { if (el) el.remove(); } }; } }; },
  confirmCardSetup: function () { return Promise.resolve({}); } }; };`;

// Google Identity Services stand-in (no network to accounts.google.com):
// a box the size and look of Google's own "Continue with Google" button,
// which the real script draws in its own frame. Not a control.
const FAKE_GIS = `window.google = { accounts: { id: { initialize: function () {}, renderButton: function (host, o) {
  var probe = document.createElement('a'); probe.className = 'b-google-out'; probe.style.display = 'none'; document.body.appendChild(probe);
  var logo = getComputedStyle(probe, '::before').backgroundImage; probe.remove();
  var b = document.createElement('div'); b.className = 'fake-google';
  b.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:10px;box-sizing:border-box;height:40px;width:' + Math.min(400, (o && o.width) || 320) + 'px;border:1px solid #dadce0;border-radius:4px;background:#fff;font:500 14px Roboto, Arial, sans-serif;color:#3c4043';
  var g = document.createElement('span'); g.style.cssText = 'width:18px;height:18px;background:' + logo + ' center/contain no-repeat';
  var t = document.createElement('span'); t.textContent = 'Continue with Google';
  b.append(g, t); host.appendChild(b); } } } };`;

const browser = await chromium.launch();
const problems = [];
let count = 0;

async function newPage(width, height, { mock = mockServer(), dsf = 2, ua } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dsf, isMobile: width < 700, hasTouch: true, userAgent: ua || 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage();
  await page.clock.install({ time: NOW });
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  await page.route('https://js.stripe.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_STRIPE }));
  await page.route('https://accounts.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_GIS }));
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
    for (const el of document.querySelectorAll('main button, main a.b-btn, main .b-match, main input:not([type=checkbox]):not([type=file]), main select, main summary')) {
      if (!vis(el) || trap(el)) continue;
      const b = el.getBoundingClientRect();
      if (b.height < 44 && !el.closest('.b-small')) out.tiny.push(`${el.tagName.toLowerCase()}:${(el.textContent || el.id || '').trim().slice(0, 24)} ${Math.round(b.height)}px`);
    }
    return out;
  });
  if (r.scroll > 0) problems.push(`${name}: scrolls sideways by ${r.scroll}px`);
  if (r.small.length) problems.push(`${name}: inputs under 16px: ${r.small.join(', ')}`);
  if (r.tiny.length) problems.push(`${name}: tap targets under 44px: ${r.tiny.join('; ')}`);
  const text = await page.textContent('main');
  if (/\bnull\b|\bundefined\b|NaN/.test(text)) problems.push(`${name}: stray null/undefined/NaN`);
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

async function signUp(page, see) {
  await page.goto(`http://localhost:${PORT}/join/landlord/?api=${encodeURIComponent(API)}&from=lp-hero`);
  await page.waitForSelector('[data-key=start-create]');
  await page.fill('#f-fullName', 'Jordan Avery');
  await page.fill('#f-email', 'jordan@example.com');
  await page.check('#f-terms');
  await page.click('[data-key=start-create]');
  await page.waitForSelector('[data-ll-step=cell], [data-ll-step=address]');
  if (await page.locator('[data-ll-step=cell]').count()) await provePhone(page, see);
}

/** The cell, asked right after the account (`from` 'verify': a number on file never proven, asked just before the details). `see`: called on each of its two screens. */
async function provePhone(page, see = async () => {}, { from = 'cell', next = 'address' } = {}) {
  await page.waitForSelector(`[data-ll-step=${from}]`);
  await see('ask');
  await page.fill('#f-phone', '479-555-0142');
  await page.click('[data-key=verify-send]');
  await page.waitForSelector('#f-code');
  await see('code');
  await page.fill('#f-code', '123456');
  await page.click('[data-key=verify-check]');
  await page.waitForSelector(`[data-ll-step=${next}]`);
}

async function walk(width, height, { prefix, keyboard = false, zoomName } = {}) {
  const { ctx, page, mock } = await newPage(width, height);
  const P = (s) => `${prefix}-${s}`;
  await page.goto(`http://localhost:${PORT}/join/landlord/?api=${encodeURIComponent(API)}&from=lp-hero`);
  await page.waitForSelector('[data-key=start-create]');
  await page.waitForSelector('.fake-google');
  assert.match(await page.textContent('main'), /^Free landlord app.*Free to sign up, no card\.Rent collection is optional: \$7\.99\/mo, first 7 days free\./s);
  await shot(page, P('00-first-screen'));
  await shot(page, P('00-first-screen-full'), { full: true });
  await page.click('[data-key=see-app]');
  await page.waitForSelector('[data-ll-step=look]');
  await shot(page, P('00-see-the-app'));
  await shot(page, P('00-see-the-app-full'), { full: true });
  await signUp(page, (x) => shot(page, P(`00b-cell-${x}`)));
  await shot(page, P('01-address'));
  await page.fill('#f-address', '104 Oak');
  await page.clock.runFor(400);
  await page.waitForSelector('.b-match');
  await shot(page, P('02-address-matches'));
  await page.click('.b-match');
  await shot(page, P('03-address-picked'));
  await page.click('[data-key=add-rental]');
  await page.waitForSelector('[data-ll-step=rent]');
  await page.fill('#f-rent', '1,450');
  await page.selectOption('#f-due', '1');
  await page.fill('#f-start', '2027-01-01');
  await shot(page, P('04-rent'));
  await page.click('[data-key=save-rent]');
  await page.waitForSelector('[data-ll-step=details]');
  await page.selectOption('#f-beds', '3');
  await page.selectOption('#f-baths', '2');
  await page.fill('#f-sqft', '1,400');
  await page.fill('#f-desc', 'Bright 3-bedroom brick home on a quiet street. New floors, central heat and air, washer and dryer hookups, fenced backyard. 5 minutes to the square.');
  await shot(page, P('05-details'));
  await shot(page, P('05-details-full'), { full: true });
  await page.click('[data-key=save-details]');
  await page.waitForSelector('[data-ll-step=payoff]');
  await page.waitForSelector('[data-know=law]:not([hidden])');
  await shot(page, P('06-payoff'));
  await shot(page, P('06-payoff-full'), { full: true });
  await page.click('[data-key=payoff-next]');
  await page.waitForSelector('[data-key=offer-start]');
  await shot(page, P('07-offer'));
  await page.click('[data-key=offer-start]');
  await page.waitForSelector('[data-ll-step=checkout]');
  await page.waitForSelector('.fake-card');
  await page.check('#f-agree');
  await shot(page, P('08-checkout'));
  await shot(page, P('08-checkout-full'), { full: true });
  await page.click('[data-key=checkout-start]');
  await page.waitForSelector('[data-ll-step=done]');
  await shot(page, P('09-done'));
  await shot(page, P('09-done-full'), { full: true });
  await page.click('[data-answer="2-4"]');
  await page.click('[data-answer=zelle]');
  await page.waitForSelector('text=Thanks.');
  await ctx.close();
  return mock;
}

try {
  // The whole way at each width.
  const m390 = await walk(390, 844, { prefix: '390' });
  // What the server was sent: the app's routes and bodies, nothing invented.
  const calls = m390.w.calls.map((c) => `${c.method} ${c.p.split('?')[0]}`);
  for (const want of ['POST /properties/check-type', 'POST /properties/shell', 'POST /properties/r-104/confirm', 'PUT /rentals/r-104/planned-rent', 'POST /rentals/listings/property/r-104', 'GET /rentals/portfolio-value', 'GET /landlord-law/states/AR', 'GET /rentals/plans', 'POST /stripe/customer/setup-intent', 'POST /stripe/customer/confirm-card', 'POST /rentals/plans']) {
    assert.ok(calls.includes(want), `called ${want}`);
  }
  assert.deepEqual(m390.w.calls.find((c) => c.method === 'PUT').body, { rentCents: 145000, dueDay: 1, startsOn: '2027-01-01' });
  assert.deepEqual(m390.w.calls.find((c) => c.p === '/rentals/listings/property/r-104' && c.method === 'POST').body, { rentCents: 145000, availableOn: '2027-01-01', beds: 3, baths: 2, sqft: 1400, description: 'Bright 3-bedroom brick home on a quiet street. New floors, central heat and air, washer and dryer hookups, fenced backyard. 5 minutes to the square.' });
  const enroll = m390.w.calls.find((c) => c.p === '/rentals/plans' && c.method === 'POST').body;
  assert.deepEqual(enroll, { changes: [{ propertyId: 'r-104', plan: 'FINANCIAL' }], expectedMonthlyTotalCents: 799, agreed: true, termsVersion: 'rental-plans-2026-12-15' });
  assert.ok(m390.w.calls.some((c) => c.p.startsWith('/stripe/customer/setup-intent?for=rentals')), 'the rental card');
  const steps = m390.w.heads.filter((u) => u.includes('step=')).map((u) => new URL(u).searchParams.get('step'));
  assert.deepEqual([...new Set(steps)], ['first_seen', 'account_seen', 'look_seen', 'signup_started', 'cell_seen', 'cell_done', 'rental_added', 'rent_set', 'details_set', 'offer_seen', 'offer_started', 'done', 'q_rentals', 'q_pay']);
  // The two questions, on the last screen: counted once each with what was tapped, never sent to the server.
  const heads = m390.w.heads.map((u) => new URL(u).search);
  assert.deepEqual(heads.filter((q) => q.includes('step=q_')), ['?step=q_rentals&v=2-4&src=web&variant=first-screen', '?step=q_pay&v=zelle&src=web&variant=first-screen']);
  assert.deepEqual(heads.filter((q) => q.includes('signup=done')), ['?signup=done&src=web&variant=first-screen']);
  assert.ok(!m390.w.calls.some((c) => c.p.includes('phone-signup')), 'no phone before the account');
  const at = (p) => m390.w.calls.findIndex((c) => c.method !== 'GET' && c.p === p);
  assert.ok(at('/auth/landlord-signup') < at('/auth/send-phone-otp') && at('/auth/verify-phone-otp') < at('/properties/check-type'), 'the phone after the account, before the rental');
  assert.ok(!JSON.stringify(m390.w.calls).includes('zelle'), 'the answers are not sent to the server');
  // No card before the free week: the card form is asked for only on its own step.
  const firstCard = m390.w.calls.findIndex((c) => c.p.startsWith('/stripe/customer/setup-intent'));
  const offerSeen = m390.w.calls.findIndex((c) => c.p === '/rentals/plans' && c.method === 'GET');
  assert.ok(offerSeen >= 0 && firstCard > offerSeen, 'no card is asked before the free-month step');
  console.log('✓ 390: the first screen, the app’s screens, the account from a name and an email, their cell, every step, the app’s routes with the right bodies, counted first_seen → q_pay, no card before the free week');
  await walk(320, 640, { prefix: '320' });
  await walk(430, 932, { prefix: '430' });
  console.log('✓ 320 and 430: every step');

  // Keyboard open (Android shrinks the page; iOS lifts the bar, --lp-kb): the button stays in sight.
  {
    const { ctx, page } = await newPage(390, 470);
    await signUp(page);
    await page.fill('#f-address', '104 Oak');
    await page.clock.runFor(400);
    await page.click('.b-match');
    await page.click('[data-key=add-rental]');
    await page.waitForSelector('[data-ll-step=rent]');
    await page.focus('#f-rent');
    await page.keyboard.type('1450');
    const btn = await page.locator('[data-key=save-rent]').boundingBox();
    assert.ok(btn && btn.y + btn.height <= 470, 'Save rent above the keyboard');
    await shot(page, 'kbd-390-rent-keyboard-open', { keepScroll: true });
    await ctx.close();
    console.log('✓ Keyboard open: Save rent stays above it');
  }

  // The setup is optional: skipped at the address, the account is ready, the end isn't counted, and it can be picked up again.
  {
    const { ctx, page, mock } = await newPage(390, 844);
    await signUp(page);
    await page.click('[data-key=skip-setup]');
    await page.waitForSelector('[data-ll-step=done]');
    assert.match(await page.textContent('main'), /Your account is ready\..*Add your rental/s);
    await shot(page, 'skip-390-done');
    assert.ok(!mock.w.heads.some((u) => u.includes('step=done')), 'a skipped setup is not counted as done');
    await page.click('[data-key=resume-setup]');
    await page.waitForSelector('[data-ll-step=address]');
    await ctx.close();
    console.log('✓ Setup skipped: the account is ready, not counted as done, and picked up again');
  }

  // A number on file, never proven, put off: the account and the rental are kept, and it is asked again when they go on. A wrong code; the email instead.
  {
    const { ctx, page, mock } = await newPage(390, 664, { mock: mockServer({ phoneOnFile: '+14795550100' }) });
    await signUp(page);
    await page.fill('#f-address', '104 Oak');
    await page.clock.runFor(400);
    await page.click('.b-match');
    await page.click('[data-key=add-rental]');
    await page.waitForSelector('[data-ll-step=rent]');
    assert.equal(await page.getAttribute('.lp-inapp a', 'href'), '/get/?to=ios&from=join-landlord-rent');
    await page.fill('#f-rent', '1450');
    await page.fill('#f-start', '2027-01-01');
    await page.click('[data-key=save-rent]');
    await page.waitForSelector('[data-ll-step=verify]');
    await page.click('[data-key=skip-setup]');
    await page.waitForSelector('[data-ll-step=done]');
    assert.match(await page.textContent('main'), /Your account is ready\..*Rental added.*Rent set/s);
    assert.ok(!mock.w.heads.some((u) => u.includes('step=done')));
    await page.click('[data-key=resume-setup]');
    await page.click('[data-key=verify-email]');
    await page.waitForSelector('#f-code');
    assert.match(await page.textContent('main'), /We emailed a code to jordan@example\.com/);
    await page.fill('#f-code', '000000');
    await page.click('[data-key=verify-check]');
    await page.waitForSelector('text=That code is wrong or has expired');
    await shot(page, 'phone-390-email-instead-wrong-code');
    await page.click('[data-key=verify-change]');
    await provePhone(page, undefined, { from: 'verify', next: 'details' });
    await ctx.close();
    console.log('✓ The phone put off and picked up; a wrong code; a code to the email instead, and back to the cell');
  }

  // 200% zoom on a 1280-wide computer: 640 CSS pixels.
  {
    const { ctx, page } = await newPage(640, 400, { dsf: 2 });
    await signUp(page);
    await shot(page, 'zoom200-address');
    await ctx.close();
  }

  // Failures: never a dead end.
  {
    const mock = mockServer({ fail: { 'PUT /rentals/:id/planned-rent': { status: 503, once: true } } });
    const { ctx, page } = await newPage(390, 844, { mock });
    await signUp(page);
    await page.fill('#f-address', '104 Oak');
    await page.clock.runFor(400);
    await page.click('.b-match');
    await page.click('[data-key=add-rental]');
    await page.waitForSelector('[data-ll-step=rent]');
    await page.fill('#f-rent', '1450');
    await page.fill('#f-start', '2027-01-01');
    await page.click('[data-key=save-rent]');
    await page.waitForSelector('text=NOHM didn’t answer just now');
    await shot(page, 'fail-390-rent-server-down');
    await page.click('[data-key=save-rent]');
    await page.waitForSelector('[data-ll-step=details]');
    await ctx.close();
    console.log('✓ Rent save fails (503): a calm retry line, and the second tap goes through');
  }
  {
    const { ctx, page } = await newPage(390, 844, { mock: mockServer({ taken: true }) });
    await signUp(page);
    await page.fill('#f-address', '104 Oak');
    await page.clock.runFor(400);
    await page.click('.b-match');
    await page.click('[data-key=add-rental]');
    await page.waitForSelector('text=already on NOHM under another account');
    await shot(page, 'fail-390-address-taken');
    await ctx.close();
  }
  {
    const mock = mockServer({ fail: { 'GET /rentals/plans': { status: 500 } }, noValue: true, noLaw: true });
    const { ctx, page } = await newPage(390, 844, { mock });
    await signUp(page);
    await page.fill('#f-address', '104 Oak');
    await page.clock.runFor(400);
    await page.click('.b-match');
    await page.click('[data-key=add-rental]');
    await page.waitForSelector('[data-ll-step=rent]');
    await page.fill('#f-rent', '1450');
    await page.fill('#f-start', '2027-01-01');
    await page.click('[data-key=save-rent]');
    await page.waitForSelector('[data-ll-step=details]');
    await page.click('[data-key=save-details]');
    await page.waitForSelector('text=at least 30 characters');
    await shot(page, 'fail-390-details-missing');
    await page.selectOption('#f-beds', '2');
    await page.selectOption('#f-baths', '1');
    await page.fill('#f-desc', 'Two bedrooms, one bath, new kitchen and a carport.');
    await page.click('[data-key=save-details]');
    await page.waitForSelector('[data-ll-step=payoff]');
    await page.waitForSelector('.lp-loading', { state: 'detached' });
    assert.equal(await page.isVisible('[data-know=value]'), false, 'no value from the server: left out');
    assert.equal(await page.isVisible('[data-know=law]'), false, 'no rules from the server: left out');
    await shot(page, 'fail-390-payoff-nothing-known');
    await page.click('[data-key=payoff-next]');
    await page.waitForSelector('[data-key=offer-retry]');
    await shot(page, 'fail-390-offer-not-loaded');
    await page.click('text=Skip for now');
    await page.waitForSelector('[data-ll-step=done]');
    await shot(page, 'later-390-done-not-now');
    await ctx.close();
    console.log('✓ Value and rules missing: left out silently; plans down: Try again or Skip, then done');
  }
  // The year instead of the free week: picked on the offer, paid on the card step.
  {
    const mock = mockServer();
    const { ctx, page } = await newPage(390, 844, { mock });
    await signUp(page);
    await page.fill('#f-address', '104 Oak');
    await page.clock.runFor(400);
    await page.click('.b-match');
    await page.click('[data-key=add-rental]');
    await page.waitForSelector('[data-ll-step=rent]');
    await page.fill('#f-rent', '1450');
    await page.fill('#f-start', '2027-01-01');
    await page.click('[data-key=save-rent]');
    await page.waitForSelector('[data-ll-step=details]');
    await page.selectOption('#f-beds', '3');
    await page.selectOption('#f-baths', '2');
    await page.fill('#f-desc', 'Bright 3-bedroom brick home on a quiet street, fenced yard.');
    await page.click('[data-key=save-details]');
    await page.click('[data-key=payoff-next]');
    await page.waitForSelector('[data-plan=yearly]');
    assert.equal(await page.getAttribute('[data-plan=monthly]', 'aria-checked'), 'true', 'the free week is the pick until the landlord changes it');
    await page.click('[data-plan=yearly]');
    assert.match(await page.textContent('[data-plan=yearly]'), /\$6\.58 a month, billed \$79 a year\. 2 months free\./);
    await shot(page, 'yearly-390-offer');
    await shot(page, 'yearly-390-offer-full', { full: true });
    await page.click('[data-key=offer-start]');
    await page.waitForSelector('[data-ll-step=checkout]');
    await page.waitForSelector('.fake-card');
    await page.check('#f-agree');
    const text = await page.textContent('main');
    assert.match(text, /Today\$79Then each year\$79/);
    assert.doesNotMatch(text, /\$0|free week\./i, 'no free week and no $0 on the yearly card step');
    await shot(page, 'yearly-390-checkout-full', { full: true });
    await page.click('[data-key=checkout-start]');
    await page.waitForSelector('[data-ll-step=done]');
    assert.match(await page.textContent('main'), /Yearly plan started\$79 a year/);
    assert.doesNotMatch(await page.textContent('main'), /Free week started/);
    const sent = mock.w.calls.find((c) => c.p === '/rentals/plans' && c.method === 'POST').body;
    assert.deepEqual(sent, { changes: [{ propertyId: 'r-104', plan: 'FINANCIAL' }], expectedMonthlyTotalCents: 799, agreed: true, termsVersion: 'rental-plans-yearly-2026-12-31', yearly: true, expectedYearlyCents: 7900 });
    await ctx.close();
    console.log('✓ Yearly: picked on the offer, $79 today on the card step, sent with its own terms and price');
  }
  // "Not now" on the offer, and no card form on the web: the plan is the app's.
  {
    const { ctx, page } = await newPage(390, 844, { mock: mockServer({ noStripe: true }) });
    await signUp(page);
    await page.fill('#f-address', '104 Oak');
    await page.clock.runFor(400);
    await page.click('.b-match');
    await page.click('[data-key=add-rental]');
    await page.waitForSelector('[data-ll-step=rent]');
    await page.fill('#f-rent', '1450');
    await page.fill('#f-start', '2027-01-01');
    await page.click('[data-key=save-rent]');
    await page.waitForSelector('[data-ll-step=details]');
    await page.selectOption('#f-beds', '3');
    await page.selectOption('#f-baths', '2');
    await page.fill('#f-desc', 'Bright 3-bedroom brick home on a quiet street, fenced yard.');
    await page.click('[data-key=save-details]');
    await page.click('[data-key=payoff-next]');
    await page.click('[data-key=offer-start]');
    await page.waitForSelector('[data-ll-step=done]');
    assert.match(await page.textContent('main'), /Turn on rent collectionStart your free week there/);
    await ctx.close();
    console.log('✓ No card form on the web (no Stripe key): Start my free week → done, "Start your free week there" under rent collection; nothing bought');
  }

  if (problems.length) {
    console.log('PROBLEMS:\n  ' + problems.join('\n  '));
    process.exitCode = 1;
  } else console.log(`✓ ${count} screenshots in ${SHOTS}: no sideways scroll, inputs 16px+, tap targets 44px+`);
} finally {
  await browser.close();
  site.close();
}
