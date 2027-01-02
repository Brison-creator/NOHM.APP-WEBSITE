// Continue with Apple in a real browser, against a mocked NOHM server and
// a mocked Apple (no network to either):
//   SHOTS=/tmp/shots node tools/join/apple-e2e.mjs
// Where the button is on an iPhone, inside Facebook's browser, on Android
// and on Windows; none while the server has it off; then the trip to
// Apple and back: a new landlord, a returning one, a cancel, a link that
// someone else started. PLAYWRIGHT may point at the module.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const API = 'https://api.nohm.io/api/v1';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' };

const server = http.createServer((req, res) => {
  let p = path.join(PUBLIC, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (p.startsWith(PUBLIC) && fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!p.startsWith(PUBLIC) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
  res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(p));
}).listen(0);
await new Promise((r) => server.once('listening', r));
const BASE = `http://localhost:${server.address().port}`;

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  facebook: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0.38.109;FBDV/iPhone16,1]',
  android: 'Mozilla/5.0 (Linux; Android 14; SM-S918U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
  facebookAndroid: 'Mozilla/5.0 (Linux; Android 14; SM-S918U) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0.0.38.109;]',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
};
// Stands in for Google's own button, which its script draws in a frame.
const FAKE_GIS = `window.google = { accounts: { id: { initialize: function () {}, renderButton: function (host, o) {
  var b = document.createElement('div'); b.className = 'fake-google'; b.textContent = 'G  Continue with Google';
  b.style.cssText = 'display:flex;align-items:center;justify-content:center;box-sizing:border-box;height:40px;width:' + Math.min(400, (o && o.width) || 320) + 'px;border:1px solid #dadce0;border-radius:4px;font:500 14px Roboto, Arial, sans-serif;color:#3c4043';
  host.appendChild(b); } } } };`;

const browser = await chromium.launch();

/** A phone with its own mocked server: `apple` what Apple's callback sends back, `finish` the server's answer. */
async function open(ua, { on = true, apple = '#apple=v1.handoff', finish, width = 390, noPhone = false, quick = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, isMobile: ua !== UA.windows, hasTouch: true, userAgent: ua });
  const page = await ctx.newPage();
  const calls = [];
  const heads = [];
  let signedUp = false;
  page.on('pageerror', (e) => { throw new Error(`page error: ${e.message}`); });
  page.on('request', (r) => { if (r.method() === 'HEAD') heads.push(r.url()); });
  await page.route('https://accounts.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_GIS }));
  // Apple's page, then the server's callback, in one hop.
  await page.route('https://appleid.apple.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(BASE + calls.findLast((c) => c.p === '/auth/apple/web/start').body.returnTo + apple)})</script>` }));
  await page.route(`${API}/**`, async (r) => {
    const req = r.request();
    const p = new URL(req.url()).pathname.replace('/api/v1', '');
    let body = null;
    try { body = req.postDataJSON(); } catch { /* none */ }
    calls.push({ p, body });
    const user = { id: 'u1', firstName: 'Pat', role: 'PROPERTY_MANAGER', caps: ['PROPERTY_MANAGER'], phone: noPhone ? null : '+14795550123' };
    const answers = {
      '/config/web': { stripePublishableKey: null, googleClientId: 'x.apps.googleusercontent.com', turnstileSiteKey: null },
      '/config/features': { webAppleSignIn: on, landlordQuickSignup: quick },
      '/trades': [], '/config/pricing': {},
      '/auth/apple/web/start': { url: 'https://appleid.apple.com/auth/authorize?client_id=app.nohm.web' },
      '/auth/apple/web/finish': finish,
      '/auth/social-signup/send-otp': { message: 'OTP sent successfully' },
      '/auth/apple/web/signup-with-phone': { accessToken: 'A', refreshToken: 'R', user },
      '/auth/me': { user },
      '/properties': { properties: [], total: 0 },
      '/rentals/plans': { enabled: false },
    };
    if (p === '/auth/apple/web/signup-with-phone') signedUp = true;
    const a = answers[p];
    const headers = { 'Access-Control-Allow-Origin': BASE, 'Access-Control-Allow-Headers': '*' };
    await r.fulfill({ status: a === undefined ? 404 : a.status_ || 200, headers, contentType: 'application/json', body: JSON.stringify(a === undefined ? { message: 'no' } : a) });
  });
  return { ctx, page, calls, heads, signedUp: () => signedUp };
}
const ACCOUNT = '/join/landlord/?utm_source=facebook&utm_content=repair-call-direct&at=account';
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(450); await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); } };
/** What can be signed up with, top to bottom, as drawn. */
const order = (page) => page.evaluate(() => [['apple', '[data-key=apple]'], ['google', '.fake-google, a.b-google-out'], ['phone', '[data-key=phone-signup]'], ['email', '#f-email']]
  .map(([k, q]) => [k, document.querySelector(q)]).filter(([, el]) => el && el.getBoundingClientRect().height > 0)
  .map(([k, el]) => [k, el.getBoundingClientRect().top]).sort((x, y) => x[1] - y[1]).map(([k]) => k));
