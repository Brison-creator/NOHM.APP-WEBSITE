// node --test tools/join
// Continue with Apple on the website (public/nohm/apple.js): shown only
// when the server says so, the trip to Apple and back, and what the page
// keeps. The browser run (the button's place on each phone, Facebook's
// browser, the whole sign-up) is apple-e2e.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { isAppleDevice, createAppleSwitch, newVerifier, startApple, takeAppleReturn, finishApple, APPLE_ENDED } from '../../public/nohm/apple.js';
import { createApi } from '../../public/nohm/api.js';
import { clearPending, signingUp } from '../../public/nohm/account.js';

const read = (f) => fs.readFileSync(new URL(`../../public/${f}`, import.meta.url), 'utf8');
const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), size: () => m.size };
};
const AUTHORIZE = 'https://appleid.apple.com/auth/authorize?client_id=x';

test('Apple goes first on iPhone, iPad and Mac, in any browser there; nowhere else', () => {
  for (const ua of ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari/604.1', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) [FBAN/FBIOS;FBAV/480.0]', 'Mozilla/5.0 (iPhone) Instagram 350.0.0', 'Mozilla/5.0 (iPad; CPU OS 18_1)', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)']) assert.equal(isAppleDevice(ua), true, ua);
  for (const ua of ['Mozilla/5.0 (Linux; Android 14; SM-S918U) [FB_IAB/FB4A]', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', '', undefined]) assert.equal(isAppleDevice(ua), false, ua);
  const account = read('nohm/account.js');
  assert.match(account, /if \(isAppleDevice\(navigator\.userAgent\) && !\(googleFirst && !googleBlocked\)\) body\.unshift\(row\);\n\s+else body\.splice\(1, 0, row\);/, 'first there, right after Google elsewhere');
  assert.equal(account.match(/withApple\(social, \{ googleFirst: true \}\)/g).length, 1, 'Google first only on the landlord first screen (one tap; Apple still asks a new person for a phone)');
  assert.match(account, /if \(mode === 'signup' \|\| mode === 'signin'\) withApple\(body\);/, 'on both tabs');
});

test('the button waits for webAppleSignIn, exactly true; a failed call is off and asked again', async () => {
  for (const [answer, on] of [[{ webAppleSignIn: true }, true], [{ webAppleSignIn: false }, false], [{ webAppleSignIn: 'true' }, false], [{}, false], [null, false]]) {
    assert.equal(await createAppleSwitch({ features: async () => answer })(), on);
  }
  let calls = 0;
  const flaky = createAppleSwitch({ features: async () => { calls++; if (calls === 1) throw new Error('503'); return { webAppleSignIn: true }; } });
  assert.equal(await flaky(), false);
  assert.equal(await flaky(), true);
  await flaky();
  assert.equal(calls, 2, 'then one shared answer');
  assert.match(read('nohm/apple.js'), /h\('div\.b-applerow', \{ hidden: true \}/, 'hidden until then');
  assert.match(read('nohm/apple.js'), /'Continue with Apple'\)\]\);/);
});

test('the tap: a random value kept in the tab, only its SHA-256 sent, and only to Apple’s own page', async () => {
  const { verifier, challenge } = await newVerifier();
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'));

  const store = memory();
  const sent = [];
  let went = null;
  const loc = { pathname: '/join/landlord/', search: '?utm_source=facebook&qr=2-4&qp=zelle', hash: '#x', assign: (u) => { went = u; } };
  const api = (url) => ({ auth: { appleStart: async (b) => { sent.push(b); return { url }; } } });
  await startApple({ api: api(AUTHORIZE), store, loc, mode: 'signin' });
  assert.equal(went, AUTHORIZE);
  assert.equal(sent[0].returnTo, '/join/landlord/?utm_source=facebook&qr=2-4&qp=zelle', 'the ad’s tags and the two answers come back');
  const kept = JSON.parse(store.getItem('nohm.apple'));
  assert.equal(kept.mode, 'signin');
  assert.equal(sent[0].challenge, createHash('sha256').update(kept.verifier).digest('base64url'));
  assert.doesNotMatch(JSON.stringify(sent), new RegExp(kept.verifier));
  went = null;
  for (const bad of ['https://evil.example/auth/authorize?', 'https://appleid.apple.com.evil.example/auth/authorize?', 'javascript:alert(1)', undefined]) {
    await assert.rejects(startApple({ api: api(bad), store, loc, mode: 'signup' }));
  }
  assert.equal(went, null);
});

