// The agreement before a first download on /free-landlord-documents: its
// words, what is typed, what is kept, and that every way to a PDF goes through
// it. //   Run: node --test tools/docs/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as T from '../../public/free-landlord-documents/lib/terms.js';

const PUBLIC = new URL('../../public/', import.meta.url);
const DIR = 'free-landlord-documents/';
const read = (p) => fs.readFileSync(new URL(p, PUBLIC), 'utf8');
const print = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const hubPage = read(`${DIR}index.html`);
const PAGES = ['', ...[...hubPage.matchAll(/data-doc="([a-z-]+)"/g)].map((m) => `${m[1]}/`)].map((p) => read(`${DIR}${p}index.html`));
const agree = read(`${DIR}lib/agree.js`), page = read(`${DIR}page.js`), server = read(`${DIR}lib/server.js`);

test('the words: own risk, no legal advice, and the ones the site never uses are not there', () => {
  assert.match(T.AGREE, /at your own risk, that you are responsible for what you serve and file, and you agree not to hold NOHM/);
  assert.match(T.DISCLOSURE, /we may email you about NOHM for landlords\. Unsubscribe any time\.$/);
  for (const words of [T.AGREE, T.HONEST, T.CODE_NOTE, T.DISCLOSURE, T.STAMP_NOTE]) assert.doesNotMatch(words, /—|!|lawyer|attorney|free forever/i);
  // Every page's own line is the sheet's.
  for (const p of PAGES) assert.ok(p.includes(`<p class="honest" role="note">${T.HONEST.replace(/’/g, '&rsquo;')} <a href="/terms/#g-2">Terms</a></p>`));
});

test('changed words need a new version, so everyone is asked again', () => {
  // Changed AGREE or HONEST on purpose? Change DOC_TERMS_VERSION, then these.
  assert.equal(T.DOC_TERMS_VERSION, '2026-12-31');
  assert.equal(print(T.AGREE + T.HONEST), 'c08317c4f436');
  assert.equal(T.DISCLOSURE_VERSION, '2026-12-31');
  assert.equal(print(T.DISCLOSURE), 'fda83d47dced');
});

test('a name is at least two letters, trimmed, 100 at most', () => {
  assert.equal(T.nameFrom('  Ava   Ng '), 'Ava Ng');
  assert.equal(T.nameFrom('李 明'), '李 明');
  assert.equal(T.nameFrom('J. R.'), 'J. R.');
  for (const bad of ['', ' ', 'A', '12', 'A1', '--', null, undefined, 'a'.repeat(101)]) assert.equal(T.nameFrom(bad), '', String(bad));
});

test('an email and a code, as they are sent', () => {
  assert.equal(T.emailFrom(' Ava@Example.com '), 'ava@example.com');
  for (const bad of ['', 'ava', 'ava@', 'ava@example', 'a b@example.com', '@example.com']) assert.equal(T.emailFrom(bad), '', bad);
  assert.equal(T.codeFrom(' 481 516 '), '481516');
  assert.equal(T.codeFrom('481-516'), '481516');
  for (const bad of ['', '48151', '4815162', 'abcdef']) assert.equal(T.codeFrom(bad), '', bad);
});

test('agreed once per browser and version of the terms, not per document', () => {
  const kept = new Map();
  const store = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) });
  assert.equal(T.savedAgreement(store), null);
  const mine = { name: 'Ava Ng', version: T.DOC_TERMS_VERSION, date: '2026-12-31', receipt: 'a.b' };
  T.saveAgreement(mine, store);
  assert.deepEqual(T.savedAgreement(store), mine);
  assert.equal(T.savedAgreement(store, '2027-02-01'), null); // new terms: asked again
  assert.equal([...kept.values()].some((v) => v.includes('@')), false);
  T.forgetAgreement(store);
  assert.equal(kept.size, 0);
  for (const bad of ['', '{', 'null', '7', '{}', JSON.stringify({ ...mine, name: '1' }), JSON.stringify({ ...mine, receipt: '' }), JSON.stringify({ ...mine, receipt: 1 })]) {
    kept.set('nohm-docs-agreed', bad);
    assert.equal(T.savedAgreement(store), null, bad);
  }
  const blocked = () => { throw new Error('blocked'); };
  assert.equal(T.savedAgreement(blocked), null);
  assert.doesNotThrow(() => T.saveAgreement(mine, blocked));
  assert.doesNotThrow(() => T.forgetAgreement(blocked));
});

