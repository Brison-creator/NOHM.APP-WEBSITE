// /join (pros), /join/renter (renters) and /join/landlord (landlords): the
// same NOHM sign-up the app uses, then each role's onboarding against the
// server. Which one runs comes from <body data-join="pro|renter|landlord">.
//
// Pro: account → invite code (optional, after sign-up) → profile (with trades) → documents → payouts (Stripe
// Connect) → agreement → submit → status. The server's dashboard says
// where a returning pro is; nothing is tracked here.
// Renter: account → the landlord's invite code → a text code → done.
// Landlord: one first screen for everyone (what NOHM is, the ad's line, the
// app, who made it; Google, Apple, or a name and an email; "See the app
// first") → their cell number, when the account has none → the rental's
// address → its rent → the phone, only for an account that has a number but
// has proven neither a phone nor its email (the server refuses it the
// next step) → its details → what NOHM knows about it → the free week →
// done, which hands them to the app for the tenant, the bank and rent
// collection, and asks the two questions (ui/landlord-screens.js,
// lib/landlord.js). Each step after the account is saved on the server; a
// signed-in landlord lands on the first step not done.

import { createSession } from '../nohm/session.js';
import { createHttp, serverTrouble } from '../nohm/http.js';
import { createApi, apiBaseFor } from '../nohm/api.js';
import { createWebConfig } from '../nohm/web-config.js';
import { createAppleSwitch, takeAppleReturn, finishApple } from '../nohm/apple.js';
import { newToNohm, cameToSignIn } from '../nohm/social.js';
import { h, clear, button } from '../nohm/dom.js';
import { accountScreen, clearPending, signingUp, accountStoppedScreen } from '../nohm/account.js';
import { proStepFor, proWalk, payLaterFrom } from './lib/pro-flow.js';
import { renterStepFor } from './lib/renter-flow.js';
import { readPrefill, clearPrefill } from '../nohm/pro-prefill.js';
import * as pro from './ui/pro-screens.js';
import * as renter from './ui/renter-screens.js';
import * as landlord from './ui/landlord-screens.js';
import { planPriceWords } from './lib/landlord.js';

const config = window.NOHM_BOOK;
const MODE = ['renter', 'landlord'].includes(document.body.dataset.join) ? document.body.dataset.join : 'pro';
const ROLE = { pro: 'CONTRACTOR', renter: 'TENANT', landlord: 'PROPERTY_MANAGER' }[MODE];
const root = document.getElementById('join');
const toastEl = document.getElementById('join-toast');

const apiBase = apiBaseFor(location.hostname, location.search, config.apiBase);
const session = createSession(window.localStorage, { deviceName: navigator.userAgent.slice(0, 80) });
// A landlord's calls say they're from the Rentals side (X-NOHM-Context), as
// the app's do, so an account with a home too files the rental as a rental.
const http = createHttp({ baseUrl: apiBase, session, onAccountStop: (err) => a.accountStopped(err), context: MODE === 'landlord' ? 'rentals' : null });
const api = createApi(http, session);

// From nohm.app/pro (the flyer): what they typed there fills this in.
const prefill = MODE === 'pro' ? readPrefill(window.sessionStorage) : null;

const COPY = {
  pro: {
    signupTitle: 'Join NOHM as a pro',
    signupSub: 'Your account first. Then your profile, payouts and the Standard: about ten minutes.',
    signinSub: 'Pick up where you left off.',
    // The hello a referred pro lands on, straight from the owner's pitch:
    // take out the middleman, free to join, paid inside NOHM via Stripe,
    // no leads. Shown above the sign-up tabs (nohm/account.js welcomeBlock).
    welcome: {
      eyebrow: 'You’re invited',
      title: 'Welcome — let’s cut out the middleman.',
      intro: 'NOHM connects local homeowners straight to pros like you. If someone sent you this link, they already think you’re one of the great ones — and that’s exactly who we want.',
      props: [
        { icon: 'check', title: 'Free to join', body: 'No fees, no monthly cost. Just a few quick verifications to confirm you’re the real deal.' },
        { icon: 'lock', title: 'Get paid securely, inside NOHM', body: 'Every job is paid through NOHM and deposited straight to your own bank account.', stripe: true },
        { icon: 'calendar', title: 'No leads. No tire-kickers.', body: 'Real homeowners sent straight to you — with free scheduling software, so it’s all in one place.' },
      ],
      lead: 'Set up takes about ten minutes — your account comes first.',
    },
  },
  renter: { signupTitle: 'Join NOHM as a renter', signupSub: 'Use the phone number your landlord has for you; the invite is matched to it.', signinSub: 'Sign in to accept your landlord’s invite.' },
  // Owner, 2026-12-22: free-led, with the rent-collection price in the same
  // view (signupNote, from /pricing.js). No card is asked to sign up or to
  // add rentals here (owner, 2027-01-02: "no card to add in the site"); the
  // card comes with the free week, or with a second rental in the app.
  landlord: {
    signupTitle: 'Create your free account',
    signupSub: 'Free to add your rentals. No card needed to sign up.',
    signupNote: `Rent collection is optional: ${planPriceWords(window.NOHM_PRICING, new Date())}/mo, first 7 days free.`,
    signinSub: 'Sign in to pick up where you left off.',
    // Counted for the ad report, never who (ui/landlord-screens.js).
    onSignupShown: () => landlord.countAccountSeen(),
    onSignupStart: (method) => landlord.countSignupStart(method),
  },
};

