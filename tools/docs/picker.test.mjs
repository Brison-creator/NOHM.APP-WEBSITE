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
const cards = [...hub.matchAll(/<li data-kind="(pdf|app)" data-missing="([^"]*)"(?: data-wait="([^"]*)")?(?: data-held="([^"]*)")?><article class="doc doc--(?:file|app)"><h3>([^<]+)<\/h3>.*?(?:data-doc="([a-z-]+)"|<\/article>)/g)].map(([, kind, missing, wait = '', held = '', name, doc]) => ({ kind, missing: missing.split(' '), wait: wait.split(' '), held: held.split(' '), name, doc }));
const places = (slug) => cards.map((c) => whereIs(c.kind, c.missing, slug, c.held, c.wait));
// As if nothing were on hold (tools/docs/holds.json).
const usual = (slug) => cards.map((c) => whereIs(c.kind, c.missing, slug, [], c.wait));
const json = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const statutes = json('statutes.json'), LIST = json('documents.json').documents, holds = json('holds.json');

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
  const count = (slug, where) => usual(slug).filter((w) => w === where).length;
  for (const s of states) {
    // What statutes.json (the server's own answer) says for each card.
    const want = cards.map((c) => {
      const info = LIST.find((d) => d.name === c.name);
      if (c.kind === 'app') return statutes.some((x) => x.state === s.code && x.document === info.slug) ? 'app' : 'none';
      if (statutes.some((x) => x.pdf && x.state === s.code && x.document === info.slug)) return 'pdf';
      return info.type ? 'app' : 'wait';
    });
    assert.deepEqual(usual(s.slug), want, s.name);
    assert.equal(summary(s.name, usual(s.slug)), `${s.name}: ${count(s.slug, 'pdf')} to download, ${count(s.slug, 'app')} in the app${count(s.slug, 'wait') ? `, ${count(s.slug, 'wait')} coming soon` : ''}.`);
  }
  assert.equal(cards.length, 17);
  assert.equal(summary('Arkansas', usual('arkansas')), 'Arkansas: 12 to download, 3 in the app, 2 coming soon.');
  assert.equal(summary('Iowa', usual('iowa')), 'Iowa: 15 to download, 2 in the app.');
  // Abandoned property: the app has no such form in Wisconsin.
  assert.equal(usual('wisconsin').at(-1), 'none');
  assert.equal(wordsFor('none', 'Wisconsin'), 'Not made for Wisconsin');
  const at = (slug, name) => usual(slug)[cards.findIndex((c) => c.name === name)];
  // It has the PDF there: a download.
  assert.equal(at('iowa', 'Residential lease'), 'pdf');
  assert.equal(wordsFor('pdf', 'Iowa'), 'Download for Iowa');
  // No PDF there, and the app's catalog has that kind of form: made in the app.
  assert.equal(at('arkansas', 'Pay rent or quit notice'), 'app');
  assert.equal(at('virginia', 'Notice of entry'), 'app');
  assert.equal(wordsFor('app', 'Virginia'), 'Made in the app for Virginia');
  // The two leases: every state has them (the general one where its rules aren't confirmed twice).
  assert.equal(at('arkansas', 'Residential lease'), 'wait');
  assert.equal(at('arkansas', 'Month-to-month rental agreement'), 'wait');
  assert.equal(wordsFor('wait', 'Arkansas'), 'Coming soon for Arkansas');
  // Only the two leases wait anywhere: a state not done yet says coming soon.
  assert.deepEqual(cards.filter((c) => c.wait.join('')).map((c) => c.name), ['Residential lease', 'Month-to-month rental agreement']);
  assert.equal(whereIs('pdf', [], 'arkansas', [], ['arkansas']), 'wait');
  assert.equal(whereIs('pdf', [], '', [], ['arkansas']), 'pdf');
  assert.equal(whereIs('app', [], 'arkansas', [], ['arkansas']), 'app');
  // On hold: no download, and it isn't said to be anywhere else.
  assert.equal(whereIs('pdf', ['virginia'], 'arkansas', ['arkansas']), 'held');
  assert.equal(whereIs('pdf', [], 'arkansas', ['arkansas'], ['arkansas']), 'held');
  assert.equal(whereIs('pdf', ['virginia'], 'texas', ['arkansas']), 'pdf');
  assert.equal(wordsFor('held', 'Arkansas'), 'Being updated for Arkansas');
  assert.equal(summary('Arkansas', ['pdf', 'held', 'pdf', 'app']), 'Arkansas: 2 to download, 1 in the app, 1 being updated.');
  assert.equal(summary('Arkansas', ['pdf', 'held', 'wait', 'app']), 'Arkansas: 1 to download, 1 in the app, 1 coming soon, 1 being updated.');
  // A card says "Download" exactly where the document’s own page does, and where the server gives it.
  for (const s of states) {
    cards.forEach((c, i) => {
      if (c.kind !== 'pdf') return;
      const has = places(s.slug)[i] === 'pdf';
      assert.equal(has, read(`${c.doc}/index.html`).includes(`data-file="${c.doc}/${s.slug}"`), `${s.name} ${c.doc}`);
      assert.equal(has, statutes.some((x) => x.pdf && x.state === s.code && x.document === c.doc) && !holds.some((h) => h.document === c.doc && h.state === s.slug), `${s.name} ${c.doc}`);
    });
    assert.ok(fs.existsSync(new URL(`../landlords/forms/${s.slug}/index.html`, DIR)), s.name);
  }
  assert.equal(cards.filter((c) => c.kind === 'pdf').length, 15);
});

test('the filter: all, the ones to download, the ones in the app', () => {
  assert.deepEqual([...hub.matchAll(/data-filter="(\w+)" aria-pressed="(\w+)">([^<]+)</g)].map((m) => m.slice(1)), [['all', 'true', 'All'], ['pdf', 'false', 'Download now'], ['app', 'false', 'In the app']]);
  const count = (f, slug) => usual(slug).filter((w) => shows(f, w)).length;
  // No state picked: every Download asks for the state first.
  assert.deepEqual(['all', 'pdf', 'app'].map((f) => count(f, '')), [17, 15, 2]);
  // Only what can be downloaded there, and only what is made in the app: one coming soon is under neither.
  assert.deepEqual(['all', 'pdf', 'app'].map((f) => count(f, 'arkansas')), [17, 12, 3]);
  assert.deepEqual(['all', 'pdf', 'app'].map((f) => count(f, 'iowa')), [17, 15, 2]);
  assert.equal(shows('pdf', 'wait') || shows('app', 'wait') || shows('pdf', 'held') || shows('app', 'none'), false);
  const page = read('page.js');
  // A button only for a download or the app's form; a group with nothing to show keeps no heading.
  assert.match(page, /const words = where === 'held' \|\| where === 'wait';/);
  assert.match(page, /else if \(words\) a\.removeAttribute\('href'\);/);
  assert.match(page, /for \(const g of groups\) g\.hidden = /);
  // NOHM's own ad never leads a filtered list: it shows only after a document that shows.
  assert.match(page, /for \(const ad of \$\$\('\.sec--docs \+ \.sec--house'\)\) ad\.hidden = filter !== 'all' && !\[\.\.\.ad\.previousElementSibling\.querySelectorAll\('\.docs > li'\)\]\.some\(\(li\) => !li\.hidden\);/);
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
  for (const d of cards.filter((c) => c.doc).map((c) => c.doc)) {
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
