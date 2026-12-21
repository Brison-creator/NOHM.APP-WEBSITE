// /quotes/start: "Get 3 quotes free" on the web (owner, 2026-12-21). The
// job and its answers first, then the account, then the home; the server
// then says whether a pro near that home quotes the job, and the last
// screen says exactly that: the request saved with the photo walkthrough
// left to do in the app, or "we're signing up pros in your area" and
// nothing sent. Rules in ../lib/quotes.js; every call is one the server
// already answers for the app, plus the two under /three-quotes/web.
//
// Phone first, like /join/landlord: one job a screen, its one big button
// in a bar at the bottom (above the keyboard), inputs at 16px so iOS
// doesn't zoom, tap targets 44px or more. Nothing typed is ever inserted
// as HTML (h() only makes elements and text).

import { h, clear, button } from '../../nohm/dom.js';
import { prettyPhone } from '../../nohm/format.js';
import { accountScreen as sharedAccount } from '../../nohm/account.js';
import {
  quotesSource, stepPing, STEPS, stepNumber, groupCategories, walkthroughWords, questionsFor, valueOf, withAnswer,
  detailsProgress, createBody, answersBody, pickRequest, isSent, isNoMarket, existingRequestId, outcomeOf,
  homesOf, addressLines, friendly,
} from '../lib/quotes.js';

export { friendly };

// ── Small pieces ────────────────────────────────────────────────────

// One 24px stroke path a job, in the site's icon style (the /services
// cards' where there is one). A job the server adds later gets the house.
const ICON = {
  home: 'M4 11.5 12 5l8 6.5V20h-5v-5h-6v5H4z',
  pin: 'M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10zM12 8.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  check: 'M5 12.5l4.2 4.2L19 7',
  camera: 'M4 8h3l2-2.5h6L17 8h3v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  air: 'M12 2v20M4.2 7l15.6 10M4.2 17L19.8 7',
  drop: 'M12 3c3 4 6 7.2 6 10.5a6 6 0 0 1-12 0C6 10.2 9 7 12 3z',
  bolt: 'M13 2L5 13.5h6L10 22l8-11.5h-6L13 2z',
  roof: 'M3 11l9-7 9 7M5 10v10h14V10',
  window: 'M4 3h16v18H4zM12 3v18M4 12h16',
  door: 'M6 21V3h12v18M3 21h18M14.5 12.5h.01',
  garage: 'M3 21V9l9-6 9 6v12M6.5 21v-9h11v9M6.5 15h11M6.5 18h11',
  siding: 'M3 11l9-7 9 7M5 10v10h14V10M5 13.5h14M5 17h14',
  fence: 'M5 21V7l2-3 2 3v14M11 21V7l2-3 2 3v14M17 21V7l2-3 2 3v14M3 11h18M3 17h18',
  deck: 'M2 10h20M4 10v10M20 10v10M9 10v6M15 10v6M4 16h16M7 10l5-6 5 6',
  slab: 'M3 17l6-10h6l6 10zM12 7v10M7.5 12h9',
  paint: 'M4.5 3h12A1.5 1.5 0 0 1 18 4.5v3A1.5 1.5 0 0 1 16.5 9h-12A1.5 1.5 0 0 1 3 7.5v-3A1.5 1.5 0 0 1 4.5 3zM18 6h3v6h-9v3M11.5 15h1a1 1 0 0 1 1 1v4.5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1V16a1 1 0 0 1 1-1z',
  floor: 'M4.5 3h15A1.5 1.5 0 0 1 21 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5v-15A1.5 1.5 0 0 1 4.5 3zM3 9h18M3 15h18M9 3v6M15 9v6M8 15v6',
  kitchen: 'M4 3h16v18H4zM4 9h16M8 6h.01M12 6h.01M8 13h8v5H8z',
  bath: 'M3 12h18v3a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 12V6a2 2 0 0 1 4 0M7 19l-1 2M17 19l1 2',
  gutter: 'M2 9l10-6 10 6M3 12h18v2a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 14zM17.5 15.5V21',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5',
  pipe: 'M3 8h7a3 3 0 0 1 3 3v2a3 3 0 0 0 3 3h5M3 5v6M21 13v6',
  tree: 'M12 2l6 8h-3l4 6H5l4-6H6zM12 16v6',
  leaf: 'M5 20c0-8.5 5-14 15-15-.5 9.5-6.5 14.5-15 15zM5 20l8-8M2 21h20',
};
const JOB_ICON = {
  hvac_split: 'air', hvac_package: 'air', water_heater_tank: 'drop', water_heater_tankless: 'drop', electrical_panel: 'bolt', standby_generator: 'bolt',
  roof_replacement: 'roof', windows: 'window', exterior_doors: 'door', garage_door: 'garage', siding: 'siding', fence: 'fence', deck_patio: 'deck',
  concrete: 'slab', exterior_painting: 'paint', interior_painting: 'paint', flooring: 'floor', kitchen_remodel: 'kitchen', bathroom_remodel: 'bath',
  gutters: 'gutter', insulation: 'layers', foundation_repair: 'layers', repipe: 'pipe', sewer_line: 'pipe', tree_removal: 'tree', landscaping: 'leaf',
};

