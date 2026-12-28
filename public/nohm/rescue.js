// Getting unstuck at sign-in and sign-up (nohm/account.js): the "Did you
// mean name@gmail.com?" hint, how many codes were asked for (the second one
// brings the other ways in), and putting a message where the person is
// looking. The first two are pure and run in Node (tools/join/rescue.test.mjs).

import { h, field } from './dom.js';

/** "Get help" on a code step: an email to NOHM. */
export const HELP_MAIL = 'mailto:admin@nohm.app?subject=I%20can\'t%20sign%20in';

// Close to these is a slip. AOL and MSN are too short for that (sol.com is
// real): only their endings are looked at.
const PROVIDERS = ['gmail', 'yahoo', 'hotmail', 'outlook', 'icloud'];
const SHORT = ['aol', 'msn'];
const COMMON = new Map([['icould', 'icloud']]); // a Map: "constructor.com" is a real company, and a word every object knows
const COM_SLIPS = ['co', 'cm', 'om', 'con', 'cmo', 'ocm', 'cim', 'vom', 'xom', 'comm', 'coom', 'cpm', 'cok', 'clm'];

/** One letter missing, extra, wrong, or two swapped; never the first letter alone (ymail.com, email.com and mail.com are real). */
function oneSlip(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  if (a.length === b.length && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) return true;
  if (i === 0) return false;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length < b.length ? a.slice(i) === b.slice(i + 1) : a.slice(i + 1) === b.slice(i);
}

/** The address with a big provider's obvious misspelling fixed, or null when there's nothing to say. */
export function emailTypo(address) {
  const m = /^([^\s@]+)@([a-z0-9.-]+)$/i.exec(String(address || '').trim());
  if (!m) return null;
  const domain = m[2].toLowerCase();
  const dot = domain.indexOf('.');
  // "pat@gmail" and "pat@gmailcom": the dot forgotten.
  const name = dot < 0 ? domain.replace(/com$/, '') : domain.slice(0, dot);
  const end = dot < 0 ? 'com' : domain.slice(dot + 1);
  if (end !== 'com' && !COM_SLIPS.includes(end)) return null;
  const meant = SHORT.includes(name) ? name : COMMON.get(name) || PROVIDERS.find((p) => oneSlip(name, p));
  if (!meant || domain === `${meant}.com`) return null;
  return `${m[1]}@${meant}.com`;
}

/** A code was sent to `to` (an address or a number): how many times now, in this visit. */
export function codeAsked(state, to) {
  state.codeAsks = state.codeAsks || {};
  state.codeAsks[to] = (state.codeAsks[to] || 0) + 1;
  return state.codeAsks[to];
}

/** Whether to offer the other ways in: the second code to the same place. */
export function stillNoCode(state, to) {
  return ((state.codeAsks || {})[to] || 0) >= 2;
}

/** Scroll to `first`..`last` when any of it is off the screen (under the top bar counts). */
export function reveal(first, last = first) {
  if (!first.isConnected) return;
  const top = first.getBoundingClientRect().top;
  const bottom = last.getBoundingClientRect().bottom;
  const seen = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  if (top < 60 || bottom > seen) first.scrollIntoView({ block: 'center' });
}

/** The typo hint for one address: a button that hands the fixed one to `onFix`, or null. */
export function meantButton(address, onFix) {
  const fixed = emailTypo(address);
  return fixed ? h('button.b-link.b-meant', { type: 'button', onClick: () => onFix(fixed) }, `Did you mean ${fixed}?`) : null;
}

/** An email field (nohm/dom.js field()) with the typo hint under it. It never stops a send. */
export function emailField(opts) {
  const f = field(opts);
  const hint = h('div', { 'aria-live': 'polite' });
  let wait = null;
  const look = () => {
    const b = meantButton(f.value, (fixed) => { f.input.value = fixed; f.setError(''); look(); });
    hint.replaceChildren(...(b ? [b] : []));
  };
  // A moment after the last key: not while ".com" is being typed, and not
  // under a thumb already on its way to the button.
  f.input.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(look, 700); });
  look();
  f.el = h('div', [f.el, hint]);
  return f;
}
