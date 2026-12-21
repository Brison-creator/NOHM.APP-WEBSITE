// /quotes/start end to end against a REAL NOHM server running locally (built
// from the backend repo with Three Quotes on, on a throwaway local database),
// then the app's own calls with the same accounts: proof that a request a
// homeowner starts on the web is the request the app lists and carries on,
// and that the pro taking part in that county is offered it once it is sent.
//
//   # backend repo, local database only (its docs/CONTRIBUTING.md), seeded with
//   # prisma/seed.ts and prisma/seed-three-quotes.ts, plus for this run: a live
//   # market in Washington County, AR, and one approved HVAC pro with Quote
//   # Availability on there (PRO_PHONE):
//   THREE_QUOTES_ENABLED=true CORS_ORIGIN=http://localhost:8095 NODE_ENV=development ... node dist/src/main.js > server.log
//   SERVER=http://localhost:3997 SERVER_LOG=server.log DATABASE_URL=postgresql://…/local PRO_PHONE=4795550177 node tools/quotes/server-e2e.mjs
//
// Three outside services a local server can't reach are stood in for, and
// only these:
//   Google Places    a small proxy answers /places/* with one Fayetteville
//                    address and one Rogers address; everything else goes to
//                    the server untouched.
//   Google Geocoding the server is started with a stand-in that answers the
//                    county for those two addresses (Washington, Benton).
//   S3               the walkthrough's photos and videos can't be uploaded, so
//                    their rows are written to the local database as the
//                    server writes them once a file is checked (READY). The
//                    media checks themselves are the backend's
//                    test/three-quotes-web.integration-spec.ts.
// Text codes come from the local server's log ("[DEV MODE] OTP Code for …").

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }

const SERVER = process.env.SERVER || 'http://localhost:3997';
const LOG = process.env.SERVER_LOG;
const DB = process.env.DATABASE_URL;
const PRO_PHONE = process.env.PRO_PHONE;
assert.ok(LOG && fs.existsSync(LOG), 'SERVER_LOG: the local server’s log file (for the text codes)');
assert.ok(DB && /@(localhost|127\.0\.0\.1)[:/]/.test(DB), 'DATABASE_URL: the LOCAL database the server uses (never a live one)');
assert.ok(PRO_PHONE, 'PRO_PHONE: the seeded pro’s number');
const SITE_PORT = Number(process.env.SITE_PORT || 8095);
const PROXY_PORT = Number(process.env.PROXY_PORT || 3996);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const API = `http://localhost:${PROXY_PORT}/api/v1`;
const SHOTS = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const sql = (q) => execFileSync('psql', [DB, '-X', '-q', '-At', '-c', q], { encoding: 'utf8' }).trim();

