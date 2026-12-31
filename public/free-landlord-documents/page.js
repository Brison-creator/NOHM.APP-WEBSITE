// /free-landlord-documents: pick a state once and every card, or a document's
// own page, is about that state. The pick stays in this browser (lib/states.js).
// Before the first download the agreement opens (lib/agree.js): it sends the
// name, the email, the document and the state to NOHM, and nothing else does.
// Without this script the plain select and the links to each document's list of
// states are what the page was built with.
import { SPONSORS } from './sponsors.js';
import { fillSlots } from './lib/slots.js';
import { whereIs, wordsFor, summary, shows, savedState, saveState } from './lib/states.js';
import { makePicker } from './lib/picker.js';
import { docFrom } from './lib/terms.js';
import { makeAgreement } from './lib/agree.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const store = () => window.localStorage;

function start(select) {
  const states = [...select.options].filter((o) => o.value).map((o) => ({ slug: o.value, name: o.text, code: o.dataset.code }));
  const cards = $$('[data-kind]').map((e) => ({ e, kind: e.dataset.kind, missing: e.dataset.missing.split(' '), held: (e.dataset.held || '').split(' ') }));
  const links = $$('[data-doc]');
  const line = $('#picked');
  const unpicked = line.textContent;
  let state = null, filter = 'all';

  const whereCard = (c) => whereIs(c.kind, c.missing, state?.slug, c.held);

  function drawLink(a) {
    const where = whereIs('pdf', a.dataset.missing.split(' '), state?.slug, (a.dataset.held || '').split(' '));
    a.textContent = state ? wordsFor(where, state.name) : 'Download';
    a.toggleAttribute('download', Boolean(state) && where === 'pdf');
    if (state) a.setAttribute('aria-label', `${a.dataset.name}: ${a.textContent}`);
    a.classList.toggle('btn--held', where === 'held');
    if (!state) a.href = a.dataset.page;
    else if (where === 'held') a.removeAttribute('href'); // words, not a button
    else if (where === 'pdf') a.href = `/free-landlord-documents/files/${a.dataset.doc}/${state.slug}-${a.dataset.doc}.pdf`;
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
    // The board belongs to the whole list; a filter shows documents only.
    for (const ad of $$('.docs__ad')) ad.hidden = filter !== 'all';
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

  const picker = makePicker(select, states, (s) => {
    state = s;
    saveState(s, store);
    draw();
  });
  function recall() {
    state = savedState(states, store) || state;
    picker.show(state);
    draw();
  }

  // No state yet: Download asks for it first, then downloads. A state with no
  // PDF changes the button and stops there; nobody is sent off the page.
  for (const a of links) {
    a.addEventListener('click', (e) => {
      if (state) return;
      e.preventDefault();
      picker.open(a, () => { if (a.hasAttribute('download')) a.click(); });
    });
  }
  for (const chip of $$('[data-filter]')) chip.addEventListener('click', () => { filter = chip.dataset.filter; drawCards(); });
  $('#every button')?.addEventListener('click', () => { drawTable(true); $('#states h2').focus(); });

  // The agreement: every link to a PDF goes through it, once per browser and
  // version of the terms.
  const agreedLine = $('#agreed');
  const drawAgreed = (a) => {
    agreedLine.hidden = !a;
    if (a) agreedLine.querySelector('b').textContent = a.name;
  };
  const agreement = makeAgreement(drawAgreed);
  const codeOf = (slug) => states.find((s) => s.slug === slug)?.code || null;
  function gate(e) {
    if (e.defaultPrevented || e.button > 1 || agreement.agreed()) return;
    const a = e.target.closest?.('a[href]');
    const file = a && docFrom(a.href);
    if (!file) return;
    e.preventDefault();
    agreement.open({ document: file.document, state: codeOf(file.state), href: a.getAttribute('href') }, () => a.click(), a);
  }
  document.addEventListener('click', gate);
  document.addEventListener('auxclick', gate); // a middle click opens it in a tab
  agreedLine.querySelector('button').addEventListener('click', (e) => agreement.open({ document: 'all', state: state?.code || null, href: null }, null, e.target));
  drawAgreed(agreement.agreed());

  // Back from a document's page, where the state may have been changed.
  window.addEventListener('pageshow', (e) => { if (e.persisted) { recall(); drawAgreed(agreement.recall()); } });
  recall();
  agreement.resume();
}

const select = document.getElementById('state');
if (select) start(select);
fillSlots(document, SPONSORS);
