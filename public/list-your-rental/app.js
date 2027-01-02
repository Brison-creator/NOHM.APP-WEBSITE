// /list-your-rental: a landlord lists a rental from the web. An address and
// one button; then the NOHM account (nohm/account.js, the same sign-up as
// /join); then the home, its costs, photos, what it has, the description,
// who can apply, a preview, Publish, and the link to share.
//
// The server holds the truth: the rental (GET /properties), its one open
// listing and its criteria. What's typed is kept as lib/draft.js says. The
// address bar's #rental/step is where the landlord is, so a reload and the
// phone's Back both land right; a # is never sent to a server.

import { createSession } from '../nohm/session.js';
import { createHttp, serverTrouble } from '../nohm/http.js';
import { createApi, apiBaseFor } from '../nohm/api.js';
import { createWebConfig } from '../nohm/web-config.js';
import { createAppleSwitch, takeAppleReturn, finishApple } from '../nohm/apple.js';
import { newToNohm, cameToSignIn } from '../nohm/social.js';
import { h, clear } from '../nohm/dom.js';
import { clearPending, accountStoppedScreen } from '../nohm/account.js';
import { needsRentalsSide } from '../join/ui/landlord-screens.js';
import { isConfirmed } from '../join/lib/landlord.js';
import { createListingApi, criteriaOrNone } from './lib/api.js';
import { createDraft, START_KEY, readKept, keep, forgetAll } from './lib/draft.js';
import { stepsFor, stepOpen, nextStep, readOptions, startingFrom } from './lib/facts.js';
import { listOf } from './lib/rental.js';
import * as setup from './ui/setup.js';
import * as steps from './ui/steps.js';
import { shareScreen } from './ui/share.js';
import { screen, errLine, actionButton, friendly, keyboardAware } from './ui/parts.js';

const config = window.NOHM_BOOK;
const root = document.getElementById('list');
const toastEl = document.getElementById('list-toast');
const store = window.localStorage;

const session = createSession(store, { deviceName: navigator.userAgent.slice(0, 80) });
const apiBase = apiBaseFor(location.hostname, location.search, config.apiBase);
const http = createHttp({ baseUrl: apiBase, session, onAccountStop: (err) => a.accountStopped(err), context: 'rentals' });
const api = createApi(http, session);

const SETUP = { start: setup.startScreen, account: setup.signupScreen, side: setup.sideScreen, pick: setup.pickScreen, address: setup.addressScreen, card: setup.cardScreen, prove: setup.proveScreen, retry: retryScreen, share: shareScreen };
const STEP = { home: steps.homeStep, costs: steps.costsStep, photos: steps.photosStep, amenities: steps.amenitiesStep, about: steps.aboutStep, renters: steps.rentersStep, preview: steps.previewStep };

/** A route or switch this server doesn't have answers 404: null. */
const soft = (p) => p.catch((ex) => { if (ex && ex.status === 404) return null; throw ex; });
const fresh = () => ({ user: null, rentals: [], adding: null });

