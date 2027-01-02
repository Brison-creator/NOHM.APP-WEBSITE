// A stand-in NOHM server for trying /rentals without the real one:
//   node tools/rentals/stub-server.mjs [port]
// then open http://localhost:<port>/rentals/?api=http://localhost:<port>/api/v1
// Serves public/ and answers what /rentals calls, in the shapes the real
// server returns (backend src/modules/rentals/listing-search.ts and
// listings.service.ts publicView): GET /config/web, GET /listings/public,
// GET /listings/public/options, GET /listings/public/:slug and
// POST /listings/public/:slug/inquire.
// /rentals/zip/<zip> answers /rentals/index.html, as the host's rewrite
// does. 412 Maple Ave and the homes in 02108 carry the newer fields
// (share link, fees, totals, amenities, utilities, requirements); the
// others are as an older server gives them, without.
// STUB_RENTALS=off answers as a server with the search switched off;
// STUB_TURNSTILE=off as one without the "I'm human" check. The e2e run
// stands in for Cloudflare's script, so its token is always "stub-token".
// The inquiry's formTrap (the spam checks) is checked for shape and a
// filled decoy; an email @mailinator.com is a throwaway (400 BAD_EMAIL).
// Every request is kept at GET /__log. Photos are the site's own images.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const PORT = Number(process.argv[2] || process.env.PORT || 8790);
const BASE = `http://localhost:${PORT}`;
const OFF = process.env.STUB_RENTALS === 'off';
// The "I'm human" check: on unless STUB_TURNSTILE=off (then Contact takes questions only).
const HUMAN = process.env.STUB_TURNSTILE !== 'off';
const SITE_KEY = '0x4AAAAAAAstubSiteKey';
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const log = [];

