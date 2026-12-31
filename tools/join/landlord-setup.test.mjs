// node --test tools/join
// /join/landlord's web setup (public/join/lib/landlord.js): where a
// returning landlord lands, the rent and details checks, the free week's
// date in Central time, the founding price's cutoff, the offer from the
// server's plan view, the payoff's pieces, and the counted steps.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  landlordStepFor, needsCell, photosFailedWords, pickRental, rentInput, detailsInput, centsOf, ymdOf, listingBody, rentOf,
  trialEndsAt, longDate, shortDate, chicagoDay, firstRentMonth, foundingOpen, FOUNDING_CUTOFF, TRIAL_DAYS,
  offerFor, offerWords, planStartedBy, valueFor, lawHighlights, stateCodeOf, stepPing, COUNTED_STEPS,
  stepCount, dollars, roughDollars, streetOf, ordinal, DESCRIPTION_MIN,
} from '../../public/join/lib/landlord.js';

const read = (p) => readFileSync(new URL(`../../public/${p}`, import.meta.url), 'utf8');
const rental = { id: 'r1', structureStatus: 'CONFIRMED_SINGLE', formattedAddress: '104 Oak St, Fayetteville, AR 72701, USA', state: 'AR', createdAt: '2026-12-21T16:00:00Z' };
const planned = { propertyId: 'r1', rentCents: 145000, dueDay: 1, startsOn: '2027-01-01' };
const listing = { id: 'l1', beds: 3, baths: 2, sqft: 1400, description: 'Bright 3-bedroom brick home on a quiet street.' };

test('a returning landlord lands on the first step not done, from what the server has', () => {
  assert.equal(landlordStepFor({}), 'address');
  assert.equal(landlordStepFor({ rental: { ...rental, structureStatus: 'PENDING_STRUCTURE' } }), 'address', 'a shell is not a rental');
  assert.equal(landlordStepFor({ rental }), 'rent');
  assert.equal(landlordStepFor({ rental, planned: { ...planned, rentCents: null } }), 'rent');
  assert.equal(landlordStepFor({ rental, planned }), 'details');
  assert.equal(landlordStepFor({ rental, planned, listing: { ...listing, description: 'short' } }), 'details', 'a description under the minimum');
  assert.equal(landlordStepFor({ rental, planned, listing: { ...listing, baths: null } }), 'details');
  assert.equal(landlordStepFor({ rental, planned, listing }), 'offer');
  assert.equal(landlordStepFor({ rental, planned, listing, offerAnswered: 'later' }), 'done');
  assert.equal(landlordStepFor({ rental, planned, listing, planStarted: true }), 'done', 'a plan already on: nothing to offer');
  // The rent set in the app (GET /properties carries plannedRentCents) counts too.
  assert.equal(landlordStepFor({ rental: { ...rental, plannedRentCents: 120000, plannedRentStartsOn: '2027-01-01' } }), 'details');
});

test('an account that has proven nothing is asked for its phone before the first step the server refuses it, not sooner', () => {
  const un = { unproven: true };
  assert.equal(landlordStepFor({ ...un }), 'address');
  assert.equal(landlordStepFor({ ...un, rental }), 'rent', 'adding the rental and its rent are allowed');
  assert.equal(landlordStepFor({ ...un, rental, planned }), 'verify');
  assert.equal(landlordStepFor({ ...un, rental, planned, listing }), 'verify', 'the plan is refused too');
  assert.equal(landlordStepFor({ ...un, rental, planned, listing, offerAnswered: 'later' }), 'done');
  assert.equal(landlordStepFor({ unproven: false, rental, planned }), 'details');
});

