// node --test tools/quotes
// /quotes/start (public/quotes/lib/quotes.js): the jobs as the server lists
// them, each step's answers, what is sent, where someone who comes back
// lands, the two endings (a pro near the home quotes the job; none does
// yet), the failure paths and the counted steps. And the page's promises:
// nothing says a request was sent to pros before it was, or promises
// quotes where no pro takes part.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  quotesSource, stepPing, COUNTED_STEPS, STEPS, stepNumber, groupCategories, categoryByKey, walkthroughWords, PAY_CHOICES,
  askable, questionsFor, valueOf, withAnswer, detailsProgress, cleanDraft, createBody, answersBody, isOpenDraft, isSent,
  pickRequest, isNoMarket, existingRequestId, outcomeOf, needsHomeSide, quotesStepFor, usableHome, homesOf, addressLines, friendly,
} from '../../public/quotes/lib/quotes.js';

const read = (p) => readFileSync(new URL(`../../public/${p}`, import.meta.url), 'utf8');
const CATS = JSON.parse(readFileSync(new URL('./categories.fixture.json', import.meta.url), 'utf8'));
const hvac = categoryByKey(CATS, 'hvac_split');
const fence = categoryByKey(CATS, 'fence');
const full = { categoryKey: 'hvac_split', key: 'k-12345678', eligible: true, ready: true, answers: { fuel_type: 'natural_gas', thermostat_included: 'yes' }, upgrade: true, pay: 'FINANCING_OPTIONS_REQUESTED' };
const draftRow = { id: 'rq-1', status: 'CAPTURE_IN_PROGRESS', propertyId: 'h-1', submittedAt: null, archived: false, quotesReceived: 0, category: { key: 'hvac_split', label: 'HVAC system' } };

test('step 1, the job: the server’s list, replacements then projects, in its order', () => {
  const groups = groupCategories(CATS);
  assert.deepEqual(groups.map((g) => g.title), ['Replace something', 'Home projects']);
  assert.equal(groups[0].items[0].key, 'hvac_split');
  assert.equal(groups[1].items[0].key, 'fence');
  assert.equal(groups[0].items.length + groups[1].items.length, CATS.length);
  assert.deepEqual(groupCategories([]), []);
  assert.deepEqual(groupCategories(null), []);
  assert.deepEqual(groupCategories([{ key: 'x' }, null, { key: 'fence', label: 'Fence', workflowFamily: 'PROJECT_SERVICE' }]).map((g) => g.key), ['PROJECT_SERVICE'], 'a row without a label is left out');
  assert.equal(categoryByKey(CATS, 'ac_repair'), null, 'a job the server doesn’t list can’t be picked');
});

test('step 2, the details: the server’s questions, its second quote where it has one, then how they’ll pay', () => {
  assert.deepEqual(questionsFor(hvac).map((q) => q.id), ['q:fuel_type', 'q:thermostat_included', 'upgrade', 'pay']);
  assert.deepEqual(questionsFor(fence).map((q) => q.id), ['q:fence_length', 'q:material', 'q:height', 'q:old_fence', 'q:gates', 'pay'], 'a project has no second quote');
  assert.equal(questionsFor(hvac)[2].prompt, hvac.upgrade.question, 'the server’s own words');
  // The app's four answers, with the values the server's enum takes.
  assert.deepEqual(PAY_CHOICES.map((c) => c.value), ['DIRECT_PAYMENT', 'HOMEOWNER_FINANCING', 'CONTRACTOR_FINANCING_REQUIRED', 'FINANCING_OPTIONS_REQUESTED']);
  // Every job the server lists can be asked here: choices only.
  for (const c of CATS) {
    assert.ok(c.questions.every(askable), `${c.key}: every question is a choice`);
    assert.ok(c.eligibility.question && c.eligibility.yesLabel && c.eligibility.noLabel && c.preflightConfirmation, `${c.key}: the app’s two confirmations`);
  }
  assert.equal(askable({ key: 'n', type: 'number' }), false, 'a number question is the app’s to ask');
  assert.deepEqual(questionsFor({ questions: [{ key: 'n', type: 'number', prompt: 'How many?' }] }).map((q) => q.id), ['pay']);
  assert.deepEqual(questionsFor(null), []);
});

