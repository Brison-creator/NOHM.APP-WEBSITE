// /join/landlord: the first screen (what NOHM is, before anything is asked
// for; the sign-up itself is nohm/account.js), "See the app first", then the
// landlord's setup on the web (owner, 2026-12-21, the "ZipRecruiter
// playbook"): the rental's address, its rent, the phone when the server is
// about to need it, its details, what NOHM already knows about it, the free
// month with its real date, and the app for the rest. Every step saves to
// the server through the same routes the app uses, with the landlord's own
// sign-in, so the app shows all of it; a landlord who leaves comes back to
// the first step not done (lib/landlord.js landlordStepFor).
//
// Phone first: one job per screen, the big button kept at the bottom (and
// above the keyboard), inputs at 16px so iOS doesn’t zoom; nothing typed is
// ever inserted as HTML (the h() helper only makes elements and text).

import { h, clear, button, field } from '../../nohm/dom.js';
import { linkBox, openLinkBox } from './link-box.js';
import { prettyPhone, toE164US } from '../../nohm/format.js';
import { SMS_CONSENT } from '../../nohm/account.js';
import { trustMarks } from '../../nohm/trust.js';
import { CARD_UNAVAILABLE } from '../../nohm/web-config.js';
import { mountCardForm } from '../../book/ui/card.js';
import { preparePhoto, uploadEach } from '../../book/lib/photos.js';
import {
  landlordSource, adTag, stepPing, startPing, SETUP_STEPS, VARIANT, stepCount, countWords, adLine, planPriceWords, pickRental, landlordStepFor, rentOf,
  rentInput, detailsInput, listingBody, photosFailedWords, ordinal, BEDS, BATHS, bedsWords, bathsWords,
  DESCRIPTION_MIN, DESCRIPTION_MAX, dollars, roughDollars, streetOf, ymdWords, longDate, shortDate,
  offerFor, needsCell, offerWords, yearlyWords, planStartedBy, valueFor, lawHighlights, stateCodeOf,
  QUESTIONS, questionLeft, backExample, managerExample, answersFrom, answerPing, signupPing,
} from '../lib/landlord.js';

// ── Small pieces ────────────────────────────────────────────────────

const ICON = {
  pin: 'M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10zM12 8.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  check: 'M5 12.5l4.2 4.2L19 7',
  bank: 'M3 10h18M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18M12 3l9 5H3z',
  home: 'M4 11.5 12 5l8 6.5V20h-5v-5h-6v5H4z',
  scale: 'M12 4v16M5 20h14M6 8h12M6 8l-3 6a3 3 0 0 0 6 0zM18 8l-3 6a3 3 0 0 0 6 0z',
  camera: 'M4 8h3l2-2.5h6L17 8h3v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  next: 'M9 5l7 7-7 7',
};

function icon(name, cls = 'lp-ic') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICON[name]);
  s.appendChild(p);
  return s;
}

/** The setup's count, with a segment a step. `done`: the step is finished (the payoff, the end). */
export function counter(step, { done = false } = {}) {
  const c = stepCount(step);
  return h('div.lp-count', [
    h('p.lp-count-text', done ? `Your rental: ${c.n} of ${c.of} done` : countWords(c)),
    h('ol.lp-segs', { 'aria-hidden': 'true' }, SETUP_STEPS.map((s, i) => h('li', { class: i < c.n - (done ? 0 : 1) ? 'done' : i === c.n - 1 ? 'now' : '' }))),
  ]);
}

/** The setup is optional: every step of it can wait for the app (or the next visit here). */
function skipSetup(a) {
  return h('button.b-link', { type: 'button', dataset: { key: 'skip-setup' }, onClick: () => { a.state.ll.skipped = true; countOnce('setup_skipped', (src, ad) => stepPing('setup_skipped', src, ad)); a.go('done'); } }, 'Skip for now');
}

/**
 * A screen: its content, then the bottom bar with its one big button.
 * The bar sits at the bottom of the screen (and above the keyboard on a
 * phone, keyboardAware below).
 */
function screen(step, content, cta) {
  return h('section.b-screen.lp-screen', { dataset: { llStep: step } }, [h('div.lp-body', content), cta ? h('div.lp-cta', cta) : null]);
}

/** The words for a failed call: the server's own, or a calm retry line. Never a dead end. */
export function friendly(ex) {
  if (!ex) return 'Something went wrong. Try again.';
  if (ex.status === 0) return ex.message || 'Can’t reach NOHM right now. Check your connection and try again.';
  if (ex.status >= 500 || ex.status === 429) return 'NOHM didn’t answer just now. What you saved is kept. Try again in a moment.';
  return ex.message || 'That didn’t go through. Try again.';
}

/**
 * One count in the site's logs (tools/ads/report.py): `make(src, ad)` gives its
 * address from where they came from and which ad they tapped, never who.
 */
function count(make, search = location.search) {
  const tags = tabTags();
  let url = make(landlordSource(search, tags), adTag(search, tags));
  // Which first screen they got, on every count of a tab that was shown it (not a landlord back, signed in).
  if (url && (startShown || countedKeys().includes('first_seen'))) url += `&variant=${VARIANT}`;
  if (url) fetch(url, { method: 'HEAD', cache: 'no-store', keepalive: true }).catch(() => {});
}

/** The visit's utm_ tags, as /menu.js keeps them for the tab. */
function tabTags() {
  try { return sessionStorage.getItem('nohm:utm') || ''; } catch { return ''; }
}

function countedKeys() {
  try { return JSON.parse(sessionStorage.getItem(COUNTED_KEY) || '[]') || []; } catch { return []; }
}

/** A count sent once a tab. */
function countOnce(key, make) {
  const counted = countedKeys();
  if (counted.includes(key)) return;
  count(make);
  try { sessionStorage.setItem(COUNTED_KEY, JSON.stringify([...counted, key])); } catch { /* no storage */ }
}

/** The first screen, shown to someone not signed in: what its people are counted from. */
let startShown = false;
export function countFirstSeen() {
  startShown = true;
  countOnce('first_seen', (src, ad) => stepPing('first_seen', src, ad));
}

/** Counts a step of the setup. */
export function countStep(step) {
  count((src, ad) => stepPing(step, src, ad));
}

/** The account step, shown to someone signing up (not signing in). */
export function countAccountSeen() {
  countOnce('account_seen', (src, ad) => stepPing('account_seen', src, ad));
}

/** A sign-up started: 'google', 'apple', 'email' or 'phone', each once a tab. */
export function countSignupStart(method) {
  countOnce(`start_${method}`, (src, ad) => startPing(method, src, ad));
}

/** A new landlord account, counted in the site's access logs (tools/ads/report.py): where they came from, never who. The last screen asks this tab its two questions. */
export function countSignup(search) {
  count((src, ad) => signupPing(src, ad), search);
  try { sessionStorage.setItem(NEW_KEY, '1'); } catch { /* no storage: not asked */ }
}

// ── The first screen ────────────────────────────────────────────────

/** ?at=account in the address: on the other ways to sign up (a server without the quick sign-up), so a reload lands there. */
function setPast(on) {
  const q = new URLSearchParams(location.search);
  if (on === q.has('at')) return;
  if (on) q.set('at', 'account');
  else q.delete('at');
  try { history.replaceState(null, '', `${location.pathname}?${q}${location.hash}`); } catch { /* fine */ }
}

const HOME_ALT = 'The NOHM app’s home screen for a landlord: 5 of 5 rented, $4.4k of December rent in, 3 repairs open.';
/** The one line of what NOHM does: only what the plan terms and the app do (CLAUDE.md, "what NOHM handles"). */
const WHAT_IT_DOES = 'NOHM handles rent, leases, applications, repairs and tenant messages from your phone.';
const priceNote = (a) => `Rent collection is optional: ${planPriceWords(window.NOHM_PRICING, a.now())}/mo, first 7 days free.`;

