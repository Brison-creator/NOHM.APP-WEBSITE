// node --test tools/list-your-rental/list-your-rental.test.mjs  (NOHM_BACKEND=<nohm-backend checkout> also checks the routes)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as F from '../../public/list-your-rental/lib/facts.js';
import { createDraft, readKept, keep, forgetAll } from '../../public/list-your-rental/lib/draft.js';
import { addRental, needsCard } from '../../public/list-your-rental/lib/rental.js';
import { pageAnswers } from '../../public/list-your-rental/lib/live.js';
import { formOf, requirementsFrom, choicesWith } from '../../public/list-your-rental/lib/criteria.js';
import { createListingApi, criteriaOrNone } from '../../public/list-your-rental/lib/api.js';
import { createStub } from './stub-server.mjs';
import { copyText, nativeShare } from '../../public/nohm/clipboard.js';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const memory = () => {
  const o = {};
  Object.defineProperties(o, { getItem: { value: (k) => (k in o ? o[k] : null) }, setItem: { value: (k, v) => { o[k] = v; } }, removeItem: { value: (k) => { delete o[k]; } } });
  return o;
};
const http = (status, body = {}) => Object.assign(new Error(body.message || 'x'), { status, body, code: body.code });

// ── The facts ──

test('the home: what is wrong is named, what is right is kept', () => {
  const r = F.homeInput({ homeType: 'HOUSE', beds: '0', baths: '', sqft: '12' });
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.errors), ['baths', 'sqft']);
  assert.deepEqual(r.valid, { homeType: 'HOUSE', beds: 0 });
  assert.deepEqual(F.homeInput({ homeType: 'CONDO', beds: '2', baths: '1.5', sqft: '1,200' }).body, { homeType: 'CONDO', beds: 2, baths: 1.5, sqft: 1200 });
});

test('the costs: cents, the date, and no fees sent to an older server', () => {
  const given = { rent: '$1,450', deposit: '', availableOn: '2027-02-01', leaseMonths: '12', pets: 'DOGS', utilities: ['WATER'], fees: [{ label: ' Trash ', amount: '25', cadence: 'MONTHLY', required: true }, { label: '', amount: '' }] };
  const r = F.costsInput(given, true);
  assert.deepEqual(r.body, { rentCents: 145000, depositCents: null, availableOn: '2027-02-01', leaseMonths: 12, pets: 'DOGS', utilitiesIncluded: ['WATER'], fees: [{ label: 'Trash', cents: 2500, cadence: 'MONTHLY', refundable: false, required: true }] });
  const older = F.costsInput(given, false).body;
  assert.equal('fees' in older || 'utilitiesIncluded' in older, false);
  assert.deepEqual(Object.keys(F.costsInput({ rent: '', availableOn: 'soon', fees: [{ label: 'Pet rent', amount: '' }] }, true).errors).sort(), ['availableOn', 'fees', 'rent']);
});

test('the options: a flat list by group, a grouped one, or none', () => {
  const flat = F.readOptions({ amenities: [{ key: 'A', label: 'Aa', group: 'In' }, { key: 'B', label: 'Bb', group: 'Out' }, { key: 'C', label: 'Cc', group: 'In' }], utilities: [] });
  assert.deepEqual(flat.amenities.map((g) => [g.group, g.items.length]), [['In', 2], ['Out', 1]]);
  assert.deepEqual(F.labelsOf(flat.amenities, ['C', 'B', 'GONE']), ['Cc', 'Bb']);
  assert.equal(F.readOptions({ amenities: [{ label: 'In', items: [{ key: 'A', label: 'Aa' }] }] }).amenities[0].group, 'In');
  assert.equal(F.readOptions(null), null);
});

