// Getting unstuck at sign-in and sign-up, in headless Chromium on a phone
// (390 wide) against the stub:
//
//   node tools/book/stub-server.mjs 8787 &  SHOTS=/tmp/shots node tools/join/rescue-e2e.mjs
//
// The "I'm human" box not ticked, seen where the tap was, on every form that
// has the box; the emailed sign-in code with its spam line and, after the
// second request, the other ways in; the password message's way to a code;
// and the email typo hint, which never stops a send. Then Google finding no
// account: said first when signing in, one tap on when signing up.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }

const PORT = Number(process.env.PORT || 8787);
const BASE = `http://localhost:${PORT}`;
const API = `api=${BASE}/api/v1`;
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const FB_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/490.0.0.40.109;FBDV/iPhone15,2]';

// Cloudflare's box stood in for: its size, and passed only when it's ticked.
const FAKE_TURNSTILE = `window.turnstile = { render(host, o) {
  host.innerHTML = '<label class="fake-ts" style="display:flex;align-items:center;gap:12px;height:65px;box-sizing:border-box;padding:0 14px;border:1px solid #e0e0e0;background:#fafafa;font:14px Arial,sans-serif;color:#232323"><input type="checkbox" style="width:24px;height:24px"><span style="flex:1">Verify you are human</span><b style="font-size:11px;color:#5b5b5b">CLOUDFLARE</b></label>';
  this.c = host.querySelector('input'); this.c.onchange = () => (this.c.checked ? o.callback('tok-human') : o['expired-callback']()); return 1; }, reset() { this.c.checked = false; } };`;
const FAKE_GOOGLE = 'window.google={accounts:{id:{initialize(o){window.__google=o.callback},renderButton(h){h.innerHTML="<button type=button class=fake-google style=\\"width:100%;height:44px;border:1px solid #dadce0;border-radius:4px;background:#fff;font:14px Arial\\">Continue with Google</button>";h.firstChild.onclick=()=>window.__google({credential:"google-id-token"})}}}};';

const browser = await chromium.launch();
const log = () => fetch(`${BASE}/__log`).then((r) => r.json());
const count = async (p) => (await log()).filter((c) => c.path === p).length;

async function open(url, { human = false, apple = true, ua = ANDROID, h = 664, box = true, google = null } = {}) {
  await fetch(`${BASE}/__reset`);
  await fetch(`${BASE}/__webconfig?mode=${human ? 'human' : 'ok'}`);
  const ctx = await browser.newContext({ viewport: { width: 390, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: ua });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { throw new Error(`page error: ${e.message}`); });
  await page.route('https://challenges.cloudflare.com/**', (r) => (box ? r.fulfill({ contentType: 'text/javascript', body: FAKE_TURNSTILE }) : r.abort()));
  await page.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_GOOGLE }));
  await page.route('**/api/v1/config/web', async (r) => {
    const res = await r.fetch();
    return r.fulfill({ response: res, json: { ...(await res.json()), googleClientId: 'x.apps.googleusercontent.com' } });
  });
  await page.route('**/api/v1/config/features', (r) => r.fulfill({ json: { webAppleSignIn: apple }, headers: { 'Access-Control-Allow-Origin': '*' } }));
  if (google) await page.route('**/api/v1/auth/google/signin', (r) => (r.request().method() === 'OPTIONS' ? r.continue() : r.fulfill({ ...google, headers: { 'Access-Control-Allow-Origin': '*' } })));
  await page.goto(BASE + url);
  return { ctx, page };
}

