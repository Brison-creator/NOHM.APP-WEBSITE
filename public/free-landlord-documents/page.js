// /free-landlord-documents: pick a state once and every card, or a document's
// own page, is about that state. The pick stays in this browser (lib/states.js).
// Before the first download the agreement opens (lib/agree.js): it sends the
// name, the email, the document and the state to NOHM. Then every download asks
// NOHM for a one-time link, and the browser goes to it: there is no file on
// this site. Without this script there is no download, and the pages say so.
import { SPONSORS } from './sponsors.js';
import { fillSlots } from './lib/slots.js';
import { whereIs, wordsFor, summary, shows, savedState, saveState } from './lib/states.js';
import { makePicker } from './lib/picker.js';
import { problem } from './lib/terms.js';
import { makeAgreement } from './lib/agree.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const store = () => window.localStorage;

function start(select) {
  const states = [...select.options].filter((o) => o.value).map((o) => ({ slug: o.value, name: o.text, code: o.dataset.code }));
  const list = (words) => (words || '').split(' ');
  const cards = $$('[data-kind]').map((e) => ({ e, kind: e.dataset.kind, missing: list(e.dataset.missing), held: list(e.dataset.held), wait: list(e.dataset.wait) }));
  const groups = $$('.docs__group');
  const links = $$('[data-doc]');
  const line = $('#picked');
  const unpicked = line.textContent;
  let state = null, filter = 'all';

  const whereCard = (c) => whereIs(c.kind, c.missing, state?.slug, c.held, c.wait);

  function drawLink(a) {
    const where = whereIs('pdf', list(a.dataset.missing), state?.slug, list(a.dataset.held), list(a.dataset.wait));
    a.textContent = state ? wordsFor(where, state.name) : 'Download';
    if (state && where === 'pdf') a.dataset.file = `${a.dataset.doc}/${state.slug}`;
    else delete a.dataset.file;
    if (state) a.setAttribute('aria-label', `${a.dataset.name}: ${a.textContent}`);
    const words = where === 'held' || where === 'wait'; // words, not a button
    a.classList.toggle('btn--held', words);
    if (!state || where === 'pdf') a.href = a.dataset.page; // the click downloads (below)
    else if (words) a.removeAttribute('href');
    else a.href = `/landlords/forms/${state.slug}/`;
  }
  function drawCards() {
    for (const c of cards) {
      const where = whereCard(c);
      c.e.hidden = !shows(filter, where);
      if (c.kind !== 'app' || !state) continue;
      c.e.querySelector('.where b').textContent = wordsFor(where, state.name);
      const rules = c.e.querySelector('.where a');
      rules.href = `/landlords/forms/${state.slug}/`;
      rules.textContent = `The rules in ${state.name}`;
    }
    // A group with nothing to show under a filter keeps no heading.
    for (const g of groups) g.hidden = ![...g.nextElementSibling.children].some((li) => !li.hidden);
    // The board belongs to the whole list; a filter shows documents only.
    for (const ad of $$('.docs__ad')) ad.hidden = filter !== 'all';
    // NOHM's own ad sits in the list: under a filter it never comes before the first document shown.
    for (const ad of $$('.sec--docs + .sec--house')) ad.hidden = filter !== 'all' && ![...ad.previousElementSibling.querySelectorAll('.docs > li')].some((li) => !li.hidden);
    for (const chip of $$('[data-filter]')) chip.setAttribute('aria-pressed', String(chip.dataset.filter === filter));
  }
  // A document's own page: its table down to the one state.
  function drawTable(all = false) {
    const rows = $$('[data-state]');
    if (!rows.length || !state) return;
    for (const r of rows) r.hidden = !all && r.dataset.state !== state.slug;
    $('#states h2').textContent = all ? 'All the states.' : 'Your state.';
    $('#every').hidden = all;
  }
  function draw() {
    links.forEach(drawLink);
    drawCards();
    drawTable();
    if (!state) line.textContent = unpicked;
    else if (cards.length) line.textContent = summary(state.name, cards.map(whereCard));
    else line.textContent = `${state.name}: ${$(`[data-state="${state.slug}"]`).dataset.when}`;
  }

  // A state's own page (data-fix) is about that state: another pick goes to the document's page.
  const fixed = states.find((s) => s.slug === select.dataset.fix) || null;
  const picker = makePicker(select, states, (s) => {
    state = s;
    saveState(s, store);
    if (fixed && s !== fixed) return void window.location.assign(`${select.dataset.page}#states`);
    draw();
  });
  function recall() {
    state = fixed || savedState(states, store) || state;
    picker.show(state);
    draw();
  }

  // No state yet: Download asks for it first, then downloads. A state with no
  // PDF changes the button and stops there; nobody is sent off the page.
  for (const a of links) {
    a.addEventListener('click', (e) => {
      if (state) return;
      e.preventDefault();
      picker.open(a, () => { if (a.dataset.file) a.click(); });
    });
  }
  for (const chip of $$('[data-filter]')) chip.addEventListener('click', () => { filter = chip.dataset.filter; drawCards(); });
  $('#every button')?.addEventListener('click', () => { drawTable(true); $('#states h2').focus(); });

  // The agreement, once per browser and version of the terms, then the file.
  const agreedLine = $('#agreed');
  const drawAgreed = (a) => {
    agreedLine.hidden = !a;
    if (a) agreedLine.querySelector('b').textContent = a.name;
  };
  const agreement = makeAgreement(drawAgreed, (about) => download(about, null));
  const codeOf = (slug) => states.find((s) => s.slug === slug)?.code || null;

  /** `about`: { document, state }. `from`: what was tapped, or null. */
  async function download(about, from) {
    const kept = agreement.agreed();
    if (!kept) return agreement.open(about, () => download(about, from), from);
    if (from?.getAttribute('aria-busy') === 'true') return;
    const said = $('#file-said');
    said.textContent = '';
    from?.after(said); // said where they tapped
    from?.setAttribute('aria-busy', 'true');
    try {
      const { fileLink } = await import('./lib/server.js');
      window.location.assign(await fileLink(about, kept.receipt));
    } catch (ex) {
      // The server wants the agreement again: it is old, or its words changed.
      if (ex?.code === 'AGREE_AGAIN') {
        agreement.forget();
        agreement.open(about, () => download(about, from), from);
      } else said.textContent = problem(ex);
    }
    from?.removeAttribute('aria-busy');
  }
  document.addEventListener('click', (e) => {
    const from = !e.defaultPrevented && e.target.closest?.('[data-file]');
    if (!from) return;
    e.preventDefault();
    const [doc, slug] = from.dataset.file.split('/');
    download({ document: doc, state: codeOf(slug) }, from);
  });
  agreedLine.querySelector('button').addEventListener('click', (e) => agreement.open({ document: 'all', state: state?.code || null }, null, e.target));
  drawAgreed(agreement.agreed());

  // Back from a document's page, where the state may have been changed.
  window.addEventListener('pageshow', (e) => { if (e.persisted) { recall(); drawAgreed(agreement.recall()); } });
  recall();
  agreement.resume();
}

const select = document.getElementById('state');
if (select) start(select);
fillSlots(document, SPONSORS);