test('the steps: where a landlord goes back to, and what a link may open', () => {
  const options = { amenities: [{}], utilities: [] };
  const all = F.stepsFor({ options, criteria: {} });
  assert.equal(all.length, 7);
  assert.deepEqual(F.stepsFor({}).map(([k]) => k), ['home', 'costs', 'photos', 'about', 'preview']);
  const l = { id: 'l', beds: 2, baths: 1, rentCents: 1, availableOn: 'x', photos: [] };
  assert.equal(F.nextStep({}, all), 'home');
  assert.equal(F.nextStep({ beds: 2, baths: 1 }, all), 'costs');
  assert.equal(F.nextStep(l, all), 'photos');
  assert.equal(F.nextStep({ ...l, photos: ['p'] }, all), 'amenities');
  assert.equal(F.nextStep({ ...l, photos: ['p'], amenities: ['A'] }, all), 'about');
  const criteria = { current: null, noticeAcknowledged: false };
  assert.equal(F.nextStep({ ...l, photos: ['p'], description: 'Nice' }, all, { criteria }), 'renters');
  assert.equal(F.nextStep({ ...l, photos: ['p'], description: 'Nice' }, all, { criteria: { current: {}, noticeAcknowledged: true } }), 'preview');
  assert.equal(F.stepOpen('preview', { beds: 1, baths: 1 }, all), false);
  assert.equal(F.stepOpen('renters', l, F.stepsFor({ options })), false);
});

test('only a web address is a link, and the QR and flyer hang off the short one', () => {
  assert.equal(F.shareLink({ shareUrl: 'javascript:alert(1)' }), null);
  assert.equal(F.shareLink({ url: 'https://api.test/l/x' }), 'https://api.test/l/x');
  assert.equal(F.shareExtra({ shareUrl: 'https://nohm.app/r/ABC234' }, 'qr.png'), 'https://nohm.app/r/ABC234/qr.png');
  assert.equal(F.shareExtra({ url: 'https://api.test/l/x' }, 'flyer'), null);
});

test('a live listing’s photos come from their public copies, a draft’s as given', () => {
  const url = 'https://store.test/listings/ck1/ab-12.jpg';
  assert.equal(F.photoSrc({ live: true, slug: 'home-1' }, url, 'https://api.test/api/v1'), 'https://api.test/api/v1/listings/public/home-1/photos/ab-12.jpg');
  assert.equal(F.photoSrc({ live: false, slug: 'home-1' }, url, 'x'), url);
});

test('totals are the server’s, never worked out here', () => {
  const l = { rentCents: 100000, depositCents: null, fees: [{ label: 'Trash', cents: 2500, cadence: 'MONTHLY', required: true, refundable: false }] };
  assert.deepEqual(F.costRows(l).totals, []);
  assert.deepEqual(F.costRows({ ...l, monthlyTotalCents: 102500, moveInTotalCents: 102500 }).totals, [['Each month', '$1,025'], ['To move in', '$1,025']]);
});

test('a typed address is matched by its number and street', () => {
  assert.equal(F.sameStreet('412 maple avenue, springfield', '412 Maple Ave'), true);
  assert.equal(F.sameStreet('41 Maple Ave', '412 Maple Ave'), false);
  assert.equal(F.sameStreet('Maple', 'Maple'), false);
});

// ── The draft ──

test('the facts wait here until the rent, then go in one request', async () => {
  const store = memory();
  const calls = [];
  const d = createDraft({ store, key: 'nohm.list.draft.u.p', create: async (b) => { calls.push(b); return { id: 'l1', updatedAt: '1', ...b }; }, update: async () => assert.fail('no update') });
  d.set({ beds: 3, baths: 2 });
  await d.flush();
  assert.equal(calls.length, 0);
  assert.equal(d.status, 'local');
  // A reload: what was typed is still there.
  const again = createDraft({ store, key: 'nohm.list.draft.u.p', create: async (b) => { calls.push(b); return { id: 'l1', updatedAt: '1', ...b }; }, update: async () => {} });
  assert.equal(again.values.beds, 3);
  again.set({ rentCents: 100000, availableOn: '2027-02-01' });
  await again.flush();
  assert.deepEqual(calls, [{ beds: 3, baths: 2, rentCents: 100000, availableOn: '2027-02-01' }]);
  assert.equal(readKept(store, 'nohm.list.draft.u.p'), null);
});

