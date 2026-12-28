// /join/landlord end to end against a REAL NOHM server running locally (built
// from the backend repo, on a throwaway local database), then the app's own
// calls with the same account: proof that what a landlord does on the web is
// what the app shows (owner, 2026-12-21: "the account has to actually work
// when they use the app").
//
//   # backend repo, local database only (see its docs/CONTRIBUTING.md):
//   RENTAL_PLANS_V2=true RENTALS_FREE=true FOUNDING_PARTNER_LIMIT=0 LANDLORD_QUICK_SIGNUP_ENABLED=true \
//   CORS_ORIGIN=http://localhost:8091 NODE_ENV=development ... node dist/src/main.js > server.log
//   # its prices as the live server's: RENTAL_PLANS_BASE_MONTHLY 799, RENTAL_FINANCIAL_PER_RENTAL_MONTHLY 0
//   SERVER=http://localhost:3999 SERVER_LOG=server.log node tools/join/landlord-server-e2e.mjs
//
// Google Places is the one outside service a local server can't reach (no
// key), so a small proxy answers /places/* with one Fayetteville, AR
// address and passes everything else to the server untouched. Text codes
// come from the local server's log ("[DEV MODE] OTP Code for …"), which
// only a local server writes. Stripe isn't reachable either (no test key):
// the free month's card step is covered by tools/join/landlord-shots.mjs on
// a mocked server; here the offer is answered "Not now" and the plan is
// checked as offered (PLANS_V2, $7.99, its terms).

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

const SERVER = process.env.SERVER || 'http://localhost:3999';
const LOG = process.env.SERVER_LOG;
assert.ok(LOG && fs.existsSync(LOG), 'SERVER_LOG: the local server’s log file (for the text codes)');
const SITE_PORT = Number(process.env.SITE_PORT || 8091);
const PROXY_PORT = Number(process.env.PROXY_PORT || 3998);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const API = `http://localhost:${PROXY_PORT}/api/v1`;
const SHOTS = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

// ── The site, served as Amplify serves it ──────────────────────────
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.json': 'application/json' };
const heads = [];
const site = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'HEAD') { heads.push(u.pathname + u.search); res.writeHead(200); return res.end(); }
  let f = path.join(ROOT, decodeURIComponent(u.pathname));
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(SITE_PORT);

// ── Google Places stand-in, everything else to the real server ─────
// A new place id each run: the server keeps one rental per place, and the last run's is still there.
const PLACE = { placeId: `ChIJ_webplay_${Date.now()}`, formattedAddress: '104 Oak St, Fayetteville, AR 72701, USA', latitude: 36.0626, longitude: -94.1574 };
const proxy = http.createServer(async (req, res) => {
  const u = new URL(req.url, SERVER);
  const cors = { 'Access-Control-Allow-Origin': req.headers.origin || '*', 'Access-Control-Allow-Credentials': 'true', 'Content-Type': 'application/json' };
  if (req.method === 'GET' && u.pathname === '/api/v1/places/autocomplete') {
    res.writeHead(200, cors);
    return res.end(JSON.stringify({ predictions: [{ placeId: PLACE.placeId, description: PLACE.formattedAddress, mainText: '104 Oak St', secondaryText: 'Fayetteville, AR, USA' }] }));
  }
  if (req.method === 'GET' && u.pathname === '/api/v1/places/details') {
    res.writeHead(200, cors);
    return res.end(JSON.stringify(PLACE));
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const r = await fetch(u, { method: req.method, headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['host', 'connection', 'content-length'].includes(k))), body: chunks.length ? Buffer.concat(chunks) : undefined });
  const out = Buffer.from(await r.arrayBuffer());
  const h = {};
  r.headers.forEach((v, k) => { if (!['content-encoding', 'transfer-encoding', 'connection', 'content-length'].includes(k)) h[k] = v; });
  res.writeHead(r.status, h);
  res.end(out);
}).listen(PROXY_PORT);

