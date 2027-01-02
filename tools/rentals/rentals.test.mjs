// node --test tools/rentals
// /rentals without a browser: the ZIP and filters, the address bar, the
// server paths, the switch, what a listing shows (facts, costs,
// highlights, contact body), and that the cards and pages are built
// with elements and text only (never innerHTML).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validZip, askedZip, readSearch, searchHref, searchHead, searchPath, rentalsOpen, route, listingHref, activeFilters, countLine, emptyLine, placeOf, PAGE_SIZE,
} from '../../public/rentals/lib/search.js';
import {
  dollars, rentLine, factsLine, streetLine, placeLine, availableLine, highlights, featureGroups, costGroups, defaultMessage,
  contactProblems, contactBody, contactOutcome, applicationUrl, safeUrl, mapPoint, APPLY_TEXT_NOTE, CONTACT_FOR_DETAILS,
  contactError, listingHead, amenityGroups, utilitiesLine, readOptions, needsOptions, requirements, shareTarget, applyHref, withFeesLine,
} from '../../public/rentals/lib/listing.js';
import { resultsMemory, FRESH_MS } from '../../public/rentals/lib/memory.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const LISTING = {
  slug: '412-maple-ave-a1b2c3',
  url: 'https://api.nohm.app/l/412-maple-ave-a1b2c3',
  street: '412 Maple Ave',
  unit: null,
  city: 'Fayetteville',
  state: 'AR',
  zipCode: '72701',
  rentCents: 155000,
  depositCents: 155000,
  beds: 4,
  baths: 2,
  sqft: 1720,
  availableOn: '2026-11-01',
  leaseMonths: 12,
  pets: 'DOGS',
  homeType: 'HOUSE',
  photos: ['https://files.nohm.app/listings/L1/1.jpg', 'https://files.nohm.app/listings/L1/2.jpg'],
  latitude: 36.06,
  longitude: -94.16,
  asksApplication: true,
  applicationFeeCents: 5000,
};

test('ZIP: five digits, leading zeros kept; a ZIP+4 is its first five', () => {
  assert.equal(validZip('72701'), '72701');
  assert.equal(validZip(' 72701 '), '72701');
  assert.equal(validZip('02108'), '02108');
  for (const plus4 of ['02108-1234', ' 02108-1234 ', '021081234', '02108 1234', '02108\u20131234']) assert.equal(validZip(plus4), '02108', plus4);
  for (const bad of ['', null, undefined, '7270', '727011', '2108', '72701-12', '72701-12345', 'abcde', '7270a', '72 701']) assert.equal(validZip(bad), null, String(bad));
});

test('the address: /rentals/zip/<zip> with its filters, and the older ?zip= still read; junk is dropped, never sent', () => {
  const plain = { zip: '02108', minBeds: null, maxRent: null, pets: null, sort: null, page: 1 };
  assert.deepEqual(readSearch('', '/rentals/zip/02108'), plain);
  assert.deepEqual(readSearch('', '/rentals/zip/02108/'), plain);
  assert.deepEqual(readSearch('', '/rentals/zip/02108-1234'), plain);
  assert.deepEqual(readSearch('?zip=02108', '/rentals/'), plain, 'an old link');
  assert.deepEqual(readSearch('?zip=72701', '/rentals/zip/02108'), plain, 'the path wins');
  const full = { zip: '72701', minBeds: 2, maxRent: 1500, pets: 'dogs', sort: 'rent', page: 3 };
  assert.deepEqual(readSearch('?zip=72701&beds=2&maxRent=1500&pets=dogs&sort=rent&page=3', '/rentals/'), full);
  assert.deepEqual(readSearch('?beds=2&maxRent=1500&pets=dogs&sort=rent&page=3', '/rentals/zip/72701'), full);
  assert.deepEqual(readSearch('?zip=abc&beds=-1&maxRent=lots&pets=birds&sort=x&page=0'), { ...plain, zip: null });
  assert.equal(readSearch('', '/rentals/zip/%E0%A4%A').zip, null, 'a broken address is no ZIP, not an error');
  assert.equal(askedZip('', '/rentals/zip/7270'), '7270');
  assert.equal(askedZip('?zip=7270', '/rentals/'), '7270');
  assert.equal(askedZip('', '/rentals/'), '');
  assert.equal(searchHref(full), '/rentals/zip/72701?beds=2&maxRent=1500&pets=dogs&sort=rent&page=3');
  assert.equal(searchHref(plain), '/rentals/zip/02108');
  assert.equal(searchHref(plain, 'map'), '/rentals/zip/02108?view=map');
  assert.equal(searchHref({ ...full, zip: null }), '/rentals/');
  const s = readSearch('?beds=0&maxRent=1500&pets=cats&sort=rent_desc&page=2', '/rentals/zip/02108');
  const shared = new URL(searchHref(s), 'https://nohm.app');
  assert.deepEqual(readSearch(shared.search, shared.pathname), s, 'a shared link searches the same');
  assert.equal(activeFilters(s), 4);
  assert.equal(activeFilters(plain), 0);
});

