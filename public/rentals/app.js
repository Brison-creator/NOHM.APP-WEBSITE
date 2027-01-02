// /rentals: Rentals on nohm.app. The search (by ZIP, its results at
// /rentals/zip/<zip>: the host serves this same page there, so every
// address in it is absolute) and each rental's page (?l=<slug>), against the NOHM server in public/book/config.js
// (?api= only on localhost, like /book). Shown only while the server
// says the search is on (GET /config/web → publicRentalsSearch); a
// server that's off, older or unreachable gets "Rentals are coming soon."

import { h, clear } from '../nohm/dom.js';
import { createHttp } from '../nohm/http.js';
import { apiBaseFor } from '../nohm/api.js';
import { normalizeWebConfig } from '../nohm/web-config.js';
import { resultsMemory } from './lib/memory.js';
import { rentalsOpen, route } from './lib/search.js';
import { exampleFor, isExample } from './lib/examples.js';
import { searchView } from './ui/search-view.js';
import { listingView } from './ui/listing-view.js';

const root = document.getElementById('rentals');
const config = window.NOHM_BOOK || {};
// On localhost, a ?api= override lasts the tab's session, so links
// between the search and a listing keep using the stub
// (tools/rentals/stub-server.mjs). apiBaseFor ignores it anywhere else.
function devSearch() {
  if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return location.search;
  try {
    const given = new URLSearchParams(location.search).get('api');
    if (given) sessionStorage.setItem('rentals:api', given);
    const kept = sessionStorage.getItem('rentals:api');
    return kept ? `?api=${encodeURIComponent(kept)}` : location.search;
  } catch {
    return location.search;
  }
}
const apiBase = apiBaseFor(location.hostname, devSearch(), config.apiBase);
// Public routes only: no account, no token.
const http = createHttp({ baseUrl: apiBase, session: { accessToken: null, refreshToken: null, clear() {} } });

const api = {
  /** The server's own address (the API's without /api/v1), where an application's page is. */
  root: apiBase.replace(/\/api(\/v\d+)?\/?$/, ''),
  webConfig: () => http.get('/config/web', { auth: false }),
  search: (path) => http.get(path, { auth: false }),
  /** What the amenity and utility keys say (an older server: 404). */
  options: () => http.get('/listings/public/options', { auth: false }),
  // An example home (lib/examples.js) is this page's own: the server is
  // never asked about one, and nothing can be sent to one.
  listing: (slug) => (isExample(slug)
    ? (exampleFor(slug, location.origin) ? Promise.resolve(exampleFor(slug, location.origin)) : Promise.reject(Object.assign(new Error('Not Found'), { status: 404 })))
    : http.get(`/listings/public/${encodeURIComponent(slug)}`, { auth: false })),
  inquire: (slug, body) => (isExample(slug)
    ? Promise.reject(Object.assign(new Error('Not Found'), { status: 404 }))
    : http.post(`/listings/public/${encodeURIComponent(slug)}/inquire`, body, { auth: false })),
};

const raw = api.webConfig().catch(() => null);
const webConfig = () => raw.then(normalizeWebConfig);

function comingSoon() {
  clear(root).append(
    h('section.r-hero.r-soon', [
      h('h1.r-h1', 'Rentals'),
      h('p.r-lede', 'Rentals are coming soon.'),
      h('p.r-note', 'Landlords on NOHM will list their homes here. Have an invite from your landlord?'),
      h('a.r-btn.sec.r-soon-btn', { href: '/join/renter' }, 'Accept your invite'),
    ]),
  );
}

async function start() {
  if (!rentalsOpen(await raw)) return comingSoon();
  const memory = resultsMemory(() => sessionStorage);
  const r = route(location.search);
  if (r.view === 'listing') return listingView(root, api, r.slug, webConfig, memory);
  return searchView(root, api, memory);
}

start();