async function shot(page, name) {
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${name}: nothing sideways`);
  assert.doesNotMatch(await page.locator('main').innerText(), /\bnull\b|\bundefined\b/, name);
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
}

/** True when the whole element is on the screen with nothing drawn over it. */
const seen = (page, q) => page.evaluate((sel) => {
  const el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().height > 0);
  if (!el) return `no ${sel}`;
  const b = el.getBoundingClientRect();
  if (b.top < 0 || b.bottom > window.innerHeight) return `${sel} at ${b.top}..${b.bottom} of ${window.innerHeight}`;
  const top = document.elementFromPoint(b.left + 8, (b.top + b.bottom) / 2);
  return top && (el.contains(top) || top.contains(el)) ? true : `${sel} is under ${top && top.outerHTML.slice(0, 80)}`;
}, q);

/** Tapped without the tick: said between the box and the button, on the screen, with the box outlined; gone once ticked. */
async function untickedTap(page, button, name) {
  await page.waitForSelector('.b-human .fake-ts');
  // As a thumb finds it: the button at the very bottom edge of the screen.
  await page.locator(button).evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await page.locator(button).click();
  await page.waitForSelector('.b-human.bad');
  const at = await page.evaluate((bt) => {
    const host = document.querySelector('.b-human');
    const said = [...document.querySelectorAll('[role=alert]')].find((e) => /Confirm you’re human first/.test(e.textContent));
    const [b, s] = [host.getBoundingClientRect(), said.getBoundingClientRect()];
    return { above: b.top, box: b.bottom, top: s.top, bottom: s.bottom, button: document.querySelector(bt).getBoundingClientRect().top, high: window.innerHeight, outline: getComputedStyle(host).outlineStyle };
  }, button);
  assert.ok(at.box <= at.top && at.bottom <= at.button, `${name}: between the box and the button ${JSON.stringify(at)}`);
  assert.ok(at.above >= 0 && at.bottom <= at.high, `${name}: on the screen ${JSON.stringify(at)}`);
  assert.equal(at.outline, 'solid', `${name}: the box is outlined`);
  await shot(page, name);
  await page.check('.b-human .fake-ts input');
  assert.equal(await page.locator('.b-human.bad').count(), 0);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('[role=alert]')].some((e) => /human first/.test(e.textContent))), false, `${name}: gone once ticked`);
}

const signinTab = async (page) => { await page.click('[role=tab]:has-text("Sign in")'); await page.waitForSelector('[data-key=signin]'); };
const fillAll = async (page, values) => { for (const [k, v] of Object.entries(values)) await page.fill(`#f-${k}`, v); };
// The account form (email, a phone, Google): /join/landlord's while the server's quick sign-up is off, as these runs mock it.
const LANDLORD = `/join/landlord/?${API}&at=account`;

try {
  // ── 1. The box not ticked, on every form that has it ──
  {
    const { ctx, page } = await open(`/join/landlord/?${API}&start=phone`, { human: true });
    await page.fill('#f-phone', '501-555-0199');
    await untickedTap(page, '[data-key=quick-send]', 'human-ad-start');
    assert.equal(await count('/auth/phone-signup/send-otp'), 0, 'nothing sent');
    await page.click('[data-key=quick-send]');
    await page.waitForSelector('#f-code');
    // A new code takes the box again.
    await page.waitForSelector('.b-human .fake-ts');
    await page.click('text=Send a new code');
    await page.waitForSelector('.b-human.bad');
    assert.equal(await seen(page, '.b-human'), true);
    assert.equal(await seen(page, 'p.b-err:not(:empty)'), true);
    await shot(page, 'human-new-code');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(LANDLORD, { human: true });
    await page.waitForSelector('.b-human .fake-ts');
    // A field left empty far above the button: the page goes to it.
    await page.locator('[data-key=signup]').evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await page.click('[data-key=signup]');
    assert.equal(await seen(page, '#e-firstName'), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'f-firstName');
    await shot(page, 'field-missing-signup');
    await fillAll(page, { firstName: 'Ray', lastName: 'Diaz', email: 'ray@example.com', phone: '501-555-0199', password: 'longenough1' });
    await untickedTap(page, '[data-key=signup]', 'human-email-signup');
    await page.click('[data-key=phone-signup]');
    await fillAll(page, { firstName: 'Ray', lastName: 'Diaz', phone: '501-555-0199' });
    await untickedTap(page, '[data-key=phone-signup-send]', 'human-phone-signup');
    await signinTab(page);
    await fillAll(page, { email: 'pat@example.com', password: 'nope' });
    await untickedTap(page, '[data-key=signin]', 'human-signin');
    await page.click('text=Sign in with a text code instead');
    await page.fill('#f-phone', '501-555-0199');
    await untickedTap(page, '[data-key=phone]', 'human-text-code');
    assert.equal((await log()).filter((c) => /send-otp|email-password/.test(c.path)).length, 0, 'nothing sent');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(LANDLORD, { human: true, google: { json: { status: 'needs_signup', firstName: 'Pat', email: 'pat@example.com' } } });
    await page.click('.fake-google');
    await page.waitForSelector('[data-key=gphone]');
    await page.fill('#f-phone', '501-555-0199');
    await untickedTap(page, '[data-key=gphone]', 'human-google-phone');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(`/go/landlords/?${API}`, { human: true });
    await page.waitForSelector('#lead-form #f-email');
    await fillAll(page, { name: 'Pat', email: 'pat@example.com' });
    await untickedTap(page, '[data-key=lead-send]', 'human-go-landlords');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(`/pro/?${API}`, { human: true });
    await page.waitForSelector('#f-tradeId');
    await fillAll(page, { firstName: 'Ray', lastName: 'Diaz', phone: '501-555-0199', zip: '72015' });
    await page.selectOption('#f-tradeId', { index: 1 });
    await untickedTap(page, '[data-key=pro-continue]', 'human-pro');
    await ctx.close();
  }
  {
    // Cloudflare's script blocked: no box to point at, so it says that.
    const { ctx, page } = await open(`/join/landlord/?${API}&start=phone`, { human: true, box: false });
    await page.fill('#f-phone', '501-555-0199');
    await page.waitForTimeout(300);
    await page.click('[data-key=quick-send]');
    await page.waitForFunction(() => /box didn’t load\. Refresh the page/.test(document.querySelector('main').textContent));
    assert.equal(await seen(page, 'p.b-err:not(:empty)'), true);
    await shot(page, 'human-box-blocked');
    await ctx.close();
  }
  console.log('✓ The box not ticked: said between the box and the button, on the screen, the box outlined, on every form; a missing field brings its field into view');

  // ── 2 and 3. A password that isn't there → the emailed code → the spam line → the other ways in ──
  {
    const { ctx, page } = await open(LANDLORD);
    await page.waitForSelector('[data-key=signup]');
    await signinTab(page);
    await fillAll(page, { email: 'Pat@Example.com', password: 'whatever1' });
    await page.click('[data-key=signin]');
    await page.waitForSelector('[data-key=no-password]');
    assert.match(await page.textContent('main'), /That email and password don’t match\.Signed up without a password\? Use a code or Google instead\./);
    assert.equal(await seen(page, '[data-key=no-password]'), true);
    await shot(page, 'password-failed');
    await page.click('[data-key=no-password]');
    await page.waitForSelector('[data-key=email-code-send]');
    assert.equal(await page.inputValue('#f-email'), 'Pat@Example.com', 'the address comes along');
    await page.waitForSelector('.fake-google');
    await page.waitForSelector('[data-key=apple]:visible');
    await shot(page, 'email-code-ask');
    await page.click('[data-key=email-code-send]');
    await page.waitForSelector('#f-code');
    let text = await page.textContent('main');
    assert.match(text, /If pat@example\.com has a NOHM account, we just emailed it a code\..*Not there\? Check your spam or junk folder\..*Wrong address\? Change it.*Code from the email/s);
    assert.doesNotMatch(text, /Still no code|texted/);
    assert.equal(await seen(page, '.b-nocode'), true);
    await shot(page, 'email-code-first');
    // Only the address goes: the server refuses any other field here.
    assert.deepEqual((await log()).filter((c) => c.path === '/auth/login/email/send-code').map((c) => c.body), [{ email: 'pat@example.com' }]);
    await page.click('[data-key=change-email]');
    assert.equal(await page.inputValue('#f-email'), 'pat@example.com');
    await page.fill('#f-email', 'pat.q@example.com');
    await page.click('[data-key=email-code-send]');
    await page.waitForSelector('#f-code');
    assert.doesNotMatch(await page.textContent('main'), /Still no code/, 'another address starts over');
    await page.click('text=Send a new code');
    await page.waitForSelector('.b-still .fake-google');
    // Never "sent": the address may have no account.
    await page.waitForSelector('text=Check your email again.');
    assert.equal(await page.locator('text=Sent another code.').count(), 0);
    text = await page.textContent('.b-still');
    assert.match(text, /Still no code\?.*Continue with Google.*Continue with Apple.*Use a different email.*Text me a code instead.*Get help/s);
    // The address itself is checked in rescue.test.mjs.
    assert.match(await page.getAttribute('.b-still a.b-link', 'href'), /^mailto:.+\?subject=I%20can't%20sign%20in$/);
    assert.equal(await seen(page, '.b-still-t'), true, 'its title is on the screen');
    await shot(page, 'email-code-second');
    if (shots) await page.screenshot({ path: path.join(shots, 'email-code-second-full.png'), fullPage: true });
    // The server's limit, in plain words and in view.
    await page.route('**/auth/login/email/send-code', (r) => (r.request().method() === 'OPTIONS' ? r.continue() : r.fulfill({ status: 429, json: { statusCode: 429, message: 'ThrottlerException: Too Many Requests' }, headers: { 'Access-Control-Allow-Origin': '*' } })));
    await page.click('text=Send a new code');
    await page.waitForFunction(() => /Too many tries from here\. Wait about 15 minutes/.test(document.querySelector('main').textContent));
    assert.equal(await seen(page, 'p.b-err:not(:empty)'), true);
    await shot(page, 'email-code-limit');
    // A wrong code is said at the code; the right one signs in.
    await page.fill('#f-code', '111111');
    await page.click('[data-key=verify]');
    await page.waitForFunction(() => /Invalid or expired/.test(document.querySelector('#e-code').textContent));
    await page.fill('#f-code', '123456');
    await page.click('[data-key=verify]');
    await page.waitForFunction(() => !document.querySelector('#f-code'));
    assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem('nohm.book.tokens')).accessToken));
    const verify = (await log()).filter((c) => c.path === '/auth/login/email/verify-code').pop().body;
    assert.equal(verify.email, 'pat.q@example.com');
    assert.ok(verify.deviceId && !('deviceSecret' in verify));
    await ctx.close();
    console.log('✓ No password: a link to the emailed code, its spam line and address, then "Still no code?" with Google, Apple, another email, a text and Get help; the code signs in');
  }
  {
    // The right password on an account with no phone: the server's words, and the way on.
    const { ctx, page } = await open(LANDLORD);
    await page.waitForSelector('[data-key=signup]');
    await signinTab(page);
    await fillAll(page, { email: 'nophone@example.com', password: 'password1' });
    await page.click('[data-key=signin]');
    await page.waitForSelector('[data-key=no-password]');
    assert.match(await page.textContent('main'), /This account has no phone number\. Sign in with a code to your email instead\.Email me a code/);
    // A landlord with a phone: the emailed code, then the texted one, not offered the email again.
    await page.fill('#f-email', 'newbrowser@example.com');
    await page.click('[data-key=email-code]');
    await page.click('[data-key=email-code-send]');
    await page.fill('#f-code', '123456');
    await page.click('[data-key=verify]');
    await page.waitForSelector('text=New browser. We texted a code to +1***0123.');
    assert.equal(await page.locator('.b-still').count(), 0);
    await page.click('text=Back to sign in');
    // By password, the second code brings the other ways in.
    await page.fill('#f-password', 'password1');
    await page.click('[data-key=signin]');
    await page.waitForSelector('.b-still .fake-google');
    assert.match(await page.textContent('.b-still'), /Email me a code instead.*Get help/s);
    await shot(page, 'new-browser-second');
    await page.fill('#f-code', '123456');
    await page.click('[data-key=verify]');
    await page.waitForFunction(() => !document.querySelector('#f-code'));
    await ctx.close();
    console.log('✓ An account with no phone gets the server’s words; a landlord with one gets the texted code after the emailed one');
  }

  // ── 2. The texted codes ──
  {
    const { ctx, page } = await open(`/join/landlord/?${API}&start=phone`, { google: { status: 503, json: { message: 'Google is having trouble.' } } });
    await page.fill('#f-phone', '501-555-0199');
    await page.click('[data-key=quick-send]');
    await page.waitForSelector('#f-code');
    assert.equal(await page.locator('.b-still').count(), 0, 'not on the first');
    await page.click('text=Send a new code');
    await page.waitForSelector('.b-still .fake-google');
    await shot(page, 'text-code-second-signup');
    // Google fails: said, in view, and the code still finishes the sign-up.
    await page.click('.b-still .fake-google');
    await page.waitForFunction(() => /Google is having trouble/.test(document.querySelector('main').textContent));
    assert.equal(await seen(page, 'p.b-err:not(:empty)'), true);
    await fillAll(page, { code: '123456', firstName: 'Ray', lastName: 'Diaz' });
    await page.click('[data-key=verify]');
    await page.waitForSelector('[data-ll-step=address]');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(`/join/renter/?${API}`, { ua: FB_IPHONE });
    await signinTab(page);
    await page.click('text=Sign in with a text code instead');
    await page.fill('#f-phone', '501-555-0199');
    await page.click('[data-key=phone]');
    await page.waitForSelector('#f-code');
    await page.click('text=Send a new code');
    await page.waitForSelector('.b-still [data-key=apple]:visible');
    assert.match(await page.textContent('.b-still'), /Continue with Apple.*Google doesn’t sign in inside the Facebook app\. To use it, tap ••• and “Open in browser”\..*Email me a code instead.*Get help/s);
    await shot(page, 'text-code-second-signin-facebook');
    await page.click('.b-still [data-key=still-email]');
    await page.waitForSelector('[data-key=email-code-send]');
    await ctx.close();
    console.log('✓ A second texted code: Google, Apple, an emailed code and Get help; Google failing loses nothing');
  }

  // ── 4. The typo hint ──
  {
    const { ctx, page } = await open(LANDLORD);
    await page.waitForSelector('[data-key=signup]');
    await page.fill('#f-email', 'pat.long.name@gmial.con');
    await page.waitForSelector('.b-meant');
    assert.equal(await page.textContent('.b-meant'), 'Did you mean pat.long.name@gmail.com?');
    await page.locator('#f-email').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await shot(page, 'typo-hint-signup');
    await page.click('.b-meant');
    assert.equal(await page.inputValue('#f-email'), 'pat.long.name@gmail.com');
    assert.equal(await page.locator('.b-meant').count(), 0);
    // Never blocking: sent as typed, and the hint is there again on the code step.
    await signinTab(page);
    await page.click('[data-key=email-code]');
    await page.fill('#f-email', 'pat@yaho.com');
    await page.click('[data-key=email-code-send]');
    await page.waitForSelector('#f-code');
    assert.equal((await log()).filter((c) => c.path === '/auth/login/email/send-code').pop().body.email, 'pat@yaho.com');
    await shot(page, 'typo-hint-code-step');
    await page.click('.b-meant');
    await page.waitForSelector('[data-key=email-code-send]');
    assert.equal(await page.inputValue('#f-email'), 'pat@yahoo.com');
    await ctx.close();
    console.log('✓ "Did you mean …?": a tap fixes it, it never stops a send, and it is there on the code step');
  }

  // ── 5. Google finds no account ──
  {
    const google = { json: { status: 'needs_signup', firstName: 'Pat', email: 'pat@example.com' } };
    const LINE = 'There’s no NOHM account with this Google email yet. If you signed up another way, go back and use that.';
    const told = async (page) => {
      await page.waitForSelector('[data-key=new-account]');
      assert.equal(await page.locator('.b-sub').innerText(), LINE);
      assert.equal(await page.locator('[data-key=gphone]').count(), 0, 'no new account started');
    };
    // Signing in, on each kind of page: told, and both ways on.
    for (const [name, url] of [['landlord', LANDLORD], ['renter', `/join/renter/?${API}`], ['pro', `/join/?${API}`]]) {
      const { ctx, page } = await open(url, { google });
      await signinTab(page);
      await page.click('.fake-google');
      await told(page);
      assert.match(await page.textContent('main'), /You picked pat@example\.com\./);
      await shot(page, `google-none-${name}`);
      await page.click('[data-key=have-account]');
      await page.waitForSelector('[data-key=signin]');
      // Beside "Email me a code" too; then on to a new account, asked for.
      await page.click('[data-key=email-code]');
      await page.waitForSelector('[data-key=email-code-send]');
      await page.click('.fake-google');
      await told(page);
      await page.click('[data-key=new-account]');
      await page.waitForSelector('text=Hi Pat, Google checked out.');
      await ctx.close();
    }
    // Signing up: one tap, as before, from the form and from an ad's first screen.
    for (const url of [LANDLORD, `/join/landlord/?${API}&start=phone&at=account`]) {
      const { ctx, page } = await open(url, { google });
      await page.click('.fake-google');
      await page.waitForSelector('text=Hi Pat, Google checked out.');
      assert.equal(await page.locator('[data-key=new-account]').count(), 0);
      await ctx.close();
    }
    // Signing in inside Facebook's browser: Chrome opens on Sign in, and tells them there.
    {
      const { ctx, page } = await open(LANDLORD, { ua: `${ANDROID} [FB_IAB/FB4A;FBAV/490.0]` });
      assert.doesNotMatch(await page.getAttribute('a.b-google-out', 'href'), /signin=1/);
      await signinTab(page);
      assert.match(await page.getAttribute('a.b-google-out', 'href'), /[?&]signin=1#Intent/);
      await ctx.close();
      const chrome = await open(`${LANDLORD}&signin=1`, { google });
      await chrome.page.waitForSelector('[data-key=signin]');
      await chrome.page.click('.fake-google');
      await told(chrome.page);
      await chrome.ctx.close();
    }
    console.log('✓ Google finds no account: said before one is made when signing in; one tap when signing up');
  }
  // ── The server restarting, a number that has an account, and one that has none ──
  {
    const { ctx, page } = await open(`/join/landlord/?${API}&start=phone`, { human: true });
    // The settings didn't load the first time: no box, and the server refuses the send for want of it.
    let first = true;
    await page.route('**/api/v1/config/web', (r) => {
      if (first) { first = false; return r.fulfill({ status: 503, json: { statusCode: 503, message: 'Service Unavailable' }, headers: { 'Access-Control-Allow-Origin': '*' } }); }
      return r.fallback();
    });
    await page.reload();
    await page.fill('#f-phone', '512-555-0100');
    assert.equal(await page.locator('.fake-ts').count(), 0);
    await page.click('[data-key=quick-send]');
    await page.waitForSelector('text=Please confirm you’re human');
    await page.waitForSelector('.b-human .fake-ts'); // it came
    assert.equal(await page.isVisible('.b-human .fake-ts'), true);
    await shot(page, 'box-came-late');
    // That number has an account: a code to it, never "your email and password".
    await page.check('.b-human .fake-ts input');
    await page.click('[data-key=quick-send]');
    await page.waitForSelector('[data-key=text-to-sign-in]');
    assert.match(await page.textContent('main'), /This number already has a NOHM account\./);
    assert.doesNotMatch(await page.textContent('main'), /email and password/);
    await shot(page, 'number-has-account');
    await page.click('[data-key=text-to-sign-in]');
    await page.waitForSelector('[data-key=phone]');
    assert.equal(await page.inputValue('#f-phone'), '(512) 555-0100');
    await page.waitForSelector('.b-human .fake-ts');
    await page.check('.b-human .fake-ts input');
    // None on this one: said, with the way to make one.
    await page.fill('#f-phone', '512-555-0111');
    await page.click('[data-key=phone]');
    await page.waitForSelector('[data-key=no-account]');
    assert.match(await page.textContent('main'), /There’s no NOHM account with this number yet\./);
    await shot(page, 'number-has-no-account');
    await page.click('[data-key=no-account]');
    await page.waitForSelector('[data-key=quick-send]');
    await ctx.close();
  }
  {
    // Email sign-up with a number that has an account: the same way in.
    const { ctx, page } = await open(LANDLORD);
    await fillAll(page, { firstName: 'Ray', lastName: 'Diaz', email: 'ray@example.com', phone: '512-555-0177', password: 'longenough1' });
    await page.route('**/auth/email-signup/send-otp', (r) => r.fulfill({ status: 409, json: { statusCode: 409, code: 'PHONE_HAS_ACCOUNT', message: 'x' }, headers: { 'Access-Control-Allow-Origin': '*' } }));
    await page.click('[data-key=signup]');
    await page.click('[data-key=text-to-sign-in]');
    assert.equal(await page.inputValue('#f-phone'), '(512) 555-0177');
    await ctx.close();
  }
  {
    // Too many wrong codes, then a new one: the old refusal goes.
    const { ctx, page } = await open(`/join/landlord/?${API}&start=phone`);
    await page.fill('#f-phone', '501-555-0199');
    await page.click('[data-key=quick-send]');
    await fillAll(page, { code: '000000', firstName: 'Ray', lastName: 'Diaz' });
    await page.click('[data-key=verify]');
    await page.waitForSelector('#e-code:not(:empty)');
    await page.click('text=Send a new code');
    await page.waitForSelector('text=Sent another code.');
    assert.equal(await page.textContent('#e-code'), '');
    assert.equal(await page.inputValue('#f-code'), '');
    await page.fill('#f-code', '123456');
    await page.click('[data-key=verify]');
    await page.waitForSelector('[data-ll-step=address]');
    // Signed in, and the server restarts: the sign-in is kept, said plainly, and Try again goes on.
    const kept = () => page.evaluate(() => Boolean(localStorage.getItem('nohm.book.tokens')));
    for (const down of [(r) => r.abort(), (r) => r.fulfill({ status: 502, contentType: 'text/html', body: '<html><body>502 Bad Gateway</body></html>', headers: { 'Access-Control-Allow-Origin': '*' } })]) {
      await page.route('**/api/v1/auth/me', down);
      await page.reload();
      await page.waitForSelector('[data-key=retry]');
      assert.match(await page.textContent('main'), /NOHM is taking a moment\.\s*Everything you saved is kept\./);
      assert.doesNotMatch(await page.textContent('main'), /502|html/i);
      assert.equal(await kept(), true);
      await page.unroute('**/api/v1/auth/me', down);
      await page.click('[data-key=retry]');
      await page.waitForSelector('[data-ll-step=address]');
    }
    // The sign-in itself refused: signed out, as before.
    await page.route('**/api/v1/auth/me', (r) => r.fulfill({ status: 401, json: { code: 'SESSION_EXPIRED', message: 'x' }, headers: { 'Access-Control-Allow-Origin': '*' } }));
    await page.route('**/api/v1/auth/refresh', (r) => r.fulfill({ status: 401, json: { code: 'SESSION_EXPIRED', message: 'x' }, headers: { 'Access-Control-Allow-Origin': '*' } }));
    await page.reload();
    await page.waitForSelector('#join[data-step]');
    assert.equal(await kept(), false);
    await ctx.close();
    console.log('✓ The box when it came late; a number with an account (a code to it) and with none (make one); a new code clears the old refusal; a restart keeps the sign-in');
  }
  console.log('all sign-in rescue runs passed');
} finally {
  await browser.close();
  await fetch(`${BASE}/__reset`).catch(() => {});
  await fetch(`${BASE}/__webconfig?mode=ok`).catch(() => {});
}