test('the heading: the place only when there is one, and a count no bigger than what is known', () => {
  assert.equal(placeOf([{ city: 'Town', state: 'AR' }, { city: 'Town', state: 'AR' }]), 'Town, AR');
  assert.equal(placeOf([{ city: 'Town', state: 'AR' }, { city: 'Other', state: 'AR' }]), null);
  assert.equal(placeOf([]), null);
  assert.equal(countLine(1), '1 rental');
  assert.equal(countLine(4), '4 rentals');
  assert.equal(countLine(24, { hasMore: true }), '24+ rentals');
  assert.equal(countLine(3, { page: 2 }), 'Page 2');
  assert.equal(countLine(1, { filtered: true }), '1 rental matches your filters');
  assert.equal(countLine(3, { filtered: true }), '3 rentals match your filters');
  const s = readSearch('', '/rentals/zip/72022');
  assert.equal(emptyLine(s), 'No rentals in 72022 right now');
  assert.equal(emptyLine({ ...s, sort: 'rent' }), 'No rentals in 72022 right now', 'a sort hides nothing');
  assert.equal(emptyLine({ ...s, minBeds: 0 }), 'No rentals in 72022 match your filters right now');
  assert.equal(emptyLine({ ...s, page: 2 }), 'No more rentals in 72022');
});

test('the search page’s head: the ZIP’s own address, indexed only when it lists something', () => {
  const s = readSearch('', '/rentals/zip/02108');
  assert.deepEqual(searchHead(s, true), { canonical: 'https://nohm.app/rentals/zip/02108', ogUrl: 'https://nohm.app/rentals/zip/02108', title: 'Rentals in 02108 | NOHM', robots: 'index,follow' });
  assert.equal(searchHead(s, false).robots, 'noindex,follow');
  assert.equal(searchHead({ ...s, pets: 'cats' }, true).robots, 'noindex,follow');
  assert.equal(searchHead({ ...s, pets: 'cats' }, true).canonical, 'https://nohm.app/rentals/zip/02108');
  assert.equal(searchHead(readSearch(''), false).canonical, 'https://nohm.app/rentals/');
});

test('memory: each results page keeps its homes and its place; an old answer is asked for again', () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  let now = 1000;
  const m = resultsMemory(() => storage, () => now);
  m.save('a', { href: '/rentals/zip/02108', y: 0 });
  m.save('a', { href: '/rentals/zip/02108', res: { listings: [1] } });
  m.save('a', { y: 900 });
  assert.deepEqual(m.get('a', '/rentals/zip/02108').res, { listings: [1] });
  assert.equal(m.get('a', '/rentals/zip/02108').y, 900);
  assert.equal(m.get('a', '/rentals/zip/72701'), null, 'another address is another page');
  assert.equal(m.get('b', '/rentals/zip/02108'), null);
  assert.equal(m.last().key, 'a');
  m.resume('a');
  assert.equal(m.takeResume(), 'a');
  assert.equal(m.takeResume(), null, 'once');
  now += FRESH_MS;
  assert.equal(m.get('a', '/rentals/zip/02108').res, null);
  assert.equal(m.get('a', '/rentals/zip/02108').y, 900);
  for (let i = 0; i < 20; i++) m.save(`k${i}`, { href: '/rentals/' });
  assert.ok(JSON.parse(kept.get('rentals:results')).pages.length <= 10);
  m.save('x', { href: 'https://evil.example/' });
  assert.equal(m.last(), null, 'only this site’s own results');
  const off = resultsMemory(() => { throw new Error('storage off'); });
  off.save('a', { y: 1 });
  assert.equal(off.get('a', '/'), null);
  assert.equal(off.last(), null);
});

test('the server path: only the filters asked for, 24 a page at most', () => {
  assert.equal(searchPath({ zip: null }), null);
  assert.equal(searchPath({ zip: '7270' }), null);
  assert.equal(searchPath(readSearch('?zip=72701')), `/listings/public?zip=72701&pageSize=${PAGE_SIZE}`);
  assert.equal(PAGE_SIZE, 24);
  assert.equal(
    searchPath(readSearch('?zip=72701&beds=2&maxRent=1500&pets=dogs&sort=rent&page=2')),
    '/listings/public?zip=72701&pageSize=24&minBeds=2&maxRent=1500&pets=dogs&sort=rent&page=2',
  );
});