/** Who made it: the founder's own photo and facts from /founder, and Arkansas as his ad says it. */
function whoMadeIt() {
  return h('div.lp-who', [
    h('picture', [h('source', { type: 'image/webp', srcset: '/img/founder-2-240.webp' }), h('img', { src: '/img/founder-2-240.jpg', width: 44, height: 44, alt: '' })]),
    h('p', ['Built in Arkansas by founder ', h('b', 'Brison McPhail'), ', after years in home service.']),
  ]);
}

/** The account screen's `quick` options (nohm/account.js): what NOHM is, for every visitor, under their own ad's line. */
export function firstScreen(a) {
  const ad = () => adLine(location.search, tabTags(), window.NOHM_PRICING, a.now());
  return {
    past: new URLSearchParams(location.search).get('at') === 'account',
    onLeave: () => setPast(true),
    onReturn: () => setPast(false),
    intro: () => h('header.lp-start', [
      h('p.lp-start-tag', 'Free landlord app'),
      h('h1.b-h1', ad().line),
      h('p.lp-start-what', WHAT_IT_DOES),
      // The ad's own scene when it has one, else the top of the app's Home.
      adScene(a) || h('div.lp-start-pic', [h('picture', [
        h('source', { type: 'image/webp', srcset: '/img/app/landlord-dashboard-660.webp' }),
        h('img', { loading: 'eager', width: 660, height: 1434, alt: HOME_ALT, src: '/img/app/landlord-dashboard-660.jpg' }),
      ])]),
      h('button.b-inline.lp-start-look', { type: 'button', dataset: { key: 'see-app' }, onClick: () => { try { history.pushState({ look: true }, ''); } catch { /* the page's own button still goes back */ } a.go('look'); } }, ['See the app first', icon('next', 'lp-tile-go')]),
      h('button.b-inline.lp-start-look.lp-start-later', { type: 'button', dataset: { key: 'not-ready' }, onClick: openLinkBox }, ['Not ready?', icon('next', 'lp-tile-go')]),
      whoMadeIt(),
      h('p.lp-start-free', 'Free to sign up, no card.'),
      h('p.lp-start-note', priceNote(a)),
    ]),
    // The ad's own small print, under the ways to sign up; then the link by email for someone not ready.
    fine: () => h('div', [
      ad().note ? h('div.lp-start-fine', [h('p.lp-start-note', { dataset: { key: 'ad-note' } }, ad().note)]) : null,
      linkBox(a, () => countOnce('link_sent', (src, tag) => stepPing('link_sent', src, tag))),
    ]),
  };
}

// "See the app first": the app's own screens and the words /landlords says
// beside each, one tap from the sign-up and one tap back.
const LOOK = [
  ['tenants', 'Rent comes in. You do nothing.', 'One screen shows who paid, who is late and what is left to collect.', 'The tenants screen: five tenants, three paid up, one late and one due'],
  ['late-tenant', 'Someone is late.', 'The right notice for your state is already filled in from the lease. Or tap Send a reminder and keep it friendly.', 'A tenant’s page: $1,450 is 15 days late, with Start the notice and Send a reminder buttons'],
  ['repairs', 'The sink is dripping.', 'Your tenant sends a photo. You approve the repair from your couch.', 'The repairs screen: two open repairs, a dripping kitchen sink waiting for your approval and the heat repair scheduled, with In progress below'],
  ['applications', 'A unit opens up.', 'You send the application with one tap. They fill it in on their phone.', 'The applicants list: each application with its number, the applicant’s name, the rental and whether it is complete, with search at the top'],
  ['money', 'Your accountant asks for the numbers.', 'Every rental, every dollar in and out, laid out the way the tax form wants it.', 'The money screen: income, expenses and profit for the year, and the profit on each rental'],
];

export function lookScreen(a) {
  countOnce('look_seen', (src, ad) => stepPing('look_seen', src, ad));
  const back = () => {
    if (history.state && history.state.look) history.back(); // popstate (join/app.js) brings the sign-up back
    else a.go('account');
  };
  return screen('look', [
    h('button.b-link.lp-look-back', { type: 'button', dataset: { key: 'look-back' }, onClick: back }, 'Back to sign up'),
    h('h1.b-h1', 'See the app.'),
    h('p.b-sub', 'Real screens. The landlord and tenants on them are made up.'),
    ...LOOK.map(([name, title, line, alt], i) => h('section.lp-look', [
      h('h2', title),
      h('p', line),
      h('picture', [h('source', { type: 'image/webp', srcset: `/img/app/landlord-${name}-660.webp` }), h('img', { loading: i ? 'lazy' : 'eager', width: 660, height: 890, alt, src: `/img/app/landlord-${name}-660.jpg` })]),
    ])),
  ], [button('Sign up free', { key: 'look-signup', onClick: back }), h('p.lp-start-note', `Free to add your rentals. ${priceNote(a)}`)]);
}

/** What the ad promised, drawn for its own visitors (by the ad's tag, kept for the tab); null: the app's Home instead. */
function adScene(a) {
  const tag = adTag(location.search, tabTags());
  if (tag === '1147-autopilot-direct') return janusChat();
  if (tag === '7104-back-direct') return backScene(a);
  if (tag === 'manager-fee-direct' || tag === 'take-back-10-direct') return managerScene(a);
  return null;
}

/** Two costs side by side and what the difference comes to. Figures are passed in as words. */
function costScene(label, eg, rows, done) {
  return h('div.lp-chat.lp-cost', { role: 'img', 'aria-label': label }, [
    h('p.lp-chat-time', eg),
    ...rows.map(([what, much, kind]) => h(`div.lp-cost-row.${kind}`, [h('span.lp-cost-what', what), h('span.lp-cost-much', much)])),
    h('p.lp-chat-done', [h('span.lp-chat-tick', '✓'), ` ${done}`]),
  ]);
}

/** The $7,104 ad: a manager's year against NOHM's, and what stays with the landlord (lib backExample; the app's Home if the price ever makes it untrue). */
function backScene(a) {
  const eg = backExample(window.NOHM_PRICING, a.now());
  if (!eg) return null;
  return costScene(
    `Example: a property manager on four rentals costs ${eg.manager} a year. NOHM rent collection costs ${eg.nohm} a year. That is ${eg.back} a year back.`,
    'Example · four rentals, one year',
    [['A property manager', eg.manager, 'them'], ['NOHM rent collection', eg.nohm, 'us']],
    `${eg.back} a year stays with you`,
  );
}

/** The manager's-fee ad: the fee on one rental's month against NOHM's month (lib managerExample). */
function managerScene(a) {
  const eg = managerExample(window.NOHM_PRICING, a.now());
  return costScene(
    `Example: on ${eg.rent} rent a manager’s ${eg.pct} is ${eg.fee} a month. NOHM rent collection is ${eg.nohm} a month for unlimited rentals.`,
    `Example · ${eg.rent} rent, one month`,
    [[`Manager’s fee (${eg.pct})`, eg.fee, 'them'], ['NOHM, unlimited rentals', eg.nohm, 'us']],
    'Run it yourself, from your phone',
  );
}