function icon(name, cls = 'lp-ic') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICON[name] || ICON.home);
  s.appendChild(p);
  return s;
}

/** "Step 2 of 4" with its four segments. */
function counter(step) {
  const n = stepNumber(step);
  return h('div.lp-count', [
    h('p.lp-count-text', `Step ${n} of ${STEPS.length}`),
    h('ol.lp-segs.tq-segs', { 'aria-hidden': 'true' }, STEPS.map((s, i) => h('li', { class: i < n - 1 ? 'done' : i === n - 1 ? 'now' : '' }))),
  ]);
}

/** A screen: its content, then the bottom bar with its one big button. */
function screen(step, content, cta) {
  return h('section.b-screen.lp-screen', { dataset: { tqStep: step } }, [h('div.lp-body', content), cta ? h('div.lp-cta', cta) : null]);
}

/** Counts a step in the site's logs (tools/ads/report.py): where they came from, never who. */
export function countStep(step) {
  let tags = '';
  try { tags = sessionStorage.getItem('nohm:utm') || ''; } catch { /* no storage */ }
  const url = stepPing(step, quotesSource(location.search, tags));
  if (url) fetch(url, { method: 'HEAD', cache: 'no-store' }).catch(() => {});
}

let kbBound = false;
/** On a phone the keyboard covers the bottom of the page: lift the bottom bar above it. */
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

function badge(store, from) {
  const ios = store === 'ios';
  return h('li', [h(`a.store-badge.store-badge--${ios ? 'app-store' : 'google-play'}`, { href: `/get/?to=${store}&from=${from}`, 'aria-label': ios ? 'Download NOHM on the App Store' : 'Get NOHM on Google Play' }, [
    h('img', { src: ios ? '/img/badges/app-store.svg' : '/img/badges/google-play.png', width: ios ? 144 : 161, height: 48, alt: '' }),
  ])]);
}

function badges(from) {
  const stores = /android/i.test(navigator.userAgent) ? ['android', 'ios'] : ['ios', 'android'];
  return h('div.store-cta.store-cta--center', [h('ul.store-cta__badges', stores.map((s) => badge(s, from)))]);
}

function signedInLine(a) {
  const u = a.state.user || {};
  return h('p.b-small', ['Signed in as ', h('b', u.email || prettyPhone(u.phone) || ''), ' · ', h('button.b-inline', { type: 'button', onClick: () => a.signOut() }, 'Sign out')]);
}

// ── Step 1: the job ─────────────────────────────────────────────────

