// The state picker on /free-landlord-documents: the search, what each card
// says for a state, the filter, and what is kept in the browser.
//   Run: node --test tools/docs/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findStates, whereIs, wordsFor, summary, shows, savedState, saveState } from '../../public/free-landlord-documents/lib/states.js';

const DIR = new URL('../../public/free-landlord-documents/', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, DIR), 'utf8');
const hub = read('index.html');
const states = [...hub.matchAll(/<option value="([a-z-]+)" data-code="([A-Z]{2})">([^<]+)<\/option>/g)].map(([, slug, code, name]) => ({ slug, code, name }));
const names = (q) => findStates(states, q).map((s) => s.name);
const cards = [...hub.matchAll(/<li data-kind="(pdf|app)" data-missing="([^"]*)"(?: data-held="([^"]*)")?>/g)].map(([, kind, missing, held = '']) => ({ kind, missing: missing.split(' '), held: held.split(' ') }));
const places = (slug) => cards.map((c) => whereIs(c.kind, c.missing, slug, c.held));
// As if nothing were on hold (tools/docs/holds.json).
const usual = (slug) => cards.map((c) => whereIs(c.kind, c.missing, slug));

test('the 50 states and DC, in order, found by the start of a word, a postal code or a piece', () => {
  assert.equal(states.length, 51);
  assert.deepEqual(names(''), [...names('')].sort());
  assert.deepEqual(names('ark'), ['Arkansas']);
  assert.deepEqual(names(' ARK '), ['Arkansas']);
  assert.deepEqual(names('kansas'), ['Kansas']);
  assert.equal(names('tx')[0], 'Texas');
  assert.deepEqual(names('york'), ['New York']);
  assert.deepEqual(names('dakota'), ['North Dakota', 'South Dakota']);
  assert.ok(names('washington').includes('Washington') && names('washington').includes('District of Columbia'));
  assert.deepEqual(names('D.C.'), ['District of Columbia']);
  assert.deepEqual(names('ansas'), ['Arkansas', 'Kansas']);
  assert.deepEqual(names('ontario'), []);
});

test('every card says the state, and the count under the picker is true', () => {
  assert.equal(summary('Arkansas', usual('arkansas')), 'Arkansas: 3 to download, 5 in the app.');
  assert.equal(summary('Virginia', usual('virginia')), 'Virginia: 2 to download, 6 in the app.');
  assert.equal(summary('Wisconsin', usual('wisconsin')), 'Wisconsin: 3 to download, 4 in the app.');
  assert.equal(wordsFor('pdf', 'Arkansas'), 'Download for Arkansas');
  assert.equal(wordsFor(places('virginia')[1], 'Virginia'), 'Made in the app for Virginia');
  // On hold: no download, and it isn't said to be anywhere else.
  assert.equal(whereIs('pdf', ['virginia'], 'arkansas', ['arkansas']), 'held');
  assert.equal(whereIs('pdf', ['virginia'], 'texas', ['arkansas']), 'pdf');
  assert.equal(wordsFor('held', 'Arkansas'), 'Being updated for Arkansas');
  assert.equal(summary('Arkansas', ['pdf', 'held', 'pdf', 'app']), 'Arkansas: 2 to download, 1 in the app, 1 being updated.');
  // A card says "Download" exactly where the document’s own page does.
  const docs = ['move-in-checklist', 'notice-of-entry', 'rent-increase-notice'];
  for (const s of states) {
    docs.forEach((d, i) => assert.equal(places(s.slug)[i] === 'pdf', read(`${d}/index.html`).includes(`data-file="${d}/${s.slug}"`), `${s.name} ${d}`));
    assert.ok(fs.existsSync(new URL(`../landlords/forms/${s.slug}/index.html`, DIR)), s.name);
  }
});

test('the filter: all, the ones to download, the ones in the app', () => {
  assert.deepEqual([...hub.matchAll(/data-filter="(\w+)" aria-pressed="(\w+)">([^<]+)</g)].map((m) => m.slice(1)), [['all', 'true', 'All'], ['pdf', 'false', 'Download now'], ['app', 'false', 'In the app']]);
  const count = (f, slug) => usual(slug).filter((w) => shows(f, w)).length;
  assert.deepEqual(['all', 'pdf', 'app'].map((f) => count(f, '')), [8, 3, 5]);
  assert.deepEqual(['all', 'pdf', 'app'].map((f) => count(f, 'virginia')), [8, 2, 6]);
});

test('the pick is remembered as a state and nothing else, and a blocked store is fine', () => {
  const kept = new Map();
  const store = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  assert.equal(savedState(states, store), null);
  saveState(states[3], store);
  assert.deepEqual([...kept], [['nohm-docs-state', states[3].slug]]);
  assert.equal(savedState(states, store), states[3]);
  kept.set('nohm-docs-state', '../../evil');
  assert.equal(savedState(states, store), null);
  const blocked = () => { throw new Error('blocked'); };
  assert.equal(savedState(states, blocked), null);
  assert.doesNotThrow(() => saveState(states[3], blocked));
});

test('built to work without the script: a real select, and links to each list of states', () => {
  for (const p of [hub, read('rent-increase-notice/index.html')]) {
    assert.match(p, /<label for="state">Your state<\/label>\s*<select id="state">/);
    assert.match(p, /<noscript>/);
  }
  for (const d of ['move-in-checklist', 'notice-of-entry', 'rent-increase-notice']) {
    assert.match(hub, new RegExp(`href="/free-landlord-documents/${d}/" data-doc="${d}"`));
    const page = read(`${d}/index.html`);
    assert.equal([...page.matchAll(/<tr data-state="/g)].length, 51, d);
    assert.doesNotMatch(page, /<tr[^>]* hidden/, d);
    // Nobody can agree without it, so the list says so and shows no download.
    assert.match(page, /<noscript><p class="noscript">Downloading needs JavaScript: before your first download you agree/, d);
  }
});

test('without scripts the lists show no download', () => {
  assert.match(read('docs.css'), /@media \(scripting: none\) \{ \.ftable \.get \{ display: none !important; \} \}/);
});

test('the sheet is a dialog with a combobox and a listbox', () => {
  const p = read('lib/picker.js');
  for (const s of ["role: 'combobox'", "role: 'listbox'", "role: 'option'", "'aria-controls': 'state-list'", 'aria-activedescendant', "'aria-selected'", 'showModal()', 'opener?.focus()']) assert.ok(p.includes(s), s);
  // Rows a thumb can hit, and no zoom on an iPhone (16px and up).
  const css = read('docs.css');
  assert.ok(Number(css.match(/\.sheet__list li \{[^}]*min-height: (\d+)px/)[1]) >= 48);
  assert.ok(Number(css.match(/\.sheet__search \{[^}]*\) (\d+)px var/)[1]) >= 16);
});
