// The blank PDFs on /free-landlord-documents/: NOHM's own state legal forms,
// drawn by the app server's code (nohm-backend src/modules/legal-forms), with
// nothing filled in. No legal word is written here. A form is given stand-in
// values, its own `paper()` writes the sentences, and each stand-in is then
// taken out and left as a blank to type in. How to run it: README.md.
//
//   node make-pdfs.mjs <backend checkout with node_modules> <site>/public/free-landlord-documents/files
//
// It also writes, from the same data:
//  - refreshed.json beside the folder: the day of this run, which the pages
//    show (the day of the last law check in it is left as it was);
//  - statutes.json beside this script: every form's version and the law it
//    cites, for the monthly law check (law-check.md).
// A document on hold (holds.json) gets no file.
//
// A state is left out where a blank paper would not be honest:
//  - the form asks for something the blank can't show (a choice that changes
//    what the paper says, a second date): any field not in COMMON below;
//  - SKIP: the paper alone isn't enough there.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const [BACKEND, OUT] = process.argv.slice(2, 4).map((p) => path.resolve(p));
const need = createRequire(path.join(BACKEND, 'package.json'));
// The server's code is TypeScript: its own ts-node reads it.
need('ts-node').register({ transpileOnly: true, cwd: BACKEND, projectSearchDir: BACKEND });
const forms = path.join(BACKEND, 'src/modules/legal-forms');
const { formSetFor, statesIndex, formIn, formVersion } = need(path.join(forms, 'forms/catalog.ts'));
const { formPaper } = need(path.join(forms, 'form-paper.ts'));
const { PDFDocument, StandardFonts, rgb } = need('pdf-lib');

const DOCS = {
  'move-in-checklist': ['MOVE_IN_CHECKLIST', 'MOVE_IN_DEFECT_FORM'],
  'notice-of-entry': ['NOTICE_OF_ENTRY'],
  'rent-increase-notice': ['NOTICE_OF_RENT_CHANGE'],
};
// Listed on the page but made in the app only: for statutes.json (tools/seo/build.mjs APP_DOCS).
const IN_APP = {
  'late-rent-notice': ['NOTICE_RENT', 'NOTICE_TO_QUIT'],
  'lease-violation-notice': ['NOTICE_LEASE_VIOLATION', 'NOTICE_OF_NONCOMPLIANCE'],
  'notice-to-end-tenancy': ['NOTICE_END_TENANCY', 'NOTICE_OF_TERMINATION'],
  'security-deposit-itemization': ['DEPOSIT_ITEMIZATION'],
  'abandoned-property-notice': ['PROPERTY_LEFT_BEHIND'],
};
// D.C.: a rent-controlled unit's notice must also carry the utilities, a
// summary of the tenant's rights and a list of help (D.C. Code § 42-3502.08).
const SKIP = new Set(['rent-increase-notice/DC']);

const WHO = '\uE000'; // a stand-in for a name, an address, a contact
const DAY = '2199-06-15';
const LINE = '____________________';
const COMMON = {
  landlord: WHO, landlordContact: WHO, tenants: WHO, premises: WHO, dated: null,
  possession: DAY, entryDate: DAY, effective: DAY, window: '__________ and __________',
  purpose: 'INSPECT', details: null, currentRent: 777777700, newRent: 888888800,
};
const STAND_IN = /\uE000|2199|2200|\$[78],\d{3},\d{3}|undefined|null|NaN/;

function blank(b) {
  const line = (s) => s
    .replace(/(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, (2199|2200)/g, LINE)
    .replace(/\$7,777,777\.00|\$8,888,888\.00/g, '$____________')
    .replace(/\uE000/g, LINE);
  const walk = (x) => typeof x === 'string' ? line(x) : Array.isArray(x) ? x.map(walk)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)])) : x;
  // A labelled row is a blank by itself, and nothing prints under a signature.
  if (b.t === 'field' && /\uE000|2199/.test(b.value)) return { ...b, value: '' };
  if (b.t === 'sign') return walk({ ...b, under: [] });
  // Why the landlord is coming in is the landlord's to say.
  if (b.t === 'para' && b.text.startsWith('The landlord, or people working for the landlord, will enter'))
    return walk({ ...b, text: b.text.replace(/, to inspect the premises\.$/, `, to ${LINE}${LINE}.`) });
  return walk(b);
}

const NOTE = 'General template, not legal advice. Fill it in, check it against your own state and local rules, and send it yourself. NOHM doesn’t send or serve it.';