test('the switch: only an explicit true opens the search', () => {
  assert.equal(rentalsOpen({ publicRentalsSearch: true }), true);
  for (const off of [null, undefined, {}, { publicRentalsSearch: false }, { publicRentalsSearch: 'true' }, 'yes']) assert.equal(rentalsOpen(off), false);
});

test('routes: ?l=<slug> is a listing page; anything odd is the search', () => {
  assert.deepEqual(route('?l=412-maple-ave-a1b2c3'), { view: 'listing', slug: '412-maple-ave-a1b2c3' });
  for (const s of ['', '?zip=72701', '?l=', '?l=../../x', '?l=<script>', '?l=A B']) assert.deepEqual(route(s), { view: 'search' });
  assert.equal(listingHref('412-maple-ave-a1b2c3', '#contact'), '/rentals/?l=412-maple-ave-a1b2c3#contact');
});

test('what a card says: price, facts, address, availability', () => {
  assert.equal(dollars(155000), '$1,550');
  assert.equal(dollars(98550), '$985.50');
  assert.equal(rentLine(LISTING), '$1,550/mo');
  assert.equal(factsLine(LISTING), '4 Beds · 2 Baths · 1,720 Sqft');
  assert.equal(factsLine({ beds: 1, baths: 1.5, sqft: null }), '1 Bed · 1.5 Baths');
  assert.equal(factsLine({ beds: 0, baths: 1 }), 'Studio · 1 Bath');
  assert.equal(streetLine({ street: '88 College Ave', unit: '2B' }), '88 College Ave 2B');
  assert.equal(placeLine(LISTING), 'Fayetteville, AR 72701');
  assert.equal(availableLine(LISTING, new Date('2026-10-09T12:00:00Z')), 'Available Nov 1');
  assert.equal(availableLine(LISTING, new Date('2026-11-02T12:00:00Z')), 'Available now');
});

test('highlights, features and costs come only from the listing; never an estimate', () => {
  const now = new Date('2026-10-09T12:00:00Z');
  assert.deepEqual(highlights(LISTING, now), ['House', 'Dogs OK', '12-month lease', '1,720 sq ft', 'Available Nov 1']);
  assert.deepEqual(highlights({ rentCents: 1 }, now), []);
  assert.deepEqual(featureGroups(LISTING, now).map((g) => g.title), ['The home', 'Lease', 'Pets']);
  assert.deepEqual(featureGroups({}, now), []);
});

const rowsOf = (l, title) => costGroups(l).find((g) => g.title === title).rows;

test('costs from a server without the newer fields: what it says, and "Contact for details"', () => {
  assert.deepEqual(costGroups(LISTING), [
    { title: 'Each month', rows: [{ label: 'Monthly rent', value: '$1,550' }, { label: 'Utilities included', value: CONTACT_FOR_DETAILS }] },
    { title: 'To move in', rows: [{ label: 'Security deposit', value: '$1,550' }, { label: 'Other fees', value: CONTACT_FOR_DETAILS }] },
    { title: 'To apply', rows: [{ label: 'Application fee', value: '$50', note: 'Paid when you apply on NOHM.' }] },
  ]);
  const unknown = costGroups({ rentCents: 100000, depositCents: null, applicationFeeCents: null }).flatMap((g) => g.rows);
  assert.deepEqual(unknown.map((r) => r.value), ['$1,000', ...Array(4).fill(CONTACT_FOR_DETAILS)]);
  const apply = (more) => rowsOf({ ...LISTING, ...more }, 'To apply')[0];
  assert.deepEqual(apply({ applicationFeeCents: 0 }), { label: 'Application fee', value: 'No fee', note: 'Applying is free.' });
  assert.equal(apply({ applicationFeeCents: null, applicationFree: true }).value, 'No fee');
  const check = apply({ checkRequired: true, applicationFeeCents: 5500, applicationFree: false });
  assert.deepEqual([check.label, check.value], ['Background and credit check', '$55']);
  assert.match(check.note, /Filling in the application is free\./);
  assert.equal(apply({ checkRequired: true, applicationFeeCents: null }).value, 'Price shown before you pay');
  assert.equal(apply({ asksApplication: false, applicationFeeCents: null }).value, 'No application');
  assert.equal(withFeesLine(LISTING), null);
  // Background checks are not live: no row says a fee pays for one. Never an estimate.
  for (const l of [LISTING, { ...LISTING, applicationFeeCents: 0 }]) {
    for (const r of costGroups(l).flatMap((g) => g.rows)) {
      assert.doesNotMatch(`${r.label} ${r.value} ${r.note || ''}`, /background check/i);
      assert.doesNotMatch(r.value, /–|-\s*\$|estimate|about|~/i);
    }
  }
});

