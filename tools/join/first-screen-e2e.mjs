// /join/landlord's first screen (ui/landlord-screens.js firstScreen, nohm/account.js
// startForm), in headless Chromium against the stub:
//
//   node tools/book/stub-server.mjs 8787 &  SHOTS=/tmp/shots node tools/join/first-screen-e2e.mjs
//
// The same screen for every ad and for none; what it says before it asks;
// Google's and Apple's buttons above the fold; a name and an email (every
// refusal), Google, the cell; "See the app first" and back; the phone asked just
// before the details; the two questions at the end; what is counted; and the
// phone first while the server's quick sign-up is off.
// The same against the real server: tools/join/landlord-server-e2e.mjs.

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
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S918U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

const FAKE_TURNSTILE = `window.turnstile = { render: function (host, o) {
  host.innerHTML = '<div style="display:flex;align-items:center;gap:12px;height:65px;box-sizing:border-box;padding:0 14px;border:1px solid #e0e0e0;background:#fafafa;font:14px Arial,sans-serif;color:#232323"><svg width="28" height="28" viewBox="0 0 28 28"><circle cx="14" cy="14" r="14" fill="#038127"/><path d="M8 14.5l4 4 8-9" fill="none" stroke="#fff" stroke-width="2.6"/></svg><span style="flex:1">Success!</span><b style="font-size:11px;color:#5b5b5b">CLOUDFLARE</b></div>';
  window.__pass = function () { setTimeout(function () { o.callback('tok-human'); }, 20); }; window.__pass(); return 1; }, reset: function () { window.__pass(); } };`;

// Google's button: a tap gives back a token ("new" by default).
const FAKE_GOOGLE = `window.google = { accounts: { id: { initialize: function (o) { window.__google = o.callback; }, renderButton: function (h, o) {
  h.innerHTML = '<button type="button" class="fake-google" style="width:100%;height:44px;border:1px solid #dadce0;border-radius:4px;background:#fff;font:500 14px Arial">Continue with Google</button>';
  h.firstChild.onclick = function () { if (o.click_listener) o.click_listener(); window.__google({ credential: 'g-token' }); }; } } } };`;

const browser = await chromium.launch();
const log = () => fetch(`${BASE}/__log`).then((r) => r.json());
const bodies = async (p) => (await log()).filter((c) => c.path === p).map((c) => c.body);

async function open(search, { w = 390, h = 664, ua = IPHONE, apple = true, mobile = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile, userAgent: ua, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const heads = [];
  page.on('pageerror', (e) => { throw new Error(`page error: ${e.message}`); });
  page.on('request', (r) => { if (r.method() === 'HEAD') heads.push(new URL(r.url()).search); });
  await page.route('https://challenges.cloudflare.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_TURNSTILE }));
  await page.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE_GOOGLE }));
  // The stub has no Google client id and Apple off; the live server has both.
  await page.route('**/api/v1/config/web', async (r) => {
    const res = await r.fetch();
    return res.ok() ? r.fulfill({ response: res, json: { ...(await res.json()), googleClientId: 'x.apps.googleusercontent.com' } }) : r.fulfill({ response: res });
  });
  await page.route('**/api/v1/config/features', async (r) => { const res = await r.fetch(); return r.fulfill({ response: res, json: { ...(await res.json()), webAppleSignIn: apple } }); });
  await page.route('**/api/v1/auth/google/signin', (r) => (r.request().method() === 'OPTIONS' ? r.continue() : r.fulfill({ json: { status: 'needs_signup', idToken: 'g-token', email: 'pat@gmail.com', firstName: 'Pat' }, headers: { 'Access-Control-Allow-Origin': '*' } })));
  await page.goto(PAGE + search);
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
      const box = el.type === 'checkbox'; // its words are the target
      const b = (box ? el.labels[0] : el).getBoundingClientRect();
      if (!b.width || el.closest('[aria-hidden=true], .b-small')) continue;
      if (b.height < 43.5) out.push(`${el.textContent || el.id} ${b.height}px tall`);
      if (el.tagName === 'INPUT' && !box && parseFloat(getComputedStyle(el).fontSize) < 16) out.push(`${el.id} under 16px`);
    }
    if (/\bnull\b|\bundefined\b|NaN/.test(document.querySelector('main').textContent)) out.push('stray value');
    return out;
  });
  assert.deepEqual(bad, [], name);
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) });
}