// ── Text codes from the local server's log ─────────────────────────
function logSize() { return fs.statSync(LOG).size; }
async function codeAfter(offset, last4) {
  for (let i = 0; i < 50; i += 1) {
    const text = fs.readFileSync(LOG).subarray(offset).toString('utf8'); // bytes: the log has •s
    const all = [...text.matchAll(/OTP Code for (\S+): (\d{6})/g)].filter((m) => m[1].endsWith(last4));
    if (all.length) return all[all.length - 1][2];
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('no text code in the server log');
}

// ── The app's calls, with the account's own token ──────────────────
async function app(token, method, p, body) {
  const r = await fetch(`${SERVER}/api/v1${p}`, { method, headers: { Authorization: `Bearer ${token}`, 'X-NOHM-Context': 'rentals', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
}

const browser = await chromium.launch();
const landlordEmail = `jordan+${Date.now()}@example.com`;
const phone = `479555${String(Math.floor(1000 + Math.random() * 8999))}`;
const last4 = phone.slice(-4);
let shot = 0;
async function snap(page, name) {
  const text = await page.textContent('main');
  assert.ok(!/\bnull\b|\bundefined\b|NaN/.test(text), `stray null/undefined/NaN on ${name}`);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `server-${String(++shot).padStart(2, '0')}-${name}.png`), fullPage: true });
}
async function context() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { throw new Error(`page error: ${e.message}`); });
  return { ctx, page };
}
const HUMAN = 4000;
const URL0 = `http://localhost:${SITE_PORT}/join/landlord/?api=${encodeURIComponent(API)}&from=lp-hero`;