const FEES = [
  { label: 'Lawn care', cents: 4500, cadence: 'MONTHLY', refundable: false, required: true },
  { label: 'Storage', cents: 3000, cadence: 'MONTHLY', refundable: false, required: false },
  { label: 'Cleaning', cents: 15000, cadence: 'ONE_TIME', refundable: false, required: true },
  { label: 'Pet deposit', cents: 25000, cadence: 'ONE_TIME', refundable: true, required: false },
];
const NEWER = {
  ...LISTING, fees: FEES, amenities: ['GARAGE', 'CENTRAL_AIR', 'GARAGE'], utilitiesIncluded: ['WATER', 'TRASH'], applicationFeeCents: 0,
  monthlyTotalCents: 159500, moveInTotalCents: 325000, shareCode: 'MPK4X7', shareUrl: 'https://nohm.app/r/MPK4X7',
};

test('costs with fees: required ones in the server’s totals, optional ones after them and marked', () => {
  assert.deepEqual(rowsOf(NEWER, 'Each month'), [
    { label: 'Monthly rent', value: '$1,550' },
    { label: 'Lawn care', value: '$45' },
    { label: 'Total each month', value: '$1,595', total: true },
    { label: 'Storage', value: '$30', note: 'Optional' },
    { label: 'Utilities included', value: 'Water, Trash' },
  ]);
  assert.deepEqual(rowsOf(NEWER, 'To move in'), [
    { label: 'First month’s rent', value: '$1,550' },
    { label: 'Security deposit', value: '$1,550' },
    { label: 'Cleaning', value: '$150', note: 'Not refundable' },
    { label: 'Total to move in', value: '$3,250', total: true },
    { label: 'Pet deposit', value: '$250', note: 'Optional. Refundable' },
  ]);
  assert.equal(withFeesLine(NEWER), '$1,595/mo with required fees');
  // The server may count the first month with its monthly fees: the lines still add up.
  assert.deepEqual(rowsOf({ ...NEWER, moveInTotalCents: 329500 }, 'To move in')[0], { label: 'First month', value: '$1,595', note: 'Rent and required monthly fees.' });
  // No deposit on file: the total says it leaves it out.
  assert.match(rowsOf({ ...NEWER, depositCents: null, moveInTotalCents: 170000 }, 'To move in').find((r) => r.total).note, /Not counting a deposit/);
  // None listed is not "contact"; fees that can't be read are left out.
  assert.equal(rowsOf({ ...NEWER, fees: [] }, 'To move in').at(-1).value, 'None listed');
  assert.doesNotThrow(() => costGroups({ ...NEWER, fees: [null, { label: 7 }, { label: 'x', cents: -1, cadence: 'MONTHLY' }, { label: 'y', cents: 1, cadence: 'YEARLY' }] }));
});

test('amenities and utilities: the server’s words and groups, or the key’s own', () => {
  const flat = readOptions({ amenities: [{ key: 'GARAGE', label: 'Garage', group: 'PARKING' }, { key: 'CENTRAL_AIR', label: 'Central air', group: 'Inside' }], utilities: [{ key: 'WATER', label: 'Water and sewer' }] });
  assert.deepEqual(amenityGroups(NEWER, flat), [{ title: 'Parking', items: ['Garage'] }, { title: 'Inside', items: ['Central air'] }]);
  assert.equal(utilitiesLine(NEWER, flat), 'Water and sewer, Trash');
  const nested = readOptions({ amenities: [{ group: 'Parking', items: [{ key: 'GARAGE', label: 'Garage' }] }] });
  assert.deepEqual(amenityGroups(NEWER, nested), [{ title: 'Parking', items: ['Garage'] }, { title: 'Amenities', items: ['Central air'] }]);
  for (const none of [null, undefined, 'x', {}, { amenities: null }]) assert.deepEqual(amenityGroups(NEWER, readOptions(none)), [{ title: 'Amenities', items: ['Garage', 'Central air'] }]);
  assert.deepEqual(amenityGroups(LISTING), []);
  assert.equal(utilitiesLine(LISTING), null);
  assert.equal(needsOptions(LISTING), false);
  assert.equal(needsOptions({ amenities: [], utilitiesIncluded: [] }), false);
  assert.equal(needsOptions(NEWER), true);
});