test('back from Apple: out of the address at once, and only the tab that started can finish', () => {
  const visit = (hash, store) => {
    const seen = [];
    const back = takeAppleReturn({ loc: { pathname: '/join/', search: '?a=1', hash }, hist: { replaceState: (...x) => seen.push(x[2]) }, store });
    return { back, seen };
  };
  const started = () => memory({ 'nohm.apple': JSON.stringify({ verifier: 'v1', mode: 'signin' }) });
  let store = started();
  assert.deepEqual(visit('#apple=v1.a_-b.c', store), { back: { handoff: 'v1.a_-b.c', verifier: 'v1', mode: 'signin' }, seen: ['/join/?a=1'] });
  assert.equal(store.size(), 0, 'the random value is used once');
  assert.deepEqual(visit('#apple=v1.x', memory()).back, { error: 'failed', mode: 'signup' }, 'a link someone sent opens nothing');
  store = started();
  assert.deepEqual(visit('#apple_error=cancelled', store).back, { error: 'cancelled', mode: 'signin' });
  for (const hash of ['', '#account', '#done']) assert.deepEqual(visit(hash, started()), { back: null, seen: [] }, 'any other visit is left alone');
});

test('finishing: signed in, or a new person’s phone, or why not', async () => {
  const host = (answer) => {
    const a = { state: {}, tokens: null, session: { setTokens: (t) => { a.tokens = t; } }, api: { auth: { appleFinish: async (...x) => { a.sent = x; if (answer instanceof Error) throw answer; return answer; } } } };
    return a;
  };
  const back = { handoff: 'h', verifier: 'v', mode: 'signup' };
  let a = host({ status: 'authenticated', accessToken: 'A', refreshToken: 'R' });
  assert.equal(await finishApple(a, back), true);
  assert.deepEqual(a.sent, ['h', 'v']);
  assert.equal(a.tokens.accessToken, 'A');

  a = host({ status: 'needs_signup', signupToken: 's', firstName: 'Pat', email: 'x@privaterelay.appleid.com' });
  assert.equal(await finishApple(a, back), false);
  assert.equal(a.tokens, null);
  assert.equal(a.state.accountMode, 'apple-phone');
  assert.equal(signingUp(a.state), false, 'not a sign-up until the phone is given');
  a.state.pendingApple.phone = '+14795550123';
  assert.equal(signingUp(a.state), true, 'then counted as a new account, as Google’s is');
  clearPending(a.state);
  assert.equal(a.state.pendingApple, undefined);

  a = host(new Error('This email already has a NOHM account.'));
  assert.equal(await finishApple(a, { ...back, mode: 'signin' }), false);
  assert.equal(a.state.accountError, 'This email already has a NOHM account.', 'the server’s words');
  assert.equal(a.state.accountMode, 'signin');
  a = host();
  await finishApple(a, { error: 'expired', mode: 'signup' });
  assert.equal(a.state.accountError, APPLE_ENDED);
  a = host();
  await finishApple(a, { error: 'cancelled', mode: 'signup' });
  assert.equal(a.state.accountError, undefined, 'they closed it themselves: nothing to say');
});

test('the calls carry exactly the server’s fields, signed out', async () => {
  const calls = [];
  const http = { get: async (p, o) => calls.push([p, null, o]), post: async (p, b, o) => calls.push([p, b, o]) };
  const device = { deviceId: 'd', deviceName: 'n', deviceType: 'web', appVersion: 'web-1.0' };
  const api = createApi(http, { deviceFields: () => device });
  await api.features();
  await api.auth.appleStart({ returnTo: '/join/', challenge: 'c' });
  await api.auth.appleFinish('h', 'v');
  await api.auth.appleSignupWithPhone('s', '+1', '123456', 'PROPERTY_MANAGER');
  const out = { auth: false };
  assert.deepEqual(calls, [
    ['/config/features', null, out],
    ['/auth/apple/web/start', { returnTo: '/join/', challenge: 'c' }, out],
    ['/auth/apple/web/finish', { handoff: 'h', verifier: 'v', ...device }, out],
    ['/auth/apple/web/signup-with-phone', { signupToken: 's', phone: '+1', code: '123456', role: 'PROPERTY_MANAGER', ...device }, out],
  ]);
});

test('/join and /book both take the return before anything else', () => {
  for (const f of ['join/app.js', 'book/app.js']) {
    const app = read(f);
    assert.ok(app.indexOf('takeAppleReturn({') > app.indexOf('async function boot()'), f);
    assert.match(app, /\(back && \(await finishApple\(a, back\)\)\) \|\| session\.signedIn/, f);
    assert.match(app, /appleOn: createAppleSwitch\(api\)/, f);
  }
});
