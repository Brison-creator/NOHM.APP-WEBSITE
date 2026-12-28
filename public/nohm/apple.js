// "Continue with Apple" for the account screen (/join, /join/renter,
// /join/landlord, /book). The whole page goes to Apple and comes back: no
// popup, because Facebook's and Instagram's own browsers block those.
//
//   1. The tap: this tab keeps a random value and sends the server its
//      SHA-256 (POST /auth/apple/web/start); the server answers Apple's
//      address and the page goes there.
//   2. Apple posts its answer to the server, which checks it and sends
//      the browser back here with #apple=<handoff> (or #apple_error=…).
//      A fragment is never sent to a server, so it is in no log.
//   3. The page takes it out of the address and trades it, with the
//      random value, for a session (…/finish), or learns the person is
//      new and needs a phone, exactly as Google's sign-in does.
//
// Shown only while the server says webAppleSignIn (GET /config/features).

import { h } from './dom.js';
import { newToNohm } from './social.js';

const KEY = 'nohm.apple';
const AUTHORIZE = 'https://appleid.apple.com/auth/authorize?';

export const APPLE_ENDED = 'That Apple sign-in didn’t go through. Try again, or use another way below.';

/** iPhone, iPad or Mac (an iPad says it's a Mac): Apple's button goes first there. */
export function isAppleDevice(ua) {
  return /iPhone|iPad|iPod|Macintosh/.test(ua || '');
}

/** Whether the server has Apple sign-in on for the site: asked once; a failed call is off, and asked again. */
export function createAppleSwitch(api) {
  let pending = null;
  return function appleOn() {
    if (!pending) {
      pending = api.features().then(
        (f) => Boolean(f && f.webAppleSignIn === true),
        () => { pending = null; return false; },
      );
    }
    return pending;
  };
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A random value for this tab, and its SHA-256: { verifier, challenge }. */
export async function newVerifier(cryptoImpl = globalThis.crypto) {
  const verifier = base64url(cryptoImpl.getRandomValues(new Uint8Array(32)));
  const digest = await cryptoImpl.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

/** Off to Apple. `mode`: the tab they were on ('signup' or 'signin'), to come back to. */
export async function startApple({ api, store, loc, mode }) {
  const { verifier, challenge } = await newVerifier();
  store.setItem(KEY, JSON.stringify({ verifier, mode }));
  const { url } = await api.auth.appleStart({ returnTo: `${loc.pathname}${loc.search}`, challenge });
  if (typeof url !== 'string' || !url.startsWith(AUTHORIZE)) throw new Error(APPLE_ENDED);
  loc.assign(url);
}

/**
 * Back from Apple: { handoff, verifier, mode } or { error, mode }; null on
 * any other visit. Taken out of the address, and the random value forgotten.
 */
export function takeAppleReturn({ loc, hist, store }) {
  const q = new URLSearchParams(String(loc.hash || '').replace(/^#/, ''));
  const handoff = q.get('apple');
  const error = q.get('apple_error');
  if (!handoff && !error) return null;
  hist.replaceState(null, '', `${loc.pathname}${loc.search}`);
  let kept = {};
  try {
    kept = JSON.parse(store.getItem(KEY) || '{}') || {};
    store.removeItem(KEY);
  } catch { /* no storage: it can't be finished here */ }
  const mode = kept.mode === 'signin' ? 'signin' : 'signup';
  if (error) return { error, mode };
  // Not started in this tab (a link someone sent, say): nothing to finish.
  return kept.verifier ? { handoff, verifier: kept.verifier, mode } : { error: 'failed', mode };
}

/**
 * Finish a return from Apple on the host app `a`: signed in (true: the
 * session is kept, the page goes on as for anyone signed in), or false,
 * with `a.state` set so the account screen goes on with a new person
 * (nohm/social.js), or says what went wrong.
 */
export async function finishApple(a, back) {
  a.state.accountMode = back.mode;
  // They closed Apple's page themselves: nothing to say.
  if (back.error === 'cancelled') return false;
  if (back.error) {
    a.state.accountError = APPLE_ENDED;
    return false;
  }
  try {
    const res = await a.api.auth.appleFinish(back.handoff, back.verifier);
    if (res.status !== 'needs_signup') {
      a.session.setTokens(res);
      a.state.accountMode = null;
      return true;
    }
    newToNohm(a.state, 'apple', { signupToken: res.signupToken, firstName: res.firstName, email: res.email });
  } catch (ex) {
    a.state.accountError = ex.message || APPLE_ENDED;
  }
  return false;
}

const LOGO = 'M17.05 12.54c-.03-2.86 2.34-4.24 2.44-4.31-1.33-1.95-3.4-2.21-4.13-2.24-1.76-.18-3.43 1.03-4.32 1.03-.89 0-2.27-1.01-3.73-.98-1.92.03-3.69 1.12-4.68 2.83-1.99 3.46-.51 8.58 1.43 11.39.95 1.37 2.08 2.92 3.57 2.86 1.43-.06 1.97-.93 3.7-.93 1.73 0 2.22.93 3.73.9 1.54-.03 2.52-1.4 3.46-2.78 1.09-1.59 1.54-3.13 1.57-3.21-.03-.02-3.01-1.16-3.04-4.56zM14.2 4.14c.79-.96 1.32-2.29 1.18-3.62-1.14.05-2.52.76-3.33 1.71-.73.85-1.37 2.2-1.2 3.5 1.27.1 2.56-.64 3.35-1.59z';

function logo() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '2 0 18 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'b-apple-logo');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', LOGO);
  svg.appendChild(p);
  return svg;
}

/**
 * Apple's button (its guidelines: black, the white logo, these words),
 * hidden until the server says it's on. `mode`: the tab it's shown on;
 * `onClick`: told of a tap (a count).
 */
export function appleRow(a, { mode, onClick }) {
  const err = h('p.b-err', { role: 'alert' });
  const btn = h('button.b-btn.b-apple', { type: 'button', dataset: { key: 'apple' } }, [logo(), h('span', 'Continue with Apple')]);
  btn.addEventListener('click', async () => {
    err.remove();
    if (onClick) onClick();
    btn.disabled = true;
    try {
      await startApple({ api: a.api, store: window.sessionStorage, loc: window.location, mode });
      // The page is leaving. If it doesn't, or comes back from the
      // browser's memory (Back from Apple), the button works again.
      setTimeout(() => { btn.disabled = false; }, 5000);
    } catch (ex) {
      btn.disabled = false;
      err.textContent = ex.message || APPLE_ENDED;
      btn.after(err);
    }
  });
  const row = h('div.b-applerow', { hidden: true }, [btn, h('p.b-or', 'or')]);
  a.appleOn().then((on) => { row.hidden = !on; });
  return row;
}
