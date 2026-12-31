// The agreement sheet: the terms, the name typed by hand, and an email proven
// by Google, Apple or a code. A modal <dialog> like the state picker's. The
// server and the sign-in scripts load when it first opens, never before.
import { h, clear } from '/nohm/dom.js';
import { AGREE, CODE_NOTE, DISCLOSURE, DOC_TERMS_VERSION, HONEST, NAME_MAX, STAMP_NOTE, codeFrom, emailFrom, forgetAgreement, nameFrom, problem, saveAgreement, savedAgreement } from './terms.js';

const RESEND_SECONDS = 30;
const PENDING = 'nohm-docs-agreeing'; // this tab, while the page is at Apple
const local = () => window.localStorage;
const out = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);

/**
 * `onChange(agreement)` runs when someone has agreed, and with null when it is
 * forgotten. `download(about)` gets the file, for resume(). Returns
 * { agreed(), forget(), open(about, after, from), resume(), recall() }: `about`
 * is { document, state }, `after` runs once they have.
 */
export function makeAgreement(onChange, download) {
  let kept = savedAgreement(local), about = null, after = null, opener = null, timer = 0, server = null;
  const load = () => (server ??= import('./server.js').catch((ex) => { server = null; throw ex; }));

  const title = h('h2', { id: 'agree-title', tabIndex: -1 });
  const body = h('div.sheet__body');
  const close = h('button.sheet__close', { type: 'button', onClick: () => sheet.close() }, 'Close');
  const sheet = h('dialog.sheet.agree', { 'aria-labelledby': 'agree-title' }, [h('div.sheet__top', [title, close]), body]);
  sheet.addEventListener('close', () => { clearInterval(timer); after = null; opener?.focus(); });
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); }); // the page behind it
  document.body.append(sheet);

  function screen(words, ...kids) {
    clearInterval(timer);
    title.textContent = words;
    clear(body).append(...kids.filter(Boolean));
    body.scrollTop = 0;
    title.focus();
  }
  const errorLine = (id) => h('p.b-err', { id, role: 'alert' });
  const fieldOf = (label, attrs, err) => {
    const input = h('input', { type: 'text', 'aria-describedby': err.id, ...attrs });
    input.addEventListener('input', () => { err.textContent = ''; input.removeAttribute('aria-invalid'); });
    return { input, el: h('div.agree__field', [h('label', { htmlFor: attrs.id }, label), input, err]) };
  };
  const wrong = (input, err, words) => { err.textContent = words; input.setAttribute('aria-invalid', 'true'); input.focus(); };

  function agreed(name, receipt) {
    kept = { name, version: DOC_TERMS_VERSION, date: new Date().toISOString(), receipt };
    saveAgreement(kept, local);
    onChange(kept);
  }
  function done(name, receipt) {
    const next = after;
    agreed(name, receipt);
    sheet.close();
    next?.();
  }

  // Step 1. `typed`: what they had, coming back from step 2 or from Apple.
  function first(typed = {}, said = '') {
    const nameErr = errorLine('agree-name-err'), emailErr = errorLine('agree-email-err'), wayErr = errorLine('agree-way-err');
    const name = fieldOf(['Full name', h('span', 'Type it to agree')], { id: 'agree-name', className: 'agree__sign', value: typed.name || '', maxLength: NAME_MAX, autocomplete: 'off', autocapitalize: 'words', spellcheck: false, enterkeyhint: 'next' }, nameErr);
    const email = fieldOf(['Your email', h('span', CODE_NOTE)], { id: 'agree-email', className: 'agree__box', type: 'email', inputmode: 'email', value: typed.email || '', autocomplete: 'email', autocapitalize: 'off', spellcheck: false, enterkeyhint: 'send' }, emailErr);
    const needName = () => {
      const n = nameFrom(name.input.value);
      if (!n) wrong(name.input, nameErr, 'Type your full name to agree.');
      return n;
    };
    wayErr.textContent = said;

    const send = h('button.b-btn.sec', { type: 'submit' }, 'Email me a code');
    const form = h('form.agree__form', { noValidate: true, onSubmit: async (e) => {
      e.preventDefault();
      const n = needName(), to = emailFrom(email.input.value);
      if (!n) return;
      if (!to) return wrong(email.input, emailErr, 'Check your email address.');
      wayErr.textContent = '';
      send.disabled = true;
      send.textContent = 'Sending…';
      try {
        await (await load()).sendCode({ ...about, name: n }, to);
        if (sheet.open) second({ name: n, email: to });
      } catch (ex) { wayErr.textContent = problem(ex); }
      send.disabled = false;
      send.textContent = 'Email me a code';
    } }, [
      name.el,
      h('p.agree__note', STAMP_NOTE),
      h('p.agree__note', [DISCLOSURE, ' ', out('/privacy/', 'Privacy')]),
      ways(needName, wayErr),
      email.el,
      send,
      wayErr,
    ]);
    screen('Before you download',
      h('div.agree__terms', [h('p', HONEST), h('p', AGREE), h('p', out('/terms/#g-2', 'Read the full terms'))]),
      form);
  }

  // Google and Apple, as on /join (nohm/google.js, nohm/apple.js). Each shows
  // only once it can work; the code by email is always there. The name comes
  // first: until there is one, a tap on either asks for it.
  function ways(needName, err) {
    const google = h('div.b-google', { hidden: true }), apple = h('div', { hidden: true });
    const box = h('div.agree__ways', { hidden: true }, [google, apple, h('p.b-or', 'or')]);
    const guard = (e) => { if (!needName()) { e.preventDefault(); e.stopPropagation(); } };
    box.addEventListener('click', guard, true);
    const proven = async (proof) => {
      const n = needName();
      if (!n) return;
      err.textContent = '';
      try {
        const { receipt } = await (await load()).checkProvider({ ...about, name: n }, proof);
        if (sheet.open) done(n, receipt);
        else agreed(n, receipt);
      } catch (ex) { err.textContent = problem(ex); }
    };
    (async () => {
      const [{ api }, g, a, web] = await Promise.all([load(), import('/nohm/google.js'), import('/nohm/apple.js'), import('/nohm/web-config.js')]);
      a.createAppleSwitch(api)().then((on) => {
        if (!on) return;
        const row = a.appleRow({ api, appleOn: async () => true }, { mode: 'signup', onClick: () => remember(needName()) });
        apple.append(row);
        apple.hidden = box.hidden = false;
      });
      if (g.inAppBrowser(navigator.userAgent)) return; // Google won't sign in there
      const cfg = await web.createWebConfig(api)();
      if (!cfg.googleClientId) return;
      google.hidden = box.hidden = false;
      try {
        await g.mountGoogleButton({ host: google, clientId: cfg.googleClientId, onToken: (idToken) => proven({ provider: 'google', idToken }) });
        // Google's button is another site's frame: a tap on it can't be
        // stopped, so it is out of reach until there is a name.
        const input = document.getElementById('agree-name');
        const reach = () => { if (google.firstElementChild) google.firstElementChild.inert = !nameFrom(input.value); };
        input.addEventListener('input', reach);
        reach();
      } catch { google.hidden = true; box.hidden = apple.hidden; }
    })().catch(() => { /* the code by email still works */ });
    return box;
  }

  // Step 2: the code.
  function second({ name, email }) {
    const err = errorLine('agree-code-err');
    const code = fieldOf(['Enter the 6-digit code we sent to ', h('b', email)], { id: 'agree-code', className: 'agree__sign agree__code', inputmode: 'numeric', autocomplete: 'one-time-code', maxLength: 12, enterkeyhint: 'done' }, err);
    const go = h('button.b-btn', { type: 'submit' }, 'Agree and download');
    if (!after) go.textContent = 'Agree';
    const label = go.textContent;
    let busy = false;
    const form = h('form.agree__form', { noValidate: true, onSubmit: async (e) => {
      e.preventDefault();
      if (busy) return;
      const digits = codeFrom(code.input.value);
      if (!digits) return wrong(code.input, err, 'Type the 6 digits from the email.');
      busy = go.disabled = true;
      go.textContent = 'Checking…';
      try {
        const { receipt } = await (await load()).checkCode(email, digits);
        if (sheet.open) done(name, receipt);
        else agreed(name, receipt);
      } catch (ex) { wrong(code.input, err, problem(ex)); }
      busy = go.disabled = false;
      go.textContent = label;
    } }, [code.el, go]);
    code.input.addEventListener('input', () => { if (codeFrom(code.input.value) && code.input.value.trim().length === 6) form.requestSubmit(); });

    const said = h('p.agree__said', { role: 'status' });
    const again = h('button.b-link', { type: 'button', onClick: async () => {
      again.disabled = true;
      said.textContent = '';
      try {
        await (await load()).sendCode({ ...about, name }, email);
        code.input.value = err.textContent = '';
        said.textContent = 'Sent. Use the newest email.';
        wait();
      } catch (ex) { said.textContent = problem(ex); again.disabled = false; }
    } });
    function wait() {
      let left = RESEND_SECONDS;
      const tick = () => {
        again.disabled = left > 0;
        again.textContent = left > 0 ? `Send a new code in ${left}s` : 'Send a new code';
        if (left-- <= 0) clearInterval(timer);
      };
      clearInterval(timer);
      tick();
      timer = setInterval(tick, 1000);
    }
    screen('Check your email', form,
      h('p.agree__note', 'It works for 10 minutes. If it isn’t there, look in your spam or junk folder.'),
      said, again,
      h('button.b-link', { type: 'button', onClick: () => first({ name }) }, 'Use a different email'));
    wait();
    code.input.focus();
  }

  // Off to Apple: the page leaves, so this tab keeps what they were doing.
  function remember(name) {
    try { window.sessionStorage.setItem(PENDING, JSON.stringify({ name, about, version: DOC_TERMS_VERSION })); } catch { /* it can't be finished then: resume() says so */ }
  }
  /** Back from Apple: finish, then offer the download, which now needs a tap. */
  async function resume() {
    if (!/^#apple(_error)?=/.test(window.location.hash)) return;
    const { takeAppleReturn, APPLE_ENDED } = await import('/nohm/apple.js');
    const back = takeAppleReturn({ loc: window.location, hist: window.history, store: window.sessionStorage });
    let was = null;
    try {
      was = JSON.parse(window.sessionStorage.getItem(PENDING));
      window.sessionStorage.removeItem(PENDING);
    } catch { /* nothing to finish */ }
    const name = nameFrom(was?.name);
    if (!back || !name || !was.about) return;
    const file = was.about.document !== 'all';
    about = was.about;
    const get = () => download(was.about);
    after = file ? get : null;
    opener = null;
    if (!sheet.open) sheet.showModal();
    if (back.error || was.version !== DOC_TERMS_VERSION) return first({ name }, back.error === 'cancelled' ? '' : APPLE_ENDED);
    screen('One moment', h('p.agree__note', 'Confirming your email with Apple.'));
    try {
      const { receipt } = await (await load()).checkProvider({ ...about, name }, { provider: 'apple', handoff: back.handoff, verifier: back.verifier });
      agreed(name, receipt);
      if (!file) return sheet.close();
      screen('You’re all set', h('p.agree__note', `Agreed as ${name}.`), h('button.b-btn', { type: 'button', onClick: () => { sheet.close(); get(); } }, 'Download'));
    } catch (ex) { first({ name }, problem(ex)); }
  }

  return {
    agreed: () => kept,
    forget() {
      kept = null;
      forgetAgreement(local);
      onChange(null);
    },
    open(what, next = null, from = null) {
      about = what;
      after = next;
      opener = from;
      sheet.showModal();
      first({ name: '' });
    },
    resume,
    recall() { kept = savedAgreement(local) || kept; return kept; },
  };
}