/** An example of Autopilot at work, as a short thread: the tenant's message, JANUS's answer, the plumber booked. Drawn, not a screenshot, and said so. */
function janusChat() {
  // Owner, 2026-12-25: "Can't you make it animated like a real thread of text", with the questions
  // JANUS asks. Every line is in the page from the start (a screen reader and the tests read the
  // whole example); the feed only reveals them one at a time. The booking stays a status line.
  const T = 'Tenant'; const J = 'JANUS · Autopilot';
  const row = (side, who, text) => h(`div.lp-chat-row.${side}.wait`, [h('span.lp-chat-who', who), h('p.lp-chat-b', text)]);
  const rows = [
    row('in', T, 'Water’s leaking under the kitchen sink!'),
    row('out', J, 'Have you tried everything we suggested?'),
    row('in', T, 'Yes.'),
    row('out', J, 'Is this an emergency, or can it wait till tomorrow?'),
    row('in', T, 'It can wait till tomorrow.'),
    row('out', J, 'What’s a good time for a plumber tomorrow?'),
    row('in', T, 'After 10.'),
  ];
  const dots = h('div.lp-chat-row.out.lp-chat-typing.wait', [h('p.lp-chat-b', [h('i'), h('i'), h('i')])]);
  const done = h('p.lp-chat-done.wait', [h('span.lp-chat-tick', '✓'), ' Plumber booked, under your limit. You slept.']);
  const el = h('div.lp-chat.lp-chat--live', { role: 'img', 'aria-label': 'Example: at 11:47 PM a tenant writes that water is leaking under the kitchen sink. JANUS asks if they tried the suggested steps, whether it is an emergency, and what time suits tomorrow, then books a plumber under the landlord’s limit.' }, [
    h('p.lp-chat-time', 'Example · 11:47 PM'),
    h('div.lp-chat-feed', [...rows, dots]),
    done,
  ]);
  playThread(el, rows, dots, done);
  return el;
}

/** Reveals the thread a line at a time, typing dots before each JANUS line, then starts over. With reduced motion it shows the end at once. */
function playThread(el, rows, dots, done) {
  const show = (n, on) => n.classList.toggle('wait', !on);
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
    rows.forEach((r) => show(r, true)); show(done, true); return;
  }
  let seen = false; let misses = 0;
  const step = (i) => {
    if (el.isConnected) seen = true;
    else if (seen || ++misses > 5) return;
    if (i === rows.length) {
      show(done, true);
      setTimeout(() => { rows.forEach((r) => show(r, false)); show(done, false); step(0); }, 6000);
      return;
    }
    const out = rows[i].classList.contains('out');
    const put = () => { show(dots, false); show(rows[i], true); setTimeout(() => step(i + 1), out ? 1400 : 1500); };
    if (out) { show(dots, true); setTimeout(put, 1000); } else put();
  };
  setTimeout(() => step(0), 600);
}

// ── The two questions ───────────────────────────────────────────────
// On the last screen, for a new account's own tab. Kept there only
// (sessionStorage), counted, never sent to the server: it has no field for
// them (lib/landlord.js QUESTIONS).

const ANSWERS_KEY = 'nohm.join.landlord.answers';
const COUNTED_KEY = 'nohm.join.landlord.answers.counted';
const NEW_KEY = 'nohm.join.landlord.new';

function readAnswers() {
  try { return answersFrom(sessionStorage.getItem(ANSWERS_KEY)); } catch { return {}; }
}

/** The next question, its tiles, each a tap; then a thank-you. Null for anyone but a new account in this tab with one left. */
function quickQuestions() {
  try { if (sessionStorage.getItem(NEW_KEY) !== '1') return null; } catch { return null; }
  if (!questionLeft(readAnswers())) return null;
  const box = h('section.lp-ask', { 'aria-live': 'polite' });
  const draw = () => {
    clear(box);
    const q = questionLeft(readAnswers());
    if (!q) { box.append(h('p.b-line', 'Thanks. That helps us build the right things first.')); return; }
    box.append(
      h('p.b-small', `Optional: question ${QUESTIONS.indexOf(q) + 1} of ${QUESTIONS.length}`),
      h('h2.lp-h2', q.title),
      h('div.lp-tiles', { role: 'group', 'aria-label': q.title }, q.options.map((o) => h('button.lp-tile', {
        type: 'button', dataset: { answer: o.v },
        onClick: () => {
          try { sessionStorage.setItem(ANSWERS_KEY, JSON.stringify({ ...readAnswers(), [q.key]: o.v })); } catch { /* no storage */ }
          countOnce(q.key, (src, ad) => answerPing(q.key, o.v, src, ad));
          draw();
        },
      }, [h('span', o.label)]))),
    );
  };
  draw();
  return box;
}

// What this browser remembers for an account: which rental the setup is
// about and how the free week was answered. No address, no amount, no
// name: the server keeps those.
function memKey(a) {
  return `nohm.join.landlord.${(a.state.user && a.state.user.id) || 'anon'}`;
}
function remembered(a) {
  try { return JSON.parse(localStorage.getItem(memKey(a)) || '{}') || {}; } catch { return {}; }
}
function remember(a, patch) {
  try { localStorage.setItem(memKey(a), JSON.stringify({ ...remembered(a), ...patch })); } catch { /* private mode: the server still has the rest */ }
}

/** On a phone the keyboard covers the bottom of the page: lift the bottom bar above it. */
let kbBound = false;
function keyboardAware() {
  if (kbBound || !window.visualViewport) return;
  kbBound = true;
  const vv = window.visualViewport;
  const set = () => {
    const covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--lp-kb', `${covered > 80 ? covered : 0}px`);
  };
  vv.addEventListener('resize', set);
  vv.addEventListener('scroll', set);
  set();
}

// ── Loading where the landlord is ───────────────────────────────────

const soft404 = (p) => p.catch((ex) => { if (ex && ex.status === 404) return null; throw ex; });

/**
 * Reads, from the server, the rental this setup is about, its rent and
 * its listing; the plan view once they're all in. Throws on a failed call
 * (the page says so, with Try again).
 */
export async function loadLandlord(a) {
  const ll = (a.state.ll = { ...(a.state.ll || {}) });
  const mem = remembered(a);
  const list = await a.api.properties.list();
  const { rental } = pickRental(list && Array.isArray(list.properties) ? list.properties : list, mem.rentalId);
  ll.rental = rental;
  ll.planned = null;
  ll.listing = null;
  if (rental) {
    const [planned, listing] = await Promise.all([soft404(a.api.rentals.plannedRent(rental.id)), soft404(a.api.rentals.listing(rental.id))]);
    ll.planned = planned;
    ll.listing = listing && listing.listing ? listing.listing : null;
  }
  ll.offerAnswered = mem.offer || null;
  ll.planStarted = mem.offer === 'started';
  ll.unproven = Boolean(a.state.user && a.state.user.contactUnproven);
  ll.needsCell = needsCell(a.state.user);
  const step = landlordStepFor({ ...ll, needsCell: false }); // where they go once the number is in
  if (step === 'offer' || step === 'done') await loadPlans(a);
}

/** GET /rentals/plans, kept on the state; plansFailed when it can't be read (the offer says so). */
async function loadPlans(a) {
  const ll = a.state.ll;
  try {
    ll.plans = await a.api.rentals.plans();
    ll.plansFailed = false;
    if (offerFor(ll.plans, a.now()).kind === 'started') ll.planStarted = true;
  } catch (ex) {
    ll.plans = null;
    // 404: the server's plans are off; the app starts the plan.
    ll.plansFailed = !(ex && ex.status === 404);
  }
}

/** Where the landlord is now. */
export function landlordStep(a) {
  return landlordStepFor(a.state.ll || {});
}

/** An account without the Rentals side (a homeowner, a pro, a renter). */
export function needsRentalsSide(user) {
  if (!user) return false;
  const caps = Array.isArray(user.caps) ? user.caps : [];
  return user.role !== 'PROPERTY_MANAGER' && !caps.includes('PROPERTY_MANAGER');
}

