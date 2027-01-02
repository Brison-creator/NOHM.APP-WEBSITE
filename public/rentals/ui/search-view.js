// The search page. /rentals/ is one question: the ZIP. The results are at
// /rentals/zip/<zip>: the heading, the ZIP box, the filter row (Price,
// Beds, Pets, Filters), List / Map, the homes as cards, and pages. Every
// choice is in the address, so a search can be shared; the older
// ?zip=72701 links open it too. Back (and a listing's "Rentals" link)
// opens the same homes at the same place (lib/memory.js). The map's code
// loads when the map is shown. Elements only.

import { h, clear } from '../../nohm/dom.js';
import {
  activeFilters, askedZip, BED_STEPS, countLine, emptyLine, listingHref, narrowed, PETS, placeOf, PRICE_STEPS, readSearch, searchHead, searchHref, searchPath, SORTS,
  validZip, ZIP_PROBLEM,
} from '../lib/search.js';
import { mapPoint, rentLine, factsLine, streetLine, placeLine } from '../lib/listing.js';
import { exampleCard, rentalCard } from './card.js';
import { EXAMPLES_NOTE, EXAMPLES_TITLE, examplesIn } from '../lib/examples.js';
import { setHead } from './head.js';
import { icon, ICONS } from './parts.js';

const NO_FILTERS = { minBeds: null, maxRent: null, pets: null, sort: null, page: 1 };
const viewIn = (search) => (new URLSearchParams(search).get('view') === 'map' ? 'map' : 'list');

/** A pill-shaped select: [label] is what "any" reads as. */
function pill(name, label, options, value, onChange) {
  const sel = h('select', { name, 'aria-label': label, onChange: () => onChange(sel.value) }, [
    h('option', { value: '' }, label),
    ...options.map(([v, text]) => h('option', { value: String(v), selected: String(value ?? '') === String(v) }, text)),
  ]);
  return h('label.r-pill', { class: value !== null && value !== undefined && value !== '' ? 'on' : '' }, [sel]);
}