// Made-up rentals show a simple home outline, never people or someone's real home.
const HOME_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900" width="1200" height="900"><rect width="1200" height="900" fill="#f4f4f4"/><g transform="translate(456 306) scale(12)" fill="none" stroke="#86868b" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11l8-7 8 7v9H4zM9 20v-6h6v6"/></g></svg>';
const photo = (...names) => names.map((n) => `${BASE}/__home.svg?${n}`);
// GET /listings/public/options: the fixed lists and their words.
const OPTIONS = {
  amenities: [
    { key: 'WASHER_DRYER', label: 'Washer and dryer', group: 'Inside' },
    { key: 'DISHWASHER', label: 'Dishwasher', group: 'Inside' },
    { key: 'CENTRAL_AIR', label: 'Central air', group: 'Inside' },
    { key: 'FENCED_YARD', label: 'Fenced yard', group: 'Outside' },
    { key: 'GARAGE', label: 'Garage', group: 'Parking' },
  ],
  utilities: [
    { key: 'WATER', label: 'Water', group: 'Utilities' },
    { key: 'TRASH', label: 'Trash', group: 'Utilities' },
  ],
};
// The landlord's published criteria (server criteria.service.ts publishedFor).
const CRITERIA = {
  methodLabel: 'The landlord’s own requirements',
  sections: [
    { title: 'Income', lines: ['Household income of at least 2.5 times the rent'] },
    { title: 'Rental history', lines: ['A reference from your last landlord'] },
  ],
  footer: ['The landlord reviews every application and decides.'],
};
/** What the newer server adds, its totals counted as it counts them. */
function withMore(l, code, more) {
  const fees = more.fees || [];
  const required = (cadence) => fees.filter((f) => f.required && f.cadence === cadence).reduce((n, f) => n + f.cents, 0);
  return {
    ...l,
    more: {
      shareCode: code,
      shareUrl: `${BASE}/r/${code}`,
      amenities: more.amenities || [],
      utilitiesIncluded: more.utilitiesIncluded || [],
      fees,
      monthlyTotalCents: l.rentCents + required('MONTHLY'),
      moveInTotalCents: l.rentCents + (l.depositCents || 0) + required('ONE_TIME'),
      previewImageUrl: `${BASE}/r/${code}/preview/1.jpg`,
      ...(more.criteria ? { criteria: more.criteria } : {}),
    },
  };
}
// Fixture listings (made-up addresses), in ZIPs 72701, 72762 and 02108.
const LISTINGS = [
  withMore({ slug: '412-maple-ave-a1b2c3', street: '412 Maple Ave', unit: null, city: 'Fayetteville', state: 'AR', zipCode: '72701', rentCents: 155000, depositCents: 155000, beds: 4, baths: 2, sqft: 1720, availableOn: '2026-11-01', leaseMonths: 12, pets: 'DOGS', homeType: 'HOUSE', latitude: 36.0626, longitude: -94.1574, photos: photo('home-960.jpg', 'renter-960.jpg', 'fixed-960.jpg', 'door-960.jpg'), description: 'A bright four-bedroom house on a quiet street, with a fenced back yard and a two-car driveway.\n\nThe kitchen was redone last year: new cabinets, quartz counters and a gas range. Washer and dryer hookups in the laundry room off the kitchen. Central heat and air. The primary bedroom has its own bath and a walk-in closet.\n\nLawn care is the tenant’s; the landlord handles repairs through NOHM. Rent is paid by bank in the NOHM app.' }, 'MPK4X7', {
    amenities: ['WASHER_DRYER', 'CENTRAL_AIR', 'FENCED_YARD', 'GARAGE', 'NEW_KEY_NO_WORDS'],
    utilitiesIncluded: ['WATER', 'TRASH'],
    fees: [
      { label: 'Lawn care', cents: 4500, cadence: 'MONTHLY', refundable: false, required: true },
      { label: 'Storage room', cents: 3000, cadence: 'MONTHLY', refundable: false, required: false },
      { label: 'Cleaning', cents: 15000, cadence: 'ONE_TIME', refundable: false, required: true },
      { label: 'Pet deposit', cents: 25000, cadence: 'ONE_TIME', refundable: true, required: false },
    ],
    criteria: CRITERIA,
  }),
  { slug: '88-college-ave-2b-d4e5f6', street: '88 College Ave', unit: '2B', city: 'Fayetteville', state: 'AR', zipCode: '72701', rentCents: 98500, depositCents: 98500, beds: 1, baths: 1, sqft: 640, availableOn: '2026-10-01', leaseMonths: 12, pets: 'CATS', homeType: 'CONDO', latitude: 36.0689, longitude: -94.1606, photos: photo('move-in-488.jpg', 'washer-960.jpg'), description: 'One bedroom upstairs, walk to campus.' },
  { slug: '19-oak-st-g7h8i9', street: '19 Oak St', unit: null, city: 'Fayetteville', state: 'AR', zipCode: '72701', rentCents: 124000, depositCents: null, beds: 2, baths: 1.5, sqft: 980, availableOn: '2026-12-15', leaseMonths: 6, pets: 'ASK', homeType: 'TOWNHOUSE', latitude: null, longitude: null, photos: photo('ready-960.jpg', 'prep-960.jpg', 'flooring-960.jpg'), description: '' },
  { slug: '7-ridge-rd-j1k2l3', street: '7 Ridge Rd', unit: null, city: 'Fayetteville', state: 'AR', zipCode: '72701', rentCents: 210000, depositCents: 210000, beds: 3, baths: 2, sqft: 1500, availableOn: '2026-11-15', leaseMonths: 12, pets: 'CATS_AND_DOGS', homeType: 'HOUSE', latitude: 36.0551, longitude: -94.1431, photos: photo('landlord-960.jpg', 'standard-960.jpg'), description: 'Three bedrooms with a covered porch.' },
  { slug: '5-elm-ct-m4n5o6', street: '5 Elm Ct', unit: null, city: 'Springdale', state: 'AR', zipCode: '72762', rentCents: 140000, depositCents: 140000, beds: 3, baths: 2, sqft: 1300, availableOn: '2026-11-01', leaseMonths: 12, pets: 'NONE', homeType: 'HOUSE', latitude: 36.18, longitude: -94.13, photos: photo('crew-960.jpg'), description: '' },
  // Enough in one ZIP (a leading zero) for a second page and a long scroll.
  ...Array.from({ length: 27 }, (_, i) => withMore({ slug: `${i + 1}-stub-hill-row-b${i + 1}`, street: `${i + 1} Stub Hill Row`, unit: null, city: 'Boston', state: 'MA', zipCode: '02108', rentCents: 210000 + i * 5000, depositCents: i % 2 ? null : 210000, beds: i % 4, baths: 1, sqft: 600 + i * 20, availableOn: '2026-09-01', leaseMonths: 12, pets: 'ASK', homeType: 'CONDO', latitude: 42.357 + i * 0.0004, longitude: -71.064, photos: photo(['home-960.jpg', 'ready-960.jpg', 'door-960.jpg'][i % 3]), description: '' }, `BSTN${String.fromCharCode(65 + Math.floor(i / 10))}${i % 10}`, { utilitiesIncluded: i % 3 ? [] : ['WATER'] })),
];
const url = (slug) => `${BASE}/l/${slug}`;
const card = (l) => ({ slug: l.slug, url: url(l.slug), title: [l.street, l.unit].filter(Boolean).join(' '), street: l.street, unit: l.unit, city: l.city, state: l.state, zipCode: l.zipCode, rentCents: l.rentCents, beds: l.beds, baths: l.baths, sqft: l.sqft, availableOn: l.availableOn, pets: l.pets, photos: l.photos, latitude: l.latitude, longitude: l.longitude, ...(l.more ? { shareCode: l.more.shareCode, shareUrl: l.more.shareUrl } : {}) });
const detail = (l) => ({ slug: l.slug, street: l.street, unit: l.unit, city: l.city, state: l.state, zipCode: l.zipCode, rentCents: l.rentCents, depositCents: l.depositCents, beds: l.beds, baths: l.baths, sqft: l.sqft, availableOn: l.availableOn, leaseMonths: l.leaseMonths, pets: l.pets, description: l.description, photos: l.photos, homeType: l.homeType, latitude: l.latitude, longitude: l.longitude, url: url(l.slug), asksApplication: true, applicationFeeCents: l.more ? 0 : 5000, ...(l.more || {}), ...(l.more ? { applicationFree: true } : {}) });
const PETS_OK = { cats: ['CATS', 'CATS_AND_DOGS'], dogs: ['DOGS', 'CATS_AND_DOGS'] };

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