/** Rentals added to an account that has none, as the app's "Add rentals" does (the server decides). */
export function addSideScreen(a) {
  const err = h('p.b-err', { role: 'alert' });
  const go = button('Add rentals to my account', { key: 'add-landlord' });
  go.addEventListener('click', async () => {
    err.textContent = '';
    go.busy(true, 'Adding…');
    try {
      try { await a.api.auth.addSide('PROPERTY_MANAGER'); } catch (ex) { if (!(ex && ex.status === 409)) throw ex; }
      await a.reloadAccount();
    } catch (ex) {
      go.busy(false);
      err.textContent = friendly(ex);
    }
  });
  const u = a.state.user || {};
  return screen('address', [
    h('h1.b-h1', 'You already have a NOHM account.'),
    h('p.b-sub', 'Add rentals to it and keep going. Your homes, jobs and everything else stay as they are.'),
    err,
    h('p.b-small', ['Signed in as ', h('b', u.email || prettyPhone(u.phone) || ''), ' · ', h('button.b-inline', { type: 'button', onClick: () => a.signOut() }, 'Sign out')]),
  ], [go]);
}

// ── The address (the first step after the account) ─────────────────────────────────────────────

export function addressScreen(a) {
  keyboardAware();
  const ll = a.state.ll || (a.state.ll = {});
  const err = h('p.b-err', { role: 'alert', id: 'll-err' });
  let chosen = ll.chosenPlace || null;
  const go = button('Add my rental', { key: 'add-rental', disabled: !chosen });

  const q = h('input.b-search', {
    type: 'text', id: 'f-address', name: 'address', placeholder: 'Start typing the address',
    autocomplete: 'street-address', enterKeyHint: 'search', autocapitalize: 'words', spellcheck: false,
    'aria-label': 'Rental address', 'aria-autocomplete': 'list', 'aria-controls': 'll-matches',
  });
  const results = h('div.b-matches.lp-matches', { id: 'll-matches', role: 'listbox', hidden: true });
  const search = h('div.b-searchwrap', [icon('pin', ''), q]);
  const picked = h('div.lp-picked', { hidden: !chosen });
  const unit = h('input', { type: 'text', id: 'f-unit', name: 'unit', autocomplete: 'address-line2', placeholder: 'Apt, unit or suite', maxLength: 20, value: ll.unit || '' });
  const unitField = h('label.b-field.lp-unit', { htmlFor: 'f-unit' }, [h('span.b-label', ['Unit ', h('span.lp-opt', '(optional)')]), unit]);

  function showPicked() {
    clear(picked);
    picked.hidden = !chosen;
    search.hidden = Boolean(chosen);
    go.disabled = !chosen;
    if (!chosen) return;
    picked.append(icon('pin'), h('span', [h('b', chosen.mainText || chosen.description), h('small', chosen.secondaryText || '')]),
      h('button.b-inline', { type: 'button', onClick: () => { chosen = null; ll.chosenPlace = null; showPicked(); q.value = ''; q.focus(); } }, 'Change'));
  }

  let timer = null;
  let seq = 0;
  q.addEventListener('input', () => {
    clearTimeout(timer);
    err.textContent = '';
    const text = q.value.trim();
    if (text.length < 4) { results.hidden = true; return; }
    timer = setTimeout(async () => {
      const mine = ++seq;
      try {
        const r = await a.api.places.autocomplete(text);
        if (mine !== seq) return;
        clear(results);
        results.hidden = false;
        for (const p of (r && r.predictions) || []) {
          results.append(h('button.b-match', { type: 'button', role: 'option', onClick: () => { chosen = p; ll.chosenPlace = p; results.hidden = true; showPicked(); } }, [icon('pin'), h('span', [h('b', p.mainText || p.description), h('small', p.secondaryText || '')])]));
        }
        if (!results.children.length) results.append(h('p.b-small.lp-nomatch', 'No match yet. Try the street number and name.'));
      } catch (ex) {
        if (mine === seq) err.textContent = friendly(ex);
      }
    }, 300);
  });

  go.addEventListener('click', async () => {
    if (!chosen) return;
    err.textContent = '';
    ll.unit = unit.value.trim();
    go.busy(true, 'Adding your rental…');
    try {
      const rental = await addRental(a, chosen, ll.unit);
      ll.rental = rental;
      ll.chosenPlace = null;
      remember(a, { rentalId: rental.id });
      countStep('rental_added');
      a.go(landlordStep(a));
    } catch (ex) {
      go.busy(false);
      err.textContent = ex && ex.inApp ? ex.message : friendly(ex);
    }
  });

  showPicked();
  return screen('address', [
    counter('address'),
    h('h1.b-h1', 'Add your rental. Free, takes 30 seconds.'),
    h('p.b-sub', 'Start with the address. You can add more rentals later.'),
    h('div.lp-form', [search, results, picked, unitField]),
    err,
  ], [go, skipSetup(a)]);
}

class InApp extends Error {
  constructor(msg) { super(msg); this.inApp = true; }
}

/**
 * The app's add-a-rental, step for step (landlord_add_property_screen):
 * the place's details, the address check, the building shell, then its
 * structure confirmed, which issues the Home ID. A unit makes it one unit
 * of a building (the app's multi-unit path with that one unit). Resolves
 * to the rental as GET /properties lists it.
 */
async function addRental(a, place, unitText) {
  const d = await a.api.places.details(place.placeId);
  if (!d || !d.placeId) throw new Error('That address didn’t come through. Pick it again from the list.');
  const check = await a.api.properties.checkType({ googlePlaceId: d.placeId, formattedAddress: d.formattedAddress, latitude: d.latitude, longitude: d.longitude });
  const c = (check && check.data) || check || {};
  if (c.existingProperty) {
    if (c.ownedBySelf && c.ownedAs === 'RENTAL' && c.existingPropertyId) return findRental(a, c.existingPropertyId);
    if (c.ownedBySelf) throw new InApp('This address is your home on NOHM. To rent it out, open the NOHM app: Rentals, then Add a rental.');
    throw new InApp('This address is already on NOHM under another account. Open the NOHM app to claim it, or try another address.');
  }
  const shellRes = await a.api.properties.shell({ googlePlaceId: d.placeId, formattedAddress: d.formattedAddress, latitude: d.latitude, longitude: d.longitude });
  const shell = (shellRes && shellRes.data) || shellRes || {};
  if (!shell.id) throw new Error('That didn’t go through. Try again.');
  if (shell.hin) return findRental(a, shell.id);
  const unitLabel = String(unitText || '').trim();
  const res = unitLabel
    ? await a.api.properties.confirm(shell.id, 'MULTI', { unitLabels: [unitLabel], unitCount: 1, buildingType: 'Apartment' })
    : await a.api.properties.confirm(shell.id, 'SINGLE');
  const made = unitLabel ? ((res && res.properties) || [])[0] : res;
  return findRental(a, (made && (made.id || made.propertyId)) || shell.id);
}

/** The rental as the Rentals side lists it (the app reads the same list). */
async function findRental(a, id) {
  const list = await a.api.properties.list();
  const all = list && Array.isArray(list.properties) ? list.properties : Array.isArray(list) ? list : [];
  const p = all.find((x) => x.id === id);
  if (!p) throw new InApp('Your rental was added, but it isn’t on your Rentals list yet. Open the NOHM app to see it.');
  return p;
}

// ── Rent ────────────────────────────────────────────────────