test('a landlord with no phone is asked for it before anything else, however they signed up; nobody else is', () => {
  const me = { role: 'PROPERTY_MANAGER', caps: ['PROPERTY_MANAGER'], phone: null };
  assert.equal(needsCell({ ...me, hasGoogle: true }), true);
  assert.equal(needsCell({ ...me, hasApple: true, phone: ' ' }), true);
  assert.equal(needsCell({ role: 'HOMEOWNER', caps: ['HOMEOWNER', 'PROPERTY_MANAGER'], hasApple: true }), true, 'rentals beside a home');
  assert.equal(needsCell({ ...me, hasGoogle: true, phone: '+15015550123' }), false);
  assert.equal(needsCell(me), true, 'a name and an email');
  for (const role of ['HOMEOWNER', 'TENANT', 'CONTRACTOR']) assert.equal(needsCell({ role, caps: [role], hasGoogle: true, phone: null }), false, role);
  assert.equal(needsCell(null), false);
  for (const at of [{}, { rental }, { rental, planned }, { rental, planned, listing, offerAnswered: 'later' }]) assert.equal(landlordStepFor({ ...at, needsCell: true }), 'cell');
  assert.equal(stepCount('cell'), null, 'not a step of the optional setup');
});

test('a rent set in the app with no start day: the rent step asks for it (the server starts no listing without one)', () => {
  const noDay = { ...planned, startsOn: null };
  assert.equal(landlordStepFor({ rental, planned: noDay }), 'rent');
  assert.equal(landlordStepFor({ rental: { ...rental, plannedRentCents: 120000, plannedRentStartsOn: null } }), 'rent');
  // A listing already open has its own date.
  assert.equal(landlordStepFor({ rental, planned: noDay, listing: { ...listing, baths: null } }), 'details');
  assert.equal(landlordStepFor({ rental, planned: noDay, listing }), 'offer');
});

test('photos that didn’t upload are said with the reason', () => {
  assert.equal(photosFailedWords([]), null);
  assert.equal(photosFailedWords([{ name: 'IMG_1.jpg', message: 'That photo is too small for listing sites. Use one at least 415 × 330 pixels.' }]),
    'IMG_1.jpg didn’t upload. That photo is too small for listing sites. Use one at least 415 × 330 pixels. Your details are saved; you can add photos in the app.');
  assert.equal(photosFailedWords([{ name: 'a', message: 'Only JPG, PNG and WebP photos are allowed' }, { name: 'b', message: 'Only JPG, PNG and WebP photos are allowed' }]),
    '2 photos didn’t upload. Only JPG, PNG and WebP photos are allowed. Your details are saved; you can add photos in the app.');
  // Made small enough, and a JPEG, before they go: the server takes no HEIC and nothing over 10 MB.
  assert.match(read('join/ui/landlord-screens.js'), /addListingPhoto\(ll\.listing\.id, await preparePhoto\(f\)\)/);
});

test('the rental the setup is about: this browser’s, else the newest confirmed one', () => {
  const older = { ...rental, id: 'r0', createdAt: '2026-11-01T00:00:00Z' };
  assert.equal(pickRental([older, rental]).rental.id, 'r1');
  assert.equal(pickRental([older, rental], 'r0').rental.id, 'r0');
  assert.equal(pickRental([older, rental], 'gone').rental.id, 'r1');
  assert.equal(pickRental([{ ...rental, removesAt: '2026-12-22T00:00:00Z' }]).rental, null, 'one coming off NOHM is not set up again');
  assert.equal(pickRental({ properties: [] }).rental, null);
});

test('rent: amount, due day and the day it starts, checked as the server does', () => {
  assert.equal(centsOf('1,450'), 145000);
  assert.equal(centsOf('$1450.5'), 145050);
  assert.equal(centsOf('1450.505'), null);
  assert.equal(centsOf('abc'), null);
  assert.deepEqual(rentInput({ amount: '1,450', dueDay: '1', startsOn: '2027-01-01' }), { ok: true, errors: {}, body: { rentCents: 145000, dueDay: 1, startsOn: '2027-01-01' } });
  const bad = rentInput({ amount: '', dueDay: '29', startsOn: '2027-02-30' });
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['amount', 'dueDay', 'startsOn']);
  assert.equal(rentInput({ amount: '0.50', dueDay: 1, startsOn: '2027-01-01' }).errors.amount, 'Enter the monthly rent.');
  assert.equal(rentInput({ amount: '50,000.01', dueDay: 1, startsOn: '2027-01-01' }).errors.amount, 'Rent can be up to $50,000 a month.', 'the listing’s own limit');
  assert.equal(rentInput({ amount: '50000', dueDay: 28, startsOn: '2028-02-29' }).ok, true, 'a leap day');
  assert.equal(ymdOf('2027-02-29'), null);
  assert.deepEqual(rentOf({ rentCents: 145000, dueDay: 5, startsOn: '2027-01-01T12:00:00.000Z' }), { rentCents: 145000, dueDay: 5, startsOn: '2027-01-01' });
  assert.equal(rentOf({ rentCents: null }), null);
});