export function jobScreen(a) {
  const d = a.draft;
  const groups = groupCategories(a.state.categories);
  const pick = (c) => {
    // Another job: its own questions, so the old answers go.
    if (d.categoryKey !== c.key) a.setDraft({ categoryKey: c.key, eligible: false, ready: false, answers: {}, upgrade: undefined, pay: d.pay });
    a.go('details');
  };
  const chosen = a.category();
  return screen('job', [
    counter('job'),
    h('h1.b-h1', 'Get 3 quotes free.'),
    h('p.b-sub', 'What’s the job? Pick it, answer a few questions, and up to three local pros send you a written price.'),
    ...groups.flatMap((g) => [
      h('h2.tq-group', g.title),
      h('div.b-grid.tq-grid', g.items.map((c) => h('button.b-tile.tq-tile', { type: 'button', class: d.categoryKey === c.key ? 'on' : '', dataset: { job: c.key }, 'aria-pressed': d.categoryKey === c.key ? 'true' : 'false', onClick: () => pick(c) }, [
        icon(JOB_ICON[c.key] || 'home', ''), h('b', c.label), c.description ? h('span', c.description) : null,
      ]))),
    ]),
    h('p.b-small.tq-repair', ['Something broken that needs fixing, not replacing? ', h('a', { href: '/book' }, 'Book a pro for a repair'), '.']),
  ], chosen ? [button(`Continue with ${chosen.label}`, { key: 'job-next', onClick: () => a.go('details') })] : null);
}

// ── Step 2: the details ─────────────────────────────────────────────

/** One question as a group of tap-once answers. */
function choiceGroup({ id, prompt, note, options, value, onPick }) {
  const group = h('fieldset.tq-q', { id: `tq-${id.replace(/[^a-z0-9]+/gi, '-')}`, dataset: { q: id } });
  const draw = (now) => {
    clear(group);
    group.append(h('legend.tq-prompt', prompt));
    if (note) group.append(h('p.tq-note', note));
    const wide = options.some((o) => o.label.length > 18);
    group.append(h(`div.tq-opts${wide ? '.tq-opts-wide' : ''}`, options.map((o) => h('button.tq-opt', { type: 'button', class: now === o.value ? 'on' : '', 'aria-pressed': now === o.value ? 'true' : 'false', dataset: { value: o.value }, onClick: () => { draw(o.value); onPick(o.value); } }, o.label))));
  };
  draw(value);
  return group;
}

export function detailsScreen(a) {
  const c = a.category();
  if (!c) { queueMicrotask(() => a.go('job')); return h('div'); }
  const err = h('p.b-err', { role: 'alert' });
  const tally = h('p.lp-cta-note.tq-tally', { 'aria-live': 'polite' });
  const say = () => {
    const p = detailsProgress(c, a.draft);
    tally.textContent = `${p.answered} of ${p.asked} answered`;
    if (p.ok) err.textContent = '';
  };

  // The app's own gate (§6.2): Three Quotes is for replacements and real
  // projects. A repair goes to the standard request instead.
  const repair = h('div.tq-repairnote', { hidden: a.draft.eligible !== false || !a.draft.saidNo });
  repair.append(h('p', 'NOHM Quotes is for replacements and projects. For a repair or diagnosis, a NOHM pro can come take a look instead.'), h('a.b-btn.sec', { href: '/book' }, 'Book a pro for a repair'));
  const elig = choiceGroup({
    id: 'eligible', prompt: c.eligibility.question,
    options: [{ value: 'yes', label: c.eligibility.yesLabel }, { value: 'no', label: c.eligibility.noLabel }],
    value: a.draft.eligible === true ? 'yes' : a.draft.saidNo ? 'no' : null,
    onPick: (v) => { a.setDraft({ eligible: v === 'yes', saidNo: v === 'no' }); repair.hidden = v !== 'no'; say(); },
  });

  const rows = questionsFor(c);
  const groups = rows.map((q) => choiceGroup({ id: q.id, prompt: q.prompt, note: q.note, options: q.options, value: valueOf(a.draft, q), onPick: (v) => { a.setDraft(withAnswer(a.draft, q, v)); say(); } }));

  const ready = h('input', { type: 'checkbox', id: 'f-ready', name: 'ready', checked: a.draft.ready === true });
  ready.addEventListener('change', () => { a.setDraft({ ready: ready.checked }); say(); });

  const go = button('Continue', { key: 'details-next' });
  go.addEventListener('click', () => {
    const p = detailsProgress(c, a.draft);
    if (p.ok) { a.count('job_set'); return a.next(); }
    const first = a.draft.eligible !== true ? elig : p.missing ? groups[rows.findIndex((q) => q.id === p.missing.id)] : ready.closest('label');
    err.textContent = a.draft.saidNo ? 'For a repair, book a pro instead. Quotes are for replacements and projects.' : a.draft.eligible !== true ? 'Answer the first question to go on.' : p.missing ? 'One more answer to go.' : 'Tick the box to go on.';
    first.scrollIntoView({ block: 'center', behavior: 'instant' });
    first.classList.add('tq-miss');
    setTimeout(() => first.classList.remove('tq-miss'), 1600);
  });
  say();

  return screen('details', [
    counter('details'),
    h('p.lp-in.tq-job', [icon(JOB_ICON[c.key] || 'home'), h('span', c.label), h('button.b-inline', { type: 'button', dataset: { key: 'change-job' }, onClick: () => a.go('job') }, 'Change')]),
    h('h1.b-h1', 'Tell pros about it.'),
    h('p.b-sub', 'Tap an answer for each. Pros price the job from these.'),
    h('div.tq-form', [elig, repair, ...groups]),
    h('div.tq-next', [
      h('div.tq-next-head', [icon('camera'), h('b', 'Then you show the job, in the NOHM app')]),
      h('p', `Pros price from pictures, so nobody has to come out first. You take them with your phone in the free NOHM app: ${walkthroughWords(c)}.`),
      h('label.b-check.tq-ready', { htmlFor: 'f-ready' }, [ready, h('span', c.preflightConfirmation || 'I’m ready to show the job clearly.')]),
    ]),
  ], [err, tally, go]);
}