test('requirements: the landlord’s, as the server words them, or nothing', () => {
  const criteria = { methodLabel: 'Own requirements', sections: [{ title: 'Income', lines: ['2.5 times the rent', 7] }, { title: 'Empty', lines: [] }], footer: ['The landlord decides.'] };
  assert.deepEqual(requirements({ criteria }), { method: 'Own requirements', sections: [{ title: 'Income', lines: ['2.5 times the rent'] }], footer: ['The landlord decides.'] });
  for (const c of [undefined, null, 'x', {}, { sections: [] }]) assert.equal(requirements({ criteria: c }), null);
});

test('sharing: the server’s short link, else this site’s page; Apply opens the form', () => {
  assert.equal(shareTarget(NEWER), 'https://nohm.app/r/MPK4X7');
  assert.equal(shareTarget(LISTING), 'https://nohm.app/rentals/?l=412-maple-ave-a1b2c3');
  assert.equal(shareTarget({ ...LISTING, shareUrl: 'javascript:alert(1)' }), 'https://nohm.app/rentals/?l=412-maple-ave-a1b2c3');
  assert.equal(applyHref(LISTING), 'https://api.nohm.app/l/412-maple-ave-a1b2c3#apply');
  assert.equal(applyHref({ url: 'javascript:alert(1)' }), null);
  assert.equal(applyHref({ ...LISTING, shareUrl: 'https://nohm.app/r/BCDF23' }), 'https://nohm.app/r/BCDF23#apply');
  // From a short link the application is still on the server, not on the link's host.
  assert.equal(applicationUrl('https://nohm.app/r/MPK4X7', 't', 'https://api.nohm.io'), 'https://api.nohm.io/rental-application/t');
  assert.equal(applicationUrl('https://nohm.app/r/MPK4X7', 't'), null);
});

test('contact: the default message, what is required, and only the fields the server takes', () => {
  assert.equal(defaultMessage(LISTING), "Hello, I'd like more information about 412 Maple Ave.");
  const ok = { firstName: 'Ana', lastName: 'Ruiz', email: 'ana@example.com', phone: '', moveIn: '2026-11-15', message: 'Hi', requestApplication: false };
  assert.deepEqual(contactProblems(ok), {});
  assert.deepEqual(Object.keys(contactProblems({ ...ok, firstName: ' ', lastName: '' })), ['firstName', 'lastName']);
  assert.ok(contactProblems({ ...ok, email: '' }).email, 'an email or a phone');
  assert.ok(contactProblems({ ...ok, email: 'nope' }).email);
  assert.ok(contactProblems({ ...ok, phone: '12' }).phone);
  assert.match(contactProblems({ ...ok, requestApplication: true }).phone, /comes by text/, 'asking for the application needs a phone');
  assert.deepEqual(contactProblems({ ...ok, requestApplication: true, phone: '(501) 555-0100' }), {});
  assert.deepEqual(contactBody({ ...ok, firstName: ' Ana ', landlordId: 'x' }, 'tok'), {
    firstName: 'Ana', lastName: 'Ruiz', email: 'ana@example.com', moveIn: '2026-11-15', message: 'Hi', requestApplication: false, humanToken: 'tok',
  });
  assert.equal('humanToken' in contactBody(ok, ''), false);
  // The spam checks' formTrap rides along when the form has one, and only it.
  assert.deepEqual(contactBody(ok, 'tok', { formTrap: { hp: '', ms: 5321 }, stray: 1 }).formTrap, { hp: '', ms: 5321 });
  assert.equal('stray' in contactBody(ok, 'tok', { formTrap: { hp: '', ms: 5321 }, stray: 1 }), false);
  assert.equal('formTrap' in contactBody(ok, 'tok'), false);
  assert.equal('formTrap' in contactBody(ok, 'tok', { formTrap: { hp: '', ms: 1.5 } }), false, 'only whole milliseconds');
});

test('the texting note is the registered Apply note, word for word (as /sms quotes it)', () => {
  const sms = fs.readFileSync(path.join(ROOT, 'public/sms/index.html'), 'utf8');
  assert.ok(sms.includes(APPLY_TEXT_NOTE.replace('&', '&amp;')), 'the same words as nohm.app/sms and the server listing page');
});