// Who answers for the paper: the tenant holding it sees it's the landlord, not
// NOHM. "Agrees", not "agreed": a file opened by its own address skips the
// page's agreement, and NOHM doesn't know who filled one in.
const TERMS = "NOHM document. By using this form, the landlord agrees to NOHM's document terms and uses it at their own risk. nohm.app/terms";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const slugOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const HOLDS = JSON.parse(fs.readFileSync(path.join(HERE, 'holds.json'), 'utf8'));
const held = (state, doc) => HOLDS.some((h) => h.state === state && h.document === doc);

const statutes = [];
const section = (cite) => cite.match(/§§? ?([\w.:-]*\d)/)?.[1];
/** The law on a form: its own list, and any section its paper prints that the list leaves out. */
function record(s, set, document, form, pdf, blocks) {
  const cites = [...form.citations];
  const printed = blocks ? JSON.stringify(blocks) : '';
  for (const [m] of printed.matchAll(/[A-Z][A-Za-z.’' ]{0,45}§§? ?[\w.:()-]*[\w)]/g)) {
    const cite = m.split(')').length > m.split('(').length ? m.slice(0, -1) : m; // a sentence's own bracket
    if (section(cite) && !cites.some((c) => c.includes(section(cite)))) cites.push(cite);
  }
  statutes.push({ state: s.code, document, form: form.key, version: formVersion(set, form), pdf, citations: cites, sources: form.sources });
}

let n = 0;
for (const s of statesIndex()) {
  const set = formSetFor(s.code);
  for (const [slug, keys] of Object.entries(IN_APP)) {
    const form = keys.map((k) => formIn(set, k)).find(Boolean);
    if (form) record(s, set, slug, form, false);
  }
  for (const [slug, keys] of Object.entries(DOCS)) {
    const form = keys.map((k) => formIn(set, k)).find(Boolean);
    const extra = form.fields.filter((f) => !(f.key in COMMON)).map((f) => f.key);
    if (extra.length || SKIP.has(`${slug}/${s.code}`)) { record(s, set, slug, form, false); console.log(`left out: ${s.code} ${slug} ${extra}`); continue; }
    const values = Object.fromEntries(form.fields.map((f) => [f.key, COMMON[f.key]]));
    const blocks = form.paper(values, s.name).map(blank);
    const left = JSON.stringify(blocks, (k, v) => (v === null || v === undefined ? '' : v)).match(STAND_IN);
    if (left) throw new Error(`${s.code} ${slug}: a stand-in was left on the paper (${left[0]})`);
    if (slug === 'notice-of-entry' && !JSON.stringify(blocks).includes(`, to ${LINE}${LINE}.`)) throw new Error(`${s.code}: the entry sentence changed`);
    record(s, set, slug, form, true, blocks);
    const name = slugOf(s.name);
    if (held(name, slug)) { console.log(`on hold: ${s.code} ${slug}`); continue; }
    const drawn = await formPaper({ stateName: s.name, version: formVersion(set, form), title: form.title, blocks, mode: 'FILLABLE' });
    const pdf = await PDFDocument.load(drawn);
    const font = await pdf.embedFont(StandardFonts.TimesRomanItalic);
    const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
    for (const page of pdf.getPages()) {
      // Between the paper (which stops at 78) and the footer's rule (52).
      page.drawText(TERMS, { x: 66, y: 59, size: 8, font: bold, color: rgb(0.2, 0.2, 0.22) });
      page.drawText(NOTE.replace(/’/g, "'"), { x: 66, y: 16, size: 7.2, font, color: rgb(0.38, 0.38, 0.4) });
    }
    pdf.setTitle(`${s.name}: ${form.label}`);
    // The same day on every run, so a file changes only when its form does.
    const day = new Date(`${set.version.slice(-10)}T12:00:00Z`);
    pdf.setCreationDate(day); pdf.setModificationDate(day);
    const dir = path.join(OUT, slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}-${slug}.pdf`), await pdf.save());
    n += 1;
  }
}
console.log(`${n} PDFs`);
const DATES = path.join(OUT, '..', 'refreshed.json');
const { lastLawCheck = null } = fs.existsSync(DATES) ? JSON.parse(fs.readFileSync(DATES, 'utf8')) : {};
fs.writeFileSync(DATES, `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), lastLawCheck })}\n`);
fs.writeFileSync(path.join(HERE, 'statutes.json'), `[\n${statutes.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`);