// ── Step 3: the account ─────────────────────────────────────────────

export function accountScreen(a) {
  const shared = sharedAccount(a, {
    role: 'HOMEOWNER',
    signupTitle: 'Save your request.',
    signupSub: 'Your free NOHM account is where your quotes arrive. One tap with Google, or your phone.',
    signinSub: 'Sign in and your answers come with you.',
  });
  shared.prepend(counter('account'));
  shared.dataset.tqStep = 'account';
  return shared;
}

/** A pro's or renter's account: a home side is added to it, as the app does (the server decides). */
export function addSideScreen(a) {
  const err = h('p.b-err', { role: 'alert' });
  const go = button('Add a home to my account', { key: 'add-home' });
  go.addEventListener('click', async () => {
    err.textContent = '';
    go.busy(true, 'Adding…');
    try {
      try { await a.api.auth.addSide('HOMEOWNER'); } catch (ex) { if (!(ex && ex.status === 409)) throw ex; }
      await a.reloadAccount();
    } catch (ex) {
      go.busy(false);
      err.textContent = friendly(ex);
    }
  });
  return screen('account', [
    counter('account'),
    h('h1.b-h1', 'You already have a NOHM account.'),
    h('p.b-sub', 'Add your home to it and keep going. Everything else on your account stays as it is.'),
    err,
    signedInLine(a),
  ], [go]);
}

// ── Step 4: the home, then the server's answer ──────────────────────

class InApp extends Error {
  constructor(msg) { super(msg); this.inApp = true; }
}

/**
 * With the home known: ask the server whether a pro near it quotes this
 * job. Yes: start the request the way the app does and save the answers
 * (a retry returns the same request: one key a visit). No: nothing is
 * started; the server has noted the interest. Either way, the result.
 */
export async function finish(a, home, say = () => {}) {
  const c = a.category();
  say('Checking for pros near you…');
  const coverage = await a.api.quotes.coverage(home.id, c.key);
  a.state.home = home;
  if (outcomeOf(coverage) === 'no-coverage') return a.ended('no-coverage', { home });
  say('Saving your request…');
  let id = null;
  try {
    const made = await a.api.quotes.create(createBody(a.draft, home.id));
    id = made && made.id;
  } catch (ex) {
    // Already open for this home (started in the app, or here before): that one.
    id = existingRequestId(ex);
    // The market closed between the two calls: the honest ending is the same no.
    if (!id && isNoMarket(ex)) return a.ended('no-coverage', { home });
    if (!id) throw ex;
  }
  if (!id) throw new Error('That didn’t go through. Try again.');
  const saved = await a.api.quotes.update(id, answersBody(c, a.draft));
  return a.ended('saved', { home, request: { id, status: (saved && saved.status) || 'DRAFT', category: { key: c.key, label: c.label }, submittedAt: null } });
}