test('what the contact answer means, and only safe links', () => {
  assert.deepEqual(contactOutcome({ sent: true }, LISTING.url).kind, 'sent');
  assert.deepEqual(contactOutcome({ applicationTexted: true }, LISTING.url).kind, 'texted');
  const apply = contactOutcome({ token: 'abc_123' }, LISTING.url);
  assert.equal(apply.href, 'https://api.nohm.app/rental-application/abc_123');
  assert.equal(contactOutcome({ token: '"><script>' }, LISTING.url).kind, 'sent');
  assert.equal(applicationUrl('https://api.nohm.app/base/l/x', 't'), 'https://api.nohm.app/base/rental-application/t');
  assert.equal(applicationUrl('javascript:alert(1)', 't'), null);
  assert.equal(safeUrl('https://api.nohm.app/l/x'), 'https://api.nohm.app/l/x');
  assert.equal(safeUrl('http://localhost:8790/l/x'), 'http://localhost:8790/l/x');
  for (const bad of ['javascript:alert(1)', 'http://evil.example/l/x', 'data:text/html,x', '', null]) assert.equal(safeUrl(bad), null);
  assert.deepEqual(mapPoint(LISTING), [36.06, -94.16]);
  for (const p of [{}, { latitude: null, longitude: 1 }, { latitude: 'x', longitude: 1 }, { latitude: 91, longitude: 0 }]) assert.equal(mapPoint(p), null);
});

// ── Rendering with elements only ──────────────────────────────────

/** Just enough DOM for the card: any use of HTML strings throws. */
function fakeDom() {
  class Node {}
  class Text extends Node {
    constructor(t) { super(); this.data = String(t); }
    get textContent() { return this.data; }
  }
  class El extends Node {
    constructor(tag) {
      super();
      this.tagName = tag.toUpperCase();
      this.childNodes = [];
      this.attributes = {};
      this.dataset = {};
      this.listeners = {};
      this.className = '';
      const self = this;
      this.classList = { add: (c) => (self.className += ` ${c}`), toggle: () => {}, remove: () => {} };
    }
    append(...kids) { for (const k of kids) this.childNodes.push(typeof k === 'string' ? new Text(k) : k); }
    appendChild(k) { this.childNodes.push(k); return k; }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    getAttribute(k) { return this.attributes[k] ?? null; }
    addEventListener(t, f) { this.listeners[t] = f; }
    get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
    set textContent(v) { this.childNodes = [new Text(v)]; }
    set innerHTML(_) { throw new Error('innerHTML used'); }
    set outerHTML(_) { throw new Error('outerHTML used'); }
    insertAdjacentHTML() { throw new Error('insertAdjacentHTML used'); }
    all() { return [this, ...this.childNodes.flatMap((c) => (c instanceof El ? c.all() : []))]; }
  }
  return {
    Node,
    El,
    document: {
      createElement: (t) => new El(t),
      createElementNS: (_ns, t) => new El(t),
      createTextNode: (t) => new Text(t),
      getElementById: () => null,
    },
  };
}

test('a card is built from elements and text: a listing’s words can’t become markup', async () => {
  const dom = fakeDom();
  globalThis.Node = dom.Node;
  globalThis.document = dom.document;
  const { rentalCard } = await import('../../public/rentals/ui/card.js');
  const evil = { ...LISTING, street: '<img src=x onerror=alert(1)>', city: '<b>Town</b>', url: 'javascript:alert(1)' };
  const el = rentalCard(evil, { origin: 'https://nohm.app' });
  const text = el.textContent;
  assert.ok(text.includes('$1,550/mo'));
  assert.ok(text.includes('4 Beds · 2 Baths · 1,720 Sqft'));
  assert.ok(text.includes('<img src=x onerror=alert(1)>'), 'shown as text, as typed');
  assert.ok(text.includes('<b>Town</b>, AR 72701'));
  const all = el.all();
  assert.ok(!all.some((n) => n.tagName === 'B' || (n.tagName === 'IMG' && n.src === 'x')), 'no element came from the listing’s words');
  const links = all.filter((n) => n.tagName === 'A');
  const hrefs = links.map((a) => a.href ?? a.attributes.href);
  assert.ok(!hrefs.some((h) => /javascript:/i.test(String(h))), 'an unsafe Apply link is left out');
  assert.ok(hrefs.includes('/rentals/?l=412-maple-ave-a1b2c3#contact'), 'Message goes to the listing’s Contact');
  // The photos are their own element: no button (the carousel's arrows,
  // Share) inside a link, and no link inside a link.
  for (const a of links) {
    const inner = a.all().slice(1);
    assert.ok(!inner.some((n) => n.tagName === 'BUTTON' || n.tagName === 'A'), `nothing interactive inside ${a.attributes.href ?? a.href}`);
  }
  const photos = all.find((n) => /\br-card-photos\b/.test(n.className));
  assert.equal(photos.tagName, 'DIV', 'the photos aren’t a link');
  // The card's own link is its title: the address.
  const title = all.find((n) => n.tagName === 'H2');
  assert.equal(title.childNodes[0].tagName, 'A');
  assert.equal(title.childNodes[0].href ?? title.childNodes[0].attributes.href, '/rentals/?l=412-maple-ave-a1b2c3');
  // A good link gets both buttons: Apply (blue) and Message (white): one blue per card (owner, 2027-01-02).
  const good = rentalCard(LISTING, { origin: 'https://nohm.app' }).all().filter((n) => n.tagName === 'A' && /\br-btn\b/.test(n.className));
  assert.deepEqual(good.map((a) => [a.textContent, /\bsec\b/.test(a.className)]), [['Apply', false], ['Message', true]]);
});

