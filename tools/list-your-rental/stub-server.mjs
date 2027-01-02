// A stand-in NOHM server for trying /list-your-rental without the real one:
//   node tools/list-your-rental/stub-server.mjs [port]
// then open http://localhost:<port>/list-your-rental/?api=http://localhost:<port>/api/v1
//
// Serves public/ and answers what the page calls, in the shapes the real
// server returns (backend src/modules/rentals/listing*.ts and listing-terms.ts,
// properties/, rental-apply/landlord/), its refusals too: an unknown field
// is a 400, a new listing needs its rent and date, Publish needs a photo.
// Everything is in memory. POST /__set changes how it behaves:
//   { failPhotos: n }   the next n uploads answer 500
//   { older: true }     no options, fees or criteria (a server before them)
//   { noCriteria: true } the criteria route is missing with its switch on
//   { page: 503 }       what the public page answers (200 when null)
//   { down: true }      every API call answers 503
// GET /__log is every request; POST /__seed { card, unproven } adds a landlord with rentals.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };

const PLACES = [
  { placeId: 'place-maple', mainText: '412 Maple Ave', secondaryText: 'Springfield, IL 62704', city: 'Springfield', state: 'IL', zipCode: '62704' },
  { placeId: 'place-oak', mainText: '19 Oak St', secondaryText: 'Springfield, IL 62704', city: 'Springfield', state: 'IL', zipCode: '62704' },
  { placeId: 'place-taken', mainText: '7 Taken Rd', secondaryText: 'Springfield, IL 62704', city: 'Springfield', state: 'IL', zipCode: '62704' },
];
const opts = (group, o) => Object.entries(o).map(([key, label]) => ({ key, label, group }));
const OPTIONS = {
  amenities: [
    ...opts('Laundry and kitchen', { WASHER_DRYER: 'Washer and dryer', WASHER_DRYER_HOOKUPS: 'Washer and dryer hookups', DISHWASHER: 'Dishwasher', REFRIGERATOR: 'Refrigerator' }),
    ...opts('Heating and cooling', { CENTRAL_AIR: 'Central air', CENTRAL_HEAT: 'Central heat', FIREPLACE: 'Fireplace' }),
    ...opts('Outside', { FENCED_YARD: 'Fenced yard', PORCH: 'Porch' }),
    ...opts('Parking', { GARAGE: 'Garage', DRIVEWAY: 'Driveway' }),
  ],
  utilities: [...opts('Utilities', { WATER: 'Water', TRASH: 'Trash', INTERNET: 'Internet' }), ...opts('Services', { LAWN_CARE: 'Lawn care' })],
  fees: { max: 10, maxLabel: 40, cadences: ['MONTHLY', 'ONE_TIME'] },
};
const REQUIREMENTS = {
  schemaVersion: 1,
  income: { minIncomeToRent: 2.5, allLawfulSourcesCount: true, voucherRatioOnTenantShare: true, combinedHouseholdIncome: true, guarantorAccepted: true },
  credit: { minCreditScore: null, medicalDebtExcluded: true, noCreditHistoryAccepted: true, unpaidHousingDebtLookbackYears: 3 },
  rentalHistory: { minMonthsHistory: 0, evictionJudgmentLookbackYears: 5, onlyJudgmentsConsidered: true, landlordReferenceRequested: true },
  verification: { acceptedProof: ['PAY_STUBS'], nonEmploymentIncomeAccepted: true },
  occupancy: { maxPersonsPerBedroom: 2, additionalPersons: 1, stricterLimitReason: null },
  background: { considersCriminalHistory: false, convictionCategories: [], lookbackYears: null, arrestsConsidered: false, individualizedAssessment: true, excludesSealedExpungedJuvenile: true },
  other: [],
};
const sectionsOf = (r) => [
  { key: 'income', title: 'Income', lines: [r.income.minIncomeToRent ? `Household income of at least ${r.income.minIncomeToRent} times the rent. All lawful income counts.` : 'No minimum income.'] },
  { key: 'credit', title: 'Credit', lines: [r.credit.minCreditScore ? `A credit score of ${r.credit.minCreditScore} or higher.` : 'No minimum score.'] },
  { key: 'occupancy', title: 'People', lines: [`Up to ${r.occupancy.maxPersonsPerBedroom} people a bedroom, plus one.`] },
  ...(r.other.length ? [{ key: 'other', title: 'Also', lines: r.other }] : []),
];
const CONVICTIONS = [{ key: 'VIOLENT', label: 'Violent felonies' }, { key: 'PROPERTY', label: 'Property damage or arson' }];
const NOTICE = { version: '2026-10-v1', title: 'Using tenant screening reports: your FCRA and Fair Housing duties', sections: [{ title: 'Permissible purpose', body: 'You may get a consumer report on an applicant only to decide on their rental application, and only after they have authorized it.' }, { title: 'Fair housing', body: 'Apply the same criteria to every applicant.' }], acknowledgment: 'I have read this notice. I will follow the Fair Credit Reporting Act and fair housing laws, and give the required notices.' };
const FIELDS = { base: ['rentCents', 'depositCents', 'beds', 'baths', 'sqft', 'availableOn', 'leaseMonths', 'pets', 'description', 'syndicate', 'homeType'], more: ['amenities', 'utilitiesIncluded', 'fees'] };
const QR = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