test('details: beds, baths, square feet (optional) and a short description, as the listing takes them', () => {
  const ok = detailsInput({ beds: '3', baths: '2.5', sqft: '1,400', description: '  Bright 3-bedroom brick home on a quiet street.  ' });
  assert.deepEqual(ok, { ok: true, errors: {}, body: { beds: 3, baths: 2.5, sqft: 1400, description: 'Bright 3-bedroom brick home on a quiet street.' } });
  assert.equal(detailsInput({ beds: '0', baths: '1', sqft: '', description: 'x'.repeat(DESCRIPTION_MIN) }).body.beds, 0, 'a studio');
  assert.equal(detailsInput({ beds: '0', baths: '1', sqft: '', description: 'x'.repeat(DESCRIPTION_MIN) }).body.sqft, null);
  const bad = detailsInput({ beds: '', baths: '1.25', sqft: '20', description: 'Nice.' });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['baths', 'beds', 'description', 'sqft']);
  assert.match(detailsInput({ beds: 1, baths: 1, description: 'x'.repeat(1001) }).errors.description, /under 1,000/);
  assert.deepEqual(listingBody(ok.body, { rentCents: 145000, startsOn: '2027-01-01' }), { rentCents: 145000, availableOn: '2027-01-01', beds: 3, baths: 2.5, sqft: 1400, description: 'Bright 3-bedroom brick home on a quiet street.' });
});

test('the free week ends when the server’s trial does: 7 days, said as a Central-time day', () => {
  assert.equal(TRIAL_DAYS, 7);
  // Today (Monday, Dec 21, 2026, 10 AM Central): Stripe charges Dec 28, so the page says Dec 28.
  const now = new Date('2026-12-21T16:00:00Z');
  assert.equal(longDate(trialEndsAt(now)), 'Monday, December 28, 2026');
  assert.equal(shortDate(trialEndsAt(now)), 'Mon, Dec 28, 2026');
  // Late at night in Chicago is still that day there, though it's tomorrow in UTC.
  assert.deepEqual(chicagoDay(new Date('2026-12-22T05:30:00Z')), { y: 2026, m: 12, d: 21, weekday: 'Monday' });
  assert.equal(longDate(trialEndsAt(new Date('2026-12-22T05:30:00Z'))), 'Monday, December 28, 2026');
  // Across a month's end and a year's.
  assert.equal(longDate(trialEndsAt(new Date('2026-12-31T18:00:00Z'))), 'Thursday, January 7, 2027');
  assert.equal(longDate(trialEndsAt(new Date('2027-02-25T18:00:00Z'))), 'Thursday, March 4, 2027');
  // Across the clock change (Mar 14, 2027): 7 × 24 hours after Mar 10, 11:30 PM CST is 12:30 AM CDT on Mar 18, the day Stripe charges.
  assert.equal(longDate(trialEndsAt(new Date('2027-03-11T05:30:00Z'))), 'Thursday, March 18, 2027');
});

test('the founding price: before midnight starting March 20, 2027 in Chicago, and not after', () => {
  assert.equal(FOUNDING_CUTOFF.toISOString(), '2027-03-20T05:00:00.000Z');
  assert.equal(foundingOpen(new Date('2027-03-20T04:59:59Z')), true, '11:59:59 PM on March 19, Central');
  assert.equal(foundingOpen(new Date('2027-03-20T05:00:00Z')), false, 'midnight starting March 20, Central');
  assert.equal(foundingOpen(new Date('2026-12-21T16:00:00Z')), true);
});