export function addressScreen(a) {
  keyboardAware();
  const c = a.category();
  if (!c) { queueMicrotask(() => a.go('job')); return h('div'); }
  const st = a.state.addr || (a.state.addr = {});
  let homes = a.state.homes || [];
  const err = h('p.b-err', { role: 'alert', id: 'tq-err' });
  const body = h('div.lp-form');
  const go = button('See who can quote it', { key: 'address-next', disabled: true });
  let chosenHome = st.homeId ? homes.find((p) => p.id === st.homeId) || null : null;
  let place = st.place || null;
  let kind = st.kind || null;
  let adding = !homes.length || Boolean(st.adding);

  const ready = () => { go.disabled = adding ? !(place && kind === 'SINGLE') : !chosenHome; };

  function drawPick() {
    clear(body);
    body.append(h('div.b-list', homes.map((p) => {
      const l = addressLines(p);
      return h('button.b-choice.tq-home', { type: 'button', class: chosenHome && chosenHome.id === p.id ? 'on' : '', dataset: { home: p.id }, onClick: () => { chosenHome = p; st.homeId = p.id; drawPick(); ready(); } }, [icon('pin'), h('span', [h('b', l.line), h('small', l.rest)])]);
    })), h('button.b-link', { type: 'button', dataset: { key: 'other-address' }, onClick: () => { adding = true; st.adding = true; draw(); } }, 'Use a different address'));
  }

  function drawAdd() {
    clear(body);
    const q = h('input.b-search', {
      type: 'text', id: 'f-address', name: 'address', placeholder: 'Start typing your address', autocomplete: 'street-address',
      enterKeyHint: 'search', autocapitalize: 'words', spellcheck: false, 'aria-label': 'Home address', 'aria-autocomplete': 'list', 'aria-controls': 'tq-matches',
    });
    const results = h('div.b-matches.lp-matches', { id: 'tq-matches', role: 'listbox', hidden: true });
    const search = h('div.b-searchwrap', { hidden: Boolean(place) }, [icon('pin', ''), q]);
    const picked = h('div.lp-picked', { hidden: !place });
    const type = h('fieldset.tq-q.tq-kind', { hidden: !place });
    const inApp = h('div.tq-repairnote', { hidden: kind !== 'MULTI' });
    inApp.append(h('p', 'Homes with more than one unit (apartments, condos, duplexes) are set up in the NOHM app, where you pick your unit. Your answers are kept there too.'), badges('quotes-start'));

    const showPicked = () => {
      clear(picked);
      clear(type);
      picked.hidden = !place;
      search.hidden = Boolean(place);
      type.hidden = !place;
      inApp.hidden = !(place && kind === 'MULTI');
      if (!place) return;
      const l = addressLines(place.mainText ? { formattedAddress: `${place.mainText}, ${place.secondaryText || ''}` } : place);
      picked.append(icon('pin'), h('span', [h('b', l.line), h('small', l.rest)]), h('button.b-inline', { type: 'button', onClick: () => { place = null; kind = null; st.place = null; st.kind = null; showPicked(); ready(); q.value = ''; q.focus(); } }, 'Change'));
      // What kind of home it is is the person's answer (as on /book).
      type.append(h('legend.tq-prompt', 'What kind of home is it?'), h('div.tq-opts.tq-opts-wide', [['SINGLE', 'A house'], ['MULTI', 'An apartment, condo or duplex']].map(([v, label]) => h('button.tq-opt', { type: 'button', class: kind === v ? 'on' : '', 'aria-pressed': kind === v ? 'true' : 'false', dataset: { structure: v }, onClick: () => { kind = v; st.kind = v; showPicked(); ready(); } }, label))));
    };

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
            results.append(h('button.b-match', { type: 'button', role: 'option', onClick: () => { place = p; st.place = p; kind = null; st.kind = null; results.hidden = true; showPicked(); ready(); } }, [icon('pin'), h('span', [h('b', p.mainText || p.description), h('small', p.secondaryText || '')])]));
          }
          if (!results.children.length) results.append(h('p.b-small.lp-nomatch', 'No match yet. Try the street number and name.'));
        } catch (ex) {
          if (mine === seq) err.textContent = friendly(ex);
        }
      }, 300);
    });
    showPicked();
    body.append(search, results, picked, type, inApp);
    if (homes.length) body.append(h('button.b-link', { type: 'button', onClick: () => { adding = false; st.adding = false; draw(); } }, 'Choose a home I already added'));
  }

  function draw() {
    err.textContent = '';
    if (adding) drawAdd(); else drawPick();
    ready();
  }

  go.addEventListener('click', async () => {
    err.textContent = '';
    const say = (text) => go.busy(true, text);
    say(adding ? 'Adding your home…' : 'Checking for pros near you…');
    try {
      if (adding) {
        // Added once: a retry after this goes on with the same home.
        const home = await addHome(a, place);
        homes = [...homes.filter((p) => p.id !== home.id), home];
        a.state.homes = homes;
        chosenHome = home;
        adding = false;
        Object.assign(st, { homeId: home.id, adding: false, place: null, kind: null });
        place = null;
        kind = null;
      }
      a.count('address_set');
      await finish(a, chosenHome, say);
    } catch (ex) {
      go.busy(false);
      draw();
      err.textContent = ex && ex.inApp ? ex.message : friendly(ex);
    }
  });

  draw();
  return screen('address', [
    counter('address'),
    h('p.lp-in.tq-job', [icon('check', 'lp-ic lp-ic-ok'), h('span', `${c.label}: your answers are saved.`)]),
    h('h1.b-h1', 'Where’s the job?'),
    h('p.b-sub', 'Pros near this address are the ones asked. They see only your city and ZIP until you choose one.'),
    body,
    err,
    signedInLine(a),
  ], [go]);
}