test('example homes: said to be examples, with nothing a renter could act on', async () => {
  const { examples, exampleFor, isExample, EXAMPLE_PREFIX, EXAMPLE_NAME, EXAMPLE_NOTICE } = await import('../../public/rentals/lib/examples.js');
  const all = examples('https://nohm.app');
  assert.equal(all.length, 6);
  for (const e of all) {
    assert.ok(e.slug.startsWith(EXAMPLE_PREFIX) && route(`?l=${e.slug}`).view === 'listing', e.slug);
    assert.equal(e.example, true);
    assert.equal(streetLine(e), EXAMPLE_NAME, 'its name is "Example home", never an address');
    assert.equal(placeLine(e), '', 'no city, state or ZIP');
    assert.equal(availableLine(e), null, 'no date it is available');
    assert.equal(mapPoint(e), null, 'no place on the map');
    assert.equal(safeUrl(e.url), null, 'no page to apply on');
    assert.match(e.description, /^Example: /);
    assert.equal(e.photos.length, 3);
    for (const src of e.photos) {
      assert.match(src, /^https:\/\/nohm\.app\/img\/rental-examples\/[a-z-]+-[123]\.jpg$/);
      assert.ok(fs.existsSync(path.join(ROOT, 'public', new URL(src).pathname)), src);
    }
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'public/img/rental-examples/CREDITS.txt')), 'where the photos are from');
  assert.match(EXAMPLE_NOTICE, /example home, not a real rental/);
  assert.equal(isExample('example-ranch'), true);
  assert.equal(isExample('412-maple-ave-a1b2c3'), false);
  assert.equal(isExample(LISTING), false);
  assert.equal(exampleFor('example-ranch').beds, 3);
  assert.equal(exampleFor('example-nothing'), null);
  // The search never shows one: a ZIP with no rental says so.