test('the month in the headline: the first rent due inside the free week', () => {
  const now = new Date('2026-12-21T16:00:00Z');
  const trialEnds = trialEndsAt(now);
  assert.equal(firstRentMonth({ now, dueDay: 1, startsOn: '2027-01-01', trialEnds }), null, 'Jan 1 is after the week ends (Dec 28)');
  assert.equal(firstRentMonth({ now, dueDay: 25, startsOn: null, trialEnds }), 'December', 'due the 25th, today the 21st');
  assert.equal(firstRentMonth({ now, dueDay: 1, startsOn: '2027-03-01', trialEnds }), null, 'rent starts after the free week');
  assert.equal(firstRentMonth({ now, dueDay: 21, startsOn: '2026-12-01', trialEnds }), 'December', 'due today');
  assert.equal(firstRentMonth({ now: new Date('2026-12-31T18:00:00Z'), dueDay: 5, startsOn: null, trialEnds: trialEndsAt(new Date('2026-12-31T18:00:00Z')) }), 'January', 'Dec 31 → Jan 5, inside Jan 7');
});

const view = (over = {}) => ({
  enabled: true, pricingModel: 'PLANS_V2', canChange: true,
  prices: { baseCents: 799, financialPerRentalCents: 0, autopilotPerRentalCents: 1999 },
  foundingPartner: null, storePlan: { enabled: false, active: false }, foundingPrice: null,
  rentals: [{ propertyId: 'r1', plan: 'FREE', entitlements: { financial: false, autopilot: false, reason: 'NOT_ENROLLED' } }],
  terms: { version: 'rental-plans-2026-12-15', lines: ['Your first 7 days are free, once per account.'], acceptedVersion: null, current: false },
  hasRentalCard: false, subscription: null, cancelRequested: false,
  ...over,
});

test('the offer, only as the server’s plan view allows it', () => {
  const now = new Date('2026-12-21T16:00:00Z');
  const o = offerFor(view(), now);
  assert.equal(o.kind, 'trial');
  assert.equal(o.priceCents, 799);
  assert.equal(o.locked, true);
  assert.equal(o.termsVersion, 'rental-plans-2026-12-15');
  assert.deepEqual(offerWords(o, { now, dueDay: 25, startsOn: null }), {
    title: 'Collect December rent free.',
    until: 'Your free week runs until Monday, December 28, 2026.',
    then: 'Then $7.99/mo, locked for 24 months. Cancel anytime.',
    founding: 'Founding price: join before March 20, 2027 and keep $7.99/mo for 24 months. Then $14.99/mo.',
    charge: '$0 today. Cancel before Monday, December 28, 2026 and you’re never charged.',
  });
  // After the cutoff: the server's price, no lock, no founding line.
  const after = offerFor(view({ prices: { baseCents: 1499, financialPerRentalCents: 0, autopilotPerRentalCents: 1999 } }), new Date('2027-03-21T15:00:00Z'));
  assert.equal(after.locked, false);
  const w = offerWords(after, { now: new Date('2027-03-21T15:00:00Z'), dueDay: 1, startsOn: '2027-04-01' });
  assert.equal(w.then, 'Then $14.99/mo. Cancel anytime.');
  assert.equal(w.founding, null);
  // $7.99 after the cutoff isn't the founding lock either.
  assert.equal(offerFor(view(), new Date('2027-03-20T05:00:00Z')).locked, false);
  // Nothing to sell, or not the web's to sell as free:
  assert.equal(offerFor(null, now).kind, 'app', 'the plan view didn’t load or the switch is off');
  assert.equal(offerFor(view({ pricingModel: 'LEGACY_V1' }), now).kind, 'app');
  assert.equal(offerFor(view({ foundingPartner: { number: 2, of: 3 } }), now).kind, 'none');
  assert.equal(offerFor(view({ prices: { baseCents: 0 } }), now).kind, 'none');
  assert.equal(offerFor(view({ terms: { version: 'v', lines: [], acceptedVersion: 'rental-plans-2026-11-16' } }), now).kind, 'app', 'agreed before: the free week may be used');
  assert.equal(offerFor(view({ foundingPrice: { startedAt: '2026-12-01' } }), now).kind, 'app', 'a plan started before');
  assert.equal(offerFor(view({ cancelRequested: true }), now).kind, 'app');
  assert.equal(offerFor(view({ subscription: { status: 'canceled' } }), now).kind, 'app');
  assert.equal(offerFor(view({ subscription: { status: 'trialing' } }), now).kind, 'started');
  assert.equal(offerFor(view({ rentals: [{ propertyId: 'r1', entitlements: { financial: true } }] }), now).kind, 'started');
  assert.equal(offerFor(view({ storePlan: { enabled: true, active: true } }), now).kind, 'started');
  // Rent after the free week: no month promised.
  assert.equal(offerWords(o, { now, dueDay: 1, startsOn: '2027-06-01' }).title, 'Your first week is free.');
});