const ready = async (page) => { await page.waitForSelector('[data-key=phone-signup]'); await page.waitForTimeout(300); };

const PLACES = [
  ['iphone', ['apple', 'google', 'phone', 'email']],
  ['facebook', ['apple', 'phone', 'email']],
  ['android', ['google', 'apple', 'phone', 'email']],
  ['facebookAndroid', ['google', 'apple', 'phone', 'email']],
  ['windows', ['google', 'apple', 'phone', 'email']],
];
for (const [ua, want] of PLACES) {
  const { ctx, page } = await open(UA[ua]);
  await page.goto(BASE + ACCOUNT);
  await page.waitForSelector('[data-key=apple]:visible');
  await ready(page);
  assert.deepEqual(await order(page), want, ua);
  const b = await page.evaluate(() => { const el = document.querySelector('[data-key=apple]'); const s = getComputedStyle(el); return { h: el.offsetHeight, bg: s.backgroundColor, fg: s.color, text: el.textContent, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
  assert.deepEqual({ ...b, h: b.h >= 44 }, { h: true, bg: 'rgb(0, 0, 0)', fg: 'rgb(255, 255, 255)', text: 'Continue with Apple', wide: 0 });
  await shot(page, `account-${ua}`);
  await page.click('[role=tab]:has-text("Sign in")');
  await page.waitForSelector('[data-key=apple]:visible');
  assert.equal((await order(page)).indexOf('apple'), want[0] === 'apple' ? 0 : 1, `${ua}: on Sign in too`);
  if (ua === 'iphone') await shot(page, 'signin-iphone');
  await ctx.close();
}
console.log('✓ Apple first on an iPhone and in Facebook’s browser there; right after Google on Android and Windows; both tabs');

{
  const { ctx, page } = await open(UA.iphone, { on: false });
  await page.goto(BASE + ACCOUNT);
  await ready(page);
  assert.deepEqual(await order(page), ['google', 'phone', 'email']);
  assert.equal(await page.locator('main').evaluate((m) => /Apple/.test(m.innerText)), false);
  await shot(page, 'off-iphone');
  await ctx.close();
  console.log('✓ Off on the server: no Apple button, the screen as before');
}
{
  const t = await open(UA.facebook, { finish: { status: 'needs_signup', signupToken: 'signup-ticket', firstName: 'Pat', email: 'x@privaterelay.appleid.com' } });
  await t.page.goto(BASE + ACCOUNT);
  await t.page.click('[data-key=apple]');
  await t.page.waitForSelector('text=Hi Pat, Apple checked out.');
  assert.equal(new URL(t.page.url()).hash, '', 'nothing left in the address');
  await shot(t.page, 'back-new-landlord');
  const start = t.calls.find((c) => c.p === '/auth/apple/web/start').body;
  const fin = t.calls.find((c) => c.p === '/auth/apple/web/finish').body;
  assert.equal(start.returnTo, ACCOUNT);
  assert.equal(fin.handoff, 'v1.handoff');
  assert.match(fin.verifier, /^[A-Za-z0-9_-]{43}$/);
  await t.page.fill('#f-phone', '479 555 0123');
  await t.page.click('[data-key=gphone]');
  await t.page.fill('#f-code', '123456');
  await t.page.click('[data-key=verify]');
  await t.page.waitForSelector('[data-ll-step=address]'); // the phone just given is on the account: not asked again
  assert.ok(t.signedUp());
  const made = t.calls.find((c) => c.p === '/auth/apple/web/signup-with-phone').body;
  assert.equal(made.signupToken, 'signup-ticket');
  assert.equal(made.role, 'PROPERTY_MANAGER');
  // Counted as Google's is: the ad with the new account.
  // The count is a keepalive request sent as the next screen draws: give the browser a moment to report it.
  for (let i = 0; i < 20 && !t.heads.some((u) => u.includes('signup=done')); i += 1) await t.page.waitForTimeout(100);
  assert.ok(t.heads.some((u) => u.includes('signup=done&src=fb-landlords&utm_content=repair-call-direct&variant=first-screen')), t.heads.join('\n'));
  await t.ctx.close();
  console.log('✓ A new landlord in Facebook’s browser: Apple and back, their phone, the rental step; the ad counted');
}
{
  // /list-your-rental: the address typed first is still there after Apple.
  const t = await open(UA.iphone, { quick: true, finish: { status: 'needs_signup', signupToken: 'signup-ticket', firstName: 'Pat', email: 'x@privaterelay.appleid.com' } });
  await t.page.goto(`${BASE}/list-your-rental/`);
  await t.page.fill('#f-address', '412 Maple Ave, Springfield');
  await t.page.click('[data-key=start]');
  await t.page.waitForSelector('[data-key=apple]:visible', { timeout: 8000 });
  assert.equal((await order(t.page))[0], 'google');
  assert.ok((await order(t.page)).includes('apple'), 'Apple is on the account screen');
  await shot(t.page, 'list-account');
  await t.page.click('[data-key=apple]');
  await t.page.waitForSelector('text=Hi Pat, Apple checked out.');
  assert.equal(t.calls.find((c) => c.p === '/auth/apple/web/start').body.returnTo, '/list-your-rental/');
  assert.match(await t.page.evaluate(() => JSON.stringify({ ...localStorage })), /412 Maple Ave/);
  await shot(t.page, 'list-back');
  await t.page.fill('#f-phone', '479 555 0123');
  await t.page.click('[data-key=gphone]');
  await t.page.fill('#f-code', '123456');
  await t.page.click('[data-key=verify]');
  await t.page.waitForFunction(() => !document.querySelector('[data-key=verify]'));
  assert.ok(t.signedUp());
  assert.equal(t.calls.find((c) => c.p === '/auth/apple/web/signup-with-phone').body.role, 'PROPERTY_MANAGER');
  await t.ctx.close();
  console.log('✓ List your rental: Apple and back, the address kept, the account made');
}
{
  const t = await open(UA.iphone, { finish: { status: 'needs_signup', signupToken: 's', firstName: 'Pat', email: 'x@privaterelay.appleid.com' } });
  await t.page.goto(BASE + ACCOUNT);
  await t.page.click('[role=tab]:has-text("Sign in")');
  await t.page.waitForSelector('[data-key=signin]');
  await t.page.click('[data-key=apple]');
  await t.page.waitForSelector('text=There’s no NOHM account with this Apple email yet. If you signed up another way, go back and use that.');
  assert.doesNotMatch(await t.page.textContent('main'), /privaterelay/);
  await shot(t.page, 'apple-none');
  await t.page.click('[data-key=new-account]');
  await t.page.waitForSelector('text=Hi Pat, Apple checked out.');
  await t.ctx.close();
  console.log('✓ Signing in with an Apple email no account has: said first, then a new account only when asked for');
}
{
  const t = await open(UA.iphone, { finish: { status: 'authenticated', accessToken: 'A', refreshToken: 'R' } });
  await t.page.goto(BASE + ACCOUNT);
  await t.page.click('[data-key=apple]');
  await t.page.waitForSelector('[data-ll-step=address]');
  assert.equal(t.heads.filter((u) => u.includes('signup=done')).length, 0, 'not counted as new');
  await t.ctx.close();
  // One with no phone: their cell first.
  const none = await open(UA.iphone, { noPhone: true, finish: { status: 'authenticated', accessToken: 'A', refreshToken: 'R' } });
  await none.page.goto(BASE + ACCOUNT);
  await none.page.click('[data-key=apple]');
  await none.page.waitForSelector('[data-ll-step=cell]');
  await none.ctx.close();
  console.log('✓ An existing account: signed in and on to where they were; with no phone, their cell first');
}
{
  const t = await open(UA.iphone, { apple: '#apple_error=cancelled' });
  await t.page.goto(BASE + ACCOUNT);
  await t.page.click('[data-key=apple]');
  await t.page.waitForURL((u) => u.href === BASE + ACCOUNT);
  await ready(t.page);
  assert.equal(await t.page.locator('main .b-err:visible').filter({ hasText: /\S/ }).count(), 0);
  assert.equal(t.calls.some((c) => c.p === '/auth/apple/web/finish'), false);
  await t.ctx.close();
  // A handoff this tab never started (a planted link): not even sent.
  const planted = await open(UA.iphone, { finish: { status: 'authenticated', accessToken: 'EVIL', refreshToken: 'R' } });
  await planted.page.goto(`${BASE}${ACCOUNT}#apple=v1.planted`);
  await ready(planted.page);
  assert.equal(planted.calls.some((c) => c.p === '/auth/apple/web/finish'), false);
  assert.match(await planted.page.textContent('main'), /That Apple sign-in didn’t go through/);
  await shot(planted.page, 'back-failed');
  await planted.ctx.close();
  console.log('✓ Cancelled: the same screen, nothing said. A planted link opens nothing');
}
{
  const t = await open(UA.iphone);
  await t.page.route(`${API}/auth/apple/web/start`, (r) => r.fulfill({ status: 429, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': BASE }, body: JSON.stringify({ message: 'Too many tries. Wait a few minutes.' }) }));
  await t.page.goto(BASE + ACCOUNT);
  await t.page.click('[data-key=apple]');
  await t.page.waitForSelector('.b-applerow .b-err:has-text("Too many tries.")');
  assert.equal(await t.page.isEnabled('[data-key=apple]'), true);
  await t.ctx.close();
  console.log('✓ The server says no: its words under the button, which works again');
}
{
  const t = await open(UA.iphone, { finish: { status: 'needs_signup', signupToken: 's', firstName: '' } });
  await t.page.goto(`${BASE}/join/renter/`);
  await t.page.click('[data-key=apple]');
  await t.page.waitForSelector('text=Hi, Apple checked out.');
  await t.ctx.close();
  const small = await open(UA.iphone, { width: 320 });
  await small.page.goto(BASE + ACCOUNT);
  await small.page.waitForSelector('[data-key=apple]:visible');
  assert.equal(await small.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
  await small.ctx.close();
  console.log('✓ The renter page the same; 320 wide fits');
}

await browser.close();
server.close();
console.log('all Apple runs passed');
