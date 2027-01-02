// Before the listing itself: the first screen, the account (nohm/account.js),
// whose rental it is, its address, the card the server asks for from the
// second rental on, and the code that proves a phone or an email.

import { h, clear, button, field } from '../../nohm/dom.js';
import { accountScreen, SMS_CONSENT } from '../../nohm/account.js';
import { prettyPhone, toE164US } from '../../nohm/format.js';
import { trustMarks } from '../../nohm/trust.js';
import { CARD_UNAVAILABLE } from '../../nohm/web-config.js';
import { mountCardForm } from '../../book/ui/card.js';
import { streetOf } from '../../join/lib/landlord.js';
import { rentalState, sameStreet } from '../lib/facts.js';
import { addRental, needsCard } from '../lib/rental.js';
import { screen, backRow, icon, errLine, inline, friendly, actionButton } from './parts.js';

const signedInAs = (a) => {
  const u = a.state.user || {};
  return h('p.b-small', ['Signed in as ', h('b', u.email || prettyPhone(u.phone) || ''), ' · ', inline('Sign out', 'sign-out', () => a.signOut())]);
};

const matchRow = (p, onClick) => h('button.b-match', { type: 'button', onClick }, [icon('pin'), h('span', [h('b', p.mainText || p.description), h('small', p.secondaryText || '')])]);