export function createStub({ port = 8795 } = {}) {
  const BASE = `http://localhost:${port}`;
  const db = { users: [], properties: [], listings: [], photos: new Map(), criteria: new Map(), log: [], n: 0, set: {} };
  const id = (p) => `${p}${(db.n += 1)}`;
  const fail = (status, message, extra = {}) => { throw { status, body: { statusCode: status, message, ...extra } }; };

  const property = (p) => ({ id: p.id, hin: p.hin, structureStatus: p.structureStatus, addressLine1: p.addressLine1, formattedAddress: p.formattedAddress, unit: p.unit, city: p.city, state: p.state, zipCode: p.zipCode, createdAt: p.createdAt, isRetired: false });
  const view = (l) => {
    if (!l) return null;
    const { ownerId, ...out } = l;
    const due = (c) => l.fees.filter((f) => f.required && f.cadence === c).reduce((s, f) => s + f.cents, 0);
    if (db.set.older) { for (const k of FIELDS.more) delete out[k]; delete out.shareCode; return { ...out, live: l.status === 'LISTED', url: `${BASE}/l/${l.slug}` }; }
    const monthlyTotalCents = l.rentCents + due('MONTHLY');
    return { ...out, live: l.status === 'LISTED', hiddenBecause: null, url: `${BASE}/l/${l.slug}`, shareUrl: `${BASE}/r/${l.shareCode}`, previewImageUrl: `${BASE}/r/${l.shareCode}/preview/1.jpg`, monthlyTotalCents, moveInTotalCents: monthlyTotalCents + (l.depositCents || 0) + due('ONE_TIME') };
  };
  const touch = (l) => { l.updatedAt = new Date(Date.now() + (db.n += 1)).toISOString(); return view(l); };
  const check = (b, isNew) => {
    const known = [...FIELDS.base, ...(db.set.older ? [] : FIELDS.more)];
    const bad = Object.keys(b).filter((k) => !known.includes(k));
    if (bad.length) fail(400, bad.map((k) => `property ${k} should not exist`));
    if (isNew && !(b.rentCents && b.availableOn)) fail(400, 'Enter the rent and the day it’s available.');
    if (/no kids|adults only/i.test(b.description || '')) fail(400, 'Fair housing: a listing can’t limit who can apply. Please take out “no kids”.', { code: 'FAIR_HOUSING' });
  };
  const userOf = (req) => db.users.find((u) => `Bearer ${u.token}` === req.headers.authorization) || fail(401, 'Unauthorized');
  const me = (u) => ({ id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, phone: u.phone, role: 'PROPERTY_MANAGER', caps: ['PROPERTY_MANAGER'], contactUnproven: u.contactUnproven });
  const signIn = (u) => ({ accessToken: u.token, refreshToken: `r-${u.token}`, user: me(u) });
  const criteriaView = (u, pid) => {
    const c = db.criteria.get(pid);
    return { propertyId: pid, current: c ? { versionId: `v${c.version}`, version: c.version, method: c.method, methodLabel: c.method === 'CUSTOM' ? 'Your requirements' : 'NOHM Recommended', sections: sectionsOf(c.requirements), requirements: c.requirements } : null, history: [], noticeAcknowledged: Boolean(u.notice), noticeVersion: NOTICE.version, recommended: { policyVersion: 'r1', status: 'x', requirements: REQUIREMENTS, sections: sectionsOf(REQUIREMENTS) }, limits: {}, proofKinds: [], convictionCategories: CONVICTIONS };
  };

  const routes = [
    ['GET', /^\/config\/web$/, () => ({ stripePublishableKey: 'pk_test_stub', googleClientId: null, turnstileSiteKey: null })],
    ['GET', /^\/config\/features$/, () => ({ landlordQuickSignup: true, webAppleSignIn: true, rentalApplyV2: !db.set.older })],
    ['GET', /^\/listings\/public\/options$/, () => (db.set.older ? fail(404, 'Not Found') : OPTIONS)],
    ['POST', /^\/auth\/landlord-signup$/, (m, b) => {
      if (db.users.some((u) => u.email === b.email)) fail(409, 'That email already has a NOHM account.', { code: 'EMAIL_HAS_ACCOUNT' });
      const [firstName, ...rest] = b.fullName.split(' ');
      const u = { id: id('u'), email: b.email, firstName, lastName: rest.join(' '), phone: null, token: id('tok'), contactUnproven: true, card: false };
      db.users.push(u);
      return signIn(u);
    }],
    ['POST', /^\/auth\/logout$/, () => ({ ok: true })],
    ['GET', /^\/auth\/me$/, (m, b, u) => ({ user: me(u) }), true],
    ['GET', /^\/places\/autocomplete$/, (m, b, u, q) => ({ predictions: PLACES.filter((p) => p.mainText.toLowerCase().startsWith(q.get('input').toLowerCase().slice(0, 6))).map((p) => ({ placeId: p.placeId, mainText: p.mainText, secondaryText: p.secondaryText, description: `${p.mainText}, ${p.secondaryText}` })) }), true],
    ['GET', /^\/places\/public\/autocomplete$/, (m, b, u, q) => (db.set.noSuggest ? fail(404, 'Not Found') : { predictions: PLACES.filter((p) => p.mainText.toLowerCase().startsWith(q.get('input').toLowerCase().slice(0, 6))).map((p) => ({ placeId: p.placeId, mainText: p.mainText, secondaryText: p.secondaryText, description: `${p.mainText}, ${p.secondaryText}` })) })],
    ['GET', /^\/places\/details$/, (m, b, u, q) => { const p = PLACES.find((x) => x.placeId === q.get('placeId')); return { placeId: p.placeId, formattedAddress: `${p.mainText}, ${p.secondaryText}, USA`, latitude: 39.8, longitude: -89.6 }; }, true],
    ['GET', /^\/properties$/, (m, b, u) => { const properties = db.properties.filter((p) => p.ownerId === u.id && p.structureStatus !== 'PENDING_STRUCTURE').map(property).reverse(); return { properties, total: properties.length }; }, true],
    ['POST', /^\/properties\/check-type$/, (m, b, u) => {
      if (b.googlePlaceId === 'place-taken') return { existingProperty: true, ownedBySelf: false, existingPropertyId: 'x' };
      const p = db.properties.find((x) => x.placeId === b.googlePlaceId && x.hin && !x.unit);
      return p ? { existingProperty: true, existingPropertyId: p.id, ownedBySelf: p.ownerId === u.id, ownedAs: 'RENTAL' } : { existingProperty: false };
    }, true],
    ['POST', /^\/properties\/shell$/, (m, b, u) => {
      if (!u.card && db.properties.some((p) => p.ownerId === u.id && p.hin)) fail(400, 'Add a card to finish setting up your rental. It helps keep NOHM safe from fraud and lets you request service. You’re not charged on the Free plan unless you book or buy something.', { code: 'PAYMENT_METHOD_REQUIRED', action: 'add a rental', community: true });
      const had = db.properties.find((p) => p.placeId === b.googlePlaceId && p.ownerId === u.id && !p.unit);
      if (had) return property(had);
      const at = PLACES.find((p) => p.placeId === b.googlePlaceId);
      const p = { id: id('prop'), ownerId: u.id, placeId: at.placeId, addressLine1: at.mainText, formattedAddress: b.formattedAddress, city: at.city, state: at.state, zipCode: at.zipCode, unit: null, hin: null, structureStatus: 'PENDING_STRUCTURE', createdAt: new Date().toISOString() };
      db.properties.push(p);
      return property(p);
    }, true],
    ['POST', /^\/properties\/([^/]+)\/confirm$/, (m, b, u) => {
      const p = db.properties.find((x) => x.id === m[1] && x.ownerId === u.id) || fail(404, 'Property not found');
      Object.assign(p, { hin: 'NOHM-0000-1111', structureStatus: b.structureType === 'MULTI' ? 'CONFIRMED_MULTI' : 'CONFIRMED_SINGLE', unit: b.unitLabels ? b.unitLabels[0] : null });
      return b.structureType === 'MULTI' ? { properties: [property(p)] } : property(p);
    }, true],
    ['GET', /^\/rentals\/([^/]+)\/planned-rent$/, () => null, true],
    ['GET', /^\/rentals\/listings\/property\/([^/]+)$/, (m, b, u) => {
      if (!db.properties.some((p) => p.id === m[1] && p.ownerId === u.id)) fail(404, 'Rental not found');
      return { zillow: { on: false }, listing: view(db.listings.find((l) => l.propertyId === m[1] && !['LEASED', 'REMOVED'].includes(l.status))), lastLeased: null };
    }, true],
    ['POST', /^\/rentals\/listings\/property\/([^/]+)$/, (m, b, u) => {
      proven(u);
      const had = db.listings.find((x) => x.propertyId === m[1]);
      check(b, !had);
      if (had) { Object.assign(had, b); return touch(had); }
      const l = { id: id('list'), ownerId: u.id, propertyId: m[1], status: 'DRAFT', slug: id('home-'), shareCode: `BCDF2${3 + (db.listings.length % 6)}`, beds: null, baths: null, sqft: null, homeType: null, depositCents: null, leaseMonths: 12, pets: 'ASK', description: null, photos: [], amenities: [], utilitiesIncluded: [], fees: [], inquiries: 0, ...b };
      db.listings.push(l);
      return touch(l);
    }, true],
    ['PATCH', /^\/rentals\/listings\/([^/]+)$/, (m, b, u) => { proven(u); check(b); const l = mine(m[1], u); Object.assign(l, b); return touch(l); }, true],
    ['PUT', /^\/rentals\/listings\/([^/]+)\/photos$/, (m, b, u) => { const l = mine(m[1], u); if (b.photos.some((p) => !l.photos.includes(p))) fail(400, 'Only its own photos.'); l.photos = b.photos; return touch(l); }, true],
    ['POST', /^\/rentals\/listings\/([^/]+)\/publish$/, (m, b, u) => {
      const l = mine(m[1], u);
      if (!l.photos.length) fail(400, 'Add at least one photo first.');
      if (l.beds == null || l.baths == null) fail(400, 'Enter the beds and baths.');
      l.status = 'LISTED';
      return touch(l);
    }, true],
    ['POST', /^\/rentals\/listings\/([^/]+)\/pause$/, (m, b, u) => { const l = mine(m[1], u); l.status = 'PAUSED'; return touch(l); }, true],
    ['GET', /^\/rentals\/listings\/([^/]+)\/facebook-post$/, (m, b, u) => { if (db.set.older) fail(404, 'Not Found'); const l = mine(m[1], u); const p = db.properties.find((x) => x.id === l.propertyId); return { text: `For rent in ${p.city}, ${p.state}: $${l.rentCents / 100} a month\n${l.beds} bedrooms, ${l.baths} baths\n\n${BASE}/r/${l.shareCode}` }; }, true],
    ['GET', /^\/landlord\/criteria\/property\/([^/]+)$/, (m, b, u) => (db.set.older || db.set.noCriteria ? fail(404, 'Not Found') : criteriaView(u, m[1])), true],
    ['POST', /^\/landlord\/criteria\/property\/([^/]+)$/, (m, b, u) => {
      if (!u.notice) fail(409, 'Read the notice first.', { code: 'SCREENING_NOTICE_REQUIRED' });
      const had = db.criteria.get(m[1]);
      db.criteria.set(m[1], { version: (had ? had.version : 0) + 1, method: b.method, requirements: b.requirements || REQUIREMENTS });
      return { ...criteriaView(u, m[1]), unchanged: false };
    }, true],
    ['GET', /^\/landlord\/screening-notice$/, (m, b, u) => ({ notice: NOTICE, acknowledgedAt: null, acknowledged: Boolean(u.notice) }), true],
    ['POST', /^\/landlord\/screening-notice\/acknowledge$/, (m, b, u) => { if (b.version !== NOTICE.version) fail(400, 'The notice changed.', { code: 'NOTICE_CHANGED' }); u.notice = true; return { acknowledged: true }; }, true],
    ['POST', /^\/stripe\/customer\/setup-intent$/, () => ({ clientSecret: 'seti_stub_secret' }), true],
    ['POST', /^\/stripe\/customer\/confirm-card$/, (m, b, u) => { u.card = true; return { last4: '4242', brand: 'visa' }; }, true],
  ];
  const proven = (u) => { if (u.contactUnproven) fail(403, 'Confirm your email or phone first.', { code: 'VERIFY_PHONE_FIRST' }); };
  const mine = (lid, u) => db.listings.find((l) => l.id === lid && l.ownerId === u.id) || fail(404, 'Listing not found');

  const send = (res, status, body, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' });
    res.end(type === 'application/json' ? JSON.stringify(body ?? null) : body);
  };

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, BASE);
    if (req.method === 'OPTIONS') return send(res, 204);
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const json = () => { try { return JSON.parse(raw.toString() || '{}'); } catch { return {}; } };
    if (u.pathname === '/__log') return send(res, 200, db.log);
    if (u.pathname === '/__set') { Object.assign(db.set, json()); return send(res, 200, db.set); }
    if (u.pathname === '/__seed') return send(res, 200, seed(json()));
    // As the real storage: private. A live listing's photos have a public copy.
    if (u.pathname.startsWith('/__photo/')) return send(res, 403, {});
    const pic = /^\/api\/v1\/listings\/public\/([^/]+)\/photos\/([^/]+)$/.exec(u.pathname);
    if (pic) {
      const shown = db.listings.find((x) => x.slug === pic[1] && x.status === 'LISTED');
      const at = shown && shown.photos.find((x) => x.endsWith(`/${pic[2]}`));
      return at ? send(res, 200, db.photos.get(new URL(at).pathname), 'image/jpeg') : send(res, 404, {});
    }
    const r = /^\/r\/([A-Z0-9]{6})(\/qr\.png|\/flyer)?$/.exec(u.pathname);
    if (r) {
      const l = db.listings.find((x) => x.shareCode === r[1] && x.status === 'LISTED');
      db.log.push({ method: req.method, path: u.pathname });
      if (db.set.page || !l) return send(res, db.set.page || 404, 'No page', 'text/html');
      return r[2] === '/qr.png' ? send(res, 200, QR, 'image/png') : send(res, 200, `<!doctype html><title>Listing</title><h1>${r[2] ? 'Flyer' : 'Listing'}</h1>`, 'text/html');
    }
    if (u.pathname.startsWith('/api/v1/')) {
      const p = u.pathname.slice(7);
      const photo = /^\/rentals\/listings\/([^/]+)\/photos$/.exec(p);
      const body = photo && req.method === 'POST' ? { bytes: raw.length } : json();
      db.log.push({ method: req.method, path: p, body });
      try {
        if (db.set.down) fail(503, 'Busy');
        if (photo && req.method === 'POST') {
          const l = mine(photo[1], userOf(req));
          if (db.set.failPhotos > 0) { db.set.failPhotos -= 1; fail(500, 'Internal server error'); }
          const head = raw.indexOf('\r\n\r\n') + 4;
          const key = `/__photo/listings/${l.id}/${id('p')}.jpg`;
          db.photos.set(key, raw.subarray(head, raw.lastIndexOf('\r\n--')));
          l.photos = [...l.photos, `${BASE}${key}`];
          return send(res, 201, touch(l));
        }
        for (const [method, re, fn, signed] of routes) {
          const m = method === req.method && re.exec(p);
          if (m) return send(res, 200, fn(m, body, signed ? userOf(req) : null, u.searchParams));
        }
        // The phone and email proofs: every code is 123456.
        if (/^\/auth\/(send|verify)-phone-otp$|^\/users\/me\/email\/(send-code|verify)$/.test(p)) {
          const who = userOf(req);
          const { code } = body;
          if (!code) return send(res, 200, { sent: true });
          if (code !== '123456') fail(400, 'That code isn’t right.');
          who.contactUnproven = false;
          return send(res, 200, { user: me(who) });
        }
        fail(404, `No stub for ${req.method} ${p}`);
      } catch (ex) {
        if (!ex.status) { console.error(ex); return send(res, 500, { message: 'Stub error' }); }
        return send(res, ex.status, ex.body);
      }
      return undefined;
    }
    let file = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!file.startsWith(ROOT)) return send(res, 403, {});
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return send(res, 404, 'not found', 'text/plain');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    return fs.createReadStream(file).pipe(res);
  });

  /** A landlord already on NOHM, signed in: one rental listed, one a draft, one not listed. */
  function seed({ card = false, unproven = false } = {}) {
    const u = { id: id('u'), email: 'dana@example.com', firstName: 'Dana', lastName: 'Reed', phone: '+12175550143', token: id('tok'), contactUnproven: unproven, card, notice: true };
    db.users.push(u);
    const make = (street, unit, listing) => {
      const p = { id: id('prop'), ownerId: u.id, placeId: id('place'), addressLine1: street, formattedAddress: `${street}, Springfield, IL 62704, USA`, city: 'Springfield', state: 'IL', zipCode: '62704', unit, hin: 'NOHM-0000-2222', structureStatus: 'CONFIRMED_SINGLE', createdAt: new Date().toISOString() };
      db.properties.push(p);
      if (listing) { const l = { id: id('list'), ownerId: u.id, propertyId: p.id, slug: id('home-'), shareCode: `GHJK2${3 + db.listings.length}`, homeType: 'HOUSE', beds: 3, baths: 2, sqft: 1400, rentCents: 145000, depositCents: 145000, availableOn: '2027-02-01', leaseMonths: 12, pets: 'DOGS', description: null, photos: [], amenities: [], utilitiesIncluded: [], fees: [], inquiries: 0, updatedAt: new Date().toISOString(), ...listing }; db.listings.push(l); }
      return p.id;
    };
    const photos = [`${BASE}/img/home-960.jpg`, `${BASE}/img/door-960.jpg`];
    const ids = [make('88 College Ave', null, { status: 'LISTED', photos, description: 'Three bedrooms near the park.' }), make('5 Elm Ct', '2B', { status: 'DRAFT', photos }), make('30 Birch Ln', null, null)];
    return { tokens: signIn(u), rentals: ids };
  }

  /** Every API route answered here, as the server writes them: ['GET', '/properties/:x']. */
  const paths = [
    ...routes.map(([method, re]) => [method, re.source.slice(1, -1).replaceAll('\\/', '/').replaceAll('([^/]+)', ':x')]),
    ['POST', '/rentals/listings/:x/photos'], ['GET', '/listings/public/:x/photos/:x'],
    ['POST', '/auth/send-phone-otp'], ['POST', '/auth/verify-phone-otp'], ['POST', '/users/me/email/send-code'], ['POST', '/users/me/email/verify'],
  ];
  return { server, db, paths, base: BASE, listen: () => new Promise((ok) => server.listen(port, () => ok(BASE))), close: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stub = createStub({ port: Number(process.argv[2] || process.env.PORT || 8795) });
  stub.listen().then((b) => console.log(`list-your-rental stub  →  ${b}/list-your-rental/?api=${b}/api/v1`));
}
