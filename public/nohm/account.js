// The account step shared by /book, /join and /join/renter: sign up
// with a phone (name + phone → text code, email optional, no password)
// or with email (email, phone, password → text code), sign in (password, with the
// new-browser code; a code by email; or a phone code), optional Google and Apple. The host app
// passes `a` with: api, config, webConfig(), state, run(), account.signedIn(res),
// account.google(idToken), appleOn() (nohm/apple.js), canGoBack(), back(), and `role` + `copy`.

import { h, append, field, button, clear } from './dom.js';
import { signupProblems, signupBody, fullNameProblem, phoneSignupProblems, phoneSignupStart, phoneSignupBody } from './signup.js';
import { prettyPhone, toE164US, isEmail } from './format.js';
import { mountGoogleButton, inAppBrowser, chromeLink } from './google.js';
import { appleRow, isAppleDevice } from './apple.js';
import { noAccountLine } from './social.js';
import { GOOGLE_UNAVAILABLE } from './web-config.js';
import { isAccountStop } from './http.js';
import { humanCheck } from './human.js';
import { HELP_MAIL, codeAsked, stillNoCode, reveal, meantButton, emailField } from './rescue.js';
import { formTrap } from './form-traps.js';
import { trustMarks } from './trust.js';

/** The server turned the email down as a throwaway address (the spam checks): said under the email field where there is one. */
const badEmail = (ex) => Boolean(ex && ex.code === 'BAD_EMAIL');

/**
 * Under every phone field where a number is given for texts: the same
 * words as the app's sign-up (legal_links.dart SmsConsentNote) and
 * nohm.app/sms, which carriers check before NOHM's number may text.
 */
export const SMS_CONSENT =
  'By entering your number, you agree to get account texts from NOHM, like login codes and job updates. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help.';

/**
 * Forget any sign-in or sign-up in progress (the codes asked for, the
 * Google or Apple sign-in waiting for a phone). Shared by /book and /join.
 */
export function clearPending(state) {
  state.accountMode = null;
  state.pendingSignup = null;
  state.pendingPhoneSignup = null;
  state.pendingLogin = null;
  state.pendingGoogle = null;
  delete state.pendingApple;
  // The address carried between the sign-in screens: never left for the next person here.
  delete state.signinEmail;
  delete state.signinPhone;
  delete state.startTyped;
  delete state.codeAsks;
}

/** Whether a sign-up (not a sign-in) is what's being finished. */
export function signingUp(state) {
  return Boolean(state.pendingSignup || state.pendingPhoneSignup || (state.pendingGoogle && state.pendingGoogle.phone) || (state.pendingApple && state.pendingApple.phone));
}

/** Said when the server turns out not to have phone sign-up (a 404). */
export const PHONE_SIGNUP_UNAVAILABLE = 'Phone sign-up isn’t available yet. Use email.';

/**
 * The screen after the server signed this browser out because of the
 * account itself (paused, blocked, deleted): its message, and one way on.
 */
export function accountStoppedScreen(message, { label, onOk }) {
  return h('section.b-screen', [
    head('You’ve been signed out.', message),
    h('div.b-foot', [button(label, { key: 'stopped-ok', onClick: onOk })]),
    h('p.b-small', ['Questions: ', h('a', { href: 'mailto:support@nohm.app' }, 'support@nohm.app'), '.']),
  ]);
}

/** The Terms / Privacy / SMS line under every sign-up form. */
function legalLine() {
  return h('p.b-small', ['By continuing you agree to NOHM’s ', h('a', { href: '/terms' }, 'Terms'), ' and ', h('a', { href: '/privacy' }, 'Privacy Policy'), '. How NOHM texts: ', h('a', { href: '/sms' }, 'nohm.app/sms'), '.']);
}

function head(title, sub, note) {
  return h('header.b-head', [h('h1.b-h1', title), sub ? h('p.b-sub', sub) : null, note ? h('p.b-small.b-head-note', note) : null]);
}

// One 24px stroke icon per value prop, in the site's icon style (as in
// nohm/trust.js), ink on the blue chip behind it.
const WELCOME_ICONS = {
  check: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 12.5l2.4 2.4L15.6 9.5',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6zM12 15v2',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
};

function welcomeIcon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'b-prop-ic');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', WELCOME_ICONS[name] || WELCOME_ICONS.check);
  svg.appendChild(p);
  return svg;
}

/**
 * The welcome a referred pro sees on nohm.app/join, above the sign-up
 * tabs: a short hello, then the quick rundown (free to join, paid inside
 * NOHM via Stripe, no leads). Shown only when the host passes `welcome`
 * (so /book and /join/renter never see it). All text comes from the
 * host, never from anything the person typed.
 */
function welcomeBlock(w) {
  const props = (w.props || []).map((p) =>
    h('li.b-prop', [
      h('span.b-prop-chip', welcomeIcon(p.icon)),
      h('div.b-prop-body', [
        h('b', p.title),
        h('span', p.body),
        p.stripe
          ? h('span.b-stripe-line', ['Payouts powered by ', h('img.b-stripe', { src: '/img/logos/stripe.svg', width: 60, height: 25, alt: 'Stripe', loading: 'lazy' })])
          : null,
      ]),
    ]),
  );
  return h('header.b-welcome', [
    w.eyebrow ? h('p.b-welcome-eyebrow', w.eyebrow) : null,
    h('h1.b-h1', w.title),
    w.intro ? h('p.b-sub', w.intro) : null,
    props.length ? h('ul.b-props', props) : null,
    w.lead ? h('p.b-welcome-lead', w.lead) : null,
  ]);
}

function footer(a) {
  return h('div.b-foot', [a.canGoBack() ? button('Back', { kind: 'sec', onClick: () => a.back() }) : null]);
}

