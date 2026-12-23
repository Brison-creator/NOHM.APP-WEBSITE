// node --test tools/record
// nohm.app/record: the work order a contractor fills in from a
// homeowner's private link. The page's rules (lists, checks, what is
// sent), its wording, and its head tags.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACCEPT, COPY, FIELD_ORDER, OTHER, STORE_LINKS, TOTAL_MAX_BYTES, canShrink, failureOf, fileProblem, firstProblem, fitWithin, itemsFor, joinLink, joinPrefill, localDay, payloadFields, phonePretty, problems, splitName, startValues, stillTooBig, streetOf, tenDigits, tidyText, tokenFrom, totalProblem, withTrade } from '../../public/record/lib/form.js';
import { cleanPrefill } from '../../public/nohm/pro-prefill.js';
import { profileFormFrom } from '../../public/join/lib/pro-flow.js';
import { SUMMARY, GOOD } from './stub-server.mjs';

const read = (p) => readFileSync(new URL(`../../public/${p}`, import.meta.url), 'utf8');
const HTML = read('record/index.html');
const APP = read('record/app.js');
const LIB = read('record/lib/form.js');
const TODAY = '2026-12-23';
const RULES = { trades: SUMMARY.trades, actions: SUMMARY.actions, priceRanges: SUMMARY.priceRanges, limits: SUMMARY.limits, today: TODAY };
const GOOD_FORM = { tradeName: 'PLUMBING', workedOn: 'Water heater', workedOnOther: '', action: 'REPLACED', workDate: '2026-12-22', issueFound: '  Tank was leaking   at the base. ', workDone: 'Replaced the 40 gallon tank.', partsUsed: '', priceRange: '1000_2500', warranty: '1 year on labor', contractorName: ' Ray  Diaz ', businessName: 'Diaz Plumbing', phone: '(501) 555-0134', email: ' Ray@DiazPlumbing.com', licenseNumber: 'MP-4471' };

test('only a real token is taken from the address', () => {
  assert.equal(tokenFrom(`?t=${GOOD}`), GOOD);
  assert.equal(tokenFrom(`?utm_source=x&t=${GOOD}`), GOOD);
  assert.equal(tokenFrom('?t=short'), null);
  assert.equal(tokenFrom(`?t=${GOOD}/../x`), null);
  assert.equal(tokenFrom(''), null);
});

test('"What you worked on" follows the trade, and always ends in Other', () => {
  assert.deepEqual(itemsFor(SUMMARY.trades, 'PLUMBING'), ['Water heater', 'Faucet', 'Toilet', 'Drain', 'Water line', 'Other']);
  assert.deepEqual(itemsFor(SUMMARY.trades, 'HVAC'), ['Furnace', 'AC', 'Heat pump', 'Thermostat', 'Ductwork', 'Other']);
  assert.deepEqual(itemsFor(SUMMARY.trades, 'FENCING'), [OTHER]);
  assert.deepEqual(itemsFor(SUMMARY.trades, 'NOT_A_TRADE'), [OTHER]);
  for (const t of SUMMARY.trades) assert.equal(itemsFor(SUMMARY.trades, t.name).at(-1), OTHER);
});

test('the form opens on the homeowner’s trade and today’s date', () => {
  const v = startValues(SUMMARY, TODAY);
  assert.equal(v.tradeName, 'PLUMBING');
  assert.equal(v.workDate, TODAY);
  assert.equal(startValues({ ...SUMMARY, tradeName: 'GONE_TRADE' }, TODAY).tradeName, '');
  assert.equal(localDay(new Date(2026, 11, 3, 23, 30)), '2026-12-03', 'the person’s own calendar day, not UTC');
});

test('changing the trade clears a choice the new trade doesn’t have', () => {
  const v = { ...GOOD_FORM };
  assert.equal(withTrade(v, SUMMARY.trades, 'HVAC').workedOn, '');
  assert.equal(withTrade({ ...v, workedOn: OTHER, workedOnOther: 'Sump pump' }, SUMMARY.trades, 'HVAC').workedOnOther, 'Sump pump', 'Other is on every list');
});

test('a good form has nothing wrong; optional fields can be empty', () => {
  assert.deepEqual(problems(GOOD_FORM, RULES), {});
  assert.deepEqual(problems({ ...GOOD_FORM, partsUsed: '', priceRange: '', warranty: '', email: '', licenseNumber: '' }, RULES), {});
});