const a = {
  config,
  apiBase,
  api,
  session,
  listings: createListingApi(http),
  webConfig: createWebConfig(api),
  appleOn: createAppleSwitch(api),
  state: fresh(),
  start: readKept(store, START_KEY) || { address: '' },
  at: 'start',
  leave: [],
  rental: null,
  draft: null,
  options: null,
  criteria: null,
  steps: [],

  now: () => new Date(),
  canGoBack: () => false,
  back() {},
  quickSignup: () => api.features().then((f) => Boolean(f && f.landlordQuickSignup === true), (ex) => (ex && ex.status === 404 ? false : null)),
  onLeave(fn) { this.leave.push(fn); },
  toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastEl.t);
    toastEl.t = setTimeout(() => { toastEl.hidden = true; }, 4000);
  },
  async run(fn, errEl, okMsg) {
    try {
      errEl.textContent = '';
      await fn();
      if (okMsg) this.toast(okMsg);
    } catch (ex) { errEl.textContent = ex.message || 'Something went wrong.'; }
  },

  /** The address typed before the account (and while adding a rental), in this browser until it's a rental. */
  setStart(address, place = null) {
    this.start = place ? { address, place } : { address };
    keep(store, START_KEY, address ? this.start : null);
  },

  // ── Moving around ────────────────────────────────────────────────
  show(at) {
    this.at = at;
    // A step of its own for the phone's Back.
    const hash = STEP[at] || at === 'share' ? `#${this.rental.id}/${at}` : at === 'start' ? '' : `#${at}`;
    if (hash !== location.hash) history.pushState(null, '', `${location.pathname}${location.search}${hash}`);
    render();
  },
  openStep(at) { this.show(at); },
  nextFrom(key) { const i = this.steps.findIndex(([k]) => k === key); this.openStep(this.steps[i + 1][0]); },
  backFrom(key) {
    const i = this.steps.findIndex(([k]) => k === key);
    if (i > 0) return this.openStep(this.steps[i - 1][0]);
    return this.restart({ pick: true }).catch((ex) => this.toast(friendly(ex)));
  },

  // ── The rental and its listing ───────────────────────────────────
  get live() { return Boolean(this.draft && this.draft.listing && this.draft.listing.status === 'LISTED'); },
  /** What the forms show: the draft over what the last listing said. */
  get values() {
    const out = { ...this.draft.values };
    for (const [k, v] of Object.entries(this.offered)) if (out[k] == null || out[k].length === 0) out[k] = v;
    return out;
  },
  /** An answer given here stands, an emptied one too: no longer offered. */
  given(body) { for (const k of Object.keys(body)) delete this.offered[k]; this.draft.set(body); },
  listingOf: (id) => a.listings.forRental(id).then((r) => (r && r.listing) || null),

  async openRental(rental, at = null) {
    const [found, criteria, options, planned] = await Promise.all([
      this.listings.forRental(rental.id),
      criteriaOrNone(this.listings, api.features, rental.id),
      this.options || soft(this.listings.options()).then(readOptions),
      api.rentals.plannedRent(rental.id).catch(() => null),
    ]);
    if (this.rental && this.rental.id !== rental.id) { this.photoQueue = []; this.aboutTyped = null; }
    this.rental = rental;
    this.criteria = criteria;
    this.options = options;
    this.steps = stepsFor({ options, criteria });
    const listing = found.listing || null;
    const offered = startingFrom({ lastLeased: found.lastLeased, planned });
    // A draft already has its facts; only what it still lacks is offered.
    this.offered = !listing ? offered : listing.status === 'DRAFT' ? { description: offered.description, amenities: offered.amenities } : {};
    for (const k of Object.keys(this.offered)) if (this.offered[k] == null) delete this.offered[k];
    this.draft = createDraft({
      store, key: `nohm.list.draft.${this.state.user.id}.${rental.id}`, listing,
      create: (body) => this.listings.create(rental.id, body),
      update: (id, body) => this.listings.update(id, body),
      onStatus: (s) => { if (this.onSaveState) this.onSaveState(s); },
    });
    // Nothing saves until the account is proven: the code first, then the step they came for.
    if (this.state.user.contactUnproven && !this.live) { this.proveFrom = at; return this.show('prove'); }
    // Left by a save that failed last time: sent now, and again with every step.
    if (this.draft.waiting && !this.live) this.save({ quiet: true }).catch(() => {});
    if (at === 'share' ? this.live : at && stepOpen(at, this.draft.values, this.steps)) return this.show(at);
    if (this.live) return this.show('share');
    return this.show(nextStep(this.draft.values, this.steps, { criteria }));
  },
  /** `quiet`: a save nobody tapped for. It never moves them off what they're typing. */
  async save({ quiet = false } = {}) {
    try { return await this.draft.flush(); } catch (ex) { if (!quiet) this.toProve(ex); throw ex; }
  },
  /** The server wants the account proven first: to the code, then back here. True when it does. */
  toProve(ex) {
    if (!ex || ex.code !== 'VERIFY_PHONE_FIRST') return false;
    this.proveFrom = this.at === 'prove' ? this.proveFrom : this.at;
    if (this.at !== 'prove') this.show('prove');
    return true;
  },
  async proven() {
    const from = this.proveFrom;
    this.proveFrom = null;
    if (!this.rental) return this.restart();
    await this.openRental(this.rental, from);
  },
  /** A rental just made (or found again): the typed address has done its one job. */
  async added(rental) {
    this.setStart('');
    this.state.adding = null;
    this.state.rentals = [rental, ...this.state.rentals.filter((p) => p.id !== rental.id)];
    return this.openRental(rental);
  },
  async publish() {
    await this.save();
    let l;
    try {
      l = await this.listings.publish(this.draft.listing.id);
    } catch (ex) {
      if (this.toProve(ex)) return;
      if (ex.code === 'CRITERIA_REQUIRED' && this.steps.some(([k]) => k === 'renters')) { this.toast(ex.message); this.openStep('renters'); return; }
      throw ex;
    }
    this.draft.take(l);
    this.show('share');
  },
  async pause() {
    this.draft.take(await this.listings.pause(this.draft.listing.id));
    this.toast('Paused. Renters can’t see it.');
    this.show('preview');
  },

  // ── The account ──────────────────────────────────────────────────
  account: {
    async signedIn(res) {
      session.setTokens(res);
      clearPending(a.state);
      a.state.accountMode = null;
      await a.restart();
    },
    async google(idToken) {
      const res = await api.auth.googleSignin(idToken, 'PROPERTY_MANAGER');
      if (res.status === 'needs_signup') {
        newToNohm(a.state, 'google', { idToken: res.idToken || idToken, firstName: res.firstName, email: res.email });
        if (a.state.accountMode === 'google-phone' && !a.state.quickOff) return a.account.googleNew();
        render();
        return;
      }
      await a.account.signedIn(res);
    },
    /** A landlord's account from Google alone; a server without it asks for the phone. */
    async googleNew() {
      try {
        await a.account.signedIn(await api.auth.googleLandlordSignup(a.state.pendingGoogle.idToken));
      } catch (ex) {
        if (ex.status !== 404) { clearPending(a.state); throw ex; }
        a.state.quickOff = true;
        a.state.accountMode = 'google-phone';
        render();
      }
    },
  },
  accountStopped(err) {
    this.forget();
    this.state.stopMessage = err.message;
    render();
  },
  forget() {
    clearTimeout(this.saveTimer);
    Object.assign(this, { state: fresh(), rental: null, draft: null, criteria: null, photoQueue: [], aboutTyped: null, proveFrom: null });
  },
  async signOut() {
    try { await api.auth.logout(); } catch { /* fine */ }
    session.clear();
    forgetAll(store);
    this.start = { address: '' };
    this.forget();
    this.show('start');
  },

  /** Where this landlord goes now, from the server. `pick`: to their rentals, wherever they were. */
  async restart({ pick = false, hash = '' } = {}) {
    try {
      await this.load({ pick, hash });
    } catch (ex) {
      if (ex && ex.accountStop) return;
      if (!session.signedIn || !(serverTrouble(ex) || this.state.user)) {
        session.clear();
        this.state.accountMode = 'signin';
        this.show('account');
        return;
      }
      this.state.loadError = ex;
      this.at = 'retry';
      render();
    }
  },
  async load({ pick, hash }) {
    const me = await api.auth.me();
    this.state.user = (me && me.user) || me;
    if (needsRentalsSide(this.state.user)) return this.show('side');
    this.state.rentals = listOf(await api.properties.list()).filter((p) => isConfirmed(p) && !p.isRetired && !p.removesAt);
    const [id, at] = String(hash).replace(/^#/, '').split('/');
    const rental = !pick && at && this.state.rentals.find((p) => p.id === id);
    if (rental) return this.openRental(rental, at);
    // A reload on the code screen: still the code screen.
    if (!pick && id === 'prove' && this.state.user.contactUnproven && this.state.rentals.length === 1) return this.openRental(this.state.rentals[0]);
    if (!this.state.rentals.length) return this.show('address');
    return this.show('pick');
  },

  localPhotos: new Map(), // a photo's address on the server → this browser's copy
  photoQueue: [],
  photosChanged() {},
};