const a = {
  config,
  api,
  session,
  webConfig: createWebConfig(api),
  appleOn: createAppleSwitch(api),
  state: { user: null, trades: [], dashboard: null, myProperty: null, invite: null, prefill },
  step: 'account',
  history: [],
  leave: [],

  canGoBack() {
    if (MODE === 'pro') {
      const dash = this.state.dashboard;
      // The pledge answered after the application was sent: no step behind it.
      if (this.step === 'pledge' && dash && !['DRAFT', 'ACTION_REQUIRED'].includes(dash.applicationStatus)) return false;
      return proWalk(dash).indexOf(this.step) > 0;
    }
    return false;
  },
  back() {
    const order = proWalk(this.state.dashboard);
    const i = order.indexOf(this.step);
    if (i > 0) this.go(order[i - 1]);
  },
  go(step) {
    this.leave.splice(0).forEach((fn) => fn());
    this.step = step;
    render();
  },
  rerender() {
    render();
  },
  onLeave(fn) {
    this.leave.push(fn);
  },
  /** Whether the server makes a landlord's account from a name and an email, no phone (its landlordQuickSignup); null when it couldn't be asked. */
  quickSignup() {
    return api.features().then((f) => Boolean(f && f.landlordQuickSignup === true), (ex) => (ex && ex.status === 404 ? false : null));
  },
  /** Now (a function so tests can hold the clock). */
  now() {
    return new Date();
  },
  /** The account read again (a side just added), then on to where it is. */
  async reloadAccount() {
    await loadAccount();
    this.go(firstStep());
  },
  toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastEl.t);
    toastEl.t = setTimeout(() => (toastEl.hidden = true), 4000);
  },
  storeUrl() {
    return /android/i.test(navigator.userAgent) ? config.playStore : config.appStore;
  },
  async run(fn, errEl, okMsg) {
    try {
      errEl.textContent = '';
      await fn();
      if (okMsg) this.toast(okMsg);
    } catch (ex) {
      errEl.textContent = ex.message || 'Something went wrong.';
    }
  },
  /** Reload the server's view of this person (dashboard or lease). */
  async refresh() {
    if (MODE === 'landlord') return;
    if (MODE === 'pro') {
      this.state.dashboard = await api.contractors.dashboard();
      // The safety pledge's words and standing, only while the server has it on.
      this.state.pledge = this.state.dashboard && this.state.dashboard.safetyPledge ? await api.contractors.safetyPledge().catch(() => null) : null;
      // Whether payouts can wait ("Set up later"). An older server has
      // no such route: then they can't, as before.
      this.state.payLater = payLaterFrom(await api.payWaiting.mine().catch(() => null));
    } else
      this.state.myProperty = await api.tenants.myProperty().catch((ex) => {
        if (ex && ex.status === 403 && !ex.accountStop) throw ex;
        return { hasProperty: false };
      });
  },
  /** On to wherever the server's dashboard says this person is. */
  async continueOnboarding() {
    try { await this.refresh(); } catch { /* the next screen's call will say so */ }
    this.go(firstStep());
  },
  account: {
    async signedIn(res, { isNew = false } = {}) {
      // A brand-new pro account gets the optional invite-code step first.
      const signedUp = isNew || signingUp(a.state);
      session.setTokens(res);
      clearPending(a.state);
      if (MODE === 'landlord' && signedUp) landlord.countSignup(location.search);
      try {
        await loadAccount();
      } catch (ex) {
        if (MODE === 'landlord') a.state.loadError = ex;
        else a.toast(ex.message || "Signed in, but your details didn't load.");
      }
      a.go(MODE === 'pro' && signedUp && !a.state.wrongRole ? 'invite' : firstStep());
    },
    async google(idToken) {
      const res = await api.auth.googleSignin(idToken, ROLE);
      if (res.status === 'needs_signup') {
        newToNohm(a.state, 'google', { idToken: res.idToken || idToken, firstName: res.firstName, email: res.email });
        // Signing up as a landlord: Google's word is enough, no phone (signing in is told there's no account first).
        if (MODE === 'landlord' && a.state.accountMode === 'google-phone' && !a.state.quickOff) return a.account.googleNew();
        render();
        return;
      }
      await a.account.signedIn(res);
    },
    /** The landlord's account from Google alone. A server without it (404): the phone and its code, as for everyone else. */
    async googleNew() {
      const { idToken } = a.state.pendingGoogle;
      let res;
      try {
        res = await api.auth.googleLandlordSignup(idToken);
      } catch (ex) {
        if (ex.status !== 404) {
          clearPending(a.state);
          throw ex;
        }
        a.state.quickOff = true;
        a.state.accountMode = 'google-phone';
        render();
        return;
      }
      await a.account.signedIn(res, { isNew: true });
    },
  },
  /** Signed out by the server because of the account: its message until acknowledged. */
  accountStopped(err) {
    clearPending(this.state);
    this.state = { user: null, trades: this.state.trades, dashboard: null, myProperty: null, invite: null, stopMessage: err.message };
    render();
  },
  async signOut() {
    try { await api.auth.logout(); } catch { /* fine */ }
    session.clear();
    clearPrefill(window.sessionStorage);
    this.state = { user: null, trades: this.state.trades, dashboard: null, myProperty: null, invite: null };
    this.go('account');
  },
};