export function rentScreen(a) {
  keyboardAware();
  const ll = a.state.ll;
  const now = rentOf(ll.planned) || {};
  const err = h('p.b-err', { role: 'alert' });
  const amount = h('input', { type: 'text', id: 'f-rent', name: 'rent', inputMode: 'decimal', autocomplete: 'off', placeholder: '1,450', enterKeyHint: 'next', value: now.rentCents ? String(now.rentCents / 100) : '' });
  const amountErr = h('span.b-err', { role: 'alert' });
  const due = h('select', { id: 'f-due', name: 'dueDay' }, Array.from({ length: 28 }, (_, i) => h('option', { value: String(i + 1), selected: (now.dueDay || 1) === i + 1 }, `The ${ordinal(i + 1)}`)));
  const dueErr = h('span.b-err', { role: 'alert' });
  const start = h('input', { type: 'date', id: 'f-start', name: 'startsOn', value: now.startsOn || '', min: '2000-01-01', max: '2100-12-31' });
  const startErr = h('span.b-err', { role: 'alert' });
  const go = button('Save rent', { key: 'save-rent', submit: true });

  async function save(e) {
    if (e) e.preventDefault();
    err.textContent = '';
    const r = rentInput({ amount: amount.value, dueDay: due.value, startsOn: start.value });
    amountErr.textContent = r.errors.amount || '';
    dueErr.textContent = r.errors.dueDay || '';
    startErr.textContent = r.errors.startsOn || '';
    if (!r.ok) {
      (r.errors.amount ? amount : r.errors.startsOn ? start : due).focus();
      return;
    }
    go.busy(true, 'Saving…');
    try {
      ll.planned = await a.api.rentals.setPlannedRent(ll.rental.id, r.body);
      // A listing already started (a landlord back to change the rent): it asks the same rent and date.
      if (ll.listing) {
        const saved = await a.api.rentals.saveListing(ll.rental.id, { rentCents: r.body.rentCents, availableOn: r.body.startsOn });
        if (saved && saved.id) ll.listing = saved;
      }
      countStep('rent_set');
      a.go(landlordStep(a));
    } catch (ex) {
      go.busy(false);
      err.textContent = friendly(ex);
    }
  }

  const form = h('form.lp-form', { id: 'rent-form', noValidate: true, onSubmit: save }, [
    h('label.b-field.lp-money', { htmlFor: 'f-rent' }, [h('span.b-label', 'Monthly rent'), h('span.lp-money-in', [h('span.lp-dollar', { 'aria-hidden': 'true' }, '$'), amount]), amountErr]),
    h('div.lp-two', [
      h('label.b-field', { htmlFor: 'f-due' }, [h('span.b-label', 'Due on'), due, dueErr]),
      h('label.b-field', { htmlFor: 'f-start' }, [h('span.b-label', 'Available from'), start, startErr]),
    ]),
    h('p.b-small', 'Rent starts the day it’s available. Your tenant sees both when you invite them.'),
  ]);
  const ios = !/android/i.test(navigator.userAgent);
  go.setAttribute('form', 'rent-form');
  return screen('rent', [
    counter('rent'),
    h('p.lp-in', [icon('check', 'lp-ic lp-ic-ok'), h('span', `${streetOf(ll.rental)} is in.`)]),
    h('h1.b-h1', 'Set the rent.'),
    h('p.b-sub', 'How much, when it’s due, and when it starts.'),
    form,
    err,
    // It's on the account already: whoever would rather go on in the app can, from here.
    h('div.lp-inapp', [h('p.b-small', 'Or finish in the NOHM app. Your rental is already there: sign in the same way.'), h('div.store-cta', [h('ul.store-cta__badges', (/Mobi|iPhone|Android/i.test(navigator.userAgent) ? [ios ? 'ios' : 'android'] : ['ios', 'android']).map((s) => badge(s, 'join-landlord-rent')))])]),
  ], [go, skipSetup(a)]);
}

// ── The phone, just before the server needs it ──────────────────────
// An account that has proven neither its phone nor its email (the server's
// contactUnproven) is refused a listing and a plan (403 VERIFY_PHONE_FIRST).
// With no phone at all it was asked before the rental (cellScreen); this is
// for a number on file that was never proven. Asked once, with the reason;
// a code to the email it signed up with does the same. "Skip for now" as
// on every step.

export function verifyScreen(a) {
  const email = (a.state.user || {}).email;
  countOnce('verify_seen', (src, ad) => stepPing('verify_seen', src, ad));
  const { box, err, cta } = phoneProof(a, { send: 'Text me a code', email, skip: () => skipSetup(a), done: () => countStep('verify_done') });
  return screen('verify', [
    counter('verify'),
    h('p.lp-in', [icon('check', 'lp-ic lp-ic-ok'), h('span', `${streetOf(a.state.ll.rental)} and its rent are saved.`)]),
    h('h1.b-h1', 'Confirm your phone number.'),
    h('p.b-sub', 'We text you a code, once, before you start a listing or a plan, so renters know it’s really you.'),
    box,
    err,
  ], [cta]);
}

// ── The cell number, right after the account ───────────────────────
// Google, Apple, and a name and an email make an account with no phone
// (owner, 2026-12-30: phone numbers wanted). One screen before the rental,
// with no skip. The server saves a number only once its texted code is
// typed, as the phone sign-up does.

export function cellScreen(a) {
  const u = a.state.user || {};
  countOnce('cell_seen', (src, ad) => stepPing('cell_seen', src, ad));
  const { box, err, cta } = phoneProof(a, {
    send: 'Continue',
    done: () => countStep('cell_done'),
    // A server without the route can't save a number: on to the rental, never stuck here.
    refused: (ex) => {
      if (ex.status !== 404) return false;
      a.state.ll.needsCell = false;
      a.go(landlordStep(a));
      return true;
    },
  });
  return screen('cell', [
    h('h1.b-h1', 'What’s your cell number?'),
    h('p.b-sub', 'So we can reach you fast about your rentals.'),
    box,
    err,
    h('p.b-small', ['Signed in as ', h('b', u.email || ''), ' · ', h('button.b-inline', { type: 'button', onClick: () => a.signOut() }, 'Sign out')]),
  ], [cta]);
}

/**
 * The number, then the code texted to it, for the two screens above:
 * { box, err, cta }. `email`: a code there does the same. `skip`: makes the
 * way past, when there is one. `done`: the step counted once it is proven.
 * `refused(ex)`: true when the screen took care of a failed send.
 */
function phoneProof(a, { send: sendLabel, email = null, skip = () => null, done, refused = () => false }) {
  keyboardAware();
  const box = h('div');
  const cta = h('div.lp-cta-in');
  const err = h('p.b-err', { role: 'alert' });
  let to = null; // the number, or 'email', the code went to

  // The server's own words here, a 429's too: they say when to try again.
  async function act(btn, busy, fn) {
    err.textContent = '';
    btn.busy(true, busy);
    try { await fn(); } catch (ex) { if (!refused(ex)) err.textContent = ex.message || friendly(ex); } finally { btn.busy(false); }
  }
  const proven = (res) => {
    a.state.user = { ...a.state.user, ...((res && res.user) || {}), contactUnproven: false };
    a.state.ll.unproven = false;
    a.state.ll.needsCell = false;
    done();
    a.go(landlordStep(a));
  };
  const send = (where) => (where === 'email' ? a.api.auth.sendEmailProof() : a.api.auth.sendPhoneProof(where));

  function askWhere() {
    const phone = field({ label: 'Mobile number', name: 'phone', type: 'tel', autocomplete: 'tel', inputmode: 'tel', hint: SMS_CONSENT, value: to && to !== 'email' ? prettyPhone(to) : '' });
    const go = button(sendLabel, { key: 'verify-send', submit: true });
    go.setAttribute('form', 'verify-form');
    const submit = (e) => {
      e.preventDefault();
      const e164 = toE164US(phone.value);
      phone.setError(e164 ? '' : 'Enter a US mobile number.');
      if (!e164) return phone.input.focus();
      act(go, 'Sending…', async () => { await send(e164); to = e164; askCode(); });
    };
    const byEmail = email ? button('Email me a code instead', { kind: 'sec', key: 'verify-email', onClick: () => act(byEmail, 'Sending…', async () => { await send('email'); to = 'email'; askCode(); }) }) : null;
    clear(box).append(h('form.lp-form', { id: 'verify-form', noValidate: true, onSubmit: submit }, [phone.el]));
    clear(cta).append(...[go, byEmail, skip()].filter(Boolean));
  }

  function askCode() {
    err.textContent = '';
    const mail = to === 'email';
    const code = field({ label: mail ? 'Code from the email' : `Code we texted ${prettyPhone(to)}`, name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6 });
    const go = button('Continue', { key: 'verify-check', submit: true });
    go.setAttribute('form', 'verify-form');
    const submit = (e) => {
      e.preventDefault();
      const typed = code.value.trim();
      code.setError(/^\d{4,6}$/.test(typed) ? '' : 'Enter the code.');
      if (!/^\d{4,6}$/.test(typed)) return code.input.focus();
      act(go, 'Checking…', async () => proven(await (mail ? a.api.auth.checkEmailProof(typed) : a.api.auth.checkPhoneProof(to, typed))));
    };
    const again = h('button.b-link', { type: 'button', dataset: { key: 'verify-again' }, onClick: async () => {
      err.textContent = '';
      code.input.value = '';
      code.setError('');
      try { await send(to); a.toast('Sent another code.'); } catch (ex) { err.textContent = ex.message; }
    } }, 'Send a new code');
    clear(box).append(h('form.lp-form', { id: 'verify-form', noValidate: true, onSubmit: submit }, [
      mail ? h('p.b-line', ['We emailed a code to ', h('b', email), '. Not there? Check your spam or junk folder.']) : null,
      code.el,
    ]), again, h('button.b-link', { type: 'button', dataset: { key: 'verify-change' }, onClick: () => { err.textContent = ''; askWhere(); } }, mail ? 'Use my cell instead' : 'Change my number'));
    clear(cta).append(...[go, skip()].filter(Boolean));
    setTimeout(() => code.input.focus(), 0);
  }

  askWhere();
  return { box, err, cta };
}

