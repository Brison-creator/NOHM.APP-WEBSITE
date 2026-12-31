// What the server gives out on /free-landlord-documents/, asked of its own code
// (nohm-backend src/modules/legal-forms/public-documents/). It draws each paper
// when someone who agreed asks for it; no PDF is kept on this site. README.md.
//
//   node tools/docs/make-pdfs.mjs <nohm-backend checkout with node_modules> <an empty folder outside public/>
//
// Writes one sample of every paper into the folder, to be read and checked
// (check-pdfs.mjs), and:
//  - refreshed.json: today, the day the pages show (lastLawCheck is left alone);
//  - statutes.json beside this script: a row for every one of the server's
//    documents in every state (whether it is given out, its version, a print of
//    its words, the law it cites, or why it is held) and for the forms made only
//    in the app. The pages list the states from it, and law-check.md starts
//    from it.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const [BACKEND, OUT] = process.argv.slice(2, 4).map((p) => path.resolve(p));
const SITE = fileURLToPath(new URL('../../public/', import.meta.url));
if (`${OUT}/`.startsWith(SITE)) throw new Error('Not in public/: a file there could be opened without agreeing.');
const need = createRequire(path.join(BACKEND, 'package.json'));
// The server's code is TypeScript: its own ts-node reads it.
need('ts-node').register({ transpileOnly: true, cwd: BACKEND, projectSearchDir: BACKEND });
const forms = path.join(BACKEND, 'src/modules/legal-forms');
const { formSetFor, statesIndex, formIn, formVersion } = need(path.join(forms, 'forms/catalog.ts'));
const { PUBLIC_DOCUMENT_IDS, publicDocumentOr, publicDocumentPdf } = need(path.join(forms, 'public-documents/public-documents.ts'));
// What the server makes, whatever is on hold this month (holds.json is the pages' and the server's own affair).
const STATUS = { ...need(path.join(forms, 'blank-forms.status.ts')).BLANK_FORMS_STATUS, holds: [] };

const SAMPLE = 'Sample Landlord';
// The app's own form of each kind (documents.json `type`; tools/seo/build.mjs FORM_TYPES).
const APP_FORMS = {
  'move-in-checklist': ['MOVE_IN_CHECKLIST', 'MOVE_IN_DEFECT_FORM'],
  'notice-of-entry': ['NOTICE_OF_ENTRY'],
  'rent-increase-notice': ['NOTICE_OF_RENT_CHANGE'],
  'late-rent-notice': ['NOTICE_RENT', 'NOTICE_TO_QUIT'],
  'lease-violation-notice': ['NOTICE_LEASE_VIOLATION', 'NOTICE_OF_NONCOMPLIANCE'],
  'notice-to-end-tenancy': ['NOTICE_END_TENANCY', 'NOTICE_OF_TERMINATION'],
  'security-deposit-itemization': ['DEPOSIT_ITEMIZATION'],
  'abandoned-property-notice': ['PROPERTY_LEFT_BEHIND'],
};
const LIST = JSON.parse(fs.readFileSync(new URL('documents.json', import.meta.url), 'utf8')).documents;
const listed = LIST.filter((d) => d.kind === 'pdf').map((d) => d.slug);
if (JSON.stringify(listed) !== JSON.stringify(PUBLIC_DOCUMENT_IDS)) throw new Error(`documents.json doesn't list the server's documents in its order: ${PUBLIC_DOCUMENT_IDS.join(', ')}`);
const typeOf = Object.fromEntries(LIST.map((d) => [d.slug, d.type]));
for (const d of LIST) if (d.type && !APP_FORMS[d.type]) throw new Error(`${d.slug}: no such kind of form, ${d.type}`);

const statutes = [];
const section = (cite) => cite.match(/§§? ?([\w.:-]*\d)/)?.[1];
const uniq = (list) => [...new Set(list)];
/** The app's own form of this kind in a state, or undefined. */
const appForm = (set, document) => (APP_FORMS[typeOf[document]] ?? []).map((k) => formIn(set, k)).find(Boolean);
/** The law on a paper: what it rests on, the app's form's own list, and any section it prints that they leave out. */
function lawOf(doc, form) {
  const cites = uniq([...doc.guide.law.map((l) => l.citation), ...(form?.citations ?? [])]);
  const printed = JSON.stringify([doc.blocks, doc.guide]);
  for (const [m] of printed.matchAll(/[A-Z][A-Za-z.’' ]{0,45}§§? ?[\w.:()-]*[\w)]/g)) {
    const cite = m.split(')').length > m.split('(').length ? m.slice(0, -1) : m; // a sentence's own bracket
    if (section(cite) && !cites.some((c) => c.includes(section(cite)))) cites.push(cite);
  }
  return { words: createHash('sha256').update(doc.title + printed).digest('hex').slice(0, 12), citations: cites, sources: uniq([...doc.guide.law.flatMap((l) => (l.url ? [l.url] : [])), ...(form?.sources ?? [])]) };
}

let n = 0;
for (const s of statesIndex()) {
  const set = formSetFor(s.code);
  for (const d of LIST.filter((x) => x.kind === 'app')) {
    const form = appForm(set, d.slug);
    if (form) statutes.push({ state: s.code, document: d.slug, form: form.key, version: formVersion(set, form), pdf: false, citations: form.citations, sources: form.sources });
  }
  for (const id of PUBLIC_DOCUMENT_IDS) {
    const doc = publicDocumentOr(id, s.code, STATUS); // held: the server gives the reason
    const form = appForm(set, id);
    const row = { state: s.code, document: id, ...(form && { form: form.key }) };
    if (doc.held) {
      // The app still makes its own form there: its version and its law.
      statutes.push({ ...row, ...(form && { version: formVersion(set, form) }), pdf: false, reason: doc.reason, citations: form?.citations ?? [], sources: form?.sources ?? [] });
      console.log(`left out: ${s.code} ${id}`);
      continue;
    }
    statutes.push({ ...row, version: doc.version, pdf: true, ...lawOf(doc, form) });
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, doc.fileName), await publicDocumentPdf(doc, { name: SAMPLE, record: 'sample', at: new Date() }, STATUS));
    n += 1;
  }
}
console.log(`${n} papers`);
const DATES = path.join(SITE, 'free-landlord-documents/refreshed.json');
const { lastLawCheck = null } = JSON.parse(fs.readFileSync(DATES, 'utf8'));
fs.writeFileSync(DATES, `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), lastLawCheck })}\n`);
fs.writeFileSync(new URL('statutes.json', import.meta.url), `[\n${statutes.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`);