async function loadAccount() {
  const me = await api.auth.me();
  a.state.user = me && me.user ? me.user : me;
  if (MODE === 'landlord') {
    // An account without the Rentals side is offered it first; otherwise
    // where its rental setup is, from the server. A failed read keeps the
    // sign-in and says so, with Try again (never signs them out).
    a.state.needsSide = landlord.needsRentalsSide(a.state.user);
    a.state.loadError = null;
    if (!a.state.needsSide) {
      try {
        await landlord.loadLandlord(a);
      } catch (ex) {
        if (ex && ex.accountStop) throw ex;
        a.state.loadError = ex;
      }
    }
    return;
  }
  // Whether this account can be onboarded here is the server's answer
  // (a 403 on the dashboard or the lease), not a role rule kept here.
  a.state.wrongRole = false;
  try {
    await a.refresh();
  } catch (ex) {
    if (ex && ex.status === 403 && !ex.accountStop) a.state.wrongRole = true;
    else throw ex;
  }
}

function firstStep() {
  if (a.state.wrongRole) return 'wrong-role';
  if (MODE === 'landlord') return a.state.needsSide ? 'add-side' : a.state.loadError ? 'retry' : landlord.landlordStep(a);
  return MODE === 'pro' ? proStepFor(a.state.dashboard, a.state.payLater) : renterStepFor(a.state.myProperty);
}

function wrongRoleScreen() {
  const r = a.state.user.role;
  const where = r === 'HOMEOWNER' || r === 'PROPERTY_MANAGER' ? 'a homeowner' : r === 'CONTRACTOR' ? 'a pro' : r === 'TENANT' ? 'a renter' : 'another kind of';
  // A renter whose account is a homeowner's, landlord's or pro's adds
  // renting to it right here, as the app's "Moving into a rental?" does, and
  // goes on to the landlord's invitation (owner, 2026-11-03: a renter who
  // already had NOHM "basically doesnt give you the option to do
  // anything"). The server decides what may be added.
  if (MODE === 'renter') {
    const err = h('p.b-err', { role: 'alert' });
    const add = button('Go to my landlord’s invite', { key: 'add-renter' });
    add.addEventListener('click', async () => {
      err.textContent = '';
      add.busy(true, 'Adding…');
      try {
        try {
          await api.auth.addSide('TENANT');
        } catch (ex) {
          if (!(ex && ex.status === 409)) throw ex; // 409: it already rents.
        }
        await loadAccount();
        a.go(firstStep());
      } catch (ex) {
        add.busy(false);
        err.textContent = (ex && ex.message) || 'That didn’t work. Try again, or call or text 888-230-NOHM.';
      }
    });
    return h('section.b-screen', [
      h('h1.b-h1', 'You already have a NOHM account.'),
      h('p.b-sub', `You’re signed in as ${where} account (${a.state.user.email || a.state.user.phone || ''}). Moving into a rental? Continue with it to accept your landlord’s invite. Nothing else on your account changes.`),
      err,
      h('div.b-foot', [add]),
      h('p.b-small', ['Not you? ', h('button.b-inline', { type: 'button', onClick: () => a.signOut() }, 'Sign out')]),
    ]);
  }
  return h('section.b-screen', [
    h('h1.b-h1', 'That’s a different kind of account.'),
    h('p.b-sub', `You’re signed in as ${where} account (${a.state.user.email || a.state.user.phone || ''}). Add the ${MODE === 'pro' ? 'pro' : 'renter'} role to it in the NOHM app, or sign out and sign up here with a different email.`),
    h('div.b-foot', [h('button.b-btn', { type: 'button', onClick: () => a.signOut() }, 'Sign out')]),
    MODE === 'pro' ? h('p.b-small', [h('a', { href: '/book' }, 'Book a pro instead')]) : null,
  ]);
}

