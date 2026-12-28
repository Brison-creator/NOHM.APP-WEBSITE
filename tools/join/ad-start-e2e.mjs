// /join/landlord's one-screen start (lib/landlord.js AD_START_ADS), a test for
// one ad's visitors, in headless Chromium against the stub:
//
//   node tools/book/stub-server.mjs 8787 &  SHOTS=/tmp/shots node tools/join/ad-start-e2e.mjs
//
// Who gets it and who doesn't, the phone box and its button above the fold with
// the "I'm human" box on (as on the live server), Google inside Facebook's
// browsers, the account from a phone, a code and a name, the two questions
// after it, and what is counted.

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
const PAGE = `${BASE}/join/landlord/?api=${BASE}/api/v1`;
const AD = '&utm_source=facebook&utm_campaign=landlords&utm_content=7104-back-direct';
const shots = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const FB_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/490.0.0.40.109;FBDV/iPhone15,2]';
const FB_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S918U) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0.0.38.109;]';

// Cloudflare's box stood in for: its size and look, passed at once.
const FAKE_TURNSTILE = `window.turnstile = { render: function (host, o) {
  host.innerHTML = '<div style="display:flex;align-items:center;gap:12px;height:65px;box-sizing:border-box;padding:0 14px;border:1px solid #e0e0e0;background:#fafafa;font:14px Arial,sans-serif;color:#232323"><svg width="28" height="28" viewBox="0 0 28 28"><circle cx="14" cy="14" r="14" fill="#038127"/><path d="M8 14.5l4 4 8-9" fill="none" stroke="#fff" stroke-width="2.6"/></svg><span style="flex:1">Success!</span><b style="font-size:11px;color:#5b5b5b">CLOUDFLARE</b></div>';
  setTimeout(function () { o.callback('tok-human'); }, 20); return 1; }, reset: function () {} };`;

const browser = await chromium.launch();
const log = () => fetch(`${BASE}/__log`).then((r) => r.json());

async function open(search, { w = 390, h = 664, ua = IPHONE } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: ua });
  const page = await ctx.newPage();
  const heads = [];
  page.on('pageerror', (e) => { throw new Error(`page error: ${e.message}`); });
  page.on('request', (r) => { if (r.method() === 'HEAD') heads.push(new URL(r.url()).search); });
  await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_TURNSTILE }));
  await page.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.google={accounts:{id:{initialize(){},renderButton(h){h.innerHTML="<div class=fake-google>Continue with Google</div>"}}}};' }));
  // The stub has no Google client id; the live server does.
  await page.route('**/api/v1/config/web', async (r) => {
    const res = await r.fetch();
    if (!res.ok()) return r.fulfill({ response: res });
    return r.fulfill({ response: res, json: { ...(await res.json()), googleClientId: 'x.apps.googleusercontent.com' } });
  });
  await page.goto(PAGE + search);
  await page.waitForSelector('[data-key=quick-send], [data-ll-step=q-rentals], [data-key=signup]');
  return { ctx, page, heads };
}

async function reset(webConfig = 'human') {
  await fetch(`${BASE}/__reset`);
  await fetch(`${BASE}/__webconfig?mode=${webConfig}`);
}

/** A picture, and what every phone screen must pass: nothing sideways, inputs 16px+, targets 44px+, no stray values. */
async function snap(page, name) {
  await page.waitForTimeout(350);
  const bad = await page.evaluate(() => {
    const out = [];
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) out.push('scrolls sideways');
    for (const el of document.querySelectorAll('main input, main button, main a.b-btn')) {
      const b = el.getBoundingClientRect();
      if (!b.width || el.closest('[aria-hidden=true]')) continue;
      if (b.height < 43.5) out.push(`${el.textContent || el.id} ${b.height}px tall`);
      if (el.tagName === 'INPUT' && parseFloat(getComputedStyle(el).fontSize) < 16) out.push(`${el.id} under 16px`);
    }
    if (/\bnull\b|\bundefined\b|NaN/.test(document.querySelector('main').textContent)) out.push('stray value');
    return out;
  });
  assert.deepEqual(bad, [], name);
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
}

const onStart = (page) => page.locator('[data-key=quick-send]').count().then((n) => n === 1);