/**
 * The app's add-a-home, step for step (as /book does): the place's
 * details, the address check, the home's shell, then its structure
 * confirmed, which issues the Home ID.
 */
async function addHome(a, place) {
  const d = await a.api.places.details(place.placeId);
  if (!d || !d.placeId) throw new Error('That address didn’t come through. Pick it again from the list.');
  const where = { googlePlaceId: d.placeId, formattedAddress: d.formattedAddress, latitude: d.latitude, longitude: d.longitude };
  const check = await a.api.properties.checkType(where);
  const c = (check && check.data) || check || {};
  if (c.existingProperty) {
    if (c.ownedBySelf && c.existingPropertyId) return { id: c.existingPropertyId, formattedAddress: d.formattedAddress, hin: c.existingHin || null };
    throw new InApp(c.claimable ? 'This home already has a NOHM record waiting to be claimed. Claiming it takes a quick check in the NOHM app; then ask for your quotes there.' : 'This address is on NOHM under another account. Open the NOHM app to sort that out, or try another address.');
  }
  const shellRes = await a.api.properties.shell(where);
  const shell = (shellRes && shellRes.data) || shellRes || {};
  if (!shell.id) throw new Error('That didn’t go through. Try again.');
  if (shell.hin) return { formattedAddress: d.formattedAddress, ...shell };
  const home = await a.api.properties.confirm(shell.id, 'SINGLE');
  return { formattedAddress: d.formattedAddress, ...((home && home.data) || home || {}), id: (home && home.id) || shell.id };
}

// ── The result ──────────────────────────────────────────────────────