/** The first screen: one address box, its suggestions, one button. */
export function startScreen(a) {
  const address = field({ label: 'Rental address', name: 'address', value: a.start.address, placeholder: '123 Main St, Springfield', autocomplete: 'off', maxlength: 200 });
  const matches = h('div.b-matches.lp-matches.ly-matches', { id: 'ly-start-matches', hidden: true });
  const said = h('p.ly-sr', { role: 'status' });
  address.input.setAttribute('aria-controls', 'ly-start-matches');
  address.input.spellcheck = false;
  let place = a.start.place || null;
  let timer = null;
  let asked = 0;
  const shut = () => { clearTimeout(timer); asked += 1; matches.hidden = true; said.textContent = ''; };
  const pick = (p) => {
    shut();
    place = p;
    address.input.value = p.description || p.mainText;
    address.setError('');
    a.setStart(address.value, place);
    go.focus({ preventScroll: true });
  };
  async function look() {
    const text = address.value.trim();
    // A house number and the start of a street, as the server wants it.
    if (!/^\d+[a-z]?[ ,]+.*[a-z]{2}/i.test(text)) { shut(); return; }
    const mine = ++asked;
    let found = [];
    // No list is no trouble: the address is still picked after the account.
    try { found = ((await a.api.places.suggest(text)) || {}).predictions || []; } catch { /* a plain box */ }
    if (mine !== asked) return;
    clear(matches);
    for (const p of found.slice(0, 4)) matches.append(matchRow(p, () => pick(p)));
    matches.hidden = !found.length;
    said.textContent = found.length ? 'Addresses found. Pick yours from the list below.' : '';
    // Over the phone's keyboard: the box goes to the top, the list under it.
    if (found.length && window.innerWidth < 700 && address.input === document.activeElement) address.el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  address.input.addEventListener('input', () => { place = null; address.setError(''); clearTimeout(timer); timer = setTimeout(look, 250); });
  // Back in the box, or back on this screen, with a street and no place
  // picked: the list is there again, not half an address on its own.
  const again = () => { if (!place && matches.hidden) look(); };
  address.input.addEventListener('focus', again);
  if (address.value.trim()) again();
  a.onLeave(shut);
  const go = button('List my rental', { key: 'start', submit: true });
  const submit = (e) => {
    e.preventDefault();
    const text = address.value.trim().replace(/\s+/g, ' ');
    if (text.length < 5) { address.setError('Type the rental’s street address.'); address.input.focus(); return; }
    a.setStart(text, place);
    a.show('account');
  };
  return h('section.b-screen.ly-start', [
    h('h1.b-h1', 'List your rental. Free.'),
    h('p.b-sub', 'Type the address. Add photos and the rent. Share one link anywhere.'),
    h('form.b-form', { onSubmit: submit, noValidate: true }, [address.el, matches, said, go]),
    h('p.ly-have', ['Have an account? ', inline('Sign in', 'have-account-start', () => { a.setStart(address.value.trim(), place); a.state.accountMode = 'signin'; a.show('account'); })]),
  ]);
}

/** The shared sign-up, with this page's own words over it. */
export function signupScreen(a) {
  const back = () => { a.state.accountMode = null; a.show('start'); };
  return h('div', [backRow(back), accountScreen(a, {
    role: 'PROPERTY_MANAGER',
    signupTitle: 'Save your listing.',
    signupSub: 'Takes a minute.',
    signinSub: 'Sign in to pick up where you left off.',
    quick: {
      past: false,
      onLeave() {},
      onReturn() {},
      intro: () => h('header.lp-start.ly-signup', [
        h('h1.b-h1', 'Save your listing.'),
        a.start.address ? h('p.ly-for', [icon('pin'), h('span', a.start.address)]) : null,
      ]),
      fine: () => null,
    },
  })]);
}

/** An account without the Rentals side: added to it, nothing else changes. */
export function sideScreen(a) {
  const err = errLine();
  const go = actionButton('Add rentals to my account', { key: 'add-landlord', busy: 'Adding…', err, fn: async () => {
    try { await a.api.auth.addSide('PROPERTY_MANAGER'); } catch (ex) { if (!(ex && ex.status === 409)) throw ex; }
    await a.restart();
  } });
  return screen([
    h('h1.b-h1', 'You already have a NOHM account.'),
    h('p.b-sub', 'Add rentals to it and keep going. Everything else on it stays as it is.'),
    err, signedInAs(a),
  ], [go]);
}

/** A landlord who already has rentals: pick one, continue a draft, or add another. */
export function pickScreen(a) {
  const typed = a.start.address;
  const rows = [...a.state.rentals];
  const match = typed && rows.find((p) => sameStreet(typed, streetOf(p)));
  if (match) rows.sort((x, y) => (y === match) - (x === match));
  const err = errLine();
  const list = h('div.b-choices.ly-rentals', rows.map((p) => {
    const state = h('small', ' ');
    const act = h('span.ly-act', '');
    const row = h('button.b-choice', { type: 'button', dataset: { key: 'rental', rental: p.id }, onClick: async () => {
      err.textContent = '';
      row.disabled = true;
      try {
        if (match) a.setStart('');
        await a.openRental(p);
      } catch (ex) { row.disabled = false; err.textContent = friendly(ex); }
    } }, [h('span', [h('b', streetOf(p)), h('small', [p.city, p.state].filter(Boolean).join(', ')), state]), act, icon('next', 'lp-tile-go')]);
    a.listingOf(p.id).then((l) => { const [words, verb] = rentalState(l); state.textContent = words; act.textContent = verb; }, () => { state.textContent = ''; act.textContent = 'Open'; });
    return row;
  }));
  return screen([
    h('h1.b-h1', 'Which rental?'),
    h('p.b-sub', typed && !match ? `“${typed}” isn’t one of your rentals yet. Add it, or pick one below.` : 'Pick one of yours, or add another.'),
    h('div.ly-pick-add', [button(typed && !match ? 'Add this address' : 'Add another rental', { kind: typed && !match ? 'main' : 'sec', key: 'add-another', onClick: () => a.show('address') })]),
    list, err, signedInAs(a),
  ]);
}

/** The address, from Google's list, so the rental is a real place on NOHM. */
export function addressScreen(a) {
  const s = a.state.adding || (a.state.adding = { place: a.start.place || null, unit: '' });
  const err = errLine();
  const note = h('p.b-small', { hidden: true });
  const q = h('input.b-search', {
    type: 'text', id: 'f-address', name: 'address', value: a.start.address, placeholder: 'Start typing the address', autocomplete: 'off',
    enterKeyHint: 'search', spellcheck: false, 'aria-label': 'Rental address', 'aria-controls': 'ly-matches',
  });
  const matches = h('div.b-matches.lp-matches', { id: 'ly-matches', hidden: true });
  const search = h('div.b-searchwrap', [icon('pin', ''), q]);
  const picked = h('div.lp-picked', { hidden: true });
  const unit = h('input', { type: 'text', id: 'f-unit', name: 'unit', autocomplete: 'off', placeholder: 'Apt, unit or suite', maxLength: 20, value: s.unit });
  unit.addEventListener('input', () => { s.unit = unit.value.trim(); });

  const go = actionButton('Use this address', { key: 'add-rental', busy: 'Adding your rental…', err, fn: async () => {
    s.unit = unit.value.trim();
    try {
      await a.added(await addRental(a.api, s.place, s.unit));
    } catch (ex) {
      if (!needsCard(ex)) throw ex;
      s.cardWords = ex.message;
      a.show('card');
    }
  } });

  function draw() {
    clear(picked);
    picked.hidden = !s.place;
    search.hidden = Boolean(s.place);
    if (s.place) { matches.hidden = true; note.hidden = true; }
    go.disabled = !s.place;
    if (!s.place) return;
    picked.append(icon('pin'), h('span', [h('b', s.place.mainText || s.place.description), h('small', s.place.secondaryText || '')]),
      inline('Change', 'change-address', () => { s.place = null; draw(); q.focus(); look(); }));
  }

  let timer = null;
  let asked = 0;
  async function look() {
    const text = q.value.trim();
    err.textContent = '';
    if (text.length < 4) { matches.hidden = true; note.hidden = true; return; }
    const mine = ++asked;
    try {
      const r = await a.api.places.autocomplete(text);
      if (mine !== asked || s.place) return;
      const found = (r && r.predictions) || [];
      clear(matches);
      for (const p of found) {
        matches.append(matchRow(p, () => { s.place = p; draw(); }));
      }
      matches.hidden = !found.length;
      note.hidden = false;
      note.textContent = found.length ? 'Tap your rental’s address.' : 'No match yet. Check the street number, name and city.';
    } catch (ex) {
      if (mine === asked) err.textContent = friendly(ex);
    }
  }
  q.addEventListener('input', () => { clearTimeout(timer); a.setStart(q.value.trim()); timer = setTimeout(look, 300); });
  a.onLeave(() => { clearTimeout(timer); asked += 1; });

  draw();
  if (!s.place) look();
  return screen([
    a.state.rentals.length ? backRow(() => a.show('pick')) : null,
    h('h1.b-h1', 'Confirm the address.'),
    h('p.b-sub', 'Pick it from the list so renters find the right place.'),
    h('div.lp-form', [search, note, matches, picked, h('label.b-field', { htmlFor: 'f-unit' }, [h('span.b-label', ['Unit ', h('span.lp-opt', '(optional)')]), unit])]),
    err, signedInAs(a),
  ], [go]);
}

/** The server asked for a card before this rental: its own words, the card, then the same rental again. */
export function cardScreen(a) {
  const s = a.state.adding;
  const err = errLine();
  const host = h('div.b-cardhost.lp-cardhost', { id: 'card-host' });
  let form = null;
  let saved = false;
  const go = actionButton('Save card and add rental', { key: 'save-card', busy: 'Saving…', err, fn: async () => {
    if (!saved) { await form.confirm(); saved = true; }
    await a.added(await addRental(a.api, s.place, s.unit));
  } });
  go.disabled = true;
  a.onLeave(() => { if (form) form.destroy(); form = null; });
  a.webConfig().then(async (cfg) => {
    if (!cfg.stripePublishableKey) { err.textContent = CARD_UNAVAILABLE; return; }
    const u = a.state.user || {};
    form = await mountCardForm({ host, publishableKey: cfg.stripePublishableKey, api: a.api, forWhat: 'rentals', name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || undefined });
    form.onChange(({ complete, error }) => { err.textContent = error || ''; go.disabled = !complete && !saved; });
  }).catch((ex) => { err.textContent = friendly(ex); });
  return screen([
    backRow(() => a.show('address')),
    h('h1.b-h1', 'Add a card for this rental.'),
    h('p.b-sub', s.cardWords),
    h('p.ly-for', [icon('pin'), h('span', [s.place.mainText || s.place.description, s.unit].filter(Boolean).join(', '))]),
    h('div.b-field', [h('span.b-label', 'Card'), host]),
    err, trustMarks({ webConfig: a.webConfig, card: true }),
  ], [go]);
}

/** The server wants the account's phone or email proven before a listing: a code, then back to where they were. */
export function proveScreen(a) {
  const u = a.state.user || {};
  const box = h('div');
  const cta = h('div.lp-cta-in');
  const err = errLine();
  const send = (to) => (to === 'email' ? a.api.auth.sendEmailProof() : a.api.auth.sendPhoneProof(to));
  const act = async (btn, busy, fn) => {
    err.textContent = '';
    btn.busy(true, busy);
    try { await fn(); } catch (ex) { err.textContent = friendly(ex); } finally { btn.busy(false); }
  };

  function askWhere() {
    const phone = field({ label: 'Mobile number', name: 'phone', type: 'tel', autocomplete: 'tel', inputmode: 'tel', hint: SMS_CONSENT, value: u.phone ? prettyPhone(u.phone) : '' });
    const byText = button('Text me a code', { key: 'prove-text', kind: u.email ? 'sec' : 'main', onClick: () => {
      const to = toE164US(phone.value);
      phone.setError(to ? '' : 'Enter a US mobile number.');
      if (to) act(byText, 'Sending…', async () => { await send(to); askCode(to); });
    } });
    const byMail = u.email ? button('Email me a code', { key: 'prove-email', onClick: () => act(byMail, 'Sending…', async () => { await send('email'); askCode('email'); }) }) : null;
    if (byMail) {
      clear(box).append(h('p.b-line', ['We email a code to ', h('b', u.email), '.']), h('details.ly-more', [h('summary', 'Use a text message instead'), phone.el, byText]));
      clear(cta).append(byMail);
    } else {
      clear(box).append(h('div.lp-form', [phone.el]));
      clear(cta).append(byText);
    }
  }

  function askCode(to) {
    const code = field({ label: to === 'email' ? 'Code from the email' : `Code we texted ${prettyPhone(to)}`, name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6 });
    const go = button('Continue', { key: 'prove-check', submit: true });
    go.setAttribute('form', 'prove-form');
    const submit = (e) => {
      e.preventDefault();
      const typed = code.value.trim();
      code.setError(/^\d{4,6}$/.test(typed) ? '' : 'Enter the code.');
      if (!/^\d{4,6}$/.test(typed)) return;
      act(go, 'Checking…', async () => {
        const res = await (to === 'email' ? a.api.auth.checkEmailProof(typed) : a.api.auth.checkPhoneProof(to, typed));
        a.state.user = { ...a.state.user, ...((res && res.user) || {}), contactUnproven: false };
        await a.proven();
      });
    };
    clear(box).append(h('form.lp-form', { id: 'prove-form', noValidate: true, onSubmit: submit }, [
      to === 'email' ? h('p.b-line', ['We emailed a code to ', h('b', u.email), '. Not there? Check your spam or junk folder.']) : null, code.el,
    ]), h('div.ly-links', [
      inline('Send a new code', 'prove-again', async () => { err.textContent = ''; try { await send(to); a.toast('Sent another code.'); } catch (ex) { err.textContent = friendly(ex); } }),
      inline('Go back', 'prove-back', () => { err.textContent = ''; askWhere(); }),
    ]));
    clear(cta).append(go);
    setTimeout(() => code.input.focus(), 0);
  }
  askWhere();
  return screen([h('h1.b-h1', 'Confirm it’s you.'), h('p.b-sub', 'One code, once. Then your listing saves as you go.'), box, err, signedInAs(a)], [cta]);
}