test('step 2: Continue needs every answer, the yes, and the box ticked', () => {
  assert.deepEqual({ ...detailsProgress(hvac, {}), missing: undefined }, { asked: 4, answered: 0, missing: undefined, ok: false });
  assert.equal(detailsProgress(hvac, {}).missing.id, 'q:fuel_type', 'the first one not answered');
  let d = { categoryKey: 'hvac_split' };
  for (const q of questionsFor(hvac)) d = withAnswer(d, q, q.options[0].value);
  assert.deepEqual(d.answers, { fuel_type: 'electric_only', thermostat_included: 'yes' });
  assert.equal(d.upgrade, true);
  assert.equal(d.pay, 'DIRECT_PAYMENT');
  assert.equal(detailsProgress(hvac, d).answered, 4);
  assert.equal(detailsProgress(hvac, d).ok, false, 'not without the two confirmations');
  assert.equal(detailsProgress(hvac, { ...d, eligible: true }).ok, false);
  assert.equal(detailsProgress(hvac, { ...d, ready: true }).ok, false, '“No, I need a repair” never goes on');
  assert.equal(detailsProgress(hvac, { ...d, eligible: true, ready: true }).ok, true);
  assert.equal(detailsProgress(hvac, { ...full, upgrade: false }).ok, true, 'No is an answer');
  assert.equal(detailsProgress(hvac, { ...full, upgrade: undefined }).missing.id, 'upgrade');
  assert.equal(detailsProgress(hvac, { ...full, answers: { ...full.answers, fuel_type: 'coal' } }).missing.id, 'q:fuel_type', 'an answer the server doesn’t offer isn’t one');
  assert.equal(detailsProgress(hvac, { ...full, pay: 'CASH' }).missing.id, 'pay');
  assert.equal(detailsProgress(null, full).ok, false);
  assert.equal(valueOf({ upgrade: false }, questionsFor(hvac)[2]), 'no');
});

test('a draft kept in the browser is cleaned against the server’s list', () => {
  assert.deepEqual(cleanDraft(full, CATS), full);
  assert.deepEqual(cleanDraft({ ...full, categoryKey: 'gone' }, CATS), { key: 'k-12345678' }, 'a job no longer offered starts over, the key kept');
  const dirty = cleanDraft({ ...full, answers: { fuel_type: 'coal', thermostat_included: 'no', extra: '<b>x</b>' }, pay: 'CASH', note: 'call me' }, CATS);
  assert.deepEqual(dirty, { categoryKey: 'hvac_split', eligible: true, ready: true, answers: { thermostat_included: 'no' }, key: 'k-12345678', upgrade: true });
  assert.deepEqual(cleanDraft(null, CATS), { key: null });
  assert.deepEqual(cleanDraft('x', CATS), { key: null });
});

test('what is sent: the app’s own bodies, nothing invented', () => {
  assert.deepEqual(createBody(full, 'h-1'), { propertyId: 'h-1', categoryKey: 'hvac_split', idempotencyKey: 'k-12345678', preflightAccepted: true, eligibilityConfirmed: true });
  assert.deepEqual(answersBody(hvac, full), { intendedPaymentMethod: 'FINANCING_OPTIONS_REQUESTED', answers: { fuel_type: 'natural_gas', thermostat_included: 'yes' }, efficiencyOptionRequested: true });
  assert.deepEqual(answersBody(hvac, { ...full, upgrade: false }).efficiencyOptionRequested, false);
  // A project: no second quote is ever sent (the server refuses it there).
  const f = { categoryKey: 'fence', key: 'k-12345678', pay: 'DIRECT_PAYMENT', upgrade: true, answers: { fence_length: '50_to_100_ft', material: 'wood', height: '6_ft', old_fence: 'yes', gates: 'one' } };
  assert.deepEqual(answersBody(fence, f), { intendedPaymentMethod: 'DIRECT_PAYMENT', answers: f.answers });
  // Never the safety notice or the attestation: those are read and agreed to in the app, at the camera and at Send.
  assert.ok(!('safetyAcknowledged' in answersBody(hvac, full)));
});

test('where someone lands: the first step not done', () => {
  assert.equal(quotesStepFor({}), 'job');
  assert.equal(quotesStepFor({ category: hvac, draft: {} }), 'details');
  assert.equal(quotesStepFor({ category: hvac, draft: { ...full, ready: false } }), 'details');
  assert.equal(quotesStepFor({ category: hvac, draft: full }), 'account');
  assert.equal(quotesStepFor({ category: hvac, draft: full, signedIn: true, needsSide: true }), 'add-side');
  assert.equal(quotesStepFor({ category: hvac, draft: full, signedIn: true }), 'address');
  assert.equal(quotesStepFor({ signedIn: true, request: draftRow }), 'result', 'a request already saved: its result');
  assert.equal(quotesStepFor({ signedIn: true, outcome: 'no-coverage' }), 'result');
  assert.equal(quotesStepFor({ signedIn: false, request: draftRow }), 'job', 'a result is only ever the signed-in person’s');
  assert.equal(quotesStepFor({ signedIn: true }), 'job', 'signed in with nothing started');
  assert.deepEqual(STEPS.map((s) => s.key), ['job', 'details', 'account', 'address']);
  assert.equal(stepNumber('address'), 4);
  assert.equal(stepNumber('result'), null);
});

