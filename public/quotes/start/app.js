// /quotes/start: "Get 3 quotes free" on the web (owner, 2026-12-21). A
// homeowner picks the job and answers its questions before there is an
// account (ZipRecruiter's way: the work first), signs up as the app does
// (role HOMEOWNER), gives the home, and the server answers whether a pro
// near it quotes that job. Screens in ../ui/screens.js, rules in
// ../lib/quotes.js.
//
// What is kept in this browser: the job, its tapped answers and one key a
// visit (so a retry is the same request), and per account which request
// or ending this visit reached. No name, address or contact detail: the
// server keeps those.

import { createSession } from '../../nohm/session.js';
import { createHttp } from '../../nohm/http.js';
import { createApi, apiBaseFor } from '../../nohm/api.js';
import { createWebConfig } from '../../nohm/web-config.js';
import { h, clear, button } from '../../nohm/dom.js';
import { clearPending, signingUp, accountStoppedScreen } from '../../nohm/account.js';
import { categoryByKey, cleanDraft, needsHomeSide, quotesStepFor } from '../lib/quotes.js';
import * as ui from '../ui/screens.js';

const config = window.NOHM_BOOK;
const root = document.getElementById('quotes');
const toastEl = document.getElementById('quotes-toast');
const DRAFT_KEY = 'nohm.quotes.start';

const apiBase = apiBaseFor(location.hostname, location.search, config.apiBase);
const session = createSession(window.localStorage, { deviceName: navigator.userAgent.slice(0, 80) });
// The Home side is asking (X-NOHM-Context), as the app's is: an account
// with rentals too files this address as a home.
const http = createHttp({ baseUrl: apiBase, session, onAccountStop: (err) => a.accountStopped(err), context: 'home' });
const api = createApi(http, session);

function read(key) {
  try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { return {}; }
}
function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: this page still works until it's closed */ }
}
function newKey() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

const blank = () => ({ user: null, categories: [], homes: [], home: null, request: null, outcome: null, endedKey: null, needsSide: false, loadError: null, addr: null });

const a = {
  config,
  api,
  session,
  webConfig: createWebConfig(api),
  state: blank(),
  draft: {},
  step: 'job',
  leave: [],

  // The shared account screen asks these (no Back there: the steps above it are a tap away).
  canGoBack() { return false; },
  back() {},

  category() { return categoryByKey(this.state.categories, this.draft.categoryKey); },
  categoryOf(key) { return categoryByKey(this.state.categories, key); },
  setDraft(patch) {
    this.draft = { ...this.draft, ...patch };
    if (!this.draft.key) this.draft.key = newKey();
    write(DRAFT_KEY, this.draft);
  },
  memKey() { return `${DRAFT_KEY}.${(this.state.user && this.state.user.id) || 'anon'}`; },
  remembered() { return read(this.memKey()); },
  remember(patch) { write(this.memKey(), { ...this.remembered(), ...patch }); },

  go(step) {
    this.leave.splice(0).forEach((fn) => fn());
    this.step = step;
    render();
  },
  /** On to the first step not done. */
  next() { this.go(firstStep()); },
  rerender() { render(); },
  onLeave(fn) { this.leave.push(fn); },
  count(step) {
    this.counted = this.counted || {};
    if (this.counted[step]) return;
    this.counted[step] = true;
    ui.countStep(step);
  },
  toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastEl.t);
    toastEl.t = setTimeout(() => (toastEl.hidden = true), 4000);
  },
  storeUrl() { return /android/i.test(navigator.userAgent) ? config.playStore : config.appStore; },
  async run(fn, errEl, okMsg) {
    try {
      errEl.textContent = '';
      await fn();
      if (okMsg) this.toast(okMsg);
    } catch (ex) {
      errEl.textContent = ex.message || 'Something went wrong.';
    }
  },

  /** One of the two endings reached: kept for this account, counted, shown. */
  ended(outcome, { home, request = null }) {
    this.state.outcome = outcome;
    this.state.home = home;
    this.state.request = request;
    this.state.endedKey = this.draft.categoryKey;
    this.state.fresh = false;
    this.remember({ outcome, homeId: home.id, categoryKey: this.draft.categoryKey, requestId: request ? request.id : null });
    this.count(outcome === 'saved' ? 'request_sent' : 'no_coverage');
    // The answers are on the server now (or the job has no pro yet): a new visit starts clean.
    this.draft = {};
    write(DRAFT_KEY, {});
    this.go('result');
  },
  /** Another job, from the result: the same account, a new request. */
  startOver() {
    this.state.fresh = true;
    this.state.addr = null;
    this.counted = {};
    this.draft = {};
    write(DRAFT_KEY, {});
    this.go('job');
  },

  async reloadAccount() {
    await loadAccount();
    this.next();
  },
  account: {
    async signedIn(res) {
      const signedUp = signingUp(a.state);
      session.setTokens(res);
      clearPending(a.state);
      a.count('account_done');
      // In the middle of a job (or a brand-new account): on with it, not an older request's result.
      a.state.fresh = signedUp || Boolean(a.category());
      try {
        await loadAccount();
      } catch (ex) {
        if (ex && ex.accountStop) return;
        a.state.loadError = ex;
      }
      a.next();
    },
    async google(idToken) {
      const res = await api.auth.googleSignin(idToken, 'HOMEOWNER');
      if (res.status === 'needs_signup') {
        a.state.pendingGoogle = { idToken: res.idToken || idToken, firstName: res.firstName, email: res.email };
        a.state.accountMode = 'google-phone';
        render();
        return;
      }
      await a.account.signedIn(res);
    },
  },
  /** Signed out by the server because of the account: its message until acknowledged. */
  accountStopped(err) {
    clearPending(this.state);
    this.state = { ...blank(), categories: this.state.categories, stopMessage: err.message };
    render();
  },
  async signOut() {
    try { await api.auth.logout(); } catch { /* fine */ }
    session.clear();
    this.state = { ...blank(), categories: this.state.categories };
    this.next();
  },
};