test('what is wrong is said field by field, in plain words', () => {
  const e = problems({}, RULES);
  assert.deepEqual(Object.keys(e).sort(), ['action', 'businessName', 'contractorName', 'issueFound', 'phone', 'tradeName', 'workDate', 'workDone', 'workedOn']);
  assert.equal(problems({ ...GOOD_FORM, phone: '555-0134' }, RULES).phone, 'Enter a 10-digit phone number.');
  assert.equal(problems({ ...GOOD_FORM, email: 'nope' }, RULES).email, 'Enter an email address like name@example.com, or leave it empty.');
  assert.equal(problems({ ...GOOD_FORM, workDate: '2026-12-24' }, RULES).workDate, 'The date can’t be in the future.');
  assert.equal(problems({ ...GOOD_FORM, workedOn: 'Furnace' }, RULES).workedOn, 'Choose what you worked on.', 'Furnace is HVAC’s, not Plumbing’s');
  assert.equal(problems({ ...GOOD_FORM, workedOn: OTHER }, RULES).workedOnOther, 'Say what you worked on.');
  assert.equal(problems({ ...GOOD_FORM, issueFound: 'x'.repeat(1001) }, RULES).issueFound, 'Keep this under 1,000 characters.');
  assert.equal(problems({ ...GOOD_FORM, warranty: 'x'.repeat(301) }, RULES).warranty, 'Keep this under 300 characters.');
  assert.equal(problems({ ...GOOD_FORM, priceRange: 'A_MILLION' }, RULES).priceRange, 'Choose a price range from the list.');
  assert.equal(firstProblem({ phone: 'x', workedOn: 'y' }), 'workedOn', 'the first one on the page gets the focus');
  for (const k of Object.keys(e)) assert.ok(FIELD_ORDER.includes(k), k);
});

test('what is sent is tidied, leaves empty optionals out, and never carries a time of sending', () => {
  const sent = Object.fromEntries(payloadFields(GOOD_FORM));
  assert.deepEqual(sent, { tradeName: 'PLUMBING', workedOn: 'Water heater', action: 'REPLACED', workDate: '2026-12-22', issueFound: 'Tank was leaking at the base.', workDone: 'Replaced the 40 gallon tank.', priceRange: '1000_2500', warranty: '1 year on labor', contractorName: 'Ray Diaz', businessName: 'Diaz Plumbing', phone: '5015550134', email: 'ray@diazplumbing.com', licenseNumber: 'MP-4471' });
  assert.ok(!('submittedAt' in sent) && !('partsUsed' in sent) && !('workedOnOther' in sent));
  const other = Object.fromEntries(payloadFields({ ...GOOD_FORM, workedOn: OTHER, workedOnOther: '  Sump   pump ' }));
  assert.equal(other.workedOnOther, 'Sump pump');
  assert.equal(tidyText('a  b\r\n\r\n\r\n\r\nc '), 'a b\n\nc');
  // Exactly the names the server's form takes (backend home-work-records/dto.ts): anything else is a 400 there.
  const SERVER = ['tradeName', 'workedOn', 'workedOnOther', 'action', 'contractorName', 'businessName', 'phone', 'email', 'licenseNumber', 'issueFound', 'workDone', 'partsUsed', 'priceRange', 'workDate', 'warranty'];
  for (const [k] of payloadFields({ ...GOOD_FORM, workedOn: OTHER, workedOnOther: 'x', partsUsed: 'y' })) assert.ok(SERVER.includes(k), k);
});

test('phones: ten digits to the server, pretty on the page', () => {
  assert.equal(tenDigits('+1 (501) 555-0134'), '5015550134');
  assert.equal(tenDigits('555-0134'), null);
  assert.equal(phonePretty('5015550134'), '(501) 555-0134');
  assert.equal(phonePretty('15015550134'), '(501) 555-0134');
  assert.equal(phonePretty('501'), '501');
});