/** GET /replacement-requests and the account's homes: what a returning visitor's result needs. */
export async function loadMine(a) {
  const mem = a.remembered();
  const [list, props] = await Promise.all([a.api.quotes.list(), a.api.properties.list()]);
  a.state.homes = homesOf(props);
  const request = pickRequest(list, mem.requestId);
  a.state.request = request;
  a.state.outcome = request ? 'saved' : mem.outcome === 'no-coverage' ? 'no-coverage' : null;
  const homeId = request ? request.propertyId : mem.homeId;
  a.state.home = a.state.homes.find((p) => p.id === homeId) || null;
  if (!request && mem.outcome === 'no-coverage' && mem.categoryKey) a.state.endedKey = mem.categoryKey;
}

export function resultScreen(a) {
  const r = a.state.request;
  const home = a.state.home;
  const where = home ? addressLines(home).line : '';
  const c = a.categoryOf((r && r.category && r.category.key) || a.state.endedKey) || (r && r.category) || a.category();
  const label = (c && c.label) || 'your job';
  const did = (title, sub) => h('li.done', [h('span.lp-tick', icon('check', '')), h('span', [h('b', title), sub ? h('small', sub) : null])]);
  const todo = (title, sub) => h('li', [h('span.lp-tick'), h('span', [h('b', title), sub ? h('small', sub) : null])]);
  const again = h('button.b-link', { type: 'button', dataset: { key: 'another' }, onClick: () => a.startOver() }, 'Ask for quotes on another job');

  if (a.state.outcome !== 'saved' || !r) {
    return screen('result', [
      h('p.lp-eyebrow', 'You’re on the list'),
      h('h1.b-h1', 'We’re signing up pros in your area.'),
      h('p.b-sub', `No pro near ${where || 'your home'} is quoting this job on NOHM yet, so we didn’t send your request to anyone. Nobody will call you.`),
      h('ul.lp-checklist', [
        did('We noted the job and your area', `${label}. It tells us which pros to bring on first`),
        todo('We’ll let you know', 'When a pro near you can quote it'),
      ]),
      h('p.b-small', ['Need something fixed now? ', h('a', { href: '/book' }, 'See if a pro near you can come for a repair'), '.']),
      again,
      signedInLine(a),
    ], [
      h('p.lp-cta-note', [h('b', 'Your NOHM account is ready.'), ' It works in the app too.']),
      badges('quotes-start'),
    ]);
  }

  if (isSent(r)) {
    const got = Number(r.quotesReceived) || 0;
    return screen('result', [
      h('p.lp-eyebrow', 'With local pros'),
      h('h1.b-h1', got ? `${got} quote${got === 1 ? '' : 's'} so far.` : 'Your request is in.'),
      h('p.b-sub', `Local pros are being asked to price it${where ? ` at ${where}` : ''}. You’ll get up to 3 quotes.`),
      h('ul.lp-checklist', [did('Request sent', label), todo('Compare quotes', 'Each pro’s price is your total'), todo('Choose one, or none', 'Message pros before you decide')]),
      again,
      signedInLine(a),
    ], [
      h('p.lp-cta-note', [h('b', 'See quotes and message pros in the NOHM app.')]),
      badges('quotes-start'),
    ]);
  }

  return screen('result', [
    h('p.lp-eyebrow', 'Saved'),
    h('h1.b-h1', 'Your request is saved.'),
    h('p.b-sub', `Pros near ${where || 'you'} quote this job on NOHM. One step left before they see it: show them the job.`),
    h('ul.lp-checklist.lp-did', [did('Job', label), did('Your answers', 'Saved with your request'), where ? did('Home', where) : null]),
    h('h2.lp-h2', 'Next, in the NOHM app'),
    h('ul.lp-checklist', [
      todo('Show the job', `${cap(walkthroughWords(c))}, taken with your phone`),
      todo('Send it', 'Up to 3 local pros are asked for a written price'),
      todo('Compare quotes', 'See quotes and message pros in the app'),
    ]),
    h('p.b-small', 'Getting quotes is free. Your request stays a draft until you send it from the app.'),
    again,
    signedInLine(a),
  ], [
    h('p.lp-cta-note', [h('b', 'Finish in the NOHM app.'), ' Sign in with the same account.']),
    badges('quotes-start'),
  ]);
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