const start = (page) => page.waitForSelector('[data-key=start-create]');
const said = (page) => page.locator('p.b-err:not(:empty)').innerText();
async function fill(page, { name = 'Pat Lee', email = 'pat@example.com', tick = true } = {}) {
  await page.fill('#f-fullName', name);
  await page.fill('#f-email', email);
  if (tick) await page.check('#f-terms');
}

try {
  // ── The same first screen for everyone, under their own ad's line ──
  await reset();
  for (const [search, line, scene] of [['', /Own the property\. Get your life back\./, '.lp-start-pic'], ['&from=lp-hero&qr=1&qp=cash', /Own the property\./, '.lp-start-pic'], ['&start=phone', /Own the property\./, '.lp-start-pic'],
    ['&utm_source=facebook&utm_content=founder-ask-direct', /We need your help\. Try it for a month and tell us what’s wrong with it\..*We’re a startup company in Arkansas\./s, '.lp-start-pic'], [AD, /4 rentals\. \$7,104 a year back.*Payment fees apply\./s, '.lp-chat'],
    ['&utm_source=facebook&utm_content=1147-autopilot-direct', /11:47 PM\..*Autopilot is a paid plan\./s, '.lp-chat'], ['&utm_source=facebook&utm_content=manager-fee-direct', /Why give a manager 10%\?/, '.lp-chat'], ['&utm_source=facebook&utm_content=repair-call-direct', /Tired of the 11 PM repair call\?/, '.lp-start-pic']]) {
    const { ctx, page } = await open(search);
    await start(page);
    const text = await page.textContent('main');
    assert.match(text, /^Free landlord app/, search);
    assert.match(text, line, search);
    assert.match(text, /NOHM handles rent, leases, applications, repairs and tenant messages from your phone\..*See the app first.*Built in Arkansas by founder Brison McPhail, after years in home service\..*Free to sign up, no card\.Rent collection is optional: \$7\.99\/mo, first month free\./s, search);
    assert.doesNotMatch(text, /Step \d|How many rentals|Mobile number/, search);
    assert.equal(await page.locator(`.lp-start ${scene}`).count(), 1, `${search}: ${scene}`);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('main input:not([tabindex="-1"])')].map((i) => i.id)), ['f-fullName', 'f-email', 'f-terms'], 'two fields and a tick');
    await ctx.close();
  }
  console.log('✓ One first screen for every ad and for none: what NOHM is, the app, the founder, the price; two fields and a tick');

  // ── Above the fold ──
  for (const [w, h, ua, first] of [[390, 664, IPHONE, '.fake-google'], [390, 664, FB_IPHONE, '[data-key=apple]'], [360, 640, ANDROID, '.fake-google'], [360, 640, FB_ANDROID, 'a.b-google-out'], [320, 568, IPHONE, '.fake-google'], [375, 560, FB_IPHONE, '[data-key=apple]']]) {
    for (const search of ['', '&utm_source=facebook&utm_content=founder-ask-direct', AD, '&utm_source=facebook&utm_content=1147-autopilot-direct']) {
      const { ctx, page } = await open(search, { w, h, ua });
      await start(page);
      await page.waitForSelector(`${first}:visible`);
      await page.waitForSelector('[data-key=apple]:visible');
      const at = await page.evaluate((q) => ['.lp-start-tag', '.lp-start h1', '.lp-start-what', '.lp-start-pic, .lp-chat', '.lp-start-look', '.lp-start-later', '.lp-who', '.lp-start-free', q].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom)]; }), first);
      for (let i = 1; i < at.length; i += 1) assert.ok(i === 5 ? at[5][0] === at[4][0] : at[i][0] >= at[i - 1][1] - 1, `${w}x${h} ${search}: in order ${JSON.stringify(at)}`);
      assert.ok(at[at.length - 1][1] <= h, `${w}x${h} ${search}: the first button ends at ${at[at.length - 1][1]}`);
      await snap(page, `first-screen-${w}x${h}-${ua === FB_IPHONE || ua === FB_ANDROID ? 'facebook' : 'browser'}-${(/utm_content=([a-z0-9]+)/.exec(search) || [, 'plain'])[1]}`);
      await ctx.close();
    }
  }
  console.log('✓ What it is, the picture, the founder, the price and the first sign-up button above the fold: 390x664, 360x640, 320x568, 375x560, Facebook’s browsers too');

  // ── A name and an email: every refusal, then the whole way ──
  {
    await reset();
    const { ctx, page, heads } = await open('&utm_source=facebook&utm_content=founder-ask-direct');
    await start(page);
    await page.click('[data-key=start-create]');
    assert.match(await page.textContent('#e-fullName'), /Your name/);
    assert.match(await page.textContent('#e-email'), /real email/);
    assert.ok(!heads.some((q) => q.includes('signup_started')), 'nothing typed, nothing started');
    await fill(page, { tick: false });
    await page.click('[data-key=start-create]');
    assert.match(await said(page), /Tick the box to agree to the Terms and Privacy Policy\./);
    assert.deepEqual(await bodies('/auth/landlord-signup'), [], 'nothing sent before the tick');
    await page.check('#f-terms');
    await page.fill('#f-email', 'x@mailinator.com');
    await page.click('[data-key=start-create]');
    await page.waitForSelector('#e-email:not(:empty)');
    await page.fill('#f-email', 'taken@example.com');
    await page.waitForTimeout(100);
    await page.click('[data-key=start-create]');
    await page.waitForSelector('[data-key=email-to-sign-in]');
    assert.match(await said(page), /This email already has a NOHM account\.\s*Email me a code to sign in/);
    await snap(page, 'email-has-account');
    await page.click('[data-key=email-to-sign-in]');
    assert.equal(await page.inputValue('#f-email'), 'taken@example.com');
    await page.click('[data-key=quick-back]');
    await start(page);
    // The app first, and back: what was typed is still there.
    await page.fill('#f-fullName', 'Pat Lee');
    for (const back of ['[data-key=look-signup]', '[data-key=look-back]', null]) {
      await page.click('[data-key=see-app]');
      await page.waitForSelector('[data-ll-step=look]');
      if (back === '[data-key=look-signup]') {
        assert.equal(await page.locator('.lp-look img').count(), 5);
        assert.match(await page.locator('.lp-cta').innerText(), /Sign up free\s+Free to add your rentals\. Rent collection is optional: \$7\.99\/mo, first month free\./);
        await snap(page, 'see-the-app');
      }
      if (back) await page.click(back); else await page.goBack();
      await start(page);
      assert.equal(await page.inputValue('#f-fullName'), 'Pat Lee', String(back));
    }
    await fill(page);
    await page.waitForTimeout(100);
    await page.click('[data-key=start-create]');
    await page.waitForSelector('[data-ll-step=cell]');
    await page.fill('#f-phone', '501-555-0123');
    await page.click('[data-key=verify-send]');
    await page.waitForSelector('#f-code');
    await page.fill('#f-code', '123456');
    await page.click('[data-key=verify-check]');
    await page.waitForSelector('[data-ll-step=address]');
    const made = (await bodies('/auth/landlord-signup')).pop();
    assert.deepEqual([made.fullName, made.email, made.acceptedTerms, made.deviceType, 'phone' in made, 'formTrap' in made], ['Pat Lee', 'pat@example.com', true, 'web', false, false]);
    assert.match(await page.textContent('main'), /Set up your rental \(optional\): step 1 of 4.*Add your rental\. Free, takes 30 seconds\./s);
    await snap(page, 'after-sign-up-address');
    await page.click('[data-key=skip-setup]');
    await page.waitForSelector('[data-ll-step=done]');
    // The two questions, here: tapped, thanked, not asked again.
    assert.match(await page.locator('.lp-ask').innerText(), /question 1 of 2\s+How many rentals do you have\?/);
    await snap(page, 'done-with-questions');
    await page.click('[data-answer="2-4"]');
    assert.match(await page.locator('.lp-ask').innerText(), /question 2 of 2\s+How do your tenants pay rent now\?/);
    await page.click('[data-answer=zelle]');
    assert.match(await page.locator('.lp-ask').innerText(), /Thanks\./);
    await page.waitForTimeout(150);
    const tag = '&src=fb-landlords&utm_content=founder-ask-direct&variant=first-screen';
    assert.deepEqual(heads, ['step=first_seen', 'step=account_seen', 'step=signup_started&v=email', 'step=look_seen', 'signup=done', 'step=cell_seen', 'step=cell_done', 'step=setup_skipped', 'step=q_rentals&v=2-4', 'step=q_pay&v=zelle'].map((x) => `?${x}${tag}`));
    assert.ok(!JSON.stringify(await log()).includes('zelle'), 'the answers are counted, never sent to the server');
    await ctx.close();
    console.log('✓ Name and email: every refusal said, a used email gets a code, the app seen and back with nothing lost, the account with no phone and no code, their cell, the rental next, the questions last, each step counted');
  }

  // ── "Not ready?": the link by email, once, and nothing else asked ──
  {
    await reset();
    for (const [w, h, ua] of [[390, 664, FB_IPHONE], [320, 568, FB_ANDROID]]) {
      const { ctx, page, heads } = await open('&utm_source=facebook&utm_content=founder-ask-direct', { w, h, ua });
      await start(page);
      assert.match(await page.locator('.lp-link').innerText(), /^Not ready\? We get it\.\s+We’ll email you the link so you can find your way back to NOHM\. One email, that’s it\.\s+Send me the link$/);
      if (w === 390) await snap(page, 'not-ready-top');
      await page.click('[data-key=not-ready]');
      await page.waitForSelector('#f-linkEmail');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'f-linkEmail', 'ready to type');
      await page.waitForTimeout(500);
      const at = await page.locator('.lp-link').boundingBox();
      assert.ok(at.y >= 0 && at.y < h - 120, `on screen: ${at.y}`);
      await snap(page, `not-ready-open-${w}`);
      await page.click('[data-key=link-send]');
      assert.equal(await page.locator('#e-linkEmail').innerText(), 'A real email address');
      await page.fill('#f-linkEmail', 'a@mailinator.com');
      await page.click('[data-key=link-send]');
      await page.waitForFunction(() => /Throwaway/.test(document.querySelector('#e-linkEmail').textContent));
      await page.fill('#f-linkEmail', 'down@example.com');
      await page.waitForTimeout(100);
      await page.click('[data-key=link-send]');
      await page.waitForFunction(() => /It didn’t send\. Try again/.test(document.querySelector('.lp-link').textContent));
      assert.ok(!heads.some((q) => q.includes('link_sent')), 'not counted until it goes');
      await page.fill('#f-linkEmail', ' Pat@Example.com ');
      await page.waitForTimeout(100);
      await page.click('[data-key=link-send]');
      await page.waitForSelector('.lp-link [role=status]');
      assert.match(await page.locator('.lp-link').innerText(), /^Sent\. Check your email\.\s+No rush\. You’ll know your way back to NOHM\.$/);
      await snap(page, `not-ready-sent-${w}`);
      assert.deepEqual((await bodies('/waitlist/landlord/link')).pop(), { email: 'pat@example.com' }, 'the address and nothing else');
      await page.waitForTimeout(100);
      assert.deepEqual(heads.filter((q) => q.includes('link_sent')), ['?step=link_sent&src=fb-landlords&utm_content=founder-ask-direct&variant=first-screen']);
      assert.ok(!heads.some((q) => q.includes('signup_started')), 'not a sign-up');
      assert.ok(await page.isVisible('[data-key=start-create]'), 'the sign-up is still there');
      await ctx.close();
    }
    console.log('✓ Not ready: the link by email from either end of the screen, every refusal said, the address and nothing else sent, counted once');
  }

  // ── After Google: their cell, before the rental, with no way past it ──
  for (const w of [390, 320]) {
    await reset('ok');
    const { ctx, page, heads } = await open(AD, { ua: ANDROID, w });
    await start(page);
    await page.click('.fake-google');
    await page.waitForSelector('[data-ll-step=cell]');
    const words = await page.locator('main').innerText();
    for (const said of ['What’s your cell number?', 'We text you when a tenant pays or something needs you.', 'By entering your number, you agree to get account texts from NOHM, like login codes and job updates. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help.', 'Continue']) assert.ok(words.includes(said), said);
    assert.ok(!/skip|instead/i.test(words), 'no skip');
    await snap(page, `cell-${w}`);
    await page.click('[data-key=verify-send]');
    await page.waitForSelector('text=Enter a US mobile number.');
    assert.equal((await bodies('/auth/send-phone-otp')).length, 0);
    await page.fill('#f-phone', '(501) 555-0177');
    await page.click('[data-key=verify-send]');
    await page.waitForSelector('text=A NOHM account already uses this number. Use a different one.');
    await snap(page, `cell-taken-${w}`);
    // Left and back: still asked.
    await page.reload();
    await page.waitForSelector('[data-ll-step=cell]');
    await page.fill('#f-phone', '501 555 0123');
    await page.click('[data-key=verify-send]');
    await page.waitForSelector('#f-code');
    assert.deepEqual((await bodies('/auth/send-phone-otp')).pop(), { phoneNumber: '+15015550123' });
    assert.ok(!/skip|instead/i.test(await page.locator('main').innerText()));
    await snap(page, `cell-code-${w}`);
    await page.fill('#f-code', '000000');
    await page.click('[data-key=verify-check]');
    await page.waitForSelector('text=That code is wrong or has expired. Send a new one.');
    await page.fill('#f-code', '123456');
    await page.click('[data-key=verify-check]');
    await page.waitForSelector('[data-ll-step=address]');
    await page.reload();
    await page.waitForSelector('[data-ll-step=address]');
    await page.waitForTimeout(100);
    for (const s of ['cell_seen', 'cell_done']) assert.equal(heads.filter((q) => q.includes(`step=${s}&`)).length, 1, s);
    await ctx.close();
  }
  {
    // A server that can't save a number (its quick sign-up off): on to the rental, not stuck.
    await reset('ok');
    const { ctx, page } = await open('', { ua: ANDROID });
    await start(page);
    await page.click('.fake-google');
    await page.waitForSelector('[data-ll-step=cell]');
    await fetch(`${BASE}/__quick?on=off`);
    await page.fill('#f-phone', '501 555 0123');
    await page.click('[data-key=verify-send]');
    await page.waitForSelector('[data-ll-step=address]');
    await ctx.close();
  }
  console.log('✓ After Google: the cell number and its code before the rental, no skip, a taken number said, asked again after a reload until it is in');

  // ── Google: signing up needs no phone; a server without the route asks for one ──
  {
    await reset('ok');
    const { ctx, page, heads } = await open('', { ua: ANDROID });
    await start(page);
    await page.click('.fake-google');
    await page.waitForSelector('[data-ll-step=cell]');
    assert.deepEqual((await bodies('/auth/google/landlord-signup')).map((b) => b.idToken), ['g-token']);
    await page.waitForTimeout(100);
    assert.ok(heads.some((q) => q.includes('signup_started&v=google')) && heads.some((q) => q.includes('signup=done')));
    await ctx.close();
    // On Sign in, no account: told first, then one tap.
    const b = await open('', { ua: ANDROID });
    await start(b.page);
    await b.page.click('[data-key=have-account]');
    await b.page.click('.fake-google');
    await b.page.waitForSelector('text=There’s no NOHM account with this Google email yet');
    await b.page.click('[data-key=new-account]');
    await b.page.waitForSelector('[data-ll-step=cell]');
    await b.ctx.close();
    const c = await open('', { ua: ANDROID });
    await start(c.page);
    await fetch(`${BASE}/__quick?on=off`);
    await c.page.click('.fake-google');
    await c.page.waitForSelector('text=Hi Pat, Google checked out.');
    await c.ctx.close();
    // Inside Facebook: Android opens Chrome on this same screen; an iPhone says how, under the form.
    await reset('ok');
    const d = await open(AD, { ua: FB_ANDROID });
    await start(d.page);
    assert.match(await d.page.getAttribute('a.b-google-out', 'href'), /^intent:\/\/.*utm_content=7104-back-direct.*#Intent;scheme=https;package=com\.android\.chrome;/);
    await d.ctx.close();
    const e = await open(AD, { ua: FB_IPHONE });
    await start(e.page);
    assert.match(await e.page.locator('.lp-start-ways').innerText(), /Google doesn’t sign in inside the Facebook app\./);
    assert.equal(await e.page.locator('.b-googlerow').count(), 0);
    await e.ctx.close();
    console.log('✓ Google: one tap, no phone; told first on Sign in; the phone where the server can’t; Facebook’s browsers as before');
  }

  // ── The cell, and a server whose quick sign-up is off ──
  {
    await reset();
    const { ctx, page, heads } = await open('');
    await start(page);
    await page.fill('#f-email', 'pat@example.com');
    await page.click('[data-key=use-cell]');
    await page.waitForSelector('[data-key=quick-send]');
    assert.match(await page.textContent('main'), /Use your cell\..*By entering your number, you agree to get account texts from NOHM/s);
    await snap(page, 'use-my-cell');
    await page.click('[data-key=quick-back]');
    await start(page);
    assert.equal(await page.inputValue('#f-email'), 'pat@example.com');
    await page.click('[data-key=use-cell]');
    await page.fill('#f-phone', '501-555-0199');
    await page.waitForTimeout(100);
    await page.click('[data-key=quick-send]');
    await page.waitForSelector('#f-code');
    for (const [k, v] of Object.entries({ code: '123456', firstName: 'Ray', lastName: 'Diaz' })) await page.fill(`#f-${k}`, v);
    await page.click('[data-key=verify]');
    await page.waitForSelector('[data-ll-step=address]');
    assert.ok(heads.some((q) => q.includes('signup_started&v=phone')));
    await ctx.close();
    await reset();
    await fetch(`${BASE}/__quick?on=off`);
    const off = await open(AD);
    await off.page.waitForSelector('[data-key=quick-send]');
    assert.match(await off.page.textContent('main'), /^Free landlord app.*Mobile number.*Text me a code.*continue with Google.*use email/s);
    await snap(off.page, 'quick-sign-up-off');
    // A number with an account: a code to it.
    await off.page.fill('#f-phone', '512-555-0100');
    await off.page.waitForTimeout(100);
    await off.page.click('[data-key=quick-send]');
    await off.page.waitForSelector('[data-key=text-to-sign-in]');
    await off.page.click('[data-key=quick-email]');
    await off.page.waitForSelector('[data-key=signup]');
    await off.page.reload(); // ?at=account
    await off.page.waitForSelector('[data-key=signup]');
    await off.page.click('[data-key=quick-back]');
    await off.page.waitForSelector('[data-key=quick-send]');
    await off.ctx.close();
    // Turned off between the page and the send: the phone, not a dead end.
    await reset();
    const late = await open('');
    await start(late.page);
    await fetch(`${BASE}/__quick?on=off`);
    await fill(late.page);
    await late.page.waitForTimeout(100);
    await late.page.click('[data-key=start-create]');
    await late.page.waitForSelector('[data-key=quick-send]');
    await late.ctx.close();
    console.log('✓ “Use my cell instead” and back; the phone first while the quick sign-up is off, or when it goes off meanwhile');
  }
  // ── A computer ──
  {
    await reset();
    const { ctx, page } = await open('', { w: 1440, h: 900, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', mobile: false });
    await start(page);
    await page.waitForSelector('.fake-google');
    assert.ok(await page.evaluate(() => document.querySelector('.fake-google').getBoundingClientRect().bottom < 900));
    await snap(page, 'first-screen-computer');
    await ctx.close();
  }
  console.log('all first screen runs passed');
} finally {
  await browser.close();
  await fetch(`${BASE}/__reset`).catch(() => {});
  await fetch(`${BASE}/__webconfig?mode=ok`).catch(() => {});
}