test('the plan started: the server says so, nothing else counts', () => {
  assert.equal(planStartedBy({ subscriptionStatus: 'trialing' }), true);
  assert.equal(planStartedBy({ subscriptionStatus: 'incomplete', rentals: [{ entitlements: { financial: false } }] }), false);
  assert.equal(planStartedBy({ rentals: [{ entitlements: { financial: true } }] }), true);
  assert.equal(planStartedBy(null), false);
});

test('the payoff shows only what the server returns', () => {
  assert.deepEqual(valueFor({ rentals: [{ propertyId: 'r1', valueCents: 24512345, how: 'From the rent.' }] }, 'r1'), { cents: 24512345, how: 'From the rent.' });
  assert.equal(valueFor({ rentals: [{ propertyId: 'r1', valueCents: null }] }, 'r1'), null);
  assert.equal(valueFor({ rentals: [] }, 'r1'), null);
  assert.equal(valueFor(null, 'r1'), null);
  assert.equal(roughDollars(24512345), '$245,000');
  const ar = lawHighlights({ code: 'AR', name: 'Arkansas', disclaimer: 'General information, not legal advice.', topics: [
    { key: 'securityDeposit', numbers: [{ label: 'Deposit limit', value: "2 months' rent" }, { label: 'Return deadline', value: '60 days' }] },
    { key: 'lateFees', numbers: [{ label: 'Grace period', value: 'Not set by state law' }, { label: 'Late fee cap', value: 'Not set by state law' }] },
    { key: 'endingTenancy', numbers: [{ label: 'Month-to-month notice (either side)', value: '30 days, in writing' }] },
  ] });
  assert.deepEqual(ar.rows.map((r) => r.label), ['Deposit limit', 'Grace period', 'Late fee cap', 'Month-to-month notice (either side)']);
  assert.equal(ar.name, 'Arkansas');
  assert.equal(lawHighlights({ topics: [{ key: 'repairs', numbers: [] }] }), null, 'nothing the page shows');
  assert.equal(lawHighlights(null), null);
  assert.equal(stateCodeOf({ state: 'ar' }), 'AR');
  assert.equal(stateCodeOf({ state: 'Arkansas' }), null);
});

test('words and numbers', () => {
  assert.equal(dollars(145000), '$1,450');
  assert.equal(dollars(145050), '$1,450.50');
  assert.equal(streetOf(rental), '104 Oak St');
  assert.equal(streetOf({ formattedAddress: '9 Elm St, Rogers, AR', unit: 'Apt 2' }), '9 Elm St, Apt 2');
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 28].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '28th']);
  // Each step's number in the setup's count of 4 (none before the account); done is after them.
  assert.deepEqual(['account', 'address', 'rent', 'verify', 'details', 'payoff', 'offer', 'checkout', 'done'].map((s) => stepCount(s) && stepCount(s).n), [null, 1, 2, 3, 3, 3, 4, 4, null]);
});

test('each step is counted in the site’s logs, with where they came from and never who', () => {
  assert.deepEqual(COUNTED_STEPS, ['cell_seen', 'cell_done', 'rental_added', 'rent_set', 'verify_seen', 'verify_done', 'details_set', 'offer_seen', 'offer_started', 'done']);
  assert.equal(stepPing('rent_set', 'fb-landlords'), '/join/landlord/?step=rent_set&src=fb-landlords');
  assert.equal(stepPing('payoff', 'web'), null);
  assert.equal(stepPing('done', 'fb-landlords', '7104-back-direct'), '/join/landlord/?step=done&src=fb-landlords&utm_content=7104-back-direct');
  const ui = read('join/ui/landlord-screens.js');
  assert.match(ui, /fetch\(url, \{ method: 'HEAD', cache: 'no-store', keepalive: true \}\)/);
  for (const s of COUNTED_STEPS) assert.match(ui, new RegExp(`(countStep\\(|countOnce\\('${s}', .*stepPing\\()'${s}'`), s);
});

