// /free-landlord-documents: no account and no field but the state on the page
// (the agreement is agree.test.mjs), only documents that exist, the honest lines, and the ad slots' rules.
//   Run: node --test tools/docs/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, refreshedLine } from '../seo/build.mjs';
import { withStatus } from './server-status.mjs';
import { footProblems } from './check-pdfs.mjs';
import { execFileSync } from 'node:child_process';
import { lawCheckGaps, logProblems } from './law-check.mjs';
import { SPONSORS, AD_SLOTS_ON } from '../../public/free-landlord-documents/sponsors.js';
import { SLOTS, LABEL, today, sponsorProblems, sponsorFor, fillSlots } from '../../public/free-landlord-documents/lib/slots.js';

const PUBLIC = new URL('../../public/', import.meta.url);
const DIR = 'free-landlord-documents/';
const read = (p) => fs.readFileSync(new URL(p, PUBLIC), 'utf8');
const json = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const statutes = json('statutes.json');
const LIST = json('documents.json');
// The server's documents, and the ones a state has: only those are listed.
const SERVER = LIST.documents.filter((d) => d.kind === 'pdf');
const DOCS = SERVER.map((d) => d.slug).filter((d) => statutes.some((x) => x.pdf && x.document === d));
const APP_ONLY = LIST.documents.filter((d) => d.kind === 'app');
const pdfCount = (d) => statutes.filter((x) => x.pdf && x.document === d).length;
const hub = read(`${DIR}index.html`);
const single = DOCS.map((d) => [d, read(`${DIR}${d}/index.html`)]);
const ads = read(`${DIR}advertise/index.html`);
const all = [['hub', hub], ...single, ['advertise', ads]];