test('the request this visit is about, from the app’s My requests', () => {
  const sent = { ...draftRow, id: 'rq-2', status: 'QUOTING_IN_PROGRESS', submittedAt: '2026-12-20T15:00:00Z' };
  assert.equal(isOpenDraft(draftRow), true);
  assert.equal(isOpenDraft({ ...draftRow, archived: true }), false);
  assert.equal(isOpenDraft(sent), false);
  assert.equal(isSent(sent), true);
  assert.equal(isSent(draftRow), false, 'a draft is never called sent');
  for (const status of ['EXPIRED', 'CANCELLED_BY_HOMEOWNER', 'ADMIN_CANCELLED', 'COMPLETED']) assert.equal(isSent({ ...sent, status }), false, status);
  assert.equal(pickRequest([sent, draftRow]).id, 'rq-1', 'an open draft first');
  assert.equal(pickRequest([sent, draftRow], 'rq-2').id, 'rq-2', 'the one this browser started');
  assert.equal(pickRequest([{ ...sent, status: 'EXPIRED' }], 'rq-2'), null);
  assert.equal(pickRequest([sent]).id, 'rq-2');
  assert.equal(pickRequest(null), null);
});

test('the ending is the server’s coverage answer: anything but a yes is a no', () => {
  assert.equal(outcomeOf({ covered: true, reason: null }), 'saved');
  for (const answer of [{ covered: false, reason: 'NO_PROS' }, { covered: false, reason: 'MARKET_NOT_AVAILABLE' }, { covered: false, reason: 'COUNTY_UNKNOWN' }, {}, null, { covered: 'yes' }, { covered: 1 }]) {
    assert.equal(outcomeOf(answer), 'no-coverage', JSON.stringify(answer));
  }
});

test('the server’s refusals when a request is started', () => {
  assert.equal(isNoMarket({ status: 409, code: 'MARKET_NOT_AVAILABLE' }), true);
  assert.equal(isNoMarket({ status: 400, code: 'CATEGORY_NOT_IN_MARKET' }), true);
  assert.equal(isNoMarket({ status: 500 }), false);
  assert.equal(existingRequestId({ code: 'ACTIVE_REQUEST_EXISTS', body: { requestId: 'rq-9' } }), 'rq-9');
  assert.equal(existingRequestId({ code: 'ACTIVE_REQUEST_EXISTS', body: {} }), null);
  assert.equal(existingRequestId({ code: 'IDEMPOTENCY_KEY_REUSED' }), null);
});

test('failures say what to do next, never a dead end', () => {
  assert.match(friendly({ status: 0 }), /Check your connection and try again/);
  assert.match(friendly(new TypeError('x')), /Check your connection/);
  assert.match(friendly({ status: 503 }), /Your answers are kept\. Try again in a moment/);
  assert.match(friendly({ status: 429 }), /Try again in a moment/);
  assert.equal(friendly({ status: 400, message: 'Choose how you plan to pay for the project.' }), 'Choose how you plan to pay for the project.', 'the server’s own words');
  assert.equal(friendly({ status: 400 }), 'That didn’t go through. Try again.');
  assert.equal(friendly(null), 'Something went wrong. Try again.');
});

test('accounts and homes', () => {
  assert.equal(needsHomeSide({ role: 'HOMEOWNER', caps: ['HOMEOWNER'] }), false);
  assert.equal(needsHomeSide({ role: 'PROPERTY_MANAGER', caps: ['PROPERTY_MANAGER'] }), false, 'the server takes a landlord too');
  assert.equal(needsHomeSide({ role: 'CONTRACTOR', caps: ['CONTRACTOR'] }), true);
  assert.equal(needsHomeSide({ role: 'CONTRACTOR', caps: ['CONTRACTOR', 'HOMEOWNER'] }), false);
  assert.equal(needsHomeSide({ role: 'TENANT' }), true);
  assert.equal(needsHomeSide(null), false);
  assert.equal(usableHome({ id: 'h', structureStatus: 'CONFIRMED_SINGLE' }), true);
  assert.equal(usableHome({ id: 'h', structureStatus: 'PENDING_STRUCTURE' }), false, 'an address not finished');
  assert.equal(usableHome({ id: 'h', structureStatus: 'CONFIRMED_SINGLE', removesAt: '2026-12-22' }), false);
  assert.equal(homesOf({ properties: [{ id: 'a', structureStatus: 'CONFIRMED_SINGLE' }, { id: 'b', structureStatus: 'PENDING_STRUCTURE' }] }).length, 1);
  assert.deepEqual(homesOf(null), []);
  assert.deepEqual(addressLines({ formattedAddress: '104 Oak St, Fayetteville, AR 72701, USA' }), { line: '104 Oak St', rest: 'Fayetteville, AR 72701' });
  assert.deepEqual(addressLines(null), { line: '', rest: '' });
});