const { examplesIn, EXAMPLES_NOTE } = await import('../../public/rentals/lib/examples.js');
  assert.match(EXAMPLES_NOTE, /examples, not real rentals/);
  for (const zip of ['72022', '90210', '10001', null]) assert.deepEqual(examplesIn(zip, 'https://nohm.app').map((e) => e.slug).sort(), all.map((e) => e.slug).sort(), `every example once in ${zip}`);
  assert.notEqual(examplesIn('72022')[0].slug, examplesIn('72023')[0].slug);
  // The search shows them only where the ZIP has nothing listed, and a card offers no Apply, Message or Share.
  const sv = fs.readFileSync(path.join(ROOT, 'public/rentals/ui/search-view.js'), 'utf8');
  assert.match(sv, /if \(page <= 1 && !narrowed\(state\)\) \{\s*results\.append\(h\('section\.r-examples'/);
  const exCard = fs.readFileSync(path.join(ROOT, 'public/rentals/ui/card.js'), 'utf8').split('export function exampleCard')[1];
  assert.match(exCard, /r-example-tag/);
  assert.doesNotMatch(exCard, /applyHref|shareButton|'Apply'|'Message'|#contact/);
  // The server is never asked about one, and nothing is sent to one.
  const app = fs.readFileSync(path.join(ROOT, 'public/rentals/app.js'), 'utf8');
  assert.match(app, /listing: \(slug\) => \(isExample\(slug\)/);
  assert.match(app, /inquire: \(slug, body\) => \(isExample\(slug\)\s*\? Promise\.reject/);
});

test('no /rentals file writes HTML strings, and Leaflet only gets elements', () => {
  const dir = path.join(ROOT, 'public/rentals');
  const files = fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => path.join(dir, f));
  assert.ok(files.length >= 7);
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/, path.relative(ROOT, f));
  }
  const map = fs.readFileSync(path.join(dir, 'ui/map.js'), 'utf8');
  for (const m of map.matchAll(/bind(Tooltip|Popup)\(([^,]+),/g)) assert.match(m[2], /^(h\(|p\.popup)/, `${m[0]}: an element, not a string`);
  assert.doesNotMatch(map, /attributionControl:\s*true/);
});

test('Leaflet is vendored whole, with its license', () => {
  const v = path.join(ROOT, 'public/vendor/leaflet-1.9.4');
  for (const f of ['leaflet.js', 'leaflet.css', 'LICENSE']) assert.ok(fs.existsSync(path.join(v, f)), f);
  assert.match(fs.readFileSync(path.join(v, 'LICENSE'), 'utf8'), /BSD 2-Clause/);
  assert.match(fs.readFileSync(path.join(v, 'leaflet.js'), 'utf8'), /version="1\.9\.4"/);
});

test('the page works at a deeper path: every address in it is absolute, and the map’s code waits for a tap', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/rentals/index.html'), 'utf8');
  for (const [, url] of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) assert.match(url, /^(\/|https:|tel:)/, url);
  const dir = path.join(ROOT, 'public/rentals');
  for (const f of fs.readdirSync(dir, { recursive: true }).filter((x) => x.endsWith('.js'))) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(s, /^import [^;]*map\.js'/m, `${f}: map.js only by import()`);
    assert.doesNotMatch(s, /(?:href|src): '(?![/#]|https:)[^']*'/, `${f}: a relative address`);
  }
});

test('the page copy names no coverage area or town', () => {
  const copy = ['public/rentals/index.html', 'public/rentals/app.js', 'public/rentals/ui/search-view.js', 'public/rentals/ui/listing-view.js']
    .map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8'))
    .join('\n');
  assert.doesNotMatch(copy, /Fayetteville|Benton|Rogers|Bentonville|Springdale|Little Rock|Arkansas|serving|we serve|available in/i);
});

test('contact errors say what the server said, and what to do', () => {
  assert.equal(contactError({ status: 429 }), 'Too many messages from here. Try again in an hour.');
  assert.equal(contactError({ status: 404 }), 'This rental is no longer listed.');
  const notStarted = 'The landlord has your message, but your application didn’t start. Tap Request to Apply to try again.';
  assert.equal(contactError({ status: 409, code: 'APPLICATION_NOT_STARTED', message: notStarted }), notStarted, 'never "sent" for an application that didn’t start');
  assert.match(contactError({ status: 403, code: 'APPLY_NEEDS_HUMAN_CHECK', message: 'Tap Request to Apply instead.' }), /Request to Apply/);
  assert.equal(contactError({ status: 0 }), 'Can’t reach NOHM right now. Try again.');
});

test('a rental’s page: its own canonical and share link, indexed only while live', () => {
  assert.deepEqual(listingHead('412-maple-ave-a1b2c3', '412 Maple Ave · $1,550/mo | NOHM Rentals', true), {
    canonical: 'https://nohm.app/rentals/?l=412-maple-ave-a1b2c3',
    ogUrl: 'https://nohm.app/rentals/?l=412-maple-ave-a1b2c3',
    title: '412 Maple Ave · $1,550/mo | NOHM Rentals',
    robots: 'index,follow',
  });
  assert.equal(listingHead('gone-x1', 'Rentals | NOHM', false).robots, 'noindex,follow');
});

test('while the search is off, nothing presents /rentals as live', () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
  // Lines that link /rentals start hidden and say "live"; the "coming soon" ones show.
  for (const f of ['renters/index.html', 'landlords/index.html']) {
    const s = read(f);
    const live = [...s.matchAll(/<[a-z0-9]+ data-rentals="live"([^>]*)>/g)];
    const soon = [...s.matchAll(/<[a-z0-9]+ data-rentals="soon"([^>]*)>/g)];
    assert.ok(live.length >= 1 && soon.length >= 1, f);
    for (const m of live) assert.match(m[1], /\bhidden\b/, `${f}: a live line starts hidden`);
    for (const m of soon) assert.doesNotMatch(m[1], /\bhidden\b/, `${f}: "coming soon" shows by default`);
    // Every link to /rentals sits inside a live line.
    const outside = s.replace(/<([a-z0-9]+) data-rentals="live"[\s\S]*?<\/\1>/g, '');
    assert.doesNotMatch(outside, /href="\/rentals/, `${f}: no /rentals link outside a live line`);
  }
  assert.match(read('landlords/index.html'), /coming soon/);
  const menu = read('menu.js');
  assert.match(menu, /<li data-rentals="live" hidden><a href="\/rentals">Rentals<\/a><\/li>/);
  assert.match(menu, /publicRentalsSearch === true/, 'only an explicit true shows it');
  assert.match(read('bar.css'), /\[data-rentals\]\[hidden\]/);
});