/**
 * @param a the host app
 * @param opts { role: 'HOMEOWNER'|'CONTRACTOR'|'TENANT', signupTitle, signupSub, signinSub }
 *   and, for a host that wants them (/join/landlord): `above()`, an element
 *   shown over the header while signing up (its step counter), and
 *   `signupNote`, a small line under the sign-up header. `onSignupShown()` and
 *   `onSignupStart('phone'|'google'|'email')` let it count those (never who).
 *   `quick`: /join/landlord's first screen (ui/landlord-screens.js firstScreen):
 *   { intro(), fine(), past, onLeave(), onReturn() }. What NOHM is, then Google
 *   and Apple, then a name and an email: the server's landlord quick sign-up, no phone
 *   and no code. "Use my cell instead" is one phone field; its code goes out for the
 *   phone alone and the name is asked with the code, since the server takes both in one
 *   request. While the server's switch is off (`a.quickSignup()`), the phone field is
 *   the first screen, and Google and email are links to the screens below; `past`:
 *   start there.
 */
export function accountScreen(a, opts = {}) {
  const role = opts.role || 'HOMEOWNER';
  const wrap = h('section.b-screen');
  // From nohm.app/pro: what they typed there, and phone sign-up first.
  const pre = opts.prefill || {};
  const quick = opts.quick || null;
  // The landlord page's own first screen, and whether the server has the quick sign-up behind it.
  const quickOn = () => Boolean(quick && !a.state.quickOff);
  const home = () => (quickOn() ? 'start' : 'quick');
  let mode = a.state.accountMode || (opts.prefill ? 'signup-phone' : quickOn() ? 'start' : quick && !quick.past && !a.state.phoneSignupOff ? 'quick' : 'signup');
  // One message for the screen, kept right above each form's button and
  // scrolled to when it isn't in view, whoever writes in it.
  const err = h('p.b-err', { role: 'alert' });
  new MutationObserver(() => { if (err.textContent) reveal(err); }).observe(err, { childList: true });
  const started = (method) => { if (opts.onSignupStart) opts.onSignupStart(method); };
  // The spam checks' decoy (nohm/form-traps.js): one for the screen, put
  // at the end of whichever form sends a code or a password sign-in, its
  // clock restarted each time draw() shows a new step.
  const trap = formTrap();

  // A number that already has an account (409 PHONE_HAS_ACCOUNT). Many of those
  // accounts have no email and no password, so the way in is a code to the
  // number itself, as in the app: never "sign in with your email and password".
  function phoneTaken(ex, e164) {
    if (!ex || ex.code !== 'PHONE_HAS_ACCOUNT') return false;
    err.textContent = 'This number already has a NOHM account.';
    err.append(h('button.b-err-link', { type: 'button', dataset: { key: 'text-to-sign-in' }, onClick: () => {
      forgetSignup();
      a.state.signinPhone = e164;
      show('signin-phone');
    } }, 'Text me a code to sign in'));
    return true;
  }

  // The box must be ticked before anything is sent (when the server asks).
  const humanReady = (hc) => !hc || hc.ready(err);

  // A field's own message, and the field in view: on a phone it's often far above the button.
  function wrong(f, msg) {
    f.setError(msg);
    f.input.focus();
    reveal(f.el);
  }
  /** Every field's message, the first one in view. True when there are none. */
  function allRight(f, problems) {
    Object.entries(f).forEach(([k, v]) => v.setError(problems[k]));
    const first = Object.keys(f).find((k) => problems[k]);
    if (first) wrong(f[first], problems[first]);
    return !Object.keys(problems).length;
  }

  /** To another of these screens, from its top. */
  function show(to) {
    mode = to;
    draw();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  // Choosing Sign in drops a sign-up started here, so an existing account
  // isn't treated as new when it signs in (no invite step for a returning pro).
  function forgetSignup() {
    a.state.pendingSignup = null;
    a.state.pendingPhoneSignup = null;
    a.state.pendingGoogle = null;
    a.state.pendingApple = null;
  }

  function tabs() {
    const newOn = mode === 'signup' || mode === 'signup-phone';
    return h('div.b-tabs', { role: 'tablist' }, [
      h('button.b-tab', { type: 'button', role: 'tab', 'aria-selected': newOn ? 'true' : 'false', class: newOn ? 'on' : '', onClick: () => { mode = quickOn() ? 'start' : 'signup'; draw(); } }, 'New to NOHM'),
      h('button.b-tab', { type: 'button', role: 'tab', 'aria-selected': mode === 'signin' ? 'true' : 'false', class: mode === 'signin' ? 'on' : '', onClick: () => { forgetSignup(); mode = 'signin'; draw(); } }, 'Sign in'),
    ]);
  }

  // The client id is the server's (GET /config/web). Without it, or if
  // Google's script won't load, the row says so instead of a button.
  // Inside Facebook's or Instagram's browser Google won't sign in: on
  // Android the button opens this page in Chrome; on an iPhone it says how.
  // (signing up there, the phone comes first: phoneSignupButton says it under its button).
  const googleBlocked = Boolean(inAppBrowser(navigator.userAgent)) && !/Android/i.test(navigator.userAgent);
  const googleHow = () => `Google doesn’t sign in inside the ${inAppBrowser(navigator.userAgent) === 'instagram' ? 'Instagram' : 'Facebook'} app. To use it, tap ••• and “Open in browser”.`;
  function googleRow() {
    // Under "Still no code?": not a word where Google can't be used, and nothing lost if it fails.
    const rescue = mode.endsWith('code');
    // Google's button under "Sign in" is not a sign-up started.
    const signingUpHere = mode === 'signup' || mode === 'start';
    const startedGoogle = () => { if (signingUpHere) started('google'); };
    const inApp = inAppBrowser(navigator.userAgent);
    if (googleBlocked && mode === 'signup' && !a.state.phoneSignupOff) return null;
    if (googleBlocked && mode === 'start') return null; // said under the form
    if (inApp) {
      const app = inApp === 'instagram' ? 'Instagram' : 'Facebook';
      if (/Android/i.test(navigator.userAgent)) {
        let tags = '';
        try { tags = sessionStorage.getItem('nohm:utm') || ''; } catch { /* no storage */ }
        // Still signing in once it's open there (nohm/social.js cameToSignIn).
        if (mode.startsWith('signin')) tags += '&signin=1';
        return h('div.b-googlerow', [
          h('a.b-btn.sec.b-google-out', { href: chromeLink(location, tags), onClick: startedGoogle }, 'Continue with Google'),
          h('p.b-small', `Opens in Chrome: Google doesn’t sign in inside the ${app} app.`),
          h('p.b-or', 'or'),
        ]);
      }
      if (rescue) return h('div.b-googlerow', [h('p.b-small.b-google-off', googleHow())]);
      return h('div.b-googlerow', [h('p.b-small.b-google-off', `Google doesn’t sign in inside the ${app} app. Tap ••• and “Open in browser” to use Google, or use your phone below.`), h('p.b-or', 'or')]);
    }
    const host = h('div.b-google');
    const row = h('div.b-googlerow', [host, h('p.b-or', 'or')]);
    const off = () => { clear(row); if (!rescue) row.append(h('p.b-small.b-google-off', GOOGLE_UNAVAILABLE)); };
    a.webConfig()
      .then((cfg) => {
        if (!cfg.googleClientId) return off();
        return mountGoogleButton({ host, clientId: cfg.googleClientId, onClick: startedGoogle, onToken: (idToken) => a.run(() => (rescue ? googleInstead(idToken) : a.account.google(idToken)), err) });
      })
      .catch(off);
    return row;
  }

  // Google instead of a code: the sign-up waiting for that code is dropped
  // (an account they already had isn't a new one), unless Google fails.
  async function googleInstead(idToken) {
    const { pendingSignup, pendingPhoneSignup, pendingGoogle, pendingApple } = a.state;
    forgetSignup();
    try {
      await a.account.google(idToken);
    } catch (ex) {
      Object.assign(a.state, { pendingSignup, pendingPhoneSignup, pendingGoogle, pendingApple });
      throw ex;
    }
  }

  // Apple: first on an iPhone, iPad or Mac, above the phone and Google;
  // elsewhere right after Google. It works inside Facebook's and
  // Instagram's browsers too. Not there until the server says it's on.
  // [googleFirst]: the landlord's first screen, where Google makes the account
  // in one tap and Apple still asks a new person for a phone and a code; Apple
  // stays on top where Google can't open (Facebook's browser on an iPhone).
  function withApple(body, { googleFirst = false } = {}) {
    const signingIn = mode.startsWith('signin');
    const row = appleRow(a, { mode: signingIn ? 'signin' : 'signup', onClick: mode === 'signup' || mode === 'start' ? () => started('apple') : null });
    if (isAppleDevice(navigator.userAgent) && !(googleFirst && !googleBlocked)) body.unshift(row);
    else body.splice(1, 0, row);
  }

  // Signing in with Google or Apple found no account (nohm/social.js): said
  // before one is made, with both ways on.
  function noAccountStep(provider) {
    const google = provider === 'Google';
    const { email } = (google ? a.state.pendingGoogle : a.state.pendingApple) || {};
    return h('div.b-form', [
      google && email ? h('p.b-line', ['You picked ', h('b', email), '.']) : null,
      button('I already have a NOHM account', { key: 'have-account', onClick: () => { forgetSignup(); show('signin'); } }),
      err,
      button('Create a new account', { kind: 'sec', key: 'new-account', onClick: () => {
        if (google) started('google');
        if (google && quickOn()) return void a.run(() => a.account.googleNew(), err);
        show(google ? 'google-phone' : 'apple-phone');
      } }),
    ]);
  }

  // Google or Apple said who they are; a new account still needs a phone.
  function socialPhoneForm(provider, pending, next) {
    const phone = field({ label: 'Mobile number', name: 'phone', type: 'tel', autocomplete: 'tel', inputmode: 'tel', hint: SMS_CONSENT });
    const btn = button('Text me a code', { key: 'gphone' });
    const hc = humanCheck(a.webConfig);
    btn.addEventListener('click', () => {
      const e164 = toE164US(phone.value);
      if (!e164) return wrong(phone, 'A US mobile number');
      if (!humanReady(hc)) return;
      a.run(async () => {
        try { await a.api.auth.socialSignupSendOtp(e164, hc.token(), trap.fields()); } catch (ex) { if (phoneTaken(ex, e164)) return; throw ex; } finally { hc.reset(); }
        codeAsked(a.state, e164);
        pending.phone = e164;
        mode = next;
        draw();
      }, err);
    });
    const first = (pending.firstName || '').trim();
    return h('form.b-form', { onSubmit: (e) => e.preventDefault() }, [h('p.b-line', `Hi${first ? ` ${first}` : ''}, ${provider} checked out.`), phone.el, hc.el, err, btn, trap.el]);
  }

  function signupForm() {
    const f = {
      firstName: field({ label: 'First name', name: 'firstName', value: pre.firstName, autocomplete: 'given-name' }),
      lastName: field({ label: 'Last name', name: 'lastName', value: pre.lastName, autocomplete: 'family-name' }),
      email: emailField({ label: 'Email', name: 'email', type: 'email', value: pre.email, autocomplete: 'email', inputmode: 'email' }),
      phone: field({ label: 'Mobile number', name: 'phone', type: 'tel', value: pre.phone, autocomplete: 'tel', inputmode: 'tel', hint: SMS_CONSENT }),
      password: field({ label: 'Password', name: 'password', type: 'password', autocomplete: 'new-password', hint: 'At least 8 characters.' }),
    };
    const btn = button('Text me a code', { key: 'signup', submit: true });
    const hc = humanCheck(a.webConfig);
    const submit = async (e) => {
      e && e.preventDefault();
      const values = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.value]));
      const problems = signupProblems(values);
      if (!allRight(f, problems)) return;
      if (!humanReady(hc)) return;
      const body = signupBody(values, role);
      btn.busy(true, 'Sending…');
      try {
        const exists = await a.api.auth.checkExists(body.email);
        if (exists && exists.exists) { wrong(f.email, 'That email already has a NOHM account. Sign in instead.'); return; }
        await a.api.auth.emailSignupSendOtp(body, hc.token(), trap.fields());
        a.state.pendingSignup = body;
        codeAsked(a.state, body.phone);
        mode = 'signup-code';
        draw();
      } catch (ex) {
        if (badEmail(ex)) { err.textContent = ''; wrong(f.email, ex.message); }
        else if (!phoneTaken(ex, body.phone)) err.textContent = ex.status === 409 ? 'That email or phone already has a NOHM account. Sign in instead.' : ex.message;
      } finally {
        btn.busy(false);
        hc.reset();
      }
    };
    const form = h('form.b-form', { onSubmit: submit, novalidate: true }, [h('div.b-two', [f.firstName.el, f.lastName.el]), f.email.el, f.phone.el, f.password.el, hc.el, err, btn, legalLine(), trap.el]);
    // Email is this screen's own form: started at the first thing typed in it.
    form.addEventListener('input', () => started('email'), { once: true });
    return form;
  }

  // Phone sign-up: name and phone (email optional), a code, the account.
  function phoneSignupForm() {
    const f = {
      firstName: field({ label: 'First name', name: 'firstName', value: pre.firstName, autocomplete: 'given-name', maxlength: 60 }),
      lastName: field({ label: 'Last name', name: 'lastName', value: pre.lastName, autocomplete: 'family-name', maxlength: 60 }),
      phone: field({ label: 'Mobile number', name: 'phone', type: 'tel', value: pre.phone, autocomplete: 'tel', inputmode: 'tel', hint: SMS_CONSENT }),
      email: emailField({ label: 'Email (optional)', name: 'email', type: 'email', value: pre.email, autocomplete: 'email', inputmode: 'email', hint: 'You can add it later in the app.' }),
    };
    const btn = button('Text me a code', { key: 'phone-signup-send', submit: true });
    const hc = humanCheck(a.webConfig);
    const submit = async (e) => {
      e && e.preventDefault();
      const values = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.value]));
      const problems = phoneSignupProblems(values);
      if (!allRight(f, problems)) return;
      if (!humanReady(hc)) return;
      const body = phoneSignupBody(values, role);
      btn.busy(true, 'Sending…');
      try {
        // An email the server would refuse after the code is used up: ask first.
        if (body.email) {
          const exists = await a.api.auth.checkExists(body.email);
          if (exists && exists.exists) { wrong(f.email, 'That email already has a NOHM account. Sign in instead, or leave it empty.'); return; }
        }
        await a.api.auth.phoneSignupSendOtp(phoneSignupStart(values, role), hc.token(), trap.fields());
        a.state.pendingPhoneSignup = body;
        codeAsked(a.state, body.phone);
        mode = 'signup-phone-code';
        draw();
      } catch (ex) {
        if (ex.status === 404) {
          // A server without phone sign-up: back to email, with plain words.
          a.state.phoneSignupOff = true;
          mode = 'signup';
          draw();
          err.textContent = PHONE_SIGNUP_UNAVAILABLE;
          return;
        }
        if (badEmail(ex)) { err.textContent = ''; wrong(f.email, ex.message); }
        else if (!phoneTaken(ex, body.phone)) err.textContent = ex.message;
      } finally {
        btn.busy(false);
        hc.reset();
      }
    };
    return h('form.b-form', { onSubmit: submit, novalidate: true }, [h('div.b-two', [f.firstName.el, f.lastName.el]), f.phone.el, f.email.el, hc.el, err, btn, h('button.b-link', { type: 'button', onClick: () => { mode = 'signup'; draw(); } }, 'Use email and a password instead'), legalLine(), trap.el]);
  }

  /** An email that already has an account (409 EMAIL_HAS_ACCOUNT): a code to it, as in the app. */
  function emailTaken(ex, address) {
    if (!ex || ex.code !== 'EMAIL_HAS_ACCOUNT') return false;
    err.textContent = 'This email already has a NOHM account.';
    err.append(h('button.b-err-link', { type: 'button', dataset: { key: 'email-to-sign-in' }, onClick: () => { forgetSignup(); a.state.signinEmail = address; show('signin-email'); } }, 'Email me a code to sign in'));
    return true;
  }

  // The landlord page's first screen: a name and an email make the account.
  // The Terms are ticked, as in the app: the server records it, and only
  // makes the account with it.
  function startForm() {
    const kept = a.state.startTyped || {};
    const name = field({ label: 'Full name', name: 'fullName', value: kept.fullName || '', autocomplete: 'name', maxlength: 120 });
    const email = emailField({ label: 'Email', name: 'email', type: 'email', value: kept.email || '', autocomplete: 'email', inputmode: 'email', hint: 'You sign in with a code we email here. No password.' });
    const tick = h('input', { type: 'checkbox', id: 'f-terms', name: 'terms', checked: Boolean(kept.agreed) });
    const page = (href, words) => h('a', { href, target: '_blank', rel: 'noopener' }, words);
    const terms = h('div.lp-start-terms', [tick, h('label', { htmlFor: 'f-terms' }, ['I agree to NOHM’s ', page('/terms', 'Terms'), ' and ', page('/privacy', 'Privacy Policy'), '.'])]);
    const btn = button('Create my account', { key: 'start-create', submit: true });
    const hc = humanCheck(a.webConfig);
    const slot = h('div.lp-start-human', [hc.el]);
    a.webConfig().then((cfg) => { if (!cfg.turnstileSiteKey) slot.classList.add('none'); }).catch(() => {});
    const submit = async (e) => {
      e && e.preventDefault();
      err.textContent = '';
      const address = email.value.trim().toLowerCase();
      if (!allRight({ fullName: name, email }, { ...(fullNameProblem(name.value) ? { fullName: fullNameProblem(name.value) } : {}), ...(isEmail(address) ? {} : { email: 'A real email address' }) })) return;
      if (!tick.checked) { err.textContent = 'Tick the box to agree to the Terms and Privacy Policy.'; tick.focus(); return; }
      if (!humanReady(hc)) return;
      btn.busy(true, 'Creating…');
      try {
        await a.account.signedIn(await a.api.auth.landlordSignup({ fullName: name.value.trim(), email: address }, hc.token()), { isNew: true });
      } catch (ex) {
        // Switched off on the server since the page asked: the phone, as before it.
        if (ex.status === 404) { a.state.quickOff = true; move('quick'); return; }
        if (badEmail(ex)) wrong(email, ex.message);
        else if (!emailTaken(ex, address)) err.textContent = ex.message;
      } finally {
        btn.busy(false);
        hc.reset();
      }
    };
    const form = h('form.b-form', { onSubmit: submit, novalidate: true }, [name.el, email.el, terms, slot, err, btn]);
    form.addEventListener('input', () => { started('email'); a.state.startTyped = { fullName: name.value, email: email.value, agreed: tick.checked }; });
    return form;
  }

  function startWays() {
    const way = (key, to, label) => h('button.b-inline', { type: 'button', dataset: { key }, onClick: () => move(to) }, label);
    return h('div.lp-start-ways', [
      a.state.phoneSignupOff ? null : h('p', [way('use-cell', 'quick', 'Use my cell instead')]),
      h('p', ['Already have an account? ', way('have-account', 'signin', 'Sign in')]),
      googleBlocked ? h('p.b-small.b-google-off', googleHow()) : null,
    ]);
  }

  // One phone field, its code, and the links to the other ways in. The same
  // request, box, decoy and consent as phoneSignupForm.
  function quickForm() {
    const typed = a.state.pendingPhoneSignup; // back from the code, to change the number
    const phone = field({ label: 'Mobile number', name: 'phone', type: 'tel', value: typed ? prettyPhone(typed.phone) : '', autocomplete: 'tel', inputmode: 'tel', hint: SMS_CONSENT });
    const btn = button('Text me a code', { key: 'quick-send', submit: true });
    const hc = humanCheck(a.webConfig);
    // The box's room is kept while the server is asked, so the button never moves under a thumb.
    const slot = h('div.lp-start-human', [hc.el]);
    a.webConfig().then((cfg) => {
      if (!cfg.turnstileSiteKey) slot.classList.add('none');
      // A server without phone sign-up: the other ways in.
      if (!cfg.phoneSignup && mode === 'quick') { a.state.phoneSignupOff = true; mode = quickOn() ? 'start' : 'signup'; draw(); }
    }).catch(() => {});
    const submit = async (e) => {
      e && e.preventDefault();
      err.textContent = '';
      const e164 = toE164US(phone.value);
      if (!e164) return wrong(phone, 'Enter a US mobile number.');
      phone.setError('');
      started('phone');
      if (!humanReady(hc)) return;
      const start = phoneSignupStart({ phone: e164 }, role);
      btn.busy(true, 'Sending…');
      try {
        await a.api.auth.phoneSignupSendOtp(start, hc.token(), trap.fields());
        a.state.pendingPhoneSignup = start;
        codeAsked(a.state, start.phone);
        move('quick-code');
      } catch (ex) {
        if (ex.status === 404) {
          a.state.phoneSignupOff = true;
          move(quickOn() ? 'start' : 'signup');
          err.textContent = PHONE_SIGNUP_UNAVAILABLE;
          return;
        }
        if (!phoneTaken(ex, e164)) err.textContent = ex.message;
      } finally {
        btn.busy(false);
        hc.reset();
      }
    };
    return h('form.b-form', { onSubmit: submit, novalidate: true }, [phone.el, slot, err, btn, trap.el]);
  }

  /** From the first screen to another of these screens (or back), from its top. */
  function move(to) {
    if (to === 'signup') quick.onLeave();
    if (to === 'quick' || to === 'start') {
      const typed = a.state.startTyped;
      clearPending(a.state);
      if (typed) a.state.startTyped = typed; // back from the cell: what they typed is still there
      quick.onReturn();
    }
    mode = to;
    draw();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function quickWays() {
    const way = (key, to, label) => h('button.b-inline', { type: 'button', dataset: { key }, onClick: () => move(to) }, label);
    return h('div.lp-start-ways', [
      googleBlocked
        ? h('p', ['Or ', way('quick-email', 'signup', 'use email')])
        : h('p', ['Or ', way('quick-google', 'signup', 'continue with Google'), ' or ', way('quick-email', 'signup', 'use email')]),
      h('p', ['Already have an account? ', way('have-account', 'signin', 'Sign in')]),
      googleBlocked ? h('p.b-small.b-google-off', googleHow()) : null,
    ]);
  }

  // Offered only when the server has phone sign-up: not on a server from
  // before /config/web (it 404s that too), nor after a send-otp 404.
  function phoneSignupButton() {
    const row = h('div.b-phonesignup', { hidden: true }, [
      button('Sign up with your phone', { kind: googleBlocked ? 'main' : 'sec', key: 'phone-signup', onClick: () => { started('phone'); mode = 'signup-phone'; draw(); } }),
      googleBlocked ? h('p.b-small.b-google-off', googleHow()) : null,
      h('p.b-or', 'or with email'),
    ]);
    if (!a.state.phoneSignupOff) {
      a.webConfig().then((cfg) => { if (cfg.phoneSignup && !a.state.phoneSignupOff) row.hidden = false; }).catch(() => {});
    }
    return row;
  }

  // `names`: the name is asked here, under the code, and given to onCode with it.
  // `emailed`: the code went to an email. `to` (the phone, unless given) is what
  // the codes are counted against, `box` whether a new one takes the "I'm human"
  // box, `resent` what's said after it, and `ways` the other ways in after the second.
  function codeForm({ phone, to = phone, emailed = false, box = true, resent = 'Sent another code.', onCode, onResend, ways = ['google'], back = 'signup', names = false, verify = 'Verify', change = 'Change my details' }) {
    const who = names ? {
      firstName: field({ label: 'First name', name: 'firstName', autocomplete: 'given-name', maxlength: 60 }),
      lastName: field({ label: 'Last name', name: 'lastName', autocomplete: 'family-name', maxlength: 60 }),
    } : null;
    const code = field({ label: emailed ? 'Code from the email' : `Code we texted ${prettyPhone(phone)}`, name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6 });
    // A new code is another text: the box again (tokens work once).
    const hc = onResend && box ? humanCheck(a.webConfig) : null;
    const still = h('div', { hidden: true });
    const offer = () => { if (stillNoCode(a.state, to) && still.hidden) { still.hidden = false; still.append(stillNo(ways)); } };
    offer();
    const resend = () => {
      if (!humanReady(hc)) return;
      a.run(async () => {
        try { await onResend(hc ? hc.token() : undefined); } finally { if (hc) hc.reset(); }
        // The last code and what was said about it are over ("Too many failed attempts…").
        code.setError('');
        code.input.value = '';
        codeAsked(a.state, to);
        offer();
      }, err, resent);
    };
    const btn = button(verify, { key: 'verify', submit: true });
    const submit = async (e) => {
      e && e.preventDefault();
      const name = who ? { firstName: who.firstName.value, lastName: who.lastName.value } : null;
      const problems = who ? phoneSignupProblems({ ...name, phone }) : {};
      if (who) for (const k of ['firstName', 'lastName']) who[k].setError(problems[k]);
      if (!/^\d{4,6}$/.test(code.value.trim())) return wrong(code, emailed ? 'The code from the email.' : 'The code from the text.');
      code.setError('');
      if (Object.keys(problems).length) return;
      btn.busy(true, 'Checking…');
      try {
        await onCode(code.value.trim(), name);
      } catch (ex) {
        // A throwaway email (phone sign-up sends it with the code) isn't the code's fault.
        if (badEmail(ex)) { code.setError(''); err.textContent = ex.message; }
        else code.setError(ex.message);
      } finally { btn.busy(false); }
    };
    setTimeout(() => code.input.focus(), 0);
    // A new code goes to a send-otp, so it carries the decoy too.
    return h('form.b-form', { onSubmit: submit, novalidate: true }, [code.el, who ? h('div.b-two', [who.firstName.el, who.lastName.el]) : null, btn, hc ? hc.el : null, err, onResend ? h('button.b-link', { type: 'button', onClick: resend }, 'Send a new code') : null, still, h('button.b-link', { type: 'button', onClick: () => { mode = back; draw(); } }, change), onResend ? trap.el : null]);
  }

  function signinForm() {
    const email = emailField({ label: 'Email', name: 'email', type: 'email', value: a.state.signinEmail || '', autocomplete: 'email', inputmode: 'email' });
    const pw = field({ label: 'Password', name: 'password', type: 'password', autocomplete: 'current-password' });
    const btn = button('Sign in', { key: 'signin', submit: true });
    const hc = humanCheck(a.webConfig);
    const submit = async (e) => {
      e && e.preventDefault();
      if (!email.value.trim()) return wrong(email, 'Your email');
      if (!pw.value) return wrong(pw, 'Your password');
      if (!humanReady(hc)) return;
      btn.busy(true, 'Signing in…');
      try {
        const address = email.value.trim().toLowerCase();
        const res = await a.api.auth.loginEmailPassword(address, pw.value, hc.token(), trap.fields());
        if (res.status === 'otp_required') {
          deviceCode(address, res);
          return;
        }
        await a.account.signedIn(res);
      } catch (ex) {
        // A paused or blocked account, or the spam checks' "try again"
        // (400 TRY_AGAIN), gets the server's words, not "don't match".
        // So does an account with no phone to text a new browser's code to.
        const noPhone = ex.code === 'NO_PHONE_USE_EMAIL_CODE';
        const theirs = isAccountStop(ex.body) || ex.code === 'TRY_AGAIN' || noPhone;
        const mismatch = (ex.status === 401 || ex.status === 400) && !theirs;
        if (badEmail(ex)) { err.textContent = ''; wrong(email, ex.message); }
        else err.textContent = mismatch ? 'That email and password don’t match.' : ex.message;
        // Many accounts have none (Google, a phone, the app's quick sign-up): said to everyone, so it tells nobody who has one.
        if (mismatch || noPhone) err.append(h('button.b-err-link', { type: 'button', dataset: { key: 'no-password' }, onClick: toEmailCode }, noPhone ? 'Email me a code' : 'Signed up without a password? Use a code or Google instead.'));
      } finally {
        btn.busy(false);
        hc.reset();
      }
    };
    const toEmailCode = () => { a.state.signinEmail = email.value.trim(); show('signin-email'); };
    const emailBtn = h('button.b-link', { type: 'button', dataset: { key: 'email-code' }, onClick: toEmailCode }, 'Email me a code instead');
    const phoneBtn = h('button.b-link', { type: 'button', onClick: () => { mode = 'signin-phone'; draw(); } }, 'Sign in with a text code instead');
    return h('form.b-form', { onSubmit: submit, novalidate: true }, [email.el, pw.el, hc.el, err, btn, h('div', [emailBtn, phoneBtn]), trap.el]);
  }

  /** A new browser's code went out (texted, or emailed while texts are off): on to its step. `byEmail`: they came with an emailed code. */
  function deviceCode(email, res, byEmail = false) {
    const emailedTo = res.sentTo === 'email' ? (res.maskedEmail || res.maskedPhone) : null;
    a.state.pendingLogin = { email, maskedPhone: res.maskedPhone, emailedTo, byEmail };
    codeAsked(a.state, emailedTo || res.maskedPhone);
    show('signin-code');
  }

  // A code by email, no password: the way back in for an account with neither
  // a password nor a phone. No "I'm human" box: the server doesn't take one here.
  function emailSigninForm() {
    const email = emailField({ label: 'Email', name: 'email', type: 'email', value: a.state.signinEmail || '', autocomplete: 'email', inputmode: 'email' });
    const btn = button('Email me a code', { key: 'email-code-send', submit: true });
    const submit = async (e) => {
      e && e.preventDefault();
      const address = email.value.trim().toLowerCase();
      if (!isEmail(address)) return wrong(email, 'A real email address');
      email.setError('');
      err.textContent = '';
      btn.busy(true, 'Sending…');
      try {
        await a.api.auth.loginEmailSendCode(address);
        a.state.signinEmail = address;
        a.state.pendingLogin = { email: address };
        codeAsked(a.state, address);
        show('signin-email-code');
      } catch (ex) { err.textContent = ex.message; } finally { btn.busy(false); }
    };
    return h('form.b-form', { onSubmit: submit, novalidate: true }, [email.el, err, btn, h('div', [
      h('button.b-link', { type: 'button', onClick: () => { mode = 'signin-phone'; draw(); } }, 'Text me a code instead'),
      h('button.b-link', { type: 'button', onClick: () => { mode = 'signin'; draw(); } }, 'Use my password instead'),
    ])]);
  }

  /** Under an emailed code, always: where it went, the spam folder, and a way to change the address. */
  function notThere(line, changeTo) {
    const to = a.state.pendingLogin.email;
    return h('div.b-nocode', [
      h('p.b-line', line),
      h('p.b-line', 'Not there? Check your spam or junk folder.'),
      meantButton(to, (fixed) => { a.state.signinEmail = fixed; show(changeTo); }),
      h('button.b-inline', { type: 'button', dataset: { key: 'change-email' }, onClick: () => { a.state.signinEmail = to; show(changeTo); } }, 'Wrong address? Change it'),
    ]);
  }

  /** The emailed sign-in code. It never says whether the address has an account: the server doesn't. */
  function emailCodeStep() {
    const { email } = a.state.pendingLogin;
    return [
      notThere(['If ', h('b', email), ' has a NOHM account, we just emailed it a code.'], 'signin-email'),
      codeForm({
        // "Sent" would be untrue for an address with no account, a mistyped one say.
        to: email, emailed: true, box: false, resent: 'Check your email again.', back: 'signin', change: 'Use my password instead',
        ways: ['google', 'other-email', 'text'],
        onCode: async (code) => {
          const res = await a.api.auth.loginEmailVerifyCode(email, code);
          if (res.status === 'otp_required') return deviceCode(email, res, true);
          await a.account.signedIn(res);
        },
        onResend: () => a.api.auth.loginEmailSendCode(email),
      }),
    ];
  }

  /** The new browser's code, after a password or an emailed code. */
  function deviceCodeStep() {
    const { email, maskedPhone, emailedTo, byEmail } = a.state.pendingLogin;
    return [
      emailedTo ? notThere(['New browser. We emailed a code to ', h('b', emailedTo), '.'], 'signin') : h('p.b-line', `New browser. We texted a code to ${maskedPhone || 'your phone'}.`),
      codeForm({
        to: emailedTo || maskedPhone, phone: maskedPhone || '', emailed: Boolean(emailedTo), back: 'signin', change: 'Back to sign in',
        ways: ['google', emailedTo ? 'other-email' : byEmail ? null : 'email'],
        onCode: async (code) => a.account.signedIn(await a.api.auth.loginVerifyDeviceOtp(email, code)),
      }),
    ];
  }

  /**
   * After the second code to the same place: "Still no code?" and the other
   * ways in. `ways`: 'google' (and Apple where it's on), 'email' or 'text'
   * (a code there instead), 'other-email', and 'google-phone' or 'apple-phone'
   * (a new account by Google or Apple: the number is what's left to change).
   */
  function stillNo(ways) {
    const link = (key, to, label) => h('button.b-link', { type: 'button', dataset: { key }, onClick: () => show(to) }, label);
    const social = [];
    if (ways.includes('google')) { social.push(googleRow()); withApple(social); }
    return h('div.b-still', [
      h('p.b-still-t', 'Still no code?'),
      ...social,
      ways.includes('other-email') ? link('still-other-email', a.state.pendingLogin.emailedTo ? 'signin' : 'signin-email', 'Use a different email') : null,
      ways.includes('email') ? link('still-email', 'signin-email', 'Email me a code instead') : null,
      ways.includes('text') ? link('still-text', 'signin-phone', 'Text me a code instead') : null,
      ways.includes('google-phone') ? link('still-number', 'google-phone', 'Use a different number') : null,
      ways.includes('apple-phone') ? link('still-number', 'apple-phone', 'Use a different number') : null,
      h('a.b-link', { href: HELP_MAIL }, 'Get help'),
    ]);
  }

  function phoneSigninForm() {
    const phone = field({ label: 'Mobile number', name: 'phone', type: 'tel', value: a.state.signinPhone ? prettyPhone(a.state.signinPhone) : '', autocomplete: 'tel', inputmode: 'tel', hint: SMS_CONSENT });
    const btn = button('Text me a code', { key: 'phone', submit: true });
    const hc = humanCheck(a.webConfig);
    const submit = async (e) => {
      e && e.preventDefault();
      const e164 = toE164US(phone.value);
      if (!e164) return wrong(phone, 'A US mobile number');
      if (!humanReady(hc)) return;
      btn.busy(true, 'Sending…');
      try {
        const res = await a.api.auth.loginSendOtp(e164, hc.token(), trap.fields());
        // While texts are off the server emails it instead, and says where.
        a.state.pendingLogin = { phone: e164, emailedTo: (res && res.sentTo === 'email' && res.maskedEmail) || null };
        codeAsked(a.state, e164);
        mode = 'signin-phone-code';
        draw();
      } catch (ex) {
        // The server's "Account not found": said as the Google one is (nohm/social.js), with the way on.
        const none = ex.status === 401 && ex.message === 'Account not found';
        err.textContent = none ? 'There’s no NOHM account with this number yet. If you signed up another way, use that.' : ex.message;
        if (none) err.append(h('button.b-err-link', { type: 'button', dataset: { key: 'no-account' }, onClick: () => { if (quick) move(home()); else show('signup'); } }, 'Create a new account'));
      } finally { btn.busy(false); hc.reset(); }
    };
    return h('form.b-form', { onSubmit: submit, novalidate: true }, [phone.el, hc.el, err, btn, h('div', [h('button.b-link', { type: 'button', onClick: () => { mode = 'signin-email'; draw(); } }, 'Email me a code instead'), h('button.b-link', { type: 'button', onClick: () => { mode = 'signin'; draw(); } }, 'Use my password instead')]), trap.el]);
  }

  function draw() {
    clear(wrap);
    err.textContent = '';
    trap.restart();
    a.state.accountMode = mode;
    // Why a sign-in at Apple didn't finish: said once, above the buttons.
    const back = a.state.accountError;
    a.state.accountError = null;
    const backLine = back ? h('p.b-err.b-back', { role: 'alert' }, back) : null;
    if (mode === 'start') {
      if (opts.onSignupShown) opts.onSignupShown();
      if (a.state.quickOff === undefined) {
        a.quickSignup().then((on) => {
          if (on === null || a.state.quickOff !== undefined) return; // couldn't ask: the sign-up itself will say
          a.state.quickOff = !on;
          if (!on && mode === 'start') { mode = quick.past || a.state.phoneSignupOff ? 'signup' : 'quick'; draw(); }
        });
      }
      const social = [googleRow()].filter(Boolean);
      withApple(social, { googleFirst: true });
      append(wrap, [quick.intro(), backLine, h('div.lp-start-social', social), startForm(), startWays(), quick.fine(), legalLine(), trustMarks({ webConfig: a.webConfig })]);
      return;
    }
    if (mode === 'quick' && quickOn()) {
      append(wrap, [head('Use your cell.', 'We text you a code. That’s your sign-in, no password.'), quickForm(), h('div.b-foot', [button('Back', { kind: 'sec', key: 'quick-back', onClick: () => move('start') })]), legalLine(), trustMarks({ webConfig: a.webConfig })]);
      return;
    }
    if (mode === 'quick') {
      if (opts.onSignupShown) opts.onSignupShown();
      append(wrap, [quick.intro(), quickForm(), quickWays(), quick.fine ? quick.fine() : null, legalLine(), trustMarks({ webConfig: a.webConfig })]);
      return;
    }
    if (mode === 'google-none' || mode === 'apple-none') {
      const provider = mode === 'google-none' ? 'Google' : 'Apple';
      append(wrap, [head('One quick thing.', noAccountLine(provider)), noAccountStep(provider), trustMarks({ webConfig: a.webConfig })]);
      return;
    }
    const title = mode.startsWith('signin') ? 'Welcome back' : opts.signupTitle || 'Create your NOHM account';
    const sub = mode.startsWith('signin') ? opts.signinSub || '' : opts.signupSub || 'Takes a minute.';
    const body = [];
    if (mode === 'signup') body.push(googleRow(), phoneSignupButton(), signupForm());
    else if (mode === 'signup-phone') body.push(phoneSignupForm());
    else if (mode === 'signup-phone-code') body.push(codeForm({ phone: a.state.pendingPhoneSignup.phone, back: 'signup-phone', onCode: async (code) => a.account.signedIn(await a.api.auth.phoneSignupVerify(a.state.pendingPhoneSignup, code)), onResend: (human) => a.api.auth.phoneSignupSendOtp(phoneSignupStart(a.state.pendingPhoneSignup, role), human, trap.fields()) }));
    else if (mode === 'quick-code') body.push(codeForm({ phone: a.state.pendingPhoneSignup.phone, back: 'quick', names: true, verify: 'Create my account', change: 'Change my number', onCode: async (code, name) => a.account.signedIn(await a.api.auth.phoneSignupVerify(phoneSignupBody({ ...name, phone: a.state.pendingPhoneSignup.phone }, role), code)), onResend: (human) => a.api.auth.phoneSignupSendOtp(a.state.pendingPhoneSignup, human, trap.fields()) }));
    else if (mode === 'signup-code') body.push(codeForm({ phone: a.state.pendingSignup.phone, onCode: async (code) => a.account.signedIn(await a.api.auth.emailSignupVerify(a.state.pendingSignup, code)), onResend: (human) => a.api.auth.emailSignupSendOtp(a.state.pendingSignup, human, trap.fields()) }));
    else if (mode === 'google-phone') body.push(socialPhoneForm('Google', a.state.pendingGoogle, 'google-code'));
    else if (mode === 'google-code') body.push(codeForm({ phone: a.state.pendingGoogle.phone, ways: ['google-phone'], onCode: async (code) => a.account.signedIn(await a.api.auth.googleSignupWithPhone(a.state.pendingGoogle.idToken, a.state.pendingGoogle.phone, code, role)), onResend: (human) => a.api.auth.socialSignupSendOtp(a.state.pendingGoogle.phone, human, trap.fields()) }));
    else if (mode === 'apple-phone') body.push(socialPhoneForm('Apple', a.state.pendingApple, 'apple-code'));
    else if (mode === 'apple-code') body.push(codeForm({ phone: a.state.pendingApple.phone, back: 'apple-phone', ways: ['apple-phone'], onCode: async (code) => a.account.signedIn(await a.api.auth.appleSignupWithPhone(a.state.pendingApple.signupToken, a.state.pendingApple.phone, code, role)), onResend: (human) => a.api.auth.socialSignupSendOtp(a.state.pendingApple.phone, human, trap.fields()) }));
    else if (mode === 'signin') body.push(googleRow(), signinForm());
    else if (mode === 'signin-code') body.push(...deviceCodeStep());
    else if (mode === 'signin-email') body.push(googleRow(), emailSigninForm());
    else if (mode === 'signin-email-code') body.push(...emailCodeStep());
    else if (mode === 'signin-phone') body.push(phoneSigninForm());
    else if (mode === 'signin-phone-code') body.push(a.state.pendingLogin.emailedTo ? h('div.b-nocode', [h('p.b-line', ['We emailed a code to ', h('b', a.state.pendingLogin.emailedTo), '.']), h('p.b-line', 'Not there? Check your spam or junk folder.')]) : null, codeForm({ phone: a.state.pendingLogin.phone, emailed: Boolean(a.state.pendingLogin.emailedTo), back: 'signin-phone', change: 'Use a different number', ways: ['google', 'email'], onCode: async (code) => a.account.signedIn(await a.api.auth.loginVerifyOtp(a.state.pendingLogin.phone, code)), onResend: (human) => a.api.auth.loginSendOtp(a.state.pendingLogin.phone, human, trap.fields()) }));
    if (mode === 'signup' || mode === 'signin') withApple(body);
    if (mode === 'signin-email') withApple(body); // beside Google there too
    // A referred pro's welcome stands in for the plain header on the
    // first sign-up screens; "Sign in" and the later steps keep the head.
    const signingIn = mode.startsWith('signin');
    if (!signingIn && opts.onSignupShown) opts.onSignupShown();
    const header = opts.welcome && (mode === 'signup' || mode === 'signup-phone') ? welcomeBlock(opts.welcome) : mode === 'quick-code' ? head('Check your texts.', 'Enter the code and your name to finish.') : head(title, sub, signingIn ? null : opts.signupNote);
    // The first screen's other ways in lead back to it (a code screen has its own way back).
    const backToStart = quick && (quickOn() || !a.state.phoneSignupOff) && !mode.endsWith('code') ? h('div.b-foot', [button('Back', { kind: 'sec', key: 'quick-back', onClick: () => move(home()) })]) : null;
    append(wrap, [opts.above && !signingIn ? opts.above() : null, header, mode === 'signup' || mode === 'signup-phone' || mode === 'signin' ? tabs() : null, backLine, ...body, backToStart || footer(a), trustMarks({ webConfig: a.webConfig })]);
  }
  draw();
  return wrap;
}

