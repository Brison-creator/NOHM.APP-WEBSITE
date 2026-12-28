// A Google or Apple sign-in that finds no account (public/nohm/social.js):
// told before a new account is made when they were signing in; no extra tap
// when they were signing up.

import test from 'node:test';
import assert from 'node:assert/strict';
import { cameToSignIn, newToNohm, noAccountLine } from '../../public/nohm/social.js';
import { finishApple } from '../../public/nohm/apple.js';
import { chromeLink } from '../../public/nohm/google.js';

const who = { firstName: 'Pat' };

test('the words are the app’s, for each provider', () => {
  assert.equal(noAccountLine('Google'), 'There’s no NOHM account with this Google email yet. If you signed up another way, go back and use that.');
  assert.equal(noAccountLine('Apple'), 'There’s no NOHM account with this Apple email yet. If you signed up another way, go back and use that.');
});

test('signing in: told first. Signing up, on every one of its screens: straight on', () => {
  for (const mode of ['signin', 'signin-code', 'signin-email', 'signin-email-code', 'signin-phone', 'signin-phone-code']) {
    const state = { accountMode: mode };
    newToNohm(state, 'google', who);
    assert.deepEqual(state, { accountMode: 'google-none', pendingGoogle: who }, mode);
  }
  for (const mode of [null, undefined, 'signup', 'signup-phone', 'signup-code', 'signup-phone-code', 'quick', 'quick-code']) {
    const state = { accountMode: mode };
    newToNohm(state, 'google', who);
    assert.deepEqual(state, { accountMode: 'google-phone', pendingGoogle: who }, String(mode));
  }
});

test('back from Apple: the tab they left from decides', async () => {
  const api = { auth: { appleFinish: async () => ({ status: 'needs_signup', signupToken: 't', firstName: 'Pat', email: 'x@privaterelay.appleid.com' }) } };
  for (const [mode, next] of [['signin', 'apple-none'], ['signup', 'apple-phone']]) {
    const a = { api, state: {} };
    assert.equal(await finishApple(a, { handoff: 'h', verifier: 'v', mode }), false);
    assert.equal(a.state.accountMode, next);
    assert.equal(a.state.pendingApple.signupToken, 't');
  }
});

test('opened in Chrome from Facebook’s browser while signing in: still signing in there', () => {
  const link = chromeLink({ host: 'nohm.app', pathname: '/join/landlord/', search: '?qr=1' }, '&signin=1');
  assert.match(link, /^intent:\/\/nohm\.app\/join\/landlord\/\?qr=1&signin=1#Intent/);
  assert.equal(cameToSignIn('?qr=1&signin=1'), true);
  for (const q of ['', '?signin=0', '?from=signin', undefined]) assert.equal(cameToSignIn(q), false);
});