test('saves go one at a time: one draft is made, the last answer wins', async () => {
  let made = 0;
  const sent = [];
  let open;
  const gate = new Promise((ok) => { open = ok; });
  const d = createDraft({ store: memory(), key: 'k', create: async (b) => { made += 1; await gate; return { id: 'l1', updatedAt: '1', ...b }; }, update: async (id, b) => { sent.push(b); return { id, updatedAt: '2', rentCents: 1, availableOn: 'x', ...b }; } });
  d.set({ rentCents: 1, availableOn: 'x', beds: 1 });
  const one = d.flush();
  d.set({ beds: 2 });
  const two = d.flush();
  open();
  await Promise.all([one, two]);
  assert.equal(made, 1);
  assert.deepEqual(sent, [{ beds: 2 }]);
  assert.equal(d.listing.beds, 2);
});

test('a save that failed is kept and sent again, unless the listing moved on', async () => {
  const store = memory();
  const listing = { id: 'l1', updatedAt: '5', beds: 1 };
  const d = createDraft({ store, key: 'k', listing, create: async () => {}, update: async () => { throw http(503); } });
  d.set({ beds: 4 });
  await assert.rejects(d.flush());
  assert.equal(d.status, 'error');
  assert.equal(createDraft({ store, key: 'k', listing }).values.beds, 4);
  assert.equal(createDraft({ store, key: 'k', listing: { ...listing, updatedAt: '6', beds: 2 } }).values.beds, 2);
});

test('signing out leaves nothing of theirs in the browser', () => {
  const store = memory();
  keep(store, 'nohm.list.start', { address: '1 A St' });
  keep(store, 'nohm.list.draft.u.p', { pending: {} });
  store.setItem('other', '1');
  forgetAll(store);
  assert.deepEqual(Object.keys(store), ['other']);
});

// ── The rental ──

const fakeApi = (over = {}) => {
  const calls = [];
  const note = (k, fn) => async (...x) => { calls.push(k); return fn(...x); };
  return {
    calls,
    places: { details: async () => ({ placeId: 'g', formattedAddress: '1 A St, B, IL', latitude: 1, longitude: 2 }) },
    properties: {
      checkType: note('check', over.check || (() => ({ existingProperty: false }))),
      shell: note('shell', over.shell || (() => ({ id: 'p1' }))),
      confirm: note('confirm', over.confirm || ((id) => ({ id }))),
      list: note('list', () => ({ properties: [{ id: 'p1' }, { id: 'p2' }] })),
    },
  };
};

test('a rental is added once: one that is already theirs is found, not made', async () => {
  const api = fakeApi({ check: () => ({ data: { existingProperty: true, ownedBySelf: true, ownedAs: 'RENTAL', existingPropertyId: 'p2' } }) });
  assert.equal((await addRental(api, { placeId: 'g' }, '')).id, 'p2');
  assert.deepEqual(api.calls, ['check', 'list']);
  const done = fakeApi({ shell: () => ({ id: 'p1', hin: 'x' }) });
  await addRental(done, { placeId: 'g' }, '');
  assert.equal(done.calls.includes('confirm'), false);
});

test('the unit a lost answer already made is found', async () => {
  const api = fakeApi({ confirm: () => { throw http(409, { code: 'UNIT_ALREADY_REGISTERED', ownedBySelf: true, existingPropertyId: 'p2' }); } });
  assert.equal((await addRental(api, { placeId: 'g' }, '2B')).id, 'p2');
});

test('someone else’s address is refused in plain words; the card is its own answer', async () => {
  await assert.rejects(addRental(fakeApi({ check: () => ({ existingProperty: true, ownedBySelf: false }) }), { placeId: 'g' }, ''), (ex) => ex.plain && /another account/.test(ex.message));
  await assert.rejects(addRental(fakeApi({ shell: () => { throw http(400, { code: 'PAYMENT_METHOD_REQUIRED' }); } }), { placeId: 'g' }, ''), needsCard);
});

// ── Live, and copying ──

test('live only on a 200: a 404 is down, no answer is unknown', async () => {
  const pause = async () => {};
  const answers = [404, 200];
  assert.equal(await pageAnswers('u', { fetchImpl: async () => ({ status: answers.shift() }), pause }), 'live');
  assert.equal(await pageAnswers('u', { fetchImpl: async () => ({ status: 404 }), pause }), 'down');
  assert.equal(await pageAnswers('u', { fetchImpl: async () => { throw new TypeError(); }, pause }), 'unknown');
  assert.equal(await pageAnswers('u', { fetchImpl: async () => ({ status: 204 }), pause }), 'down');
});