// The spam checks' { formTrap: { hp, ms } } (public/nohm/form-traps.js):
// only the inquiry takes it (any other route refuses an unknown field); a
// filled decoy is a 400 TRY_AGAIN. `ms` isn't judged: a headless run is fast.
const THROWAWAY = /@(mailinator\.com|throwaway\.test)$/i;
function formTrapProblem(req, p, body) {
  if (!body || typeof body !== 'object' || !Object.prototype.hasOwnProperty.call(body, 'formTrap')) return null;
  if (req.method !== 'POST' || !/^\/listings\/public\/[a-z0-9-]+\/inquire$/.test(p)) return [400, { statusCode: 400, message: ['property formTrap should not exist'] }];
  const t = body.formTrap;
  const ok = t && typeof t === 'object' && !Array.isArray(t) && Object.keys(t).sort().join() === 'hp,ms' && typeof t.hp === 'string' && Number.isInteger(t.ms) && t.ms >= 0;
  if (!ok) return [400, { statusCode: 400, message: ['formTrap must be { hp: string, ms: whole milliseconds }'] }];
  if (t.hp !== '') return [400, { statusCode: 400, code: 'TRY_AGAIN', message: 'That didn’t go through. Wait a moment, then try again.' }];
  return null;
}

function api(req, res, u, body) {
  const p = u.pathname.replace(/^\/api\/v1/, '');
  const trapped = formTrapProblem(req, p, body);
  if (trapped) return send(res, ...trapped);
  if (p === '/config/web') return send(res, 200, { stripePublishableKey: null, googleClientId: null, turnstileSiteKey: HUMAN ? SITE_KEY : null, publicRentalsSearch: !OFF });
  if (p === '/listings/public' && req.method === 'GET') {
    if (OFF) return send(res, 404, { statusCode: 404, message: 'Not Found' });
    const q = u.searchParams;
    if (!/^\d{5}$/.test(q.get('zip') || '')) return send(res, 400, { statusCode: 400, message: ['Enter a 5-digit ZIP code.'] });
    let rows = LISTINGS.filter((l) => l.zipCode === q.get('zip'));
    if (q.get('minBeds')) rows = rows.filter((l) => l.beds >= Number(q.get('minBeds')));
    if (q.get('maxRent')) rows = rows.filter((l) => l.rentCents <= Number(q.get('maxRent')) * 100);
    if (q.get('pets')) rows = rows.filter((l) => PETS_OK[q.get('pets')].includes(l.pets));
    const sort = q.get('sort') || 'newest';
    if (sort === 'rent') rows = [...rows].sort((a, b) => a.rentCents - b.rentCents);
    if (sort === 'rent_desc') rows = [...rows].sort((a, b) => b.rentCents - a.rentCents);
    const size = Math.min(24, Number(q.get('pageSize')) || 24);
    const page = Number(q.get('page')) || 1;
    return send(res, 200, { zip: q.get('zip'), sort, page, pageSize: size, hasMore: rows.length > page * size, listings: rows.slice((page - 1) * size, page * size).map(card) }, { 'Cache-Control': 'public, max-age=30' });
  }
  if (p === '/listings/public/options' && req.method === 'GET') return send(res, 200, OPTIONS);
  const m = /^\/listings\/public\/([a-z0-9-]+)(\/inquire)?$/.exec(p);
  if (m) {
    const l = LISTINGS.find((x) => x.slug === m[1]);
    if (!l) return send(res, 404, { statusCode: 404, message: 'This rental is no longer listed.' });
    if (!m[2] && req.method === 'GET') return send(res, 200, detail(l));
    if (m[2] && req.method === 'POST') {
      if (OFF) return send(res, 404, { statusCode: 404, message: 'Not Found' });
      // As WebOnlyHumanCheckGuard and fromSite: the token on every
      // request when the check is on; no application without it.
      if (HUMAN && !(body && body.humanToken)) return send(res, 403, { statusCode: 403, code: 'HUMAN_CHECK', message: 'Please confirm you’re human, then try again.' });
      if (!HUMAN && body && body.requestApplication) return send(res, 403, { statusCode: 403, code: 'APPLY_NEEDS_HUMAN_CHECK', message: 'Applying from here isn’t available right now. Tap Request to Apply instead.' });
      if (body && THROWAWAY.test(body.email || '')) return send(res, 400, { statusCode: 400, code: 'BAD_EMAIL', message: 'Use an email address you check. Throwaway addresses can’t be used.' });
      if (body && body.requestApplication && body.firstName === 'Fail') return send(res, 409, { statusCode: 409, code: 'APPLICATION_NOT_STARTED', message: 'The landlord has your message, but your application didn’t start. Tap Request to Apply to try again.' });
      if (body && body.requestApplication && body.phone) return send(res, 200, { token: 'stub-application-token' });
      return send(res, 200, { sent: true });
    }
  }
  return send(res, 404, { statusCode: 404, message: 'Not Found' });
}