/** A step the server refused for want of a proven phone (an account proven nowhere, whatever the page thought): to the phone. */
function needsPhone(a, ex) {
  if (!ex || ex.code !== 'VERIFY_PHONE_FIRST') return false;
  a.state.ll.unproven = true;
  a.go('verify');
  return true;
}

// ── Details (the listing the app keeps for the rental) ──────

const PLACEHOLDER = 'Example: Bright 3-bedroom brick home on a quiet street. New floors, central heat and air, washer and dryer hookups, fenced backyard. 5 minutes to downtown.';

/** A select with a "Choose" first option and the value it had. */
function choice(id, name, values, words, selected) {
  return h('select', { id, name }, [
    h('option', { value: '', selected: selected == null, disabled: true }, 'Choose'),
    ...values.map((v) => h('option', { value: String(v), selected: selected === v }, words(v))),
  ]);
}

export function detailsScreen(a) {
  keyboardAware();
  const ll = a.state.ll;
  const l = ll.listing || {};
  const beds = choice('f-beds', 'beds', BEDS, bedsWords, l.beds ?? null);
  const baths = choice('f-baths', 'baths', BATHS, bathsWords, l.baths ?? null);
  const err = h('p.b-err', { role: 'alert' });
  const bedsErr = h('span.b-err', { role: 'alert' });
  const bathsErr = h('span.b-err', { role: 'alert' });
  const sqftErr = h('span.b-err', { role: 'alert' });
  const descErr = h('span.b-err', { role: 'alert' });
  const sqft = h('input', { type: 'text', id: 'f-sqft', name: 'sqft', inputMode: 'numeric', autocomplete: 'off', placeholder: '1,200', value: l.sqft ? String(l.sqft) : '' });
  const desc = h('textarea', { id: 'f-desc', name: 'description', rows: 5, maxLength: DESCRIPTION_MAX, placeholder: PLACEHOLDER, autocapitalize: 'sentences', value: l.description || '' });
  const count = h('span.lp-counter', { 'aria-live': 'polite' });
  const tally = () => {
    const n = desc.value.trim().length;
    count.textContent = n < DESCRIPTION_MIN ? `${n} / ${DESCRIPTION_MAX} · at least ${DESCRIPTION_MIN}` : `${n} / ${DESCRIPTION_MAX}`;
    count.classList.toggle('ok', n >= DESCRIPTION_MIN);
  };
  desc.addEventListener('input', tally);
  tally();

  // Photos: optional, added to the listing once it's saved (one per request, as the app does).
  const files = [];
  const thumbs = h('div.lp-thumbs');
  const picker = h('input', { type: 'file', id: 'f-photos', accept: 'image/*', multiple: true, hidden: true });
  const have = Array.isArray(l.photos) ? l.photos.length : 0;
  const addBtn = h('button.lp-addphoto', { type: 'button', onClick: () => picker.click() }, [icon('camera'), h('span', [h('b', have ? `Add more photos (${have} saved)` : 'Add photos'), h('small', 'Optional. You can add them in the app too.')])]);
  picker.addEventListener('change', () => {
    for (const f of picker.files || []) {
      if (files.length >= 10) break;
      files.push(f);
      thumbs.append(h('div.lp-thumb', [h('img', { src: URL.createObjectURL(f), alt: '' })]));
    }
    picker.value = '';
  });

  const go = button('Save details', { key: 'save-details' });
  go.addEventListener('click', async () => {
    err.textContent = '';
    const r = detailsInput({ beds: beds.value, baths: baths.value, sqft: sqft.value, description: desc.value });
    bedsErr.textContent = r.errors.beds || '';
    bathsErr.textContent = r.errors.baths || '';
    sqftErr.textContent = r.errors.sqft || '';
    descErr.textContent = r.errors.description || '';
    if (!r.ok) {
      const first = r.errors.beds ? beds : r.errors.baths ? baths : r.errors.sqft ? sqft : desc;
      first.scrollIntoView({ block: 'center' });
      first.focus();
      return;
    }
    const rent = rentOf(ll.planned);
    go.busy(true, 'Saving…');
    try {
      const saved = await a.api.rentals.saveListing(ll.rental.id, listingBody(r.body, rent));
      ll.listing = saved && saved.id ? saved : { ...l, ...r.body };
      countStep('details_set');
      // The photos, one at a time; one that fails is said, the rest still go.
      // Each is made a JPEG of a sensible size first, as /book does: the server
      // takes JPG, PNG and WebP up to 10 MB, and a phone's own can be neither.
      let n = 0;
      ll.photosFailed = photosFailedWords(await uploadEach(files, async (f) => {
        n += 1;
        go.busy(true, `Adding photo ${n} of ${files.length}…`);
        const withPhoto = await a.api.rentals.addListingPhoto(ll.listing.id, await preparePhoto(f));
        if (withPhoto && withPhoto.id) ll.listing = withPhoto;
      }));
      a.go('payoff');
    } catch (ex) {
      if (needsPhone(a, ex)) return;
      go.busy(false);
      err.textContent = friendly(ex);
    }
  });

  return screen('details', [
    counter('details'),
    h('h1.b-h1', 'Describe the place.'),
    h('p.b-sub', 'This starts your listing. It stays private until you publish it in the app.'),
    h('div.lp-form', [
      h('div.lp-two', [
        h('label.b-field', { htmlFor: 'f-beds' }, [h('span.b-label', 'Bedrooms'), beds, bedsErr]),
        h('label.b-field', { htmlFor: 'f-baths' }, [h('span.b-label', 'Bathrooms'), baths, bathsErr]),
      ]),
      h('label.b-field', { htmlFor: 'f-sqft' }, [h('span.b-label', ['Square feet ', h('span.lp-opt', '(optional)')]), sqft, sqftErr]),
      h('label.b-field', { htmlFor: 'f-desc' }, [h('span.b-label', 'Description'), desc, h('span.lp-desc-foot', [h('span.b-hint', 'What a renter should know: rooms, updates, yard, parking.'), count]), descErr]),
      h('div.b-field', [addBtn, picker, thumbs]),
    ]),
    err,
  ], [go, skipSetup(a)]);
}

// ── The payoff: what NOHM already knows ─────────────────────────────