test('copied is said only when it was', async () => {
  const doc = (ok) => ({ body: { appendChild() {} }, activeElement: null, createElement: () => ({ style: {}, setAttribute() {}, select() {}, setSelectionRange() {}, remove() {} }), execCommand: () => ok });
  const denied = { clipboard: { writeText: async () => { throw new Error('denied'); } } };
  assert.equal(await copyText('x', { nav: { clipboard: { writeText: async () => {} } }, doc: doc(false) }), true);
  assert.equal(await copyText('x', { nav: denied, doc: doc(true) }), true);
  assert.equal(await copyText('x', { nav: denied, doc: doc(false) }), false);
  assert.equal(await copyText('', { nav: denied, doc: doc(true) }), false);
});

test('a share sheet closed is not a failure', async () => {
  assert.equal(await nativeShare({}, {}), 'none');
  assert.equal(await nativeShare({}, { share: async () => {} }), 'shared');
  assert.equal(await nativeShare({}, { share: async () => { throw Object.assign(new Error(), { name: 'AbortError' }); } }), 'closed');
  assert.equal(await nativeShare({}, { share: async () => { throw new Error(); } }), 'none');
});

// ── The server's routes ──

/** Every path the page's own client asks for, a path's ids as :x. */
async function clientPaths() {
  const out = [];
  const ask = (method) => async (p) => { out.push([method, p.replaceAll('ID', ':x')]); return null; };
  const api = createListingApi({ get: ask('GET'), post: ask('POST'), postForm: ask('POST'), patch: ask('PATCH'), put: ask('PUT') });
  for (const fn of Object.values(api)) await fn('ID', new File([], 'a.jpg'));
  return { out, count: Object.keys(api).length };
}

test('who can apply is asked where the server answers it, and the stub has every route the page calls', async () => {
  const { paths } = createStub();
  const { out } = await clientPaths();
  const said = out.map((r) => r.join(' '));
  for (const p of ['GET /landlord/criteria/property/:x', 'POST /landlord/criteria/property/:x', 'GET /landlord/screening-notice', 'POST /landlord/screening-notice/acknowledge']) assert.ok(said.includes(p), p);
  const stub = new Set(paths.map((r) => r.join(' ')));
  assert.deepEqual(said.filter((p) => !stub.has(p)), []);
});