http
  .createServer((req, res) => {
    const u = new URL(req.url, BASE);
    if (req.method === 'OPTIONS') return send(res, 204);
    if (u.pathname === '/__log') return send(res, 200, log);
    if (u.pathname === '/__home.svg') { res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Access-Control-Allow-Origin': '*' }); return res.end(HOME_SVG); }
    if (u.pathname.startsWith('/api/v1/')) {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        let body = null;
        try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
        log.push({ method: req.method, path: u.pathname + u.search, body });
        api(req, res, u, body);
      });
      return;
    }
    // The server's own listing page (l/:slug, r/:code), enough of one to land on.
    const own = /^\/(l|r)\/([\w-]+)$/.exec(u.pathname);
    if (own) {
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      return res.end('<!DOCTYPE html><title>The listing on the server (stub)</title><p>The listing on the server (stub)</p><form id="apply"></form>');
    }
    // The host's rewrite: any /rentals/zip/… is the one static page.
    const asked = /^\/rentals\/zip\/[^/]*\/?$/.test(u.pathname) ? '/rentals/index.html' : decodeURIComponent(u.pathname);
    let file = path.join(ROOT, asked);
    if (!file.startsWith(ROOT)) return send(res, 403);
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(PORT, () => console.log(`rentals stub on ${BASE}  →  ${BASE}/rentals/?api=${BASE}/api/v1`));