export function payoffScreen(a) {
  const ll = a.state.ll;
  const p = ll.rental;
  const rent = rentOf(ll.planned) || {};
  const l = ll.listing || {};
  const facts = [
    rent.rentCents ? `${dollars(rent.rentCents)} a month, due the ${ordinal(rent.dueDay || 1)}` : null,
    l.beds != null && l.baths != null ? `${bedsWords(l.beds)} · ${bathsWords(l.baths)}${l.sqft ? ` · ${Number(l.sqft).toLocaleString('en-US')} sq ft` : ''}` : null,
    rent.startsOn ? `Available ${ymdWords(rent.startsOn)}` : null,
  ].filter(Boolean);

  const value = h('div.lp-know', { hidden: true, dataset: { know: 'value' } });
  const law = h('div.lp-know', { hidden: true, dataset: { know: 'law' } });
  const loading = h('p.b-small.lp-loading', 'Looking it up…');

  // Only what the server really returns; a piece it doesn't have is left out.
  const code = stateCodeOf(p);
  Promise.allSettled([a.api.rentals.portfolioValue(), code ? a.api.rentals.lawState(code) : Promise.resolve(null)]).then(([pv, ls]) => {
    loading.remove();
    const v = pv.status === 'fulfilled' ? valueFor(pv.value, p.id) : null;
    if (v) {
      value.hidden = false;
      value.append(h('div.lp-know-head', [icon('home'), h('span', 'Estimated value')]), h('p.lp-big', `About ${roughDollars(v.cents)}`), h('p.b-small', 'An estimate, not an appraisal. Change it any time in the app.'));
    }
    const rules = ls.status === 'fulfilled' ? lawHighlights(ls.value) : null;
    if (rules) {
      law.hidden = false;
      law.append(h('div.lp-know-head', [icon('scale'), h('span', `${rules.name} landlord rules`)]),
        h('dl.lp-rules', rules.rows.flatMap((r) => [h('dt', r.label), h('dd', r.value)])),
        h('p.b-small', `${rules.disclaimer} The full rules are in the app.`));
    }
  });

  const go = button('Continue', { key: 'payoff-next', onClick: () => a.go(landlordStep(a)) });
  return screen('payoff', [
    counter('payoff', { done: true }),
    h('h1.b-h1', `${streetOf(p)} is in.`),
    h('p.b-sub', 'Here’s what NOHM already knows about it.'),
    h('div.lp-summary', [icon('check', 'lp-ic lp-ic-ok'), h('div', [h('b', streetOf(p)), ...facts.map((f) => h('span', f))])]),
    ll.photosFailed ? h('p.b-err', { role: 'alert', dataset: { key: 'photos-failed' } }, ll.photosFailed) : null,
    loading,
    value,
    law,
  ], [go]);
}

// ── The free week ──────────────────────────────────────────

export function offerScreen(a) {
  const ll = a.state.ll;
  const wrap = h('div');
  const cta = h('div.lp-cta-in');

  const draw = async () => {
    clear(wrap);
    clear(cta);
    if (ll.plans === undefined) {
      wrap.append(counter('offer'), h('p.b-loading', 'Loading your free week…'));
      await loadPlans(a);
      return draw();
    }
    if (ll.plansFailed) {
      wrap.append(counter('offer'), h('h1.b-h1', 'Your free week is a tap away.'), h('p.b-sub', 'We couldn’t load it just now. Your rental and rent are saved.'));
      cta.append(button('Try again', { key: 'offer-retry', onClick: () => { ll.plans = undefined; ll.plansFailed = false; draw(); } }),
        h('button.b-link', { type: 'button', onClick: () => answer(a, 'later') }, 'Skip for now'));
      return;
    }
    const offer = offerFor(ll.plans, a.now());
    if (offer.kind === 'started') { answer(a, 'started'); return; }
    if (offer.kind === 'none') { answer(a, 'none'); return; }
    countStep('offer_seen');
    if (offer.kind === 'app') {
      wrap.append(counter('offer'), h('h1.b-h1', 'Start rent collection in the app.'), h('p.b-sub', 'Your plan starts in the NOHM app, where your rental and rent are already saved.'));
      cta.append(button('Continue', { key: 'offer-app', onClick: () => answer(a, 'app') }));
      return;
    }
    const rent = rentOf(ll.planned) || {};
    const w = offerWords(offer, { now: a.now(), dueDay: rent.dueDay, startsOn: rent.startsOn });
    ll.offer = offer;
    wrap.append(
      counter('offer'),
      h('p.lp-eyebrow', 'Your free week'),
      h('h1.b-h1', w.title),
      h('p.b-sub.lp-offer-sub', [h('b', w.until), ' ', w.then]),
      h('ul.lp-proof', [h('li', [icon('bank'), h('span', 'Rent goes straight to your bank, with reminders sent for you.')])]),
      w.founding ? h('p.b-small', w.founding) : null,
      h('p.b-small', 'Rent paid by bank has a $7 fee per payment, paid by your tenant unless you choose to cover it.'),
    );
    const start = button('Start my free week', { key: 'offer-start' });
    // Monthly with its free week, or the year paid today (when the server offers it).
    if (offer.yearly) {
      const y = yearlyWords(offer.yearly);
      const pick = (yearly, title, sub) => h('button.b-choice.lp-plan', { type: 'button', role: 'radio', 'aria-checked': 'false', dataset: { plan: yearly ? 'yearly' : 'monthly' }, onClick: () => choose(yearly) }, [h('span', [h('b', title), h('small', sub)])]);
      const monthly = pick(false, 'Pay by the month', `First 7 days free, then ${dollars(offer.priceCents)} a month.`);
      const yearly = pick(true, y.name, y.line);
      const choose = (on) => {
        ll.yearly = on;
        for (const [b, is] of [[monthly, !on], [yearly, on]]) { b.classList.toggle('on', is); b.setAttribute('aria-checked', String(is)); }
        start.textContent = on ? 'Continue with the year' : 'Start my free week';
      };
      wrap.append(h('div.b-choices', { role: 'radiogroup', 'aria-label': 'How to pay' }, [monthly, yearly]));
      choose(ll.yearly === true);
    } else ll.yearly = false;
    start.addEventListener('click', async () => {
      start.busy(true);
      const cfg = await a.webConfig();
      if (cfg && cfg.stripePublishableKey) return a.go('checkout');
      // No card form on the web right now: the plan starts in the app; nothing is bought here.
      answer(a, 'app');
    });
    cta.append(start, h('button.b-link', { type: 'button', dataset: { key: 'offer-later' }, onClick: () => answer(a, 'later') }, 'Not now'));
  };
  draw();
  return screen('offer', [wrap], [cta]);
}

/** The free week answered: 'later' (Not now), 'app' (start it in the app), 'none' or 'started'. */
function answer(a, how) {
  const ll = a.state.ll;
  ll.offerAnswered = how;
  if (how === 'started') ll.planStarted = true;
  remember(a, { offer: how });
  a.go('done');
}

/**
 * The free week started on the web: the rental card (Stripe's card form,
 * the same SetupIntent the app's card sheet confirms, `?for=rentals`),
 * the plan's terms agreed to, then POST /rentals/plans putting the rental
 * on the plan, the way the app's plan picker does on Android. The server
 * starts the plan with its 7-day free week; nothing is charged today.
 */