try {
  // ── 1. Sign up on the web with a name and an email: no phone, no code ──
  const { ctx, page } = await context();
  await page.goto(URL0);
  await page.waitForSelector('[data-key=start-create]');
  await page.fill('#f-fullName', 'Jordan Avery');
  await page.fill('#f-email', landlordEmail);
  await page.check('#f-terms');
  await snap(page, 'first-screen');
  await page.click('[data-key=start-create]');

  // ── 2. The address → the rental, as the app adds one ──
  await page.waitForSelector('[data-ll-step=address]');
  await snap(page, 'address');
  await page.fill('#f-address', '104 Oak');
  await page.click('.b-match');
  await page.click('[data-key=add-rental]');

  // ── 3. Rent (required) ──
  await page.waitForSelector('[data-ll-step=rent]');
  assert.match(await page.textContent('main'), /104 Oak St is in\./);
  await snap(page, 'rent');
  // Leaving here and coming back: the address is kept, the rent is next.
  await page.reload();
  await page.waitForSelector('[data-ll-step=rent]');
  await page.fill('#f-rent', '1,450');
  await page.selectOption('#f-due', '1');
  await page.fill('#f-start', '2027-01-01');
  await page.click('[data-key=save-rent]');

  // ── 3b. The phone: the server refuses this account a listing without it ──
  await page.waitForSelector('[data-ll-step=verify]');
  const unproven = await page.evaluate(() => JSON.parse(localStorage.getItem('nohm.book.tokens')).accessToken);
  const rentalId = (await app(unproven, 'GET', '/properties')).data.properties[0].id;
  const refused = await app(unproven, 'POST', `/rentals/listings/property/${rentalId}`, { rentCents: 145000, availableOn: '2027-01-01' });
  assert.deepEqual([refused.status, refused.data.code], [403, 'VERIFY_PHONE_FIRST'], 'the reason the page asks here');
  await snap(page, 'phone');
  await page.fill('#f-phone', phone);
  let at = logSize();
  await page.click('[data-key=verify-send]');
  await page.waitForSelector('#f-code');
  await page.fill('#f-code', await codeAfter(at, last4));
  await page.click('[data-key=verify-check]');

  // ── 4. Details (required) ──
  await page.waitForSelector('[data-ll-step=details]');
  await page.reload();
  await page.waitForSelector('[data-ll-step=details]');
  await page.selectOption('#f-beds', '3');
  await page.selectOption('#f-baths', '2');
  await page.fill('#f-sqft', '1,400');
  await page.fill('#f-desc', 'Bright 3-bedroom brick home on a quiet street. New floors, central heat and air, fenced backyard.');
  await snap(page, 'details');
  await page.click('[data-key=save-details]');

  // ── 5. What NOHM already knows: the server's value and Arkansas's rules ──
  await page.waitForSelector('[data-ll-step=payoff]');
  await page.waitForSelector('.lp-loading', { state: 'detached' });
  const payoff = await page.textContent('main');
  assert.match(payoff, /104 Oak St is in\./);
  assert.match(payoff, /\$1,450 a month, due the 1st/);
  const valueShown = await page.isVisible('[data-know=value]');
  const lawShown = await page.isVisible('[data-know=law]');
  assert.ok(lawShown, 'Arkansas rules from the server’s law pack');
  assert.match(payoff, /Arkansas landlord rules/);
  assert.match(payoff, /Deposit limit/);
  await snap(page, 'payoff');
  await page.click('[data-key=payoff-next]');

  // ── 6. The offer, from the server's own plan view ──
  await page.waitForSelector('[data-key=offer-later]');
  const offerText = await page.textContent('main');
  assert.match(offerText, /Your free month runs until \w+day, \w+ \d+, 20\d\d\./);
  assert.match(offerText, /Then \$7\.99\/mo, locked for 24 months\. Cancel anytime\./);
  assert.match(offerText, /Rent goes straight to your bank, with reminders sent for you\./);
  await snap(page, 'offer');
  await page.click('[data-key=offer-later]');
  await page.waitForSelector('[data-ll-step=done]');
  await snap(page, 'done');
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('nohm.book.tokens')).accessToken);
  await ctx.close();

  // ── 7. The app's own calls on sign-in and Home, with this account ──
  const me = await app(token, 'GET', '/auth/me');
  assert.equal(me.status, 200);
  const user = me.data.user || me.data;
  assert.equal(user.role, 'PROPERTY_MANAGER', 'a landlord account');
  assert.deepEqual([user.phone, user.email, user.contactUnproven], [`+1${phone}`, landlordEmail, false], 'its phone, proven, and its email');
  const props = await app(token, 'GET', '/properties');
  assert.equal(props.status, 200);
  const list = props.data.properties;
  assert.equal(list.length, 1, 'one rental on the Rentals side');
  const p = list[0];
  assert.notEqual(p.structureStatus, 'PENDING_STRUCTURE', 'a confirmed rental, not a shell');
  assert.ok(p.hin, 'its Home ID issued');
  assert.match(p.formattedAddress, /^104 Oak St, Fayetteville, AR/);
  assert.equal(p.state, 'AR');
  // The app's PlannedRent.of(property) reads these columns for "Set rent" done.
  assert.equal(p.plannedRentCents, 145000, 'planned rent on GET /properties');
  assert.equal(p.plannedRentDueDay, 1);
  assert.match(String(p.plannedRentStartsOn), /^2027-01-01/);
  const planned = await app(token, 'GET', `/rentals/${p.id}/planned-rent`);
  assert.equal(planned.status, 200);
  assert.deepEqual([planned.data.rentCents, planned.data.dueDay, String(planned.data.startsOn).slice(0, 10)], [145000, 1, '2027-01-01']);
  const listing = await app(token, 'GET', `/rentals/listings/property/${p.id}`);
  assert.equal(listing.status, 200);
  const l = listing.data.listing;
  assert.ok(l, 'the listing the app opens in its editor');
  assert.equal(l.status, 'DRAFT');
  assert.deepEqual([l.beds, l.baths, l.sqft, l.rentCents], [3, 2, 1400, 145000]);
  assert.match(String(l.availableOn), /^2027-01-01/);
  assert.match(l.description, /^Bright 3-bedroom brick home/);
  for (const route of ['/rent/landlord', '/tenants/landlord', '/rentals/portfolio-value', '/landlord-law']) {
    const r = await app(token, 'GET', route);
    assert.equal(r.status, 200, `${route} answers the app`);
  }
  const value = await app(token, 'GET', '/rentals/portfolio-value');
  const v = value.data.rentals.find((x) => x.propertyId === p.id);
  assert.equal(Boolean(v && v.valueCents), valueShown, 'the page shows a value exactly when the server has one');
  const plans = await app(token, 'GET', '/rentals/plans');
  assert.equal(plans.status, 200);
  assert.equal(plans.data.pricingModel, 'PLANS_V2');
  assert.equal(plans.data.prices.baseCents, 799);
  assert.ok(plans.data.rentals.some((r) => r.propertyId === p.id), 'the rental is on the plans page');
  // The app's "Get your first rent paid" (landlord_dashboard_home.dart):
  const rentals = list.filter((x) => x.structureStatus !== 'PENDING_STRUCTURE');
  const rentSet = rentals.some((x) => (x.plannedRentCents ?? 0) > 0);
  assert.ok(rentals.length > 0 && rentSet, 'the app’s checklist: Add your rental ✓, Set rent ✓');
  console.log(`✓ Web sign-up from a name and an email → the phone before the listing → rental ${p.structureStatus} with a Home ID, rent $1,450 due the 1st from 2027-01-01, draft listing 3 bd / 2 ba / 1,400 sq ft; the app’s calls all show it (value ${valueShown ? 'shown' : 'not available, left out'}, Arkansas rules shown)`);

  // ── 8. The same account in the app: its phone sign-in ──
  at = logSize();
  const send = await fetch(`${SERVER}/api/v1/auth/login/send-otp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: `+1${phone}` }) });
  assert.ok(send.ok, `app phone sign-in: send-otp ${send.status}`);
  const appLogin = await fetch(`${SERVER}/api/v1/auth/login/verify-otp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: `+1${phone}`, code: await codeAfter(at, last4), deviceId: 'e2e-app-device', deviceName: 'iPhone', deviceType: 'ios', appVersion: '2.2.2' }) });
  assert.ok(appLogin.ok, `app phone sign-in: verify-otp ${appLogin.status}`);
  const appTokens = await appLogin.json();
  const appProps = await app(appTokens.accessToken, 'GET', '/properties');
  assert.equal(appProps.data.properties[0].id, p.id, 'the app, signed in by phone, has the same rental');
  console.log('✓ The app’s phone sign-in (send-otp → verify-otp) opens the same account with the same rental');

  // ── 9. Coming back on another browser: signed in, it lands where they were ──
  // (the server texts one code a minute to a phone: wait out the app's)
  await new Promise((r) => setTimeout(r, 61_000));
  const second = await context();
  await second.page.goto(URL0);
  await second.page.click('[data-key=have-account]'); // "Already have an account? Sign in"
  await second.page.click('text=Sign in with a text code instead');
  await second.page.fill('#f-phone', phone);
  await second.page.waitForTimeout(HUMAN);
  at = logSize();
  await second.page.click('[data-key=phone]');
  await second.page.waitForSelector('#f-code');
  await second.page.fill('#f-code', await codeAfter(at, last4));
  await second.page.click('[data-key=verify]');
  // A new browser hasn't seen the offer answered: it comes back to it, nothing else asked again.
  await second.page.waitForSelector('[data-ll-step=offer]');
  await second.page.waitForSelector('[data-key=offer-later]');
  console.log('✓ Signed in on another browser: lands on the free month (rental, rent and details are already done)');
  await second.ctx.close();

  // ── 10. "Use my cell instead": a code and a name; proven from the start, never asked again ──
  const third = await context();
  const phone2 = `479556${String(Math.floor(1000 + Math.random() * 8999))}`;
  await third.page.goto(URL0);
  await third.page.click('[data-key=use-cell]');
  await third.page.fill('#f-phone', phone2);
  await third.page.waitForTimeout(HUMAN); // the server's spam clock: a form sent at once is a bot's
  at = logSize();
  await third.page.click('[data-key=quick-send]');
  await third.page.waitForSelector('#f-code');
  await third.page.fill('#f-code', await codeAfter(at, phone2.slice(-4)));
  await third.page.fill('#f-firstName', 'Sam');
  await third.page.fill('#f-lastName', 'Lee');
  await third.page.click('[data-key=verify]');
  await third.page.waitForSelector('[data-ll-step=address]');
  const cell = await third.page.evaluate(() => JSON.parse(localStorage.getItem('nohm.book.tokens')).accessToken);
  assert.equal((await app(cell, 'GET', '/auth/me')).data.user.contactUnproven, false);
  await third.ctx.close();
  // An email that has an account, on the first screen: a code to it.
  const fourth = await context();
  await fourth.page.goto(URL0);
  await fourth.page.fill('#f-fullName', 'Jordan Avery');
  await fourth.page.fill('#f-email', landlordEmail);
  await fourth.page.check('#f-terms');
  await fourth.page.click('[data-key=start-create]');
  await fourth.page.waitForSelector('[data-key=email-to-sign-in]');
  await fourth.ctx.close();
  console.log('✓ The cell instead: a proven account. An email with an account: a code to it');

  // ── The counts the ad report reads (no one named) ──
  const steps = heads.filter((x) => x.includes('step=')).map((x) => new URLSearchParams(x.split('?')[1]).get('step'));
  for (const s of ['rental_added', 'rent_set', 'verify_seen', 'verify_done', 'details_set', 'offer_seen', 'done']) assert.ok(steps.includes(s), `counted: ${s}`);
  assert.ok(heads.every((x) => !/Jordan|Avery|Oak|1450|479555/.test(x)), 'the counts carry no name, address, amount or phone');
  console.log(`✓ Counted (HEAD /join/landlord/?step=…): ${[...new Set(steps)].join(', ')}`);
  console.log('landlord web setup against a real local server: all passed');
} finally {
  await browser.close();
  site.close();
  proxy.close();
}