test('attachments: pictures and a PDF for the invoice, pictures for photos, 8 files, 5 MB', () => {
  const f = (type, size = 1000, name = 'a') => ({ type, size, name });
  assert.equal(fileProblem(f('image/jpeg'), 'photos'), null);
  assert.equal(fileProblem(f('image/heic'), 'photos'), null);
  assert.equal(fileProblem(f('', 1000, 'IMG_1.HEIC'), 'photos'), null, 'a phone that gives no type');
  assert.equal(fileProblem(f('application/pdf'), 'invoice'), null);
  assert.equal(fileProblem(f('image/png'), 'invoice'), null, 'a screenshot');
  assert.equal(fileProblem(f('application/pdf'), 'photos'), 'Photos must be JPG, PNG, WebP or HEIC pictures.');
  assert.equal(fileProblem(f('video/mp4'), 'invoice'), 'An invoice must be a picture, a screenshot or a PDF.');
  assert.equal(fileProblem(f('image/jpeg'), 'photos', { count: 8 }), 'You can attach up to 8 files.');
  assert.equal(fileProblem(f('image/jpeg', 0), 'photos'), 'That file is empty.');
  const big = 6 * 1024 * 1024;
  assert.equal(fileProblem(f('application/pdf', big), 'invoice'), 'That PDF is over 5 MB. Send a photo of the invoice instead.');
  assert.equal(fileProblem(f('image/heic', big), 'photos'), 'That photo is over 5 MB. Send a screenshot of it instead.');
  assert.equal(fileProblem(f('image/jpeg', big), 'photos'), null, 'a JPEG is shrunk first, then measured');
  assert.ok(canShrink(f('image/jpeg')) && canShrink(f('image/png')) && !canShrink(f('image/heic')) && !canShrink(f('application/pdf')));
  assert.equal(stillTooBig(big), 'That picture is over 5 MB even after shrinking. Try a screenshot of it instead.');
  assert.equal(stillTooBig(1000), null);
  assert.deepEqual(fitWithin(4000, 3000), { width: 2000, height: 1500, scaled: true });
  assert.deepEqual(fitWithin(1200, 900), { width: 1200, height: 900, scaled: false });
  assert.equal(totalProblem([{ size: TOTAL_MAX_BYTES }, { size: 1 }]), 'Together these files are too large to send. Remove one and try again.');
  assert.equal(totalProblem([{ size: 1000 }]), null);
  assert.ok(TOTAL_MAX_BYTES < 25 * 1024 * 1024, 'under the server’s 25 MB request cap');
  assert.ok(ACCEPT.invoice.includes('application/pdf') && !ACCEPT.photos.includes('pdf'));
});

test('what the server says becomes what the page does', () => {
  assert.deepEqual(failureOf(404, { code: 'LINK_NOT_ACTIVE' }), { kind: 'gone', message: 'This link has already been used or has expired. Ask the homeowner for a new one.' });
  assert.equal(failureOf(404, null).kind, 'gone', 'the feature switched off is the same 404');
  const bad = failureOf(400, { code: 'INVALID_RECORD', message: ['Say what was done.'], fields: { workDone: 'Say what was done.' } });
  assert.deepEqual(bad, { kind: 'invalid', fields: { workDone: 'Say what was done.' }, message: 'Say what was done.' });
  assert.equal(failureOf(400, { message: ['property extra should not exist'] }).kind, 'invalid');
  assert.equal(failureOf(413, null).kind, 'large');
  assert.equal(failureOf(429, null).kind, 'busy');
  assert.equal(failureOf(0, null).kind, 'retry');
  assert.equal(failureOf(500, null).message, 'We couldn’t send it. Check your connection and try again. Nothing was lost.');
});

test('after Send: the join link carries name, business, phone and trade, and /join’s own prefill is filled', () => {
  const plumbing = SUMMARY.trades.find((t) => t.name === 'PLUMBING');
  const link = joinLink(GOOD_FORM, plumbing);
  assert.ok(link.startsWith('/join/?'));
  const q = new URLSearchParams(link.split('?')[1]);
  assert.deepEqual(Object.fromEntries(q), { from: 'record', name: 'Ray Diaz', business: 'Diaz Plumbing', phone: '5015550134', trade: 'PLUMBING' });
  assert.ok(!link.includes(GOOD), 'never the link’s token');
  assert.deepEqual(splitName(' Ray  de la  Cruz '), { firstName: 'Ray', lastName: 'de la Cruz' });
  // /join reads nohm/pro-prefill.js from this tab, not the address: the same shape, so it starts filled in.
  const pre = cleanPrefill(joinPrefill(GOOD_FORM, plumbing));
  assert.deepEqual(pre, { firstName: 'Ray', lastName: 'Diaz', phone: '5015550134', email: 'ray@diazplumbing.com', tradeId: 't_plumb', businessName: 'Diaz Plumbing' });
  const form = profileFormFrom(null, null, pre);
  assert.equal(form.businessName, 'Diaz Plumbing');
  assert.equal(form.primaryTradeId, 't_plumb');
  assert.deepEqual(STORE_LINKS, { ios: '/get/?to=ios&from=record', android: '/get/?to=android&from=record' });
  assert.equal(streetOf('412 Maple Ave, Benton, AR'), '412 Maple Ave');
});