test('the screens: the app’s own routes, no innerHTML, no invented figures, phone-first inputs', () => {
  const ui = read('join/ui/landlord-screens.js');
  const api = read('nohm/api.js');
  assert.doesNotMatch(ui, /innerHTML|insertAdjacentHTML|outerHTML/);
  for (const route of ['/rentals/${encodeURIComponent(id)}/planned-rent', '/rentals/listings/property/${encodeURIComponent(id)}', "'/rentals/portfolio-value'", '/landlord-law/states/${encodeURIComponent(code)}', "'/rentals/plans'", "http.put(`/rentals/"]) assert.ok(api.includes(route), route);
  assert.match(ui, /a\.api\.properties\.checkType\(/);
  assert.match(ui, /a\.api\.properties\.shell\(/);
  assert.match(ui, /a\.api\.properties\.confirm\(shell\.id, 'SINGLE'\)/);
  assert.match(ui, /forWhat: 'rentals'/, 'the rental card, as the app’s rental card sheet');
  assert.match(ui, /plan: 'FINANCIAL'/);
  assert.match(ui, /agreed: true, termsVersion: offer\.termsVersion/);
  assert.match(ui, /inputMode: 'decimal'/);
  assert.match(ui, /autocomplete: 'street-address'/);
  assert.match(ui, /'Rent goes straight to your bank, with reminders sent for you\.'/);
  // Never an income or bank check, never a statistic of our own.
  assert.doesNotMatch(ui, /verif(y|ies) (income|bank)|income check|\d+%|\d+,\d{3} landlords/i);
  assert.match(read('join/landlord/index.html'), /interactive-widget=resizes-content/);
  const app = read('join/app.js');
  assert.match(app, /context: MODE === 'landlord' \? 'rentals' : null/);
  assert.match(read('nohm/http.js'), /if \(withToken && context\) headers\['X-NOHM-Context'\] = context;/);
});

test('the ad report reads the same steps the page counts', () => {
  const report = readFileSync(new URL('../ads/report.py', import.meta.url), 'utf8');
  const m = /SETUP_STEPS = \(([^)]*)\)/.exec(report);
  assert.ok(m, 'report.py SETUP_STEPS');
  assert.deepEqual(m[1].split(',').map((x) => x.trim().replace(/'/g, '')).filter(Boolean), COUNTED_STEPS);
});

test('the yearly plan is offered only as the server sends it, and said as it is sold', async () => {
  const { offerFor, yearlyFor, yearlyWords } = await import('../../public/join/lib/landlord.js');
  const y = { offered: true, yearlyCents: 7900, perMonthCents: 658, monthsFree: 2, terms: { version: 'rental-plans-yearly-2026-12-31', lines: ['a'] } };
  assert.deepEqual(yearlyFor({ yearly: y }), { cents: 7900, perMonthCents: 658, monthsFree: 2, termsVersion: 'rental-plans-yearly-2026-12-31', termsLines: ['a'] });
  // Not offered, no terms, or no price from the server: nothing is sold.
  for (const bad of [null, {}, { yearly: null }, { yearly: { ...y, offered: false } }, { yearly: { ...y, terms: null } }, { yearly: { ...y, yearlyCents: 0 } }]) assert.equal(yearlyFor(bad), null);
  const w = yearlyWords(yearlyFor({ yearly: y }));
  assert.equal(w.line, '$6.58 a month, billed $79 a year. 2 months free.');
  assert.equal(w.button, 'Pay $79 and start');
  assert.match(w.today, /^\$79 today, then \$79 a year\. No free week/);
  assert.match(w.cancel, /isn’t refunded/);
  const view = { enabled: true, pricingModel: 'PLANS_V2', prices: { baseCents: 799 }, rentals: [], terms: { version: 'v', lines: ['x'] }, yearly: y };
  assert.equal(offerFor(view, new Date('2026-12-31T18:00:00Z')).yearly.cents, 7900);
  assert.equal(offerFor({ ...view, yearly: undefined }, new Date('2026-12-31T18:00:00Z')).yearly, null);
});