try {
  // ── Who gets it ──
  await reset();
  for (const [search, want] of [[AD, true], ['&start=phone', true], ['&start=phone&utm_content=stressful-direct', true], ['', false], ['&from=lp-hero', false],
    ['&utm_source=facebook&utm_content=stressful-direct', false], ['&utm_source=facebook&utm_content=1147-autopilot-direct', true], ['&utm_source=facebook&utm_content=manager-fee-direct', true], ['&utm_source=facebook&utm_content=repair-call-direct', false]]) {
    const { ctx, page } = await open(search);
    assert.equal(await onStart(page), want, search);
    const text = await page.textContent('main');
    if (want) assert.doesNotMatch(text, /Step \d|How many rentals|About 2 minutes/, search);
    else assert.match(text, /Free to sign up, no card\. About 2 minutes\..*Step 1 of 3.*How many rentals do you have\?/s, search);
    await ctx.close();
  }
  console.log('✓ The one-screen start: the 7104 ad and ?start=phone; no tag and the other ads get the questions first');

  // ── Above the fold, with the "I'm human" box on, in both kinds of browser ──
  for (const [w, h] of [[390, 664], [320, 568], [375, 560]]) {
    for (const [ua, kind] of [[IPHONE, 'browser'], [FB_IPHONE, 'facebook']]) {
      for (const search of [AD, '&start=phone', '&start=phone&utm_content=1147-autopilot-direct', '&utm_source=facebook&utm_content=manager-fee-direct']) {
        const { ctx, page } = await open(search, { w, h, ua });
        const scene = search === '&start=phone' ? '.lp-start-pic' : '.lp-chat';
        await page.waitForFunction((q) => !document.querySelector('.lp-start-human .b-human').hidden && (q === '.lp-chat' ? Boolean(document.querySelector(q)) : document.querySelector('.lp-start-pic img').complete), scene);
        const at = await page.evaluate((q) => ['.lp-start h1', q, '.lp-start-free', '.lp-start-do', '#f-phone', '.b-human', '[data-key=quick-send]', '.lp-start-ways', '.lp-start-fine'].map((q2) => { const b = document.querySelector(q2).getBoundingClientRect(); return [b.top, b.bottom]; }), scene);
        for (let i = 1; i < at.length; i += 1) assert.ok(at[i][0] >= at[i - 1][1] - 1, `in order, nothing over anything: ${JSON.stringify(at)}`);
        assert.ok(at[6][1] <= h, `${w}x${h} ${kind} ${search}: the button ends at ${at[6][1]}`);
        if (search.includes('1147')) assert.match(await page.textContent('.lp-chat'), /Example · 11:47 PM.*Tenant.*JANUS · Autopilot.*Plumber booked, under your limit\. You slept\./s);
        else if (search === AD) assert.match(await page.textContent('.lp-chat'), /Example · four rentals, one year.*A property manager\$7,200.*NOHM rent collection\$95\.88.*\$7,104 a year stays with you/s);
        else if (search.includes('manager-fee')) assert.match(await page.textContent('.lp-chat'), /Example · \$1,500 rent, one month.*Manager’s fee \(10%\)\$150.*NOHM, unlimited rentals\$7\.99.*Run it yourself, from your phone/s);
        else assert.ok(await page.evaluate(() => document.querySelector('.lp-start-pic img').naturalWidth > 0), 'the picture loaded');
        if (scene === '.lp-chat' && w !== 375 && search !== AD) await snap(page, `first-screen-${search.includes('1147') ? 'janus' : 'manager'}-${w}-${kind}`);
        if (search === AD && !(w === 375)) await snap(page, `first-screen-${w}-${kind}`);
        await ctx.close();
      }
    }
  }
  console.log('✓ The line, the picture, the phone box and “Text me a code” above the fold at 390x664, 320x568 and 375x560');

  // ── Its words, and the whole way ──
  {
    await reset();
    const { ctx, page, heads } = await open(AD);
    const text = await page.textContent('main');
    assert.match(text, /4 rentals\. \$7,104 a year back in your pocket\..*Free to sign up, no card\..*Enter your mobile number to start\..*Mobile number.*By entering your number, you agree to get account texts from NOHM, like login codes and job updates\. Msg frequency varies\. Msg & data rates may apply\. Reply STOP to opt out, HELP for help\..*Text me a code.*continue with Google.*use email.*Already have an account\? Sign in.*Rent collection is optional: \$7\.99\/mo, first month free\..*Example: a manager at 10% of \$1,500 rent on four rentals is \$7,200 a year; NOHM rent collection is \$95\.88\. Payment fees apply\..*By continuing you agree to NOHM’s Terms and Privacy Policy/s);
    assert.equal(await page.locator('main input:not([tabindex="-1"])').count(), 1, 'one field');
    assert.deepEqual(await page.evaluate(() => { const i = document.querySelector('#f-phone'); return [i.type, i.inputMode, i.autocomplete]; }), ['tel', 'tel', 'tel']);
    // Not a number: said, and neither sent nor counted.
    await page.fill('#f-phone', '501');
    await page.click('[data-key=quick-send]');
    assert.match(await page.textContent('#e-phone'), /US mobile number/);
    assert.ok(!heads.some((q) => q.includes('signup_started')));
    await page.fill('#f-phone', '501-555-0199');
    await page.click('[data-key=quick-send]');
    await page.waitForSelector('#f-code');
    let calls = await log();
    const { body: sent, formTrap } = calls.find((c) => c.path === '/auth/phone-signup/send-otp');
    // (The stub answers 403 without the box's token, and drops it from its log.)
    assert.deepEqual([sent.phone, sent.role], ['+15015550199', 'PROPERTY_MANAGER']);
    assert.ok(formTrap && formTrap.hp === '' && formTrap.ms > 0, 'the decoy went with it');
    await snap(page, 'code-screen-390');
    // The name is needed with the code; a wrong code is said at the code, and both are kept.
    await page.fill('#f-code', '111111');
    await page.click('[data-key=verify]');
    assert.match(await page.textContent('#e-firstName'), /First name/);
    assert.ok(!(await log()).some((c) => c.path === '/auth/phone-signup/verify-otp'), 'nothing sent without a name');
    await page.fill('#f-firstName', 'Ray');
    await page.fill('#f-lastName', 'Diaz');
    await page.click('[data-key=verify]');
    await page.waitForFunction(() => document.querySelector('#e-code').textContent);
    assert.equal(await page.inputValue('#f-firstName'), 'Ray');
    await page.fill('#f-code', '123456');
    await page.click('[data-key=verify]');
    // The account exists: the two questions, then the setup.
    await page.waitForSelector('[data-ll-step=q-rentals]');
    calls = await log();
    const made = calls.filter((c) => c.path === '/auth/phone-signup/verify-otp').pop().body;
    assert.deepEqual([made.phone, made.firstName, made.lastName, made.role, made.code, 'email' in made], ['+15015550199', 'Ray', 'Diaz', 'PROPERTY_MANAGER', '123456', false]);
    const q1 = await page.textContent('main');
    assert.match(q1, /2 quick questions: 1 of 2.*How many rentals do you have\?.*Your account is ready\. Tap one, or skip\..*Skip/s);
    assert.doesNotMatch(q1, /Already have an account|Step \d of 3|pocket/);
    await snap(page, 'first-question-after-account-390');
    await page.reload(); // still asked
    await page.waitForSelector('[data-ll-step=q-rentals]');
    await page.click('[data-answer="2-4"]');
    await page.waitForSelector('[data-ll-step=q-pay]');
    await snap(page, 'second-question-after-account-390');
    await page.click('[data-key=q-skip]');
    await page.waitForSelector('[data-ll-step=address]');
    assert.match(await page.textContent('main'), /Set up your rental \(optional\): step 1 of 4/);
    await page.click('[data-key=skip-setup]');
    await page.waitForSelector('[data-ll-step=done]');
    await page.reload(); // answered or skipped: not asked again
    await page.waitForSelector('[data-ll-step=address]');
    await page.waitForTimeout(150);
    const tag = '&src=fb-landlords&utm_content=7104-back-direct&variant=ad-start';
    assert.deepEqual(heads, ['step=first_seen', 'step=account_seen', 'step=signup_started&v=phone', 'signup=done', 'step=q_rentals&v=2-4', 'step=setup_skipped'].map((s) => `?${s}${tag}`));
    assert.ok(!JSON.stringify(await log()).includes('2-4'), 'the answers are counted, never sent to the server');
    await ctx.close();
    console.log('✓ Phone → code and name → account → two questions (answered, skipped, kept over a reload) → the optional setup; counted with variant=ad-start');
  }

  // ── A number that has an account already: the server's words, and Sign in is there ──
  {
    const { ctx, page } = await open(AD);
    const taken = /TAKEN_PHONE = '\+1(\d{10})'/.exec(fs.readFileSync(new URL('../book/stub-server.mjs', import.meta.url), 'utf8'))[1];
    await page.waitForTimeout(400); // the screen's fade-in
    await page.fill('#f-phone', taken);
    await page.click('[data-key=quick-send]');
    await page.waitForFunction(() => /already has a NOHM account/.test(document.querySelector('main').textContent));
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'the page stays where it was');
    await snap(page, 'number-has-account-390');
    await page.click('[data-key=have-account]');
    await page.waitForSelector('[data-key=signin]');
    assert.match(await page.textContent('main'), /Welcome back/);
    await page.click('[data-key=quick-back]');
    await page.waitForSelector('[data-key=quick-send]');
    await ctx.close();
    console.log('✓ A number with an account: said, and “Sign in” (and Back) work');
  }

  // ── Google and email open the account step; inside Facebook's browsers Google is as it was ──
  {
    await reset('ok');
    const a = await open(AD);
    await a.page.click('[data-key=quick-google]');
    await a.page.waitForSelector('.fake-google');
    assert.match(await a.page.textContent('main'), /Create your free account.*No card needed to sign up\..*first month free\./s);
    assert.doesNotMatch(await a.page.textContent('main'), /Step \d of 3/);
    await snap(a.page, 'other-ways-390');
    await a.page.reload();
    await a.page.waitForSelector('[data-key=signup]');
    await a.page.click('[data-key=quick-back]');
    await a.page.waitForSelector('[data-key=quick-send]');
    assert.doesNotMatch(a.page.url(), /at=account/);
    await a.page.click('[data-key=quick-email]');
    await a.page.waitForSelector('#f-email');
    assert.equal(a.heads.filter((q) => q.includes('account_seen')).length, 1, 'counted once');
    await a.ctx.close();

    const ios = await open(AD, { ua: FB_IPHONE });
    assert.equal(await ios.page.locator('[data-key=quick-google]').count(), 0);
    assert.match(await ios.page.textContent('main'), /Or use email.*Google doesn’t sign in inside the Facebook app\. To use it, tap ••• and “Open in browser”\./s);
    await ios.ctx.close();

    const android = await open(AD, { ua: FB_ANDROID });
    await android.page.click('[data-key=quick-google]');
    const href = await android.page.getAttribute('a.b-google-out', 'href');
    assert.match(href, /^intent:\/\/.*utm_content=7104-back-direct&at=account#Intent;scheme=https;package=com\.android\.chrome;/);
    await android.ctx.close();
    // In Chrome: on the account step, where Google is, not the first screen again.
    const chrome = await open(`${AD}&at=account`, { ua: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36' });
    await chrome.page.waitForSelector('.fake-google');
    await chrome.ctx.close();
    console.log('✓ Google and email: the account step, with Back; Facebook on an iPhone says how to use Google, on Android it opens Chrome on the account step');
  }

  // ── A server without phone sign-up: the other ways in, no dead end ──
  {
    await reset();
    await fetch(`${BASE}/__legacy/on`);
    const { ctx, page } = await open(AD);
    await page.waitForSelector('[data-key=signup]');
    assert.equal(await onStart(page), false);
    await fetch(`${BASE}/__legacy/off`);
    await ctx.close();
    console.log('✓ A server without phone sign-up: the account step instead');
  }

  // ── Today's first screen, for the picture beside it ──
  {
    await reset();
    const { ctx, page, heads } = await open('&utm_source=facebook&utm_content=stressful-direct');
    await snap(page, 'questions-first-390');
    await page.waitForTimeout(100);
    assert.deepEqual(heads, ['?step=first_seen&src=fb-landlords&utm_content=stressful-direct&variant=questions-first']);
    await ctx.close();
  }
  console.log('all one-screen start runs passed');
} finally {
  await browser.close();
  await fetch(`${BASE}/__reset`).catch(() => {});
  await fetch(`${BASE}/__webconfig?mode=ok`).catch(() => {});
}