// ── The site, served as Amplify serves it ──────────────────────────
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.json': 'application/json' };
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
// New place ids each run: the server keeps one home per place.
const RUN = Date.now();
const PLACES = [
  { match: /oak/i, placeId: `ChIJ_webtq_oak_${RUN}`, formattedAddress: '104 Oak St, Fayetteville, AR 72701, USA', mainText: '104 Oak St', secondaryText: 'Fayetteville, AR, USA', latitude: 36.0626, longitude: -94.1574 },
  { match: /elm/i, placeId: `ChIJ_webtq_elm_${RUN}`, formattedAddress: '220 Elm St, Rogers, AR 72756, USA', mainText: '220 Elm St', secondaryText: 'Rogers, AR, USA', latitude: 36.3320, longitude: -94.1185 },
];
const proxy = http.createServer(async (req, res) => {
  const u = new URL(req.url, SERVER);
  const cors = { 'Access-Control-Allow-Origin': req.headers.origin || '*', 'Access-Control-Allow-Credentials': 'true', 'Content-Type': 'application/json' };
  if (req.method === 'GET' && u.pathname === '/api/v1/places/autocomplete') {
    const hit = PLACES.filter((p) => p.match.test(u.searchParams.get('input') || ''));
    res.writeHead(200, cors);
    return res.end(JSON.stringify({ predictions: hit.map((p) => ({ placeId: p.placeId, description: p.formattedAddress, mainText: p.mainText, secondaryText: p.secondaryText })) }));
  }
  if (req.method === 'GET' && u.pathname === '/api/v1/places/details') {
    const p = PLACES.find((x) => x.placeId === u.searchParams.get('placeId'));
    res.writeHead(200, cors);
    return res.end(JSON.stringify({ placeId: p.placeId, formattedAddress: p.formattedAddress, latitude: p.latitude, longitude: p.longitude }));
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
    const text = fs.readFileSync(LOG).subarray(offset).toString('utf8');
    const all = [...text.matchAll(/OTP Code for (\S+): (\d{6})/g)].filter((m) => m[1].endsWith(last4));
    if (all.length) return all[all.length - 1][2];
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('no text code in the server log');
}

// ── The app's calls, with an account's own token ───────────────────
async function app(token, method, p, body, context = 'home') {
  const r = await fetch(`${SERVER}/api/v1${p}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(context ? { 'X-NOHM-Context': context } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
}

const browser = await chromium.launch();
let shot = 0;
async function snap(page, name) {
  const text = await page.textContent('main');
  assert.ok(!/null|undefined|NaN/.test(text), `stray null/undefined/NaN on ${name}`);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `server-${String(++shot).padStart(2, '0')}-${name}.png`), fullPage: true });
}
async function context() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { throw new Error(`page error: ${e.message}`); });
  await page.route('https://accounts.google.com/**', (r) => r.abort());
  return { ctx, page };
}
const HUMAN = 4000;
const START = `http://localhost:${SITE_PORT}/quotes/start/?api=${encodeURIComponent(API)}`;
const newPhone = () => `479555${String(Math.floor(1000 + Math.random() * 8999))}`;

/** Steps 1 to 3 in the browser: the HVAC system, its answers, a new homeowner account by phone. */
async function toAddress(page, first, phone) {
  await page.goto(START);
  await page.waitForSelector('[data-job=hvac_split]');
  assert.equal(await page.locator('[data-job]').count(), 26, 'the server’s 26 jobs');
  await snap(page, 'job');
  await page.click('[data-job=hvac_split]');
  await page.waitForSelector('[data-tq-step=details]');
  await page.click('[data-q=eligible] [data-value=yes]');
  await page.click('[data-q="q:fuel_type"] [data-value=natural_gas]');
  await page.click('[data-q="q:thermostat_included"] [data-value=yes]');
  await page.click('[data-q=upgrade] [data-value=yes]');
  // Leaving here and coming back: the answers are kept, the same step.
  await page.reload();
  await page.waitForSelector('[data-tq-step=details]');
  assert.equal(await page.getAttribute('[data-q="q:fuel_type"] [data-value=natural_gas]', 'aria-pressed'), 'true');
  await page.click('[data-q=pay] [data-value=FINANCING_OPTIONS_REQUESTED]');
  await page.check('#f-ready');
  await snap(page, 'details');
  await page.click('[data-key=details-next]');
  await page.waitForSelector('[data-key=phone-signup]');
  await page.click('[data-key=phone-signup]');
  await page.fill('#f-firstName', first);
  await page.fill('#f-lastName', 'Whitfield');
  await page.fill('#f-phone', phone);
  await page.waitForTimeout(HUMAN); // the server's spam clock: a form sent at once is a bot's
  const at = logSize();
  await page.click('[data-key=phone-signup-send]');
  await page.waitForSelector('#f-code');
  await page.fill('#f-code', await codeAfter(at, phone.slice(-4)));
  await page.click('[data-key=verify]');
  await page.waitForSelector('[data-tq-step=address]');
}
const tokenOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('nohm.book.tokens')).accessToken);

try {
  // ── 0. The two public routes, as anyone gets them ──
  const cats = await app(null, 'GET', '/three-quotes/web/categories', null, null);
  assert.equal(cats.status, 200);
  assert.equal(cats.data.length, 26);
  const yes = await app(null, 'GET', '/three-quotes/web/coverage?categoryKey=hvac_split&state=AR&county=Washington', null, null);
  assert.deepEqual(yes.data, { covered: true }, 'the seeded county and trade: yes, and only yes');
  assert.deepEqual((await app(null, 'GET', '/three-quotes/web/coverage?categoryKey=hvac_split&state=AR&county=Benton', null, null)).data, { covered: false });
  assert.deepEqual((await app(null, 'GET', '/three-quotes/web/coverage?categoryKey=fence&state=AR&county=Washington', null, null)).data, { covered: false }, 'no fencing pro: no');
  assert.equal((await app(null, 'GET', '/three-quotes/web/coverage?categoryKey=hvac_split', null, null)).status, 400);
  assert.equal((await app(null, 'POST', '/three-quotes/web/coverage', { propertyId: 'x', categoryKey: 'hvac_split' }, null)).status, 401, 'a home’s answer needs its owner');
  console.log('✓ Public: 26 jobs with their questions; coverage yes for the seeded county and trade, no elsewhere; a bad question is refused');

  // ── 1. A homeowner in a county with a pro: the web, start to finish ──
  const phoneA = newPhone();
  const a = await context();
  await toAddress(a.page, 'Dana', phoneA);
  await snap(a.page, 'address');
  await a.page.fill('#f-address', '104 Oak');
  await a.page.click('.b-match');
  await a.page.click('[data-structure=SINGLE]');
  await a.page.click('[data-key=address-next]');
  await a.page.waitForSelector('[data-tq-step=result]');
  const saved = await a.page.textContent('main');
  assert.match(saved, /Your request is saved\./);
  assert.match(saved, /Pros near 104 Oak St quote this job on NOHM\./);
  assert.match(saved, /8 photos and two 15-second videos/);
  assert.ok(!/Your request is in\./.test(saved), 'a draft is never called sent');
  await snap(a.page, 'result-saved');
  // Back later: the same result, from the server.
  await a.page.reload();
  await a.page.waitForSelector('text=Your request is saved.');
  const tokenA = await tokenOf(a.page);

  // ── 2. The app's own calls with that account ──
  const me = await app(tokenA, 'GET', '/auth/me');
  const user = me.data.user || me.data;
  assert.equal(user.role, 'HOMEOWNER', 'a homeowner account');
  const props = await app(tokenA, 'GET', '/properties');
  const homes = props.data.properties || props.data;
  assert.equal(homes.length, 1);
  assert.match(homes[0].formattedAddress || homes[0].addressLine1, /104 Oak St/);
  assert.ok(homes[0].hin, 'the home has its Home ID');
  const mine = await app(tokenA, 'GET', '/replacement-requests');
  assert.equal(mine.status, 200);
  assert.equal(mine.data.length, 1, 'My requests: the one started on the web');
  const row = mine.data[0];
  assert.equal(row.category.key, 'hvac_split');
  assert.equal(row.propertyId, homes[0].id);
  assert.equal(row.submittedAt, null);
  assert.ok(['DRAFT', 'CAPTURE_IN_PROGRESS'].includes(row.status), row.status);
  const one = await app(tokenA, 'GET', `/replacement-requests/${row.id}`);
  assert.equal(one.status, 200);
  assert.deepEqual(one.data.answers, { fuel_type: 'natural_gas', thermostat_included: 'yes' }, 'the answers tapped on the web');
  assert.equal(one.data.efficiencyOptionRequested, true);
  assert.equal(one.data.intendedPaymentMethod, 'FINANCING_OPTIONS_REQUESTED');
  assert.equal(one.data.progress.complete, false);
  assert.equal(one.data.progress.nextRequired.code, 'SAFETY_NOT_ACKNOWLEDGED', 'the app picks up at the safety notice, then the camera');
  assert.equal((await app(tokenA, 'GET', `/replacement-categories?propertyId=${homes[0].id}`)).status, 200, 'the app’s picker answers for this home');
  // It can't be sent yet, and no pro has it.
  const early = await app(tokenA, 'POST', `/replacement-requests/${row.id}/submit`, { attestationAccepted: true, idempotencyKey: `early-${RUN}` });
  assert.equal(early.status, 400);
  assert.equal(early.data.code, 'CAPTURE_INCOMPLETE');
  console.log(`✓ Web sign-up → home → request: the app lists it (${row.status}, ${row.completedStepCount} of ${row.totalStepCount} steps), with the web’s answers; it can’t be sent before the walkthrough`);

  // The pro signs in (a text code, as in the app) and has nothing yet.
  let at = logSize();
  let sent = await app(null, 'POST', '/auth/login/send-otp', { phone: `+1${PRO_PHONE}` }, null);
  // A run just before this one asked for a code too: the server's own wait, then once more.
  const wait = /wait (\d+) seconds/.exec((sent.data && sent.data.message) || '');
  if (wait) { await new Promise((r) => setTimeout(r, (Number(wait[1]) + 1) * 1000)); at = logSize(); sent = await app(null, 'POST', '/auth/login/send-otp', { phone: `+1${PRO_PHONE}` }, null); }
  assert.ok(sent.status < 300, `pro sign-in code: ${sent.status} ${JSON.stringify(sent.data)}`);
  const proIn = await app(null, 'POST', '/auth/login/verify-otp', { phone: `+1${PRO_PHONE}`, code: await codeAfter(at, PRO_PHONE.slice(-4)), deviceId: `e2e-${RUN}`, deviceName: 'e2e' }, null);
  assert.ok(proIn.data && proIn.data.accessToken, `pro signed in: ${proIn.status} ${JSON.stringify(proIn.data).slice(0, 200)}`);
  const proToken = proIn.data.accessToken;
  const before = await app(proToken, 'GET', '/contractor/replacement-opportunities', null, null);
  assert.equal(before.status, 200);
  assert.ok(!JSON.stringify(before.data).includes(row.id), 'a draft reaches no pro');

  // ── 3. The app's walkthrough, then Send ──
  assert.equal((await app(tokenA, 'PATCH', `/replacement-requests/${row.id}`, { safetyAcknowledged: true })).status, 200);
  for (const u of one.data.units) {
    assert.equal((await app(tokenA, 'PATCH', `/replacement-requests/${row.id}/units/${u.id}`, { accessClearance: 'full_standing_access' })).status, 200);
    // S3 stand-in (see the top): the rows the server writes for checked files.
    for (const step of ['WHOLE_AREA', 'WHOLE_SYSTEM', 'DATA_PLATE', 'ACCESS_OPENING', 'VIDEO']) {
      const video = step === 'VIDEO';
      const id = `e2e${RUN}${u.id.slice(-6)}${step}`.toLowerCase().replace(/_/g, '');
      sql(`insert into replacement_media (id, "requestId", "unitId", "mediaType", "captureStepType", status, "mimeType", "byteSize", "originalStorageKey", "sanitizedStorageKey", "contentSha256", "durationMs", width, height, "sourceType", "metadataStrippedAt", "uploadedByUserId", "createdAt", "updatedAt")
        values ('${id}', '${row.id}', '${u.id}', '${video ? 'VIDEO' : 'PHOTO'}', '${step}', 'READY', '${video ? 'video/quicktime' : 'image/jpeg'}', 1000, 'local/${id}/o', 'local/${id}/s', '${id}', ${video ? 15000 : 'null'}, ${video ? 'null' : 2016}, ${video ? 'null' : 1512}, 'IN_APP_CAPTURE', now(), '${user.id}', now(), now())`);
    }
  }
  const submit = await app(tokenA, 'POST', `/replacement-requests/${row.id}/submit`, { attestationAccepted: true, idempotencyKey: `submit-${RUN}` });
  assert.equal(submit.status, 200, JSON.stringify(submit.data).slice(0, 300));
  assert.equal(submit.data.status, 'CONTRACTOR_SLOTS_OPEN', 'matching started in the request’s county');

  // ── 4. The pro taking part in that county is offered it ──
  const after = await app(proToken, 'GET', '/contractor/replacement-opportunities', null, null);
  assert.equal(after.status, 200);
  assert.ok(JSON.stringify(after.data).includes(row.id), 'the pro’s opportunities carry the request');
  const detail = await app(proToken, 'GET', `/contractor/replacement-opportunities/${row.id}`, null, null);
  assert.equal(detail.status, 200);
  const seen = JSON.stringify(detail.data);
  assert.ok(seen.includes('Fayetteville') && seen.includes('72701'), 'the pro sees the city and ZIP');
  assert.ok(!seen.includes('104 Oak') && !seen.includes('Whitfield') && !seen.includes(phoneA.slice(-4)), 'and not the street, the name or the phone');
  assert.equal(sql(`select status from quote_slots where "requestId"='${row.id}'`), 'OFFERED');
  console.log('✓ After the walkthrough and Send (the app’s routes; photos stood in locally): the seeded pro’s opportunities list the request, with city and ZIP only');

  // The web page, back once more: now it says the request is in.
  await a.page.reload();
  await a.page.waitForSelector('text=Your request is in.');
  assert.match(await a.page.textContent('main'), /You’ll get up to 3 quotes\./);
  await snap(a.page, 'result-sent');
  await a.ctx.close();
  console.log('✓ The web page then says "Your request is in." (only now)');

  // ── 5. A homeowner where no pro takes part: nothing sent, the interest noted ──
  const phoneB = newPhone();
  const b = await context();
  await toAddress(b.page, 'Morgan', phoneB);
  await b.page.fill('#f-address', '220 Elm');
  await b.page.click('.b-match');
  await b.page.click('[data-structure=SINGLE]');
  await b.page.click('[data-key=address-next]');
  await b.page.waitForSelector('[data-tq-step=result]');
  const none = await b.page.textContent('main');
  assert.match(none, /We’re signing up pros in your area\./);
  assert.match(none, /No pro near 220 Elm St is quoting this job on NOHM yet, so we didn’t send your request to anyone\./);
  assert.ok(!/request is (in|saved)|You’ll get up to/i.test(none));
  await snap(b.page, 'result-no-coverage');
  const tokenB = await tokenOf(b.page);
  const meB = await app(tokenB, 'GET', '/auth/me');
  const userB = meB.data.user || meB.data;
  assert.deepEqual((await app(tokenB, 'GET', '/replacement-requests')).data, [], 'no request was started');
  const noted = sql(`select metadata->>'categoryKey', metadata->>'reason', metadata->>'countyFips', metadata->>'source', "entityType" from three_quotes_audit_events where "eventType"='THREE_QUOTES_COVERAGE_INTEREST' and "actorId"='${userB.id}'`);
  assert.equal(noted, 'hvac_split|MARKET_NOT_AVAILABLE|05007|web|property', 'the interest: the job, why, the county, on the home');
  // The app's own picker says the same for that home.
  const homesB = (await app(tokenB, 'GET', '/properties')).data;
  const homeB = (homesB.properties || homesB)[0];
  const picker = await app(tokenB, 'GET', `/replacement-categories?propertyId=${homeB.id}`);
  assert.equal(picker.status, 409);
  assert.equal(picker.data.code, 'MARKET_NOT_AVAILABLE');
  // Coming back: the same answer.
  await b.page.reload();
  await b.page.waitForSelector('text=We’re signing up pros in your area.');
  assert.equal(sql(`select count(*) from three_quotes_audit_events where "eventType"='THREE_QUOTES_COVERAGE_INTEREST' and "actorId"='${userB.id}'`), '1', 'noted once');
  await b.ctx.close();
  console.log('✓ No pro in the county: "We’re signing up pros in your area", no request on the server, the interest noted once (job, reason, county), and the app’s picker agrees');

  // ── 6. The counted steps the site's logs got ──
  const steps = heads.filter((u) => u.includes('step=')).map((u) => new URL(u, 'http://x').searchParams.get('step'));
  assert.deepEqual(steps, ['job_set', 'account_done', 'address_set', 'request_sent', 'job_set', 'account_done', 'address_set', 'no_coverage']);
  console.log(`✓ Counted: ${steps.join(', ')}`);
} finally {
  await browser.close();
  site.close();
  proxy.close();
}