/** Who is signed in, their homes, and a request this visit can pick up. A failed read keeps the sign-in. */
async function loadAccount() {
  a.state.loadError = null;
  const me = await api.auth.me();
  a.state.user = me && me.user ? me.user : me;
  a.state.needsSide = needsHomeSide(a.state.user);
  if (a.state.needsSide) return;
  await ui.loadMine(a);
}

function firstStep() {
  if (a.state.loadError) return 'retry';
  const s = a.state;
  const fresh = Boolean(s.fresh);
  return quotesStepFor({
    category: a.category(), draft: a.draft, signedIn: Boolean(s.user), needsSide: s.needsSide,
    // A job being picked now comes before an older request's result.
    request: fresh ? null : s.request, outcome: fresh ? null : s.outcome,
  });
}

/** The server didn't answer while reading the account: still signed in, Try again. */
function retryScreen() {
  const err = h('p.b-err', { role: 'alert' }, ui.friendly(a.state.loadError));
  const again = button('Try again', { key: 'retry' });
  again.addEventListener('click', async () => {
    again.busy(true, 'One moment…');
    try { await a.reloadAccount(); } catch (ex) { again.busy(false); err.textContent = ui.friendly(ex); }
  });
  return h('section.b-screen', { dataset: { tqStep: 'retry' } }, [h('h1.b-h1', 'NOHM is taking a moment.'), h('p.b-sub', 'Your answers are kept.'), err, h('div.b-foot', [again])]);
}

/** The jobs didn't load (the server is slow, or Three Quotes is off there): Try again, and the app as the other way. */
function unavailableScreen(ex) {
  const off = ex && ex.status === 404;
  const stores = /android/i.test(navigator.userAgent) ? ['playStore', 'appStore'] : ['appStore', 'playStore'];
  return h('section.b-screen', { dataset: { tqStep: 'unavailable' } }, [
    h('h1.b-h1', off ? 'Quotes on the web are coming.' : 'NOHM is taking a moment.'),
    h('p.b-sub', off ? 'Asking for quotes from this page isn’t open yet. You can ask in the NOHM app today.' : ui.friendly(ex)),
    h('div.b-foot', [h('a.b-btn', { href: location.pathname + location.search }, 'Try again')]),
    h('div.store-cta.store-cta--center.tq-fallback', [h('ul.store-cta__badges', stores.map((k) => h('li', [h(`a.store-badge.store-badge--${k === 'appStore' ? 'app-store' : 'google-play'}`, { href: config[k], 'aria-label': k === 'appStore' ? 'Download NOHM on the App Store' : 'Get NOHM on Google Play' }, [h('img', { src: k === 'appStore' ? '/img/badges/app-store.svg' : '/img/badges/google-play.png', width: k === 'appStore' ? 144 : 161, height: 48, alt: '' })])])))]),
  ]);
}

const SCREENS = { job: ui.jobScreen, details: ui.detailsScreen, account: ui.accountScreen, 'add-side': ui.addSideScreen, address: ui.addressScreen, result: ui.resultScreen, retry: retryScreen };

function render() {
  clear(root);
  if (a.state.stopMessage) {
    a.leave.splice(0).forEach((fn) => fn());
    root.append(accountStoppedScreen(a.state.stopMessage, { label: 'Sign in', onOk: () => { a.state.stopMessage = null; a.next(); } }));
    root.dataset.step = 'signed-out';
    return;
  }
  // A step can only be shown once the ones before it are done.
  const order = ['job', 'details', 'account', 'add-side', 'address', 'result'];
  const first = firstStep();
  if (first === 'retry') a.step = 'retry';
  else if (order.indexOf(a.step) > order.indexOf(first) || (a.step === 'account' && a.state.user) || (a.step === 'result' && first !== 'result')) a.step = first;
  root.append((SCREENS[a.step] || SCREENS.job)(a));
  root.dataset.step = a.step;
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function boot() {
  root.append(h('p.b-loading', 'Loading…'));
  try {
    a.state.categories = await api.quotes.categories();
  } catch (ex) {
    clear(root);
    root.append(unavailableScreen(ex));
    root.dataset.step = 'unavailable';
    return;
  }
  a.draft = cleanDraft(read(DRAFT_KEY), a.state.categories);
  // ?job=fence from the Quotes page's links: that job, picked.
  const asked = new URLSearchParams(location.search).get('job');
  if (asked && categoryByKey(a.state.categories, asked) && a.draft.categoryKey !== asked) a.setDraft({ categoryKey: asked, eligible: false, ready: false, answers: {}, upgrade: undefined });
  if (session.signedIn) {
    try {
      await loadAccount();
    } catch (ex) {
      if (ex && ex.accountStop) return;
      // Not signed in any more: the account step. Anything else keeps the sign-in and says Try again.
      if (ex && (ex.status === 401 || ex.status === 403)) session.clear();
      else a.state.loadError = ex;
    }
  }
  // Someone back in the middle of a job goes on with it; its result comes after.
  if (a.state.user && a.category()) a.state.fresh = true;
  a.step = firstStep();
  render();
}

boot();