test('every way to a file goes through one door, and the door asks for the agreement', () => {
  // One listener for every download button, one function that gets a file.
  assert.match(page, /document\.addEventListener\('click', \(e\) => \{\s*const from = !e\.defaultPrevented && e\.target\.closest\?\.\('\[data-file\]'\)/);
  const door = page.slice(page.indexOf('async function download('), page.indexOf("document.addEventListener('click'"));
  assert.ok(door.indexOf('if (!kept) return agreement.open(') > 0);
  assert.ok(door.indexOf('if (!kept) return agreement.open(') < door.indexOf('fileLink(about, kept.receipt)'));
  for (const f of [page, agree]) assert.equal([...f.matchAll(/fileLink\(/g)].length, f === page ? 1 : 0);
  // An agreement the server no longer takes is asked for again.
  assert.match(door, /'AGREE_AGAIN'\) \{\s*agreement\.forget\(\);\s*agreement\.open\(/);
  assert.match(server, /post\('\/public\/document-terms\/download', \{ receipt, document, state \}\)/);
  // The agreement's record takes one of the server's own four; a download names its document.
  assert.equal(PAGES.length, 16);
  assert.match(server, /const RECORDED = \['move-in-checklist', 'notice-of-entry', 'rent-increase-notice', 'all'\];/);
  assert.match(server, /document: RECORDED\.includes\(document\) \? document : 'all'/);
});

test('nothing downloads until the server says so', () => {
  assert.match(server, /\/public\/document-terms\/start/);
  // The three places that record an agreement each have the server's receipt.
  assert.equal([...agree.matchAll(/const \{ receipt \} = await \(await load\(\)\)\.check(Code|Provider)\(/g)].length, 3);
  assert.equal([...agree.matchAll(/saveAgreement\(/g)].length, 1);
});

test('the sheet: nothing ticked for anyone, the name never filled in, a code field phones know', () => {
  assert.doesNotMatch(agree, /checkbox|innerHTML|given_name|firstName|fullName/);
  for (const s of ["'Full name', h('span', 'Type it to agree')", "autocomplete: 'one-time-code'", "inputmode: 'numeric'", "'Email me a code'", "'Use a different email'", "'Send a new code'", 'RESEND_SECONDS = 30', 'STAMP_NOTE', 'DISCLOSURE', "out('/terms/#g-2', 'Read the full terms')", "out('/privacy/', 'Privacy')"]) assert.ok(agree.includes(s), s);
  // The line about email comes before all three ways to confirm one.
  assert.ok(agree.indexOf('[DISCLOSURE,') < agree.indexOf('ways(needName, wayErr),'));
  // Google and Apple are /join's own, and wait for the sheet.
  for (const f of ['/nohm/google.js', '/nohm/apple.js', './server.js']) assert.ok(agree.includes(`import('${f}')`) && !agree.includes(`from '${f}'`), f);
  assert.match(server, /'https:\/\/api\.nohm\.io\/api\/v1'/);
  for (const p of PAGES) assert.match(p, /<p class="agreed" id="agreed" hidden>Agreed to the document terms as <span><b><\/b>\.<\/span> <button type="button">Change<\/button><\/p>/);
});

test('what went wrong, in words', () => {
  assert.equal(T.problem({ status: 400, code: 'CODE_WRONG' }), 'That code isn’t right. Check the email and try again.');
  assert.equal(T.problem({ status: 400, code: 'CODE_EXPIRED' }), 'That code has expired. Send a new one.');
  assert.equal(T.problem({ status: 400, code: 'CODE_TRIES' }), 'Too many tries. Send a new code.');
  assert.equal(T.problem({ status: 503 }), 'We couldn’t send the code. Try again in a minute.');
  assert.match(T.problem({ status: 429 }), /Wait an hour/);
  assert.equal(T.problem({ status: 0, message: "Can't reach NOHM right now." }), "Can't reach NOHM right now.");
  assert.ok(T.problem(undefined));
});

test('the Terms and the Privacy Policy say it too', () => {
  const terms = read('terms/index.html'), privacy = read('privacy/index.html');
  assert.match(terms, /<h3 id="g-2">G\.2 Free Landlord Documents on nohm\.app<\/h3>/);
  assert.match(terms, /Your typed name is your agreement to this Section/);
  // Files are only given after agreeing; there is none to open directly.
  assert.match(terms, /The documents are given only after you agree: each one is made when you download it, with your name and the date at the foot of every page/);
  assert.doesNotMatch(terms, /opening its file directly/);
  assert.match(terms, /If you get one of these documents from someone else, you use it on these same terms\./);
  assert.match(privacy, /We also keep which documents you download and when, and print your name and the date on them\./);
  assert.match(privacy, /We may email you about NOHM for landlords, and you can unsubscribe at any time\./);
});