test('the wording: the owner’s lines word for word, and never a claim NOHM checked anything', () => {
  assert.equal(COPY.intro, 'The homeowner wants to save this work order to their permanent record. Please fill in the details accurately.');
  assert.equal(COPY.aboutYou, 'Your info will be available to the homeowner for any other issues they may have, so fill in your details so they can use you again.');
  assert.equal(COPY.repeat, '68% of homeowners say they’d hire the same company again.');
  assert.match(COPY.repeatSource, /1,040 U\.S\. homeowners, 2025/);
  assert.equal(COPY.invite, 'Interested in becoming a NOHM contractor? Download the app today.');
  assert.equal(COPY.sent, 'Sent. It’s on the home’s record.');
  assert.equal(COPY.gone, 'This link has already been used or has expired. Ask the homeowner for a new one.');
  assert.ok(COPY.shared.includes('Entered by the contractor. Not checked by NOHM.'));
  assert.ok(COPY.shared.includes('shared with this homeowner only'));
  assert.ok(APP.includes('No thanks, I’m done') && APP.includes('or join on the web'));
  assert.ok(APP.includes('This link has already been used or has expired.') && APP.includes('Ask the homeowner for a new one.'));
  for (const src of [APP, LIB, HTML]) {
    const words = src.replace(/Not checked by NOHM/g, '');
    for (const banned of [/verif/i, /guarantee/i, /\bcertif/i, /\bvetted\b/i, /checked by NOHM/i, /NOHM (has )?checked/i, /background check/i]) assert.ok(!banned.test(words), `${banned} must not be on /record`);
  }
});

test('the page: noindex, no referrer, the bar, the type tokens, the badges, no innerHTML', () => {
  assert.match(HTML, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.match(HTML, /<meta name="referrer" content="no-referrer" \/>/);
  assert.ok(!/rel="canonical"/.test(HTML) && !/og:/.test(HTML), 'a noindex page carries no canonical or share tags');
  assert.match(HTML, /<header class="bar"><a href="\/">NOHM<\/a><\/header>/);
  assert.match(HTML, /<meta name="theme-color" content="#ffffff" \/>/);
  assert.ok(HTML.indexOf('/type.css') < HTML.indexOf('/bar.css'), 'type.css first');
  for (const f of ['/store-cta.css', '/record/record.css', '/book/config.js', '/menu.js', '/record/app.js', '/favicon.ico']) assert.ok(HTML.includes(f), f);
  assert.ok(!/innerHTML|insertAdjacentHTML|document\.write/.test(APP), 'elements and textContent only');
  assert.ok(APP.includes('store-badge--app-store') && APP.includes('store-badge--google-play'), 'downloads are the store badges');
  assert.ok(!/Download Now|Get the app|'Get NOHM'/.test(APP), 'never a text download button');
  const css = read('record/record.css');
  assert.ok(!/font-family:(?!\s*var\()/.test(css), 'fonts from type.css tokens only');
  const colors = new Set((css.match(/#[0-9a-f]{3,6}\b/gi) || []).map((c) => c.toLowerCase()));
  for (const c of colors) assert.ok(['#fff', '#171a20', '#393c41', '#6e6e73', '#356ca3', '#d0d1d2', '#e6e7e9'].includes(c), `${c} is not in the site's palette`);
  assert.ok(!read('sitemap.xml').includes('/record/'), 'never in the sitemap');
});

test('free text asks the phone to spell-check; names capitalize by word', () => {
  assert.match(APP, /h\('textarea', \{[^}]*spellcheck: true[^}]*autocapitalize: 'sentences'[^}]*autocorrect: 'on'/);
  assert.match(APP, /input\('contractorName'[^)]*autocapitalize: 'words'/);
  assert.match(APP, /input\('businessName'[^)]*autocapitalize: 'words'/);
});