export function checkoutScreen(a) {
  keyboardAware();
  const ll = a.state.ll;
  const offer = ll.offer;
  if (!offer || offer.kind !== 'trial') { queueMicrotask(() => a.go('offer')); return h('div'); }
  const rent = rentOf(ll.planned) || {};
  const w = offerWords(offer, { now: a.now(), dueDay: rent.dueDay, startsOn: rent.startsOn });
  // The year paid today instead of the free week (the landlord's pick on the offer).
  const year = ll.yearly === true && offer.yearly ? offer.yearly : null;
  const y = year ? yearlyWords(year) : null;
  const err = h('p.b-err', { role: 'alert' });
  const host = h('div.b-cardhost.lp-cardhost', { id: 'card-host' });
  const agree = h('input', { type: 'checkbox', id: 'f-agree', name: 'agree' });
  const terms = h('details.lp-terms', [h('summary', 'Read the NOHM Rental plan terms'), h('ul', (year ? year.termsLines : offer.termsLines).map((t) => h('li', t)))]);
  const go = button(y ? y.button : 'Start my free week', { key: 'checkout-start', disabled: true });
  const hasCard = Boolean(ll.plans && ll.plans.hasRentalCard);
  let form = null;
  const ready = () => { go.disabled = !((hasCard || (form && form.complete)) && agree.checked); };
  agree.addEventListener('change', ready);
  a.onLeave(() => { if (form) form.destroy(); });

  if (!hasCard) {
    a.webConfig().then(async (cfg) => {
      if (!cfg.stripePublishableKey) { err.textContent = CARD_UNAVAILABLE; return; }
      try {
        const u = a.state.user || {};
        form = await mountCardForm({ host, publishableKey: cfg.stripePublishableKey, api: a.api, forWhat: 'rentals', name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || undefined });
        form.onChange(({ error }) => { err.textContent = error || ''; ready(); });
      } catch (ex) {
        err.textContent = friendly(ex);
      }
    });
  }

  go.addEventListener('click', async () => {
    err.textContent = '';
    go.busy(true, year ? 'Starting your plan…' : 'Starting your free week…');
    try {
      if (!hasCard && !(ll.plans && ll.plans.hasRentalCard)) {
        await form.confirm();
        ll.plans = { ...(ll.plans || {}), hasRentalCard: true };
      }
      const changes = [{ propertyId: ll.rental.id, plan: 'FINANCIAL' }];
      const preview = await a.api.rentals.planPreview(changes);
      const total = preview && preview.after ? preview.after.monthlyTotalCents : offer.priceCents;
      const res = await a.api.rentals.enroll(year
        ? { changes, expectedMonthlyTotalCents: total, agreed: true, termsVersion: year.termsVersion, yearly: true, expectedYearlyCents: year.cents }
        : { changes, expectedMonthlyTotalCents: total, agreed: true, termsVersion: offer.termsVersion });
      if (!planStartedBy(res)) throw new Error('Your plan didn’t start. Try again, or start it in the app.');
      ll.plans = res;
      countStep('offer_started');
      answer(a, 'started');
    } catch (ex) {
      if (needsPhone(a, ex)) return;
      go.busy(false);
      ready();
      err.textContent = friendly(ex);
    }
  });

  return screen('checkout', [
    counter('checkout'),
    h('h1.b-h1', year ? 'Start your yearly plan.' : 'Start your free week.'),
    h('p.b-sub', year ? y.line : w.charge),
    h('dl.lp-bill', year
      ? [h('dt', 'Today'), h('dd', dollars(year.cents)), h('dt', 'Then each year'), h('dd', dollars(year.cents))]
      : [h('dt', 'Today'), h('dd', '$0'), h('dt', `From ${shortDate(offer.trialEnds)}`), h('dd', `${dollars(offer.priceCents)}/mo`)]),
    h('p.b-small', year ? y.cancel : offer.locked ? 'Founding price, locked for 24 months. Cancel anytime in the app.' : 'Cancel anytime in the app.'),
    hasCard ? h('p.b-line', 'Your rental card is on file.') : h('div.b-field.lp-card', [h('span.b-label', 'Card'), host]),
    terms,
    h('label.b-check', { htmlFor: 'f-agree' }, [agree, h('span', ['I agree to the NOHM Rental plan terms.', h('small', 'Cancel any time in the app, in Fees & billing.')])]),
    err,
    trustMarks({ webConfig: a.webConfig, card: true }),
  ], [go, h('button.b-link', { type: 'button', onClick: () => answer(a, 'later') }, 'Not now')]);
}

// ── Done, and the app for the rest ──────────────────────────

function badge(store, from) {
  const ios = store === 'ios';
  return h('li', [h(`a.store-badge.store-badge--${ios ? 'app-store' : 'google-play'}`, { href: `/get/?to=${store}&from=${from}`, 'aria-label': ios ? 'Download NOHM on the App Store' : 'Get NOHM on Google Play' }, [
    h('img', { src: ios ? '/img/badges/app-store.svg' : '/img/badges/google-play.png', width: ios ? 144 : 161, height: 48, alt: '' }),
  ])]);
}

export function doneScreen(a) {
  const u = a.state.user || {};
  const ll = a.state.ll || {};
  const android = /android/i.test(navigator.userAgent);
  const stores = android ? ['android', 'ios'] : ['ios', 'android'];
  const rent = rentOf(ll.planned);
  const started = Boolean(ll.planStarted);
  const later = !started && (ll.offerAnswered === 'later' || ll.offerAnswered === 'app');
  // Skipped part way: the account is ready, but the setup's end isn't counted.
  const skipped = Boolean(ll.skipped) && landlordStep(a) !== 'done';
  if (!skipped && !a.state.doneCounted) { a.state.doneCounted = true; countStep('done'); }
  const did = (title, sub) => h('li.done', [h('span.lp-tick', icon('check')), h('span', [h('b', title), sub ? h('small', sub) : null])]);
  const todo = (title, sub) => h('li', [h('span.lp-tick'), h('span', [h('b', title), sub ? h('small', sub) : null])]);
  return screen('done', [
    skipped ? null : counter('offer', { done: true }),
    h('h1.b-h1', skipped ? 'Your account is ready.' : 'You’re set up.'),
    h('p.b-sub', skipped ? 'Set up your rental any time, in the app or here.' : ll.rental ? `${streetOf(ll.rental)} is on NOHM. Three more steps in the app and rent comes to your bank.` : 'Your NOHM landlord account is ready.'),
    skipped ? button('Continue setting up here', { kind: 'sec', key: 'resume-setup', onClick: () => { ll.skipped = false; a.go(landlordStep(a)); } }) : null,
    h('ul.lp-checklist.lp-did', [
      ll.rental ? null : did('Account created'),
      ll.rental ? did('Rental added', streetOf(ll.rental)) : null,
      rent ? did('Rent set', `${dollars(rent.rentCents)} a month, due the ${ordinal(rent.dueDay)}`) : null,
      ll.listing ? did('Details saved', 'Your listing, as a draft') : null,
      started && ll.plans && ll.plans.yearly && ll.plans.yearly.on ? did('Yearly plan started', ll.plans.yearly.paidCents ? `${dollars(ll.plans.yearly.paidCents)} a year` : null)
        : started ? did('Free week started', ll.offer && ll.offer.trialEnds ? `Free until ${shortDate(ll.offer.trialEnds)}` : null) : null,
    ]),
    h('h2.lp-h2', 'Next, in the app'),
    h('ul.lp-checklist', [
      ll.rental ? null : todo('Add your rental', 'Just the address to start'),
      todo('Invite your tenant', 'They get a text and join in a minute'),
      todo('Connect your bank', 'Where your rent goes'),
      todo('Turn on rent collection', later ? 'Start your free week there' : null),
    ]),
    quickQuestions(),
    h('p.b-small', ['On a computer? Sign in at ', h('a', { href: '/get/?to=business&from=join-landlord' }, 'business.nohm.app'), '.']),
    h('p.b-small', ['Signed in as ', h('b', u.email || prettyPhone(u.phone) || ''), ' · ', h('button.b-inline', { type: 'button', onClick: () => a.signOut() }, 'Sign out')]),
  ], [
    h('p.lp-cta-note', [h('b', 'Finish in the NOHM app.'), ' Sign in with the same account.']),
    h('div.store-cta.store-cta--center', [h('ul.store-cta__badges', stores.map((s) => badge(s, 'join-landlord')))]),
  ]);
}