test('no form on the page, no field but the state, and one file that talks to a server', () => {
  for (const [n, p] of all) {
    assert.doesNotMatch(p, /<form|<input|<textarea|<dialog/i, n);
    assert.doesNotMatch(p, /to continue|enter your (email|phone|cell)/i, n);
  }
  for (const f of ['page.js', 'lib/picker.js', 'lib/states.js', 'lib/slots.js', 'lib/terms.js']) {
    assert.doesNotMatch(read(DIR + f), /fetch\(|XMLHttpRequest|sendBeacon|sessionStorage|\bcookie|innerHTML|["'`]https?:/, f);
  }
});

const dates = JSON.parse(read(`${DIR}refreshed.json`));

test('the month the pages say is the month in refreshed.json, and only what was done', () => {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const month = (day) => { assert.match(day, /^\d{4}-\d{2}-\d{2}$/); return `${MONTHS[day.slice(5, 7) - 1]} ${day.slice(0, 4)}`; };
  const only = (d) => `Refreshed every month from NOHM’s current forms. Last refreshed ${month(d.date)}.`;
  const both = (d) => `Rebuilt every month from NOHM’s current forms, and checked each month for state law changes. Last checked ${month(d.lastLawCheck)}.`;
  assert.equal(refreshedLine({ date: '2027-02-01', lastLawCheck: null }), 'Refreshed every month from NOHM’s current forms. Last refreshed February 2027.');
  assert.equal(refreshedLine({ date: '2027-02-28', lastLawCheck: '2027-02-01' }), both({ lastLawCheck: '2027-02-01' }));
  for (const [n, p] of [['hub', hub], ...single]) {
    assert.ok(p.includes(`<p class="refreshed">${(dates.lastLawCheck ? both : only)(dates).replace(/’/g, '&rsquo;')}</p>`), n);
    assert.ok(p.includes(`"dateModified":"${dates.date}"`), n);
    assert.doesNotMatch(p.replace(/<[^>]+>/g, ' '), /up to date|up-to-date|legally (checked|reviewed|approved)|always current/i, n);
    if (!dates.lastLawCheck) assert.doesNotMatch(p, /checked each month|Last checked/, n);
  }
});

test('a law check is claimed only when the log has every state and every law cited, in the month before it', () => {
  assert.deepEqual(lawCheckGaps(statutes, [], '2027-01-05').length > 200, true);
  const some = [{ state: 'AR', document: 'notice-of-entry', citations: ['§ 1', '§ 2'] }, { state: 'TX', document: 'notice-of-entry', citations: [] }];
  const row = { date: '2027-01-04', source: 'https://arkleg.example/', changed: '', confidence: 'high', action: 'none' };
  const full = [{ ...row, state: 'AR', citation: ['§ 1', '§ 2'] }, { ...row, state: 'AR', citation: null }, { ...row, state: 'TX', citation: null }];
  assert.deepEqual(lawCheckGaps(some, full, '2027-01-05'), []);
  assert.deepEqual(lawCheckGaps(some, [{ ...row, state: 'AR', citation: '§ 1' }], '2027-01-05'), ['AR: new laws', 'AR: § 2', 'TX: new laws']);
  assert.deepEqual(lawCheckGaps(some, full, '2027-03-05').length, 4);
  const log = json('law-check-log.json');
  for (const x of log) assert.deepEqual(logProblems(x), [], JSON.stringify(x));
  if (dates.lastLawCheck) assert.deepEqual(lawCheckGaps(statutes, log, dates.lastLawCheck), []);
});

test('statutes.json: a row for every one of the server’s documents in every state, and the forms made only in the app', () => {
  const states = [...new Set(statutes.map((x) => x.state))];
  assert.equal(states.length, 51);
  assert.equal(SERVER.length, 16);
  for (const d of SERVER) {
    const rows = statutes.filter((x) => x.document === d.slug);
    assert.deepEqual(rows.map((x) => x.state), states, d.slug);
    for (const x of rows) {
      // Given out: its version and a print of its words. Held: the server's reason.
      assert.equal(/^[0-9a-f]{12}$/.test(x.words ?? ''), x.pdf, `${x.state} ${d.slug}`);
      assert.equal(typeof x.reason === 'string' && x.reason.length > 0, !x.pdf, `${x.state} ${d.slug}`);
      if (x.pdf) assert.match(x.version, new RegExp(`^US(-${x.state})?/[A-Z_]+(-GENERAL)?@\\d{4}-\\d{2}-\\d{2}$`));
      assert.ok(Array.isArray(x.citations) && Array.isArray(x.sources));
      // The app's own form of that kind, where the catalog has one.
      assert.equal(Boolean(x.form), Boolean(d.type), `${x.state} ${d.slug}`);
    }
  }
  for (const x of statutes.filter((y) => y.form)) assert.match(x.version, new RegExp(`^US-${x.state}/[A-Z_]+@\\d{4}-\\d{2}-\\d{2}$`));
  for (const d of APP_ONLY) assert.ok(statutes.filter((x) => x.document === d.slug && !x.pdf && x.form).length >= 50, d.slug);
  assert.equal(new Set(statutes.map((x) => x.document)).size, SERVER.length + APP_ONLY.length);
  assert.deepEqual(statutes.find((x) => x.state === 'AR' && x.document === 'notice-of-entry').citations, ['Ark. Code Ann. § 18-17-602']);
  // Printed in Ohio's sentence, and not in the form's own list.
  assert.ok(statutes.find((x) => x.state === 'OH' && x.document === 'notice-of-entry').citations.includes('Ohio Rev. Code § 5321.05(B)'));
  // A paper that is the same in every state says so in its version.
  assert.match(statutes.find((x) => x.state === 'TX' && x.document === 'pet-addendum').version, /^US\/PET_ADDENDUM@/);
});

// With a nohm-backend checkout (NOHM_BACKEND=<path>): the server's own answer,
// for all 16 documents and 51 states. tools/docs/refresh.mjs sets it.
test('every row is what the server’s publicDocumentOr says', { skip: !process.env.NOHM_BACKEND && 'no NOHM_BACKEND checkout' }, () => {
  const ASK = `const path = require('path'); const B = process.argv[1];
require(path.join(B, 'node_modules/ts-node')).register({ transpileOnly: true, cwd: B, projectSearchDir: B });
const f = path.join(B, 'src/modules/legal-forms');
const { statesIndex } = require(path.join(f, 'forms/catalog.ts'));
const { PUBLIC_DOCUMENT_IDS, publicDocumentOr } = require(path.join(f, 'public-documents/public-documents.ts'));
const { PUBLIC_DOCUMENTS, PUBLIC_DOCUMENT_GROUPS } = require(path.join(f, 'public-documents/document-list.ts'));
const status = { ...require(path.join(f, 'blank-forms.status.ts')).BLANK_FORMS_STATUS, holds: [] };
const out = { groups: PUBLIC_DOCUMENT_GROUPS, list: PUBLIC_DOCUMENTS.map((d) => [d.id, d.group]), rows: [] };
for (const s of statesIndex()) for (const id of PUBLIC_DOCUMENT_IDS) { const d = publicDocumentOr(id, s.code, status); out.rows.push([s.code, id, d.held ? d.reason : d.version]); }
process.stdout.write(JSON.stringify(out));`;
  const said = JSON.parse(execFileSync(process.execPath, ['-e', ASK, process.env.NOHM_BACKEND], { encoding: 'utf8', maxBuffer: 1 << 26 }));
  assert.deepEqual(LIST.groups, said.groups);
  assert.deepEqual(SERVER.map((d) => [d.slug, d.group]), said.list);
  assert.equal(said.rows.length, 16 * 51);
  for (const [state, id, word] of said.rows) {
    const x = statutes.find((y) => y.state === state && y.document === id);
    assert.equal(x.pdf ? x.version : x.reason, word, `${state} ${id}`);
  }
});

test('the lines at the foot of a paper: all three on every page, the instructions first', () => {
  const stamp = 'Downloaded from NOHM by Sample Landlord on December 30, 2026, under NOHM’s document terms (nohm.app/terms). Form refreshed December 2026.\nCurrent version at freelandlorddocuments.com.';
  const note = 'General template, not legal advice. The landlord fills it in, checks state and local rules, delivers it and uses it at their own risk. NOHM does not send or serve it.';
  const foot = (place, a = stamp, b = note) => `The paper.\nNOHM FORM AR-ENTRY · REV. 11/2026 ${place}\n${a}\n${b}`;
  assert.deepEqual(footProblems([foot('INSTRUCTIONS'), foot('PAGE 1 OF 2'), foot('PAGE 2 OF 2')]), []);
  assert.deepEqual(footProblems([foot('INSTRUCTIONS'), foot('PAGE 1 OF 1', stamp.replace('Form refreshed December 2026.', 'Form refreshed January 2027. Law check: January 2027.'))]), []);
  // A line missing, on any page, is a problem.
  assert.match(footProblems([foot('INSTRUCTIONS'), foot('PAGE 1 OF 1', stamp, '')]).join(), /page 2: "General template/);
  assert.match(footProblems([foot('INSTRUCTIONS', 'Under NOHM’s document terms (nohm.app/terms).'), foot('PAGE 1 OF 1')]).join(), /page 1: .*Downloaded from NOHM/);
  assert.match(footProblems([foot('INSTRUCTIONS'), 'The paper.']).join(), /page 2: the form's number and the page are missing/);
  assert.match(footProblems([foot('INSTRUCTIONS'), foot('PAGE 1 OF 2')]).join(), /page 2: "PAGE 1 OF 2" is not its place/);
  assert.match(footProblems([foot('PAGE 1 OF 1'), foot('INSTRUCTIONS')]).join(), /is not its place/);
  assert.match(footProblems([foot('INSTRUCTIONS')]).join(), /no page of the form/);
  // The old paper's words are not the new one's.
  assert.ok(footProblems([foot('INSTRUCTIONS'), foot('PAGE 1 OF 1', stamp, 'General template, not legal advice. Fill it in, check it against your own state and local rules, and send it yourself. NOHM doesn’t send or serve it.')]).length);
});

test('the hub: the owner’s five groups in his order, each document in its group, none that no state has', () => {
  const sec = hub.slice(hub.indexOf('aria-label="The documents"'), hub.indexOf('class="honest"'));
  const groups = sec.split('<h2 class="docs__group">').slice(1).map((g) => [g.slice(0, g.indexOf('</h2>')).replace('&amp;', '&'), [...g.matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1])]);
  assert.deepEqual(groups.map((g) => g[0]), ['Screening and onboarding', 'Leases and core agreements', 'Addendums and disclosures', 'Routine management and notices', 'Violations, evictions and move-out']);
  const listed = LIST.documents.filter((d) => d.kind === 'app' || DOCS.includes(d.slug));
  assert.deepEqual(groups, LIST.groups.map((g) => [g, listed.filter((d) => d.group === g).map((d) => d.name)]));
  // The two made only in the app come last.
  assert.deepEqual(groups[4][1].slice(-2), ['Notice to end a tenancy', 'Abandoned property notice']);
  for (const d of SERVER) assert.equal(hub.includes(`data-doc="${d.slug}"`), pdfCount(d.slug) > 0, d.slug);
  assert.equal(pdfCount('short-term-agreement'), 0);
  assert.doesNotMatch(hub, /[Ss]hort-term/);
  assert.match(hub, /<title>Free Landlord Forms &amp; Documents \| All 50 States \| NOHM<\/title>/);
  assert.match(hub, /<meta name="description" content="Find landlord forms, notices and checklists for all 50 states\. Download available free fillable PDFs or create documents in NOHM\." \/>/);
  assert.match(hub, /<h1>Free landlord documents\.<\/h1>/);
  // The app's catalog has a kind of form for every card that says "Made in the app".
  const build_ = fs.readFileSync(new URL('../seo/build.mjs', import.meta.url), 'utf8');
  for (const d of LIST.documents.filter((x) => x.type)) assert.ok(build_.includes(`{ slug: '${d.type}', keys:`), d.type);
  for (const d of APP_ONLY) assert.ok(d.type, d.slug);
});

test('every listed document has its own page, in the sitemap, with a plain title', () => {
  const titles = new Set();
  for (const [d, p] of single) {
    const info = LIST.documents.find((x) => x.slug === d);
    const title = p.match(/<title>([^<]+)<\/title>/)[1].replace(/&amp;/g, '&');
    assert.equal(title, info.title);
    assert.ok(title.length <= 60 && /^Free .* PDF( by State| for Rentals)? \| NOHM$/.test(title), title);
    titles.add(title);
    assert.ok(read('sitemap.xml').includes(`<loc>https://nohm.app/${DIR}${d}/</loc>`), d);
    assert.equal([...p.matchAll(/<tr data-state="/g)].length, 51, d);
    assert.equal([...p.matchAll(/class="get"/g)].length, pdfCount(d), d);
    const same = statutes.filter((x) => x.pdf && x.document === d).every((x) => x.version.startsWith('US/'));
    assert.equal(p.includes('>The same form in all the states.</p>'), same, d);
    assert.equal(/ by State \| NOHM$/.test(title), !same, d);
    if (info.type) {
      assert.match(p, /<h2>This document is in the NOHM app\.<\/h2>/, d);
      assert.match(p, /<th scope="col">When to use it<\/th>/, d);
    } else {
      // Nothing about a state's rules, no link to them, and not said to be in the app.
      assert.doesNotMatch(p, /What to know|When to use it|class="rules"|\/landlords\/forms\/[a-z-]+\/[a-z]|in the NOHM app|In the NOHM app|Made in the/, d);
      assert.match(p, /<h2>Got rentals\? NOHM it\.<\/h2>\s*<p>Add your rentals\. We&rsquo;re excited to have you\.<\/p>/, d);
    }
    const waiting = [...p.matchAll(/<td>Being confirmed<\/td>/g)].length;
    assert.equal(waiting, info.type ? 0 : 51 - pdfCount(d), d);
  }
  assert.equal(titles.size, single.length);
  // Every state has a lease (the general one where the state's rules aren't confirmed twice).
  assert.ok(pdfCount('fixed-term-lease') === 51 && single.find(([d]) => d === 'fixed-term-lease')[1].includes('<tr data-state="arkansas" data-when="Being confirmed."><th scope="row">Arkansas</th><td>Being confirmed</td></tr>') === !statutes.find((x) => x.state === 'AR' && x.document === 'fixed-term-lease').pdf);
});

test('a hold takes that state’s blank form off the pages, and nothing else', () => {
  const holds = json('holds.json');
  const codes = [...hub.matchAll(/<option value="([a-z-]+)" data-code/g)].map((m) => m[1]);
  for (const h of holds) {
    assert.deepEqual(Object.keys(h).sort(), ['document', 'reason', 'since', 'state']);
    assert.ok(codes.includes(h.state) && DOCS.includes(h.document) && h.reason && /^\d{4}-\d{2}-\d{2}$/.test(h.since), JSON.stringify(h));
  }
  const out = build(AD_SLOTS_ON, [{ state: 'arkansas', document: 'notice-of-entry', reason: 'Internal words', since: '2027-01-05' }]);
  build(); // the holds as they are again
  const at = (p) => out.get(fileURLToPath(new URL(`${DIR}${p}index.html`, PUBLIC)));
  assert.match(at(''), /<li data-kind="pdf" data-missing="[a-z -]*" data-held="arkansas"><article class="doc doc--file"><h3>Notice of entry</);
  assert.equal([...at('').matchAll(/data-held="arkansas"/g)].length, 2); // the card and its button
  const doc = at('notice-of-entry/');
  assert.doesNotMatch(doc, /data-file="notice-of-entry\/arkansas"|Internal words/);
  assert.match(doc, /<tr data-state="arkansas" data-when="Being updated\."><th scope="row">Arkansas<\/th>.*<td>Being updated<\/td><\/tr>/);
  assert.equal([...doc.matchAll(/class="get"/g)].length, pdfCount('notice-of-entry') - 1);
  assert.equal([...doc.matchAll(/<tr data-state="/g)].length, 51);
  assert.doesNotMatch(at('move-in-checklist/'), /data-held|Being updated/);
});

test('no file on this site: every download asks the server, for exactly the states it has', () => {
  const found = fs.readdirSync(new URL(DIR, PUBLIC), { recursive: true }).filter((f) => /\.pdf$/i.test(f));
  assert.deepEqual(found, [], 'a PDF here opens without agreeing');
  for (const [n, p] of all) assert.doesNotMatch(p, /\.pdf["?#]|<a[^>]* download/, n);
  for (const f of ['page.js', 'lib/agree.js', 'lib/terms.js', 'lib/server.js']) assert.doesNotMatch(read(DIR + f), /\.pdf\b/, f);
  assert.doesNotMatch(read('sitemap.xml'), /\.pdf|free-landlord-documents\/files/);
  const holds = json('holds.json');
  for (const [d, p] of single) {
    const states = [...p.matchAll(/<option value="([a-z-]+)" data-code="([A-Z]{2})">/g)].map((m) => [m[1], m[2]]);
    assert.equal(states.length, 51);
    const has = states.filter(([slug, code]) => statutes.some((x) => x.pdf && x.document === d && x.state === code) && !holds.some((h) => h.document === d && h.state === slug)).map(([slug]) => slug);
    assert.deepEqual([...p.matchAll(/<button type="button" class="get" data-file="([^"]+)"/g)].map((m) => m[1]), has.map((slug) => `${d}/${slug}`), d);
    // The states the script sends to the app instead are exactly the others.
    const missing = [...p.match(/data-missing="([^"]*)"/)[1].split(' '), ...(p.match(/data-wait="([^"]*)"/)?.[1].split(' ') ?? []), ...(p.match(/data-held="([^"]*)"/)?.[1].split(' ') ?? [])].filter(Boolean).sort();
    assert.deepEqual(missing, states.map(([slug]) => slug).filter((slug) => !has.includes(slug)).sort(), d);
  }
});

test('the server is told the date, the law check and the holds, and nothing that isn’t one', () => {
  const file = `export interface X {}\n\nexport const BLANK_FORMS_STATUS: BlankFormsStatus = {\n  refreshed: '2026-12-31',\n  lastLawCheck: null,\n  holds: [],\n};\n`;
  assert.equal(withStatus(file, { date: '2026-12-31', lastLawCheck: null }, []), file);
  const told = withStatus(file, { date: '2027-02-01', lastLawCheck: '2027-02-02' }, [{ state: 'new-york', document: 'notice-of-entry', reason: 'Internal', since: '2027-02-02' }]);
  assert.match(told, /refreshed: '2027-02-01',\n  lastLawCheck: '2027-02-02',\n  holds: \[\n    \{ state: 'new-york', document: 'notice-of-entry' \},\n  \],\n\};\n$/);
  assert.doesNotMatch(told, /Internal/);
  assert.equal(withStatus(told, { date: '2026-12-31', lastLawCheck: null }, []), file);
  assert.throws(() => withStatus(file, { date: "'; x", lastLawCheck: null }, []));
  assert.throws(() => withStatus('something else', { date: '2027-02-01', lastLawCheck: null }, []));
});

test('the honest lines, and none of the words the site never uses', () => {
  for (const [n, p] of [['hub', hub], ...single]) {
    assert.match(p, /general templates, not legal advice\. You fill them in, check them against your own state and local rules, and send them yourself\. NOHM doesn&rsquo;t send or serve them\./, n);
    assert.match(p, /<a class="btn" href="\/join\/landlord\/\?from=free-docs">Sign up free<\/a>\s*<p class="price-line">Free to add your rentals\. Rent collection <span data-rental="plan">\$7\.99<\/span>\/mo, first 7 days free\.<\/p>/, n);
    assert.equal([...p.matchAll(/class="btn"/g)].length, 1, `${n}: one blue button`);
  }
  // The leases are here now, and only the state notices and checklists are said to be in the app.
  assert.doesNotMatch(hub, /write leases|Looking for a lease|All of these documents/);
  assert.match(hub, /<h2>The state notices and checklists here are in the NOHM app too\.<\/h2>\s*<p>Add your rentals and NOHM fills them in for you from the lease: the names, the address, the rent and the dates\. We&rsquo;re excited to have you\.<\/p>/);
  // True of each one: a notice or checklist with a state's own version is a kind of form in the app's catalog.
  // (The adverse action notice is the same federal paper everywhere, and the catalog has none.)
  for (const d of LIST.documents.filter((x) => /notice|checklist/i.test(x.name) && (x.kind === 'app' || DOCS.includes(x.slug)))) {
    const own = d.kind === 'app' || statutes.some((x) => x.pdf && x.document === d.slug && !x.version.startsWith('US/'));
    assert.equal(Boolean(d.type), own, d.slug);
  }
  for (const [n, p] of [['hub', hub], ...single]) assert.doesNotMatch(p.replace(/<[^>]+>/g, ' '), /\b(official|verified|compliant|valid|guaranteed?|legally reviewed|up to date)\b/i, n);
  for (const [n, p] of all) {
    const words = p.slice(p.indexOf('<main>'), p.indexOf('</main>')).replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(words, /—|&mdash;|!|lawyer|attorney|free forever|always free|free for good|verif|income|cheapest|#1/i, n);
  }
  // No traffic numbers and no price nobody set.
  assert.doesNotMatch(ads.replace(/<[^>]+>/g, ' '), /visitors|views|impressions|per month|\d+%|\$\d/i);
});

// ── The ad slots ──
const good = { slot: 'card', name: 'Pretend Paint Co.', image: '/free-landlord-documents/sponsors/pretend.png', link: 'https://www.example.com/', alt: 'Paint', start: '2027-01-01', end: '2027-01-31' };

test('a sponsor shows only from its first day to its last, in Central time', () => {
  assert.equal(sponsorFor([good], 'card', '2026-12-31'), null);
  assert.equal(sponsorFor([good], 'card', '2027-01-01'), good);
  assert.equal(sponsorFor([good], 'card', '2027-01-31'), good);
  assert.equal(sponsorFor([good], 'card', '2027-02-01'), null);
  assert.equal(sponsorFor([good], 'banner', '2027-01-10'), null);
  assert.equal(today(new Date('2027-01-01T05:59:00Z')), '2026-12-31');
  assert.equal(today(new Date('2027-01-01T06:00:00Z')), '2027-01-01');
});

test('a remote picture, a script, a bad link or a missing field is never shown', () => {
  assert.deepEqual(sponsorProblems(good), []);
  for (const bad of [
    { image: 'https://ads.example.com/a.png' }, { image: '//ads.example.com/a.png' }, { image: 'data:image/png;base64,AA' },
    { image: '/free-landlord-documents/sponsors/../a.png' }, { image: '/free-landlord-documents/sponsors/a.js' }, { image: '/free-landlord-documents/sponsors/a.svg' },
    { link: 'javascript:alert(1)' }, { link: 'http://example.com/' }, { name: '' }, { alt: '' }, { start: '' }, { end: 'soon' }, { end: '2026-01-01' }, { slot: 'popup' },
  ]) {
    assert.ok(sponsorProblems({ ...good, ...bad }).length, JSON.stringify(bad));
    assert.equal(sponsorFor([{ ...good, ...bad }], 'card', '2027-01-10'), null, JSON.stringify(bad));
  }
});

// Just enough of an element for lib/slots.js.
function el() {
  const at = {}, parts = {}, classes = new Set();
  return { at, parts, classes, kids: null, textContent: '',
    setAttribute: (k, v) => { at[k] = v; }, getAttribute: (k) => at[k], classList: { add: (c) => classes.add(c) },
    querySelector: (q) => (parts[q] ??= el()), replaceChildren(...k) { this.kids = k; } };
}
const fakeDoc = { createElement: (tag) => Object.assign(el(), { tag }) };
const boardOf = (slot) => { const b = el(); b.setAttribute('data-slot', slot); return b; };

test('a sold board says "Sponsored" and links as an ad; an empty one is left as built', () => {
  const sold = boardOf('card'), empty = boardOf('banner');
  fillSlots({ querySelectorAll: () => [sold, empty] }, [good], '2027-01-10', fakeDoc);
  assert.equal(sold.parts['.board__label'].textContent, 'Sponsored');
  assert.equal(LABEL, 'Sponsored');
  assert.equal(sold.at.rel, 'sponsored noopener');
  assert.equal(sold.at.href, good.link);
  assert.match(sold.at['aria-label'], /^Sponsored: Pretend Paint Co\./);
  assert.deepEqual(sold.parts['.board__face'].kids.map((k) => [k.tag, k.at.src]), [['img', good.image]]);
  assert.deepEqual(empty.at, { 'data-slot': 'banner' });
  assert.deepEqual(empty.parts, {});
});

// The pages with the boards switched on or off (AD_SLOTS_ON, sponsors.js),
// whichever way the switch is now.
const built = (on) => {
  const out = build(on);
  const at = (p) => out.get(fileURLToPath(new URL(`${DIR}${p}index.html`, PUBLIC)));
  return { hub: at(''), single: DOCS.map((d) => [d, at(`${d}/`)]), ads: at('advertise/') };
};

test('switched off: no billboard and no sponsor line on the documents pages, one quiet link on the hub', () => {
  const { hub, single, ads } = built(false);
  for (const [n, p] of [['hub', hub], ...single]) assert.doesNotMatch(p.replaceAll('?from=free-docs-billboard', ''), /class="board|data-slot|docs__ad|YOUR AD HERE|Sponsor|billboard/i, n);
  assert.equal([...hub.matchAll(/href="\/free-landlord-documents\/advertise\/"/g)].length, 1);
  assert.ok(hub.indexOf('>Advertise here</a>') > hub.indexOf('Sign up free'));
  for (const [n, p] of single) assert.doesNotMatch(p, /advertise\//, n);
  // The Advertise page is still the size guide, and claims no spot is showing.
  assert.equal([...ads.matchAll(/class="board board--/g)].length, 3);
  assert.match(ads, /Ad space opens soon\. Tell us you&rsquo;re interested\./);
  assert.doesNotMatch(ads, /There are three billboards|could be yours|Ask for a spot/);
});

test('the site is built the way the switch says', () => {
  const want = built(AD_SLOTS_ON);
  assert.equal(hub, want.hub);
  assert.equal(ads, want.ads);
  assert.doesNotMatch(read('menu.js'), /advertise/);
});

test('switched on: empty billboards that lead to the Advertise page', () => {
  const { hub, single, ads } = built(true);
  const slots = (p) => [...p.matchAll(/<a class="board[^"]*" data-slot="([a-z]+)" href="([^"]+)" aria-label="([^"]+)">(.*?)<\/a>/g)];
  const check = (n, p, want) => {
    const found = slots(p);
    assert.deepEqual(found.map((m) => m[1]), want, n);
    for (const m of found) {
      assert.ok(SLOTS.includes(m[1]));
      assert.equal(m[2], '/free-landlord-documents/advertise/');
      assert.equal(m[3], 'Ad space available: advertise here');
      assert.match(m[4], /<b>YOUR AD HERE<\/b><span>Reach landlords on this page<\/span>/);
      assert.doesNotMatch(m[4], /<img|Sponsored/);
    }
  };
  check('hub', hub, ['card', 'banner']);
  for (const [n, p] of single) check(n, p, ['page']);
  // The card comes right after the fourth document.
  assert.equal([...hub.slice(0, hub.indexOf('data-slot="card"')).matchAll(/<article class="doc/g)].length, 4);
  assert.match(ads, /href="mailto:admin@nohm\.app/);
  assert.match(ads, /doesn&rsquo;t check or endorse sponsors[^<]*nothing about choosing tenants/);
});

test('NOHM’s own ad: only with its switch, only while sponsor space is off, and called ours', () => {
  const at = (out, p) => out.get(fileURLToPath(new URL(`${DIR}${p}index.html`, PUBLIC)));
  const paths = ['', ...DOCS.map((d) => `${d}/`)];
  const on = build(false, [], true), off = build(false, [], false), sold = build(true, [], true);
  build();
  for (const p of paths) {
    const page = at(on, p);
    const ad = page.match(/<a class="house house--(wide|small)" href="([^"]+)">(.*?)<\/a>/s);
    assert.equal([...page.matchAll(/class="house /g)].length, 1, p);
    assert.equal(ad[1], p ? 'small' : 'wide');
    assert.equal(ad[2], '/join/landlord/?from=free-docs-billboard');
    assert.match(ad[3], /<span class="house__from">From NOHM<\/span>/);
    const words = ad[3].replace(/<[^>]+>/g, '');
    assert.match(words, /Get more of your life back\..*Imagine your rentals handled from the palm of your hand, with fewer calls, fewer trips/s);
    // Nothing promised, and nothing that argues with "Sign up free" further down.
    assert.doesNotMatch(words, /sponsor|free|!|★|—|\d+ ?%|no calls|no trips|without calls|top performer/i);
    // The price: from pricing.js, for collecting rent, the founding line right under it.
    if (p) assert.doesNotMatch(words, /\$/, p);
    else assert.match(ad[3], /<span class="house__price">[^<]*<span data-rental="plan">\$7\.99<\/span>&nbsp;a&nbsp;month to collect rent, for as many rentals as you have\.<\/span> <span class="house__fine">Founding price: join before <span data-rental-date="regularFrom">March 20, 2027<\/span> and keep <span data-rental="plan">\$7\.99<\/span>\/mo for 24&nbsp;months\. Then <span data-rental="regular">\$14\.99<\/span>\/mo\.<\/span>/);
    // The slim bar, straight under the header.
    const bar = page.match(/<\/header>\n  <aside class="housebar" aria-label="From NOHM"><a href="\/join\/landlord\/\?from=free-docs-bar">(.*?)<\/a><\/aside>\n  <main>/);
    assert.ok(bar, p);
    assert.doesNotMatch(bar[1], /free|\$|!/i);
    for (const [, src] of ad[3].matchAll(/src="([^"]+)"/g)) assert.ok(src.startsWith('/') && !src.startsWith('//') && fs.existsSync(new URL(`.${src}`, PUBLIC)), src);
    assert.doesNotMatch(page, /class="board|data-slot/, 'no sponsor board with it');
    // Never back to back with the block about the app.
    assert.ok((page.slice(page.indexOf('class="house '), page.indexOf('wrap inapp')).match(/<section/g) || []).length >= 2, p);
    assert.doesNotMatch(at(off, p), /class="house|From NOHM/, p);
    assert.doesNotMatch(at(sold, p), /class="house|From NOHM/, p);
  }
  assert.equal(at(on, 'notice-of-entry/').includes('<img src="/img/app/'), false);
  // Those pages, each document's state pages, and nowhere else.
  const statePage = (n) => /free-landlord-documents\/[a-z-]+\/[a-z-]+\/index\.html$/.test(n);
  for (const [n, html] of on) assert.equal(/class="housebar"/.test(html), statePage(n) || paths.some((p) => n === fileURLToPath(new URL(`${DIR}${p}index.html`, PUBLIC))), n);
  for (const [n, html] of off) if (statePage(n)) assert.doesNotMatch(html, /class="house|From NOHM/, n);
  assert.doesNotMatch(at(on, 'advertise/'), /class="house/);
});

test('no script or picture on these pages comes from another site', () => {
  for (const [n, p] of all) assert.doesNotMatch(p, /<(script|img|iframe|source)[^>]* src="(https?:)?\/\//i, n);
  assert.match(read(`${DIR}docs.css`), /prefers-reduced-motion: reduce\) \{ \.board__face::before \{ animation: none/);
});

test('every sponsor in the data file can be shown, and its picture is there', () => {
  for (const s of SPONSORS) {
    assert.deepEqual(sponsorProblems(s), [], s.name);
    assert.ok(fs.existsSync(new URL(`.${s.image}`, PUBLIC)), `${s.name}: ${s.image}`);
  }
});

test('a state’s own page: one for every state-specific paper given out, fixed to that state, in the sitemap', () => {
  const slugOf = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const names = new Map([...hub.matchAll(/<option value="([^"]+)" data-code="([A-Z]{2})">/g)].map((m) => [m[2], m[1]]));
  const rows = statutes.filter((x) => x.pdf && !x.version.startsWith('US/'));
  assert.equal(rows.length, 356);
  const sitemap = read('sitemap.xml');
  for (const x of rows) {
    const url = `${DIR}${x.document}/${names.get(x.state)}/`;
    const page = read(`${url}index.html`);
    assert.match(page, new RegExp(`<select id="state" data-fix="${names.get(x.state)}" data-page="/${DIR}${x.document}/">`), url);
    assert.match(page, new RegExp(`<link rel="canonical" href="https://nohm.app/${url}" />`), url);
    assert.match(page, /<title>Free [^<]+ PDF \| NOHM<\/title>/, url);
    assert.ok(sitemap.includes(`<loc>https://nohm.app/${url}</loc>`), url);
    for (const c of x.citations.flatMap((c) => c.split(/;\s*/))) assert.ok(page.includes(c.replace(/&/g, '&amp;')), `${url}: ${c}`);
    // NOHM's own words (the state's notes below are quoted from the forms pages).
    assert.doesNotMatch(page.slice(0, page.indexOf('id="states"')), /official|verified|compliant|guarantee|always free|free forever|—/i, url);
  }
  // A paper that is the same in every state has no state pages.
  assert.equal(fs.existsSync(new URL(`${DIR}rental-application/arkansas/index.html`, PUBLIC)), false);
});