test('the walkthrough said as the server counts it', () => {
  assert.equal(walkthroughWords(fence), '3 photos and a 15-second video');
  assert.equal(walkthroughWords(hvac), '8 photos and two 15-second videos');
  assert.equal(walkthroughWords({ walkthrough: { photos: 1, videos: 0 } }), '1 photo');
  assert.equal(walkthroughWords({}), 'a few photos');
});

test('the counted steps: job_set, account_done, address_set, then request_sent or no_coverage', () => {
  assert.deepEqual(COUNTED_STEPS, ['job_set', 'account_done', 'address_set', 'request_sent', 'no_coverage']);
  assert.equal(stepPing('job_set', 'fb-quotes'), '/quotes/start/?step=job_set&src=fb-quotes');
  assert.equal(stepPing('no_coverage'), '/quotes/start/?step=no_coverage&src=web');
  assert.equal(stepPing('details'), null, 'only the counted ones');
  assert.equal(quotesSource('?utm_source=facebook'), 'fb-quotes');
  assert.equal(quotesSource('?fbclid=abc'), 'fb-quotes');
  assert.equal(quotesSource('', 'utm_source=instagram'), 'ig-quotes', 'the visit’s first page’s tags');
  assert.equal(quotesSource('?gclid=1'), 'google-quotes');
  assert.equal(quotesSource(''), 'web');
  // The ad report counts the same names.
  const report = readFileSync(new URL('../ads/report.py', import.meta.url), 'utf8');
  for (const step of COUNTED_STEPS) assert.ok(report.includes(`'${step}'`), `tools/ads/report.py counts ${step}`);
  assert.ok(report.includes("'/quotes/start'"));
});

test('the page keeps its promises', () => {
  const screens = read('quotes/ui/screens.js');
  const app = read('quotes/start/app.js');
  const page = read('quotes/start/index.html');
  // Nothing typed or fetched is ever inserted as HTML.
  for (const src of [screens, app]) assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src));
  // "Your request is in" and "up to 3 quotes" belong to a request the server says was sent, and nowhere else.
  const sentBlock = screens.slice(screens.indexOf('if (isSent(r))'), screens.indexOf("h('p.lp-eyebrow', 'Saved')"));
  assert.ok(sentBlock.includes('Your request is in.'));
  assert.equal(screens.split('Your request is in.').length, 2, 'said once, for a sent request');
  // The no-coverage ending promises no quotes and sends nothing.
  const none = screens.slice(screens.indexOf("if (a.state.outcome !== 'saved' || !r)"), screens.indexOf('if (isSent(r))'));
  assert.ok(none.includes('We’re signing up pros in your area.'));
  assert.ok(!/quotes? (arrive|so far)|being asked|You’ll get|is saved/i.test(none));
  // Coverage is asked before a request is started, so no draft is left where no pro quotes.
  const fin = screens.slice(screens.indexOf('export async function finish'), screens.indexOf('export function addressScreen'));
  assert.ok(fin.indexOf('quotes.coverage(') < fin.indexOf('quotes.create('));
  // Claims the site doesn't make (CLAUDE.md): no counts of pros, no income or bank checks, no "marketplace", no named county.
  for (const src of [screens, app, page]) {
    assert.ok(!/marketplace|\bincome\b|bank check|background check|\d+\s*(\+|%)?\s*(pros|contractors) (near|in)|County/i.test(src));
    assert.ok(!/guarantee/i.test(src));
  }
  // The store badges are the site's own, through /get; the page is kept out of search.
  assert.ok(screens.includes('/get/?to=${store}&from=${from}'));
  assert.match(page, /<meta name="robots" content="noindex, follow" \/>/);
  assert.ok(!/rel="canonical"/.test(page));
  // The account is a homeowner's, as the app's sign-up makes it.
  assert.ok(screens.includes("role: 'HOMEOWNER'"));
  assert.ok(app.includes("googleSignin(idToken, 'HOMEOWNER')"));
  assert.ok(app.includes("context: 'home'"));
  // The Quotes page's button goes here.
  const quotes = read('quotes/index.html');
  assert.match(quotes, /<a class="q-start" href="\/quotes\/start\/">Get 3 quotes free<\/a>/);
});
