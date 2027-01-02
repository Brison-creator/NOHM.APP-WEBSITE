// The search on /rentals, as pure rules: the ZIP, the address of a search
// (/rentals/zip/02108?beds=2, so it can be shared; the older ?zip=02108
// still opens it), the server path for it, what its heading says, and
// whether the server has the search switched on. No DOM, no network:
// tools/rentals tests them in Node.
//
// The server searches by ZIP only (GET /listings/public?zip=…): NOHM has
// no ZIP or city geography to search "near" or "City, ST" cleanly.

/**
 * The five-digit ZIP in what was typed or pasted, as text so a leading
 * zero stays ("02108"). A ZIP+4 ("02108-1234", or its nine digits from a
 * keypad with no dash) is its first five; anything else is null.
 */
export function validZip(input) {
  const m = /^(\d{5})(?:[-\u2010-\u2015 ]?\d{4})?$/.exec(String(input == null ? '' : input).trim());
  return m ? m[1] : null;
}

/** Said under the ZIP box when what was typed isn't one. */
export const ZIP_PROBLEM = 'Enter a 5-digit ZIP code.';

/** Price choices (whole dollars a month), as the Price pill offers them. */
export const PRICE_STEPS = [750, 1000, 1250, 1500, 1750, 2000, 2500, 3000, 4000, 5000];
/** Bedroom choices: at least this many (0 is studios and up). */
export const BED_STEPS = [0, 1, 2, 3, 4];
export const PETS = { cats: 'Cats OK', dogs: 'Dogs OK' };
export const SORTS = { newest: 'Newest', rent: 'Price: low to high', rent_desc: 'Price: high to low' };
/** The most the server returns at once. */
export const PAGE_SIZE = 24;

const int = (v, lo, hi) => {
  if (v === null || v === undefined || v === '' || !/^\d+$/.test(String(v))) return null;
  const n = Number(v);
  return n >= lo && n <= hi ? n : null;
};

const ZIP_PATH = /^\/rentals\/zip\/([^/]*)\/?$/;

/** The ZIP part of an address as written, good or not: the path's, else ?zip='s, else ''. */
export function askedZip(search, pathname = '') {
  const m = ZIP_PATH.exec(pathname || '');
  if (!m) return new URLSearchParams(search || '').get('zip') || '';
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/**
 * The search an address asks for: { zip, minBeds, maxRent, pets, sort, page }.
 * Anything unreadable is dropped (never sent), and zip is null when the
 * address has no good one.
 */
export function readSearch(search, pathname = '') {
  const p = new URLSearchParams(search || '');
  const pets = p.get('pets');
  const sort = p.get('sort');
  return {
    zip: validZip(askedZip(search, pathname)),
    minBeds: int(p.get('beds'), 0, 20),
    maxRent: int(p.get('maxRent'), 1, 50000),
    pets: Object.hasOwn(PETS, pets || '') ? pets : null,
    sort: Object.hasOwn(SORTS, sort || '') && sort !== 'newest' ? sort : null,
    page: int(p.get('page'), 1, 200) || 1,
  };
}

/** A search's own address: /rentals/zip/72701?beds=2, defaults left out; /rentals/ with no ZIP. */
export function searchHref(s, view = 'list') {
  if (!validZip(s.zip)) return '/rentals/';
  const p = new URLSearchParams();
  if (s.minBeds !== null && s.minBeds !== undefined) p.set('beds', String(s.minBeds));
  if (s.maxRent) p.set('maxRent', String(s.maxRent));
  if (s.pets) p.set('pets', s.pets);
  if (s.sort && s.sort !== 'newest') p.set('sort', s.sort);
  if (s.page && s.page > 1) p.set('page', String(s.page));
  if (view === 'map') p.set('view', 'map');
  const q = p.toString();
  return `/rentals/zip/${s.zip}${q ? `?${q}` : ''}`;
}

/** The server path for a search (null without a ZIP: nothing to ask). */
export function searchPath(s) {
  if (!validZip(s.zip)) return null;
  const p = new URLSearchParams({ zip: s.zip, pageSize: String(PAGE_SIZE) });
  if (s.minBeds !== null && s.minBeds !== undefined) p.set('minBeds', String(s.minBeds));
  if (s.maxRent) p.set('maxRent', String(s.maxRent));
  if (s.pets) p.set('pets', s.pets);
  if (s.sort) p.set('sort', s.sort);
  if (s.page && s.page > 1) p.set('page', String(s.page));
  return `/listings/public?${p}`;
}

/** How many filters are on (for the Filters button's count). */
export function activeFilters(s) {
  return [s.minBeds !== null && s.minBeds !== undefined, Boolean(s.maxRent), Boolean(s.pets), Boolean(s.sort)].filter(Boolean).length;
}

/** Whether a filter leaves rentals out (a sort only orders them). */
export const narrowed = (s) => Boolean((s.minBeds !== null && s.minBeds !== undefined) || s.maxRent || s.pets);

/** "Benton, AR" when every rental shown is in the one place; else null (a ZIP can cross towns). */
export function placeOf(listings) {
  const places = new Set((listings || []).map((l) => [l.city, l.state].filter(Boolean).join(', ')));
  return places.size === 1 ? [...places][0] || null : null;
}

/**
 * How many, as honestly as the answer allows: the server says whether
 * more follow, not a total. "4 rentals", "24+ rentals", "Page 2".
 */
export function countLine(n, { hasMore = false, page = 1, filtered = false } = {}) {
  if (page > 1) return `Page ${page}`;
  const one = n === 1 && !hasMore;
  return `${n}${hasMore ? '+' : ''} ${one ? 'rental' : 'rentals'}${filtered ? ` ${one ? 'matches' : 'match'} your filters` : ''}`;
}

/** An empty answer, in words: never "no rentals" when it's the filters that leave none. */
export function emptyLine(s) {
  if (s.page > 1) return `No more rentals in ${s.zip}`;
  return narrowed(s) ? `No rentals in ${s.zip} match your filters right now` : `No rentals in ${s.zip} right now`;
}

/**
 * The search page's head: /rentals/ or the ZIP's own address (no filters
 * in it). Only a plain search that found something is indexed.
 */
export function searchHead(s, found, origin = 'https://nohm.app') {
  if (!s.zip) return { canonical: `${origin}/rentals/`, ogUrl: `${origin}/rentals/`, title: 'Rentals | NOHM', robots: 'index,follow' };
  const url = `${origin}/rentals/zip/${s.zip}`;
  const plain = activeFilters(s) === 0 && s.page <= 1;
  return { canonical: url, ogUrl: url, title: `Rentals in ${s.zip} | NOHM`, robots: found && plain ? 'index,follow' : 'noindex,follow' };
}

/**
 * Whether the server has Rentals on nohm.app switched on, from its
 * GET /config/web answer. Only an explicit true: a server that doesn't
 * say (older, unreachable, an error) means "coming soon".
 */
export function rentalsOpen(webConfig) {
  return Boolean(webConfig && typeof webConfig === 'object' && webConfig.publicRentalsSearch === true);
}

/** Which page this is: one listing (?l=<slug>) or the search. */
export function route(search) {
  const slug = new URLSearchParams(search || '').get('l');
  return slug && /^[a-z0-9-]{3,80}$/.test(slug) ? { view: 'listing', slug } : { view: 'search' };
}

/** The site's own page for a listing (shared, and opened from a card). */
export function listingHref(slug, hash = '') {
  return `/rentals/?l=${encodeURIComponent(slug)}${hash}`;
}