/** The server didn't answer while reading where the landlord is: still signed in, Try again. */
function retryScreen() {
  const err = h('p.b-err', { role: 'alert' }, landlord.friendly(a.state.loadError));
  const again = button('Try again', { key: 'retry' });
  again.addEventListener('click', async () => {
    again.busy(true, 'One moment…');
    try { await a.reloadAccount(); } catch (ex) {
      // The sign-in itself ended meanwhile: to Sign in, not round again.
      if (!a.session.signedIn && !ex.accountStop) { a.state.accountMode = 'signin'; a.go('account'); return; }
      again.busy(false);
      err.textContent = landlord.friendly(ex);
    }
  });
  return h('section.b-screen', [h('h1.b-h1', 'NOHM is taking a moment.'), h('p.b-sub', 'Everything you saved is kept.'), err, h('div.b-foot', [again])]);
}

function render() {
  clear(root);
  if (a.state.stopMessage) {
    a.leave.splice(0).forEach((fn) => fn());
    root.append(accountStoppedScreen(a.state.stopMessage, { label: 'Sign in', onOk: () => { a.state.stopMessage = null; a.go('account'); } }));
    root.dataset.step = 'signed-out';
    return;
  }
  const screens = MODE === 'landlord'
    ? { account: (app) => accountScreen(app, { role: ROLE, ...COPY.landlord, quick: landlord.firstScreen(app) }), look: landlord.lookScreen, 'add-side': landlord.addSideScreen, retry: retryScreen, cell: landlord.cellScreen, address: landlord.addressScreen, rent: landlord.rentScreen, verify: landlord.verifyScreen, details: landlord.detailsScreen, payoff: landlord.payoffScreen, offer: landlord.offerScreen, checkout: landlord.checkoutScreen, done: landlord.doneScreen }
    : MODE === 'pro'
    ? { account: (app) => accountScreen(app, { role: ROLE, ...COPY.pro, prefill: app.state.prefill }), invite: pro.inviteScreen, profile: pro.profileScreen, documents: pro.documentsScreen, payouts: pro.payoutsScreen, agreement: pro.agreementScreen, pledge: pro.pledgeScreen, review: pro.reviewScreen, status: pro.statusScreen, 'wrong-role': wrongRoleScreen }
    : { account: (app) => accountScreen(app, { role: ROLE, ...COPY.renter }), invite: renter.inviteScreen, confirm: renter.confirmScreen, done: renter.doneScreen, 'wrong-role': wrongRoleScreen };
  root.append((screens[a.step] || screens.account)(a));
  root.dataset.step = a.step;
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function boot() {
  root.append(h('p.b-loading', 'Loading…'));
  // Back from Apple (nohm/apple.js), out of the address before anything else.
  const back = takeAppleReturn({ loc: location, hist: history, store: window.sessionStorage });
  a.appleOn(); // asked early, so the button is there when the account screen is
  try {
    if (MODE === 'pro') a.state.trades = (await api.trades()).filter((t) => t.isActive !== false);
    const signedIn = (back && (await finishApple(a, back))) || session.signedIn;
    if (signedIn) {
      try { await loadAccount(); } catch (ex) {
        // Only an answer about the person signs them out. A server that is
        // down or restarting keeps the sign-in and says so, with Try again.
        if (!serverTrouble(ex)) session.clear();
        else if (MODE === 'landlord') a.state.loadError = ex;
        else throw ex;
      }
    }
  } catch (ex) {
    clear(root);
    root.append(h('section.b-screen', [h('h1.b-h1', 'NOHM is taking a moment.'), h('p.b-sub', ex.message), h('a.b-btn', { href: location.pathname }, 'Try again')]));
    return;
  }
  const waiting = Boolean(MODE === 'landlord' && a.state.loadError && !a.state.user);
  a.step = a.state.user ? firstStep() : 'account';
  if (waiting) a.step = 'retry';
  else if (MODE === 'landlord' && !a.state.user) landlord.countFirstSeen();
  if (back && !a.state.user) a.step = 'account';
  if (!back && !a.state.user && !waiting && cameToSignIn(location.search)) {
    a.state.accountMode = 'signin';
    a.step = 'account';
  }
  render();
}

// "See the app first" is a page of its own to the phone's Back button.
if (MODE === 'landlord') window.addEventListener('popstate', () => { if (a.step === 'look') a.go('account'); });

boot();