/** The server didn't answer: still signed in, nothing lost. */
function retryScreen() {
  const err = errLine();
  err.textContent = friendly(a.state.loadError);
  const hash = location.hash;
  return screen([h('h1.b-h1', 'NOHM is taking a moment.'), h('p.b-sub', 'Everything you saved is kept.'), err], [actionButton('Try again', { key: 'retry', err, fn: () => a.restart({ hash }) })]);
}

let drawn = null;
function render() {
  a.leave.splice(0).forEach((fn) => fn());
  a.onSaveState = null;
  clear(root);
  if (a.state.stopMessage) {
    root.append(accountStoppedScreen(a.state.stopMessage, { label: 'Sign in', onOk: () => { a.state.stopMessage = null; a.state.accountMode = 'signin'; a.show('account'); } }));
    root.dataset.step = 'signed-out';
    return;
  }
  root.append((STEP[a.at] || SETUP[a.at])(a));
  root.dataset.step = a.at;
  window.scrollTo({ top: 0, behavior: 'instant' });
  // A new screen is read from its title; the first one is left alone.
  const title = root.querySelector('.b-h1');
  if (drawn && drawn !== a.at && title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
  drawn = a.at;
}

/** The phone's Back and Forward. */
window.addEventListener('popstate', () => {
  const [id, at] = location.hash.replace(/^#/, '').split('/');
  const go = (to) => { a.at = to; render(); };
  if (!a.state.user) return go(id === 'account' ? 'account' : 'start');
  if (at && a.rental && a.rental.id === id) {
    const open = at === 'share' ? a.live : stepOpen(at, a.draft.values, a.steps);
    return open ? go(at) : a.openRental(a.rental);
  }
  if (at) return a.restart({ hash: location.hash });
  if (id === 'address' || (id === 'pick' && a.state.rentals.length)) return go(id);
  return a.restart({ pick: true });
});

// A photo on its way, or an answer the server doesn't have yet, is worth a word before the tab closes.
window.addEventListener('beforeunload', (e) => { if (a.uploading) e.preventDefault(); });

keyboardAware();
(async () => {
  // Back from Apple (nohm/apple.js), out of the address before anything else.
  const back = takeAppleReturn({ loc: location, hist: history, store: window.sessionStorage });
  a.appleOn(); // asked early, so the button is there when the account screen is
  if (back || session.signedIn) root.append(h('p.b-loading', 'Loading…'));
  const signedIn = (back && (await finishApple(a, back))) || session.signedIn;
  if (signedIn) { a.restart({ hash: location.hash }); return; }
  clear(root);
  const signin = cameToSignIn(location.search);
  if (signin) a.state.accountMode = 'signin';
  // A new person from Apple, or one who stopped there, goes on at the account.
  if (back) { a.show('account'); return; }
  a.at = signin || (location.hash === '#account' && a.start.address) ? 'account' : 'start';
  render();
})();