export function searchView(root, api, memory) {
  let state = readSearch(location.search, location.pathname);
  let view = viewIn(location.search);
  let last = null; // the last answer, for switching List / Map without asking again
  let seq = 0;
  let key = null; // this history entry's name in memory
  // The page puts the scroll back itself, once the homes are drawn.
  history.scrollRestoration = 'manual';

  const title = h('h1.r-h1');
  const status = h('p.r-status', { role: 'status', 'aria-live': 'polite' });
  // Room for a pasted ZIP+4; the keypad opens with numbers.
  const zip = h('input', { id: 'r-zip', name: 'zip', value: state.zip || '', inputMode: 'numeric', autocomplete: 'postal-code', maxLength: 12, placeholder: 'ZIP code', 'aria-describedby': 'r-zip-err' });
  const zipErr = h('p.r-err', { id: 'r-zip-err', role: 'alert' });
  const form = h('form.r-searchbar', { role: 'search', noValidate: true, onSubmit: (e) => { e.preventDefault(); submit(); } }, [
    h('label.r-zip', { htmlFor: 'r-zip' }, [h('span.r-sr', 'ZIP code'), icon(ICONS.pin, 18), zip]),
    h('button.r-btn.r-search-btn', { type: 'submit' }, 'Search'),
  ]);
  const filters = h('div.r-filters', { role: 'group', 'aria-label': 'Filters' });
  const more = h('div.r-more', { hidden: true, id: 'r-more' });
  const results = h('div.r-results');
  const pager = h('nav.r-pager', { 'aria-label': 'Pages' });

  clear(root).append(
    h('section.r-hero', [title, status]),
    h('div.r-searchwrap', [form, zipErr, filters, more]),
    results,
    pager,
  );

  const here = () => searchHref(state, view);
  const keepPlace = () => memory.save(key, { href: here(), y: Math.round(window.scrollY) });

  /** A new search: its own entry in the history, from the top. */
  function go(next) {
    keepPlace();
    state = { ...state, ...next };
    key = memory.key();
    history.pushState({ rentals: key }, '', here());
    memory.save(key, { href: here(), y: 0 });
    drawFrame();
    window.scrollTo(0, 0);
    run();
  }

  function zipProblem(on) {
    zipErr.textContent = on ? ZIP_PROBLEM : '';
    zip.toggleAttribute('aria-invalid', on);
  }

  function submit() {
    const z = validZip(zip.value);
    zipProblem(!z);
    if (!z) return zip.focus();
    zip.value = z;
    zip.blur(); // the phone's keypad goes away
    go({ zip: z, page: 1 });
  }

  function changeZip() {
    zip.focus();
    zip.select();
  }

  /** Everything but the homes: the heading, the filters and the head. */
  function drawFrame() {
    root.classList.toggle('r-quiet', !state.zip);
    title.textContent = state.zip ? `Rentals in ${state.zip}` : 'Find your next home.';
    filters.hidden = !state.zip;
    if (!state.zip) more.hidden = true;
    setHead(searchHead(state, false, location.origin));
    if (state.zip) drawFilters();
  }

  function drawFilters() {
    const n = activeFilters(state);
    clear(filters).append(
      pill('maxRent', 'Price', PRICE_STEPS.map((p) => [p, `Up to $${p.toLocaleString('en-US')}`]), state.maxRent, (v) => go({ maxRent: v ? Number(v) : null, page: 1 })),
      pill('beds', 'Beds', BED_STEPS.map((b) => [b, b === 0 ? 'Studio +' : `${b}+ beds`]), state.minBeds, (v) => go({ minBeds: v === '' ? null : Number(v), page: 1 })),
      pill('pets', 'Pets', Object.entries(PETS), state.pets, (v) => go({ pets: v || null, page: 1 })),
      h('button.r-pill.r-pill-btn', { type: 'button', 'aria-expanded': String(!more.hidden), 'aria-controls': 'r-more', onClick: () => { more.hidden = !more.hidden; drawFilters(); } }, [icon(ICONS.sliders, 16), h('span', n ? `Filters (${n})` : 'Filters')]),
      h('div.r-toggle', { role: 'group', 'aria-label': 'Show as' }, [
        h('button', { type: 'button', 'aria-pressed': String(view === 'list'), onClick: () => setView('list') }, [icon(ICONS.list, 16), h('span', 'List')]),
        h('button', { type: 'button', 'aria-pressed': String(view === 'map'), onClick: () => setView('map') }, [icon(ICONS.map, 16), h('span', 'Map')]),
      ]),
    );
    clear(more).append(
      h('label.r-field', [h('span.r-label', 'Sort by'), h('select', { name: 'sort', onChange: (e) => go({ sort: e.target.value === 'newest' ? null : e.target.value, page: 1 }) }, Object.entries(SORTS).map(([v, t]) => h('option', { value: v, selected: (state.sort || 'newest') === v }, t)))]),
      h('button.r-link', { type: 'button', disabled: !n, onClick: () => go(NO_FILTERS) }, 'Clear filters'),
    );
  }

  /** List or Map: the same answer, shown the other way, in the same history entry. */
  function setView(v) {
    if (v === view) return;
    view = v;
    history.replaceState({ rentals: key }, '', here());
    memory.save(key, { href: here() });
    drawFilters();
    if (last) draw();
  }

  /** Asks the server and shows the answer, at [y] when they're coming back. */
  async function run(y = 0) {
    const path = searchPath(state);
    const mine = ++seq;
    last = null;
    clear(results);
    clear(pager);
    status.textContent = '';
    if (!path) return;
    status.textContent = 'Searching…';
    results.append(h('div.r-grid.r-loading', { 'aria-hidden': 'true' }, [0, 1, 2].map(() => h('div.r-card.r-skel'))));
    let res;
    try {
      res = await api.search(path);
    } catch (e) {
      if (mine !== seq) return;
      clear(results);
      status.textContent = '';
      results.append(h('div.r-empty', { role: 'alert' }, [
        h('h2.r-empty-title', e && e.status === 429 ? 'Too many searches from here.' : 'Can’t reach NOHM right now.'),
        h('p.r-note', e && e.status === 429 ? 'Wait a minute, then try again.' : 'Check your connection and try again.'),
        h('button.r-btn.r-retry', { type: 'button', onClick: () => run() }, 'Try again'),
      ]));
      return;
    }
    if (mine !== seq) return;
    show(res, y);
  }

  function show(res, y = 0) {
    last = res;
    memory.save(key, { href: here(), res });
    draw();
    if (y) window.scrollTo(0, y);
  }

  function draw() {
    clear(results);
    clear(pager);
    const list = Array.isArray(last && last.listings) ? last.listings : [];
    const page = Number(last && last.page) || 1;
    const hasMore = Boolean(last && last.hasMore);
    setHead(searchHead(state, list.length > 0, location.origin));
    if (!list.length) return drawEmpty(page);
    status.textContent = [placeOf(list), countLine(list.length, { hasMore, page, filtered: narrowed(state) })].filter(Boolean).join(' · ');
    if (view === 'map') drawMap(list);
    else results.append(h('div.r-grid', list.map((l) => rentalCard(l))));
    if (page > 1 || hasMore) {
      pager.append(
        h('button.r-btn.sec', { type: 'button', disabled: page <= 1, onClick: () => go({ page: page - 1 }) }, 'Previous'),
        h('span.r-pageno', `Page ${page}`),
        h('button.r-btn.sec', { type: 'button', disabled: !hasMore, onClick: () => go({ page: page + 1 }) }, 'Next'),
      );
    }
  }

  function drawEmpty(page) {
    status.textContent = '';
    results.append(h('div.r-empty', { role: 'status' }, [
      h('h2.r-empty-title', emptyLine({ ...state, page })),
      h('div.r-empty-actions', [
        h('button.r-btn', { type: 'button', onClick: changeZip }, 'Change ZIP'),
        page > 1 ? h('button.r-btn.sec', { type: 'button', onClick: () => go({ page: 1 }) }, 'Back to the first page') : null,
        page <= 1 && narrowed(state) ? h('button.r-btn.sec', { type: 'button', onClick: () => go(NO_FILTERS) }, 'Clear filters') : null,
      ]),
      h('p.r-empty-own', ['Own a rental here? ', h('a', { href: '/list-your-rental' }, 'List it free')]),
    ]));
    // Nothing listed in this ZIP at all (not just nothing that fits the
    // filters): what one looks like, never passed off as one.
    if (page <= 1 && !narrowed(state)) {
      results.append(h('section.r-examples', { 'aria-labelledby': 'r-examples-h' }, [
        h('h2.r-h2', { id: 'r-examples-h' }, EXAMPLES_TITLE),
        h('p.r-note', EXAMPLES_NOTE),
        h('div.r-grid', examplesIn(state.zip, location.origin).map(exampleCard)),
      ]));
    }
  }

  async function drawMap(list) {
    const on = list.filter((l) => mapPoint(l));
    const host = h('div.r-mapbox');
    results.append(host);
    const missing = list.length - on.length;
    if (missing) {
      results.append(h('p.r-note', `${missing} of these ${missing === 1 ? 'has' : 'have'} no map location yet. Switch to List to see ${missing === 1 ? 'it' : 'them'}.`));
    }
    let showMap;
    try {
      ({ showMap } = await import('./map.js'));
    } catch {
      host.replaceChildren(h('p.r-note', 'The map isn’t available right now.'));
      return;
    }
    if (!host.isConnected) return;
    showMap(host, on.map((l) => ({
      at: mapPoint(l),
      label: rentLine(l),
      popup: h('a.r-pop', { href: listingHref(l.slug) }, [
        l.photos && l.photos[0] ? h('img', { src: l.photos[0], alt: '' }) : null,
        h('b', rentLine(l)),
        h('span', factsLine(l)),
        h('span', [streetLine(l), placeLine(l)].filter(Boolean).join(', ')),
      ]),
    })));
  }

  /** The page at the current address: as they left it when memory has it, else asked for. */
  function arrive({ fresh = false } = {}) {
    const was = memory.get(key, here());
    memory.save(key, { href: here() });
    zip.value = state.zip || '';
    drawFrame();
    const y = (was && was.y) || 0;
    if (was && was.res && !fresh) show(was.res, y);
    else run(y);
    if (!y) window.scrollTo(0, 0);
  }

  window.addEventListener('popstate', (e) => {
    // Still at the old place: the page moves the scroll itself.
    memory.save(key, { y: Math.round(window.scrollY) });
    state = readSearch(location.search, location.pathname);
    view = viewIn(location.search);
    key = (e.state && e.state.rentals) || memory.key();
    history.replaceState({ rentals: key }, '', here());
    zipProblem(false);
    arrive();
  });
  let timer = null;
  window.addEventListener('scroll', () => {
    clearTimeout(timer);
    timer = setTimeout(keepPlace, 150);
  }, { passive: true });
  // pagehide: a tap on a home right after a scroll. hidden: a phone that drops the tab.
  window.addEventListener('pagehide', keepPlace);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && keepPlace());

  // First look: the history entry's own key (Back, or a reload), or the
  // one a listing's "Rentals" link named.
  const asked = askedZip(location.search, location.pathname);
  const resumed = memory.takeResume();
  key = (history.state && history.state.rentals) || (resumed && memory.get(resumed, here()) ? resumed : memory.key());
  // ?zip= and a ZIP+4 in the path become the search's own address.
  history.replaceState({ rentals: key }, '', here());
  const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
  arrive({ fresh: Boolean(nav && nav.type === 'reload') });
  if (!state.zip && asked) {
    zip.value = asked.slice(0, 12);
    zipProblem(true);
  }
  if (!state.zip && window.matchMedia('(pointer: fine)').matches) zip.focus({ preventScroll: true });
}