// With a nohm-backend checkout (NOHM_BACKEND=<path>): its controllers have
// every route the page and the stub use, so the two can't drift together.
test('every route here is one of the server’s', { skip: !process.env.NOHM_BACKEND && 'no NOHM_BACKEND checkout' }, async () => {
  const real = new Set();
  const words = (arg) => { const found = [...arg.matchAll(/'([^']*)'/g)].map((m) => m[1]); return found.length ? found : ['']; };
  const tidy = (...parts) => `/${parts.join('/').split('/').filter(Boolean).map((s) => (s.startsWith(':') ? ':x' : s)).join('/')}`;
  for (const f of files(path.join(process.env.NOHM_BACKEND, 'src')).filter((x) => x.endsWith('.ts') && !x.endsWith('.spec.ts'))) {
    for (const part of fs.readFileSync(f, 'utf8').split(/^@Controller\(/m).slice(1)) {
      const bases = words(part.slice(0, part.indexOf(')')));
      for (const m of part.matchAll(/^\s*@(Get|Post|Put|Patch|Delete)\(([^)]*)\)/gm)) for (const b of bases) for (const p of words(m[2])) real.add(`${m[1].toUpperCase()} ${tidy(b, p)}`);
    }
  }
  const { out } = await clientPaths();
  const used = [...new Set([...out, ...createStub().paths].map((r) => r.join(' ')))];
  assert.ok(used.length > 30);
  assert.deepEqual(used.filter((p) => !real.has(p)), []);
});

test('a missing criteria route is passed over only when the server says the switch is off', async () => {
  const gone = { criteria: async () => { throw http(404); } };
  assert.equal(await criteriaOrNone(gone, async () => ({ rentalApplyV2: false }), 'p'), null);
  assert.equal(await criteriaOrNone(gone, async () => { throw http(404); }, 'p'), null);
  await assert.rejects(criteriaOrNone(gone, async () => ({ rentalApplyV2: true }), 'p'), (ex) => ex.plain && /who can apply/.test(ex.message));
  await assert.rejects(criteriaOrNone(gone, async () => { throw http(503); }, 'p'), (ex) => ex.status === 503);
  await assert.rejects(criteriaOrNone({ criteria: async () => { throw http(500); } }, async () => ({}), 'p'), (ex) => ex.status === 500);
});

// ── Who can apply ──

const BASE = {
  schemaVersion: 1, verification: { acceptedProof: ['PAY_STUBS'] },
  income: { minIncomeToRent: 2.5, allLawfulSourcesCount: true, guarantorAccepted: true }, credit: { minCreditScore: null, medicalDebtExcluded: true },
  rentalHistory: { minMonthsHistory: 0, evictionJudgmentLookbackYears: 5, landlordReferenceRequested: false }, occupancy: { maxPersonsPerBedroom: 2, additionalPersons: 1 },
  background: { considersCriminalHistory: false, convictionCategories: [], lookbackYears: null, arrestsConsidered: false }, other: [],
};

test('their own requirements keep the fixed rules, and an untouched form changes nothing', () => {
  const f = formOf(BASE);
  assert.deepEqual(requirementsFrom(BASE, f).requirements, BASE);
  const r = requirementsFrom(BASE, { ...f, income: '3', credit: '620', convictions: ['VIOLENT'], convictionYears: '5', other: 'No smoking\n\n' }).requirements;
  assert.equal(r.income.minIncomeToRent, 3);
  assert.equal(r.income.allLawfulSourcesCount, true);
  assert.equal(r.background.lookbackYears, 5);
  assert.deepEqual(r.other, ['No smoking']);
  assert.equal(requirementsFrom(BASE, { ...f, credit: '900' }).ok, false);
  assert.deepEqual(choicesWith('income', 2.7).at(-1), ['2.7', '2.7']);
});

// ── The page’s own words (CLAUDE.md, and the brief’s rules) ──

const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
test('the words: no dashes, no promises NOHM does not make', () => {
  for (const f of files(path.join(PUBLIC, 'list-your-rental'))) {
    const text = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /\u2014|\u2013/, `${f}: a dash`);
    assert.doesNotMatch(text, /free forever|always free|free for good|no card needed|lawyer|verified landlord|innerHTML/i, f);
    for (const line of text.split('\n')) if (/no card/i.test(line)) assert.match(line, /sign up, no card/i, `${f}: "no card" is only about signing up`);
  }
});

test('the page: its price is the site’s, and it is open to search, the sitemap and the menu', () => {
  const html = fs.readFileSync(path.join(PUBLIC, 'list-your-rental/index.html'), 'utf8');
  const plan = /plan: ([\d.]+)/.exec(fs.readFileSync(path.join(PUBLIC, 'pricing.js'), 'utf8'))[1];
  assert.equal(html.split(`$${plan}/mo, first 7 days free`).length - 1, 2, 'in the description and the share card');
  assert.match(html, /name="robots" content="index,follow"/);
  assert.match(html, /rel="canonical" href="https:\/\/nohm\.app\/list-your-rental\/"/);
  assert.match(fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8'), /<loc>https:\/\/nohm\.app\/list-your-rental\/<\/loc>/);
  assert.match(fs.readFileSync(path.join(PUBLIC, 'menu.js'), 'utf8'), /href="\/list-your-rental"/);
  const headers = fs.readFileSync(path.join(PUBLIC, '../customHttp.yml'), 'utf8');
  for (const p of ['/list-your-rental/*', '/rentals/zip/*']) assert.ok(headers.includes(`pattern: '${p}'\n    headers:\n      - key: X-Frame-Options\n        value: DENY`), p);
});
