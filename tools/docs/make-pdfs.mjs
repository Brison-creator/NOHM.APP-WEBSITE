// What the server gives out on /free-landlord-documents/, asked of its own code
// (nohm-backend src/modules/legal-forms/blank-forms.ts). It draws each form when
// someone who agreed asks for it; no PDF is kept on this site. README.md.
//
//   node tools/docs/make-pdfs.mjs <nohm-backend checkout with node_modules> <an empty folder outside public/>
//
// Writes one sample of every form into the folder, to be read and checked
// (check-pdfs.mjs), and:
//  - refreshed.json: today, the day the pages show (lastLawCheck is left alone);
//  - statutes.json beside this script: every form's version, the law it cites,
//    whether it is given out blank, and a print of its words. The pages list the
//    states from it, and law-check.md starts from it.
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
const { BLANK_DOCUMENTS, BLANK_KEYS, blankForm, blankPdf } = need(path.join(forms, 'blank-forms.ts'));

const SAMPLE = 'Sample Landlord';
// Listed on the page but made in the app only: for statutes.json (tools/seo/build.mjs APP_DOCS).
const IN_APP = {
  'late-rent-notice': ['NOTICE_RENT', 'NOTICE_TO_QUIT'],
  'lease-violation-notice': ['NOTICE_LEASE_VIOLATION', 'NOTICE_OF_NONCOMPLIANCE'],
  'notice-to-end-tenancy': ['NOTICE_END_TENANCY', 'NOTICE_OF_TERMINATION'],
  'security-deposit-itemization': ['DEPOSIT_ITEMIZATION'],
  'abandoned-property-notice': ['PROPERTY_LEFT_BEHIND'],
};

const statutes = [];
const section = (cite) => cite.match(/§§? ?([\w.:-]*\d)/)?.[1];
/** The law on a form: its own list, and any section its paper prints that the list leaves out. */
function record(s, set, document, form, blank) {
  const cites = [...form.citations];
  const printed = blank ? JSON.stringify(blank.blocks) : '';
  for (const [m] of printed.matchAll(/[A-Z][A-Za-z.’' ]{0,45}§§? ?[\w.:()-]*[\w)]/g)) {
    const cite = m.split(')').length > m.split('(').length ? m.slice(0, -1) : m; // a sentence's own bracket
    if (section(cite) && !cites.some((c) => c.includes(section(cite)))) cites.push(cite);
  }
  statutes.push({ state: s.code, document, form: form.key, version: formVersion(set, form), pdf: Boolean(blank), ...(blank && { words: createHash('sha256').update(blank.title + printed).digest('hex').slice(0, 12) }), citations: cites, sources: form.sources });
}

let n = 0;
for (const s of statesIndex()) {
  const set = formSetFor(s.code);
  for (const [slug, keys] of Object.entries(IN_APP)) {
    const form = keys.map((k) => formIn(set, k)).find(Boolean);
    if (form) record(s, set, slug, form, null);
  }
  for (const slug of BLANK_DOCUMENTS) {
    const blank = blankForm(slug, s.code); // null: a blank one would not be honest there
    record(s, set, slug, BLANK_KEYS[slug].map((k) => formIn(set, k)).find(Boolean), blank);
    if (!blank) { console.log(`left out: ${s.code} ${slug}`); continue; }
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, blank.fileName), await blankPdf(blank, { name: SAMPLE, record: 'sample', at: new Date() }));
    n += 1;
  }
}
console.log(`${n} forms`);
const DATES = path.join(SITE, 'free-landlord-documents/refreshed.json');
const { lastLawCheck = null } = JSON.parse(fs.readFileSync(DATES, 'utf8'));
fs.writeFileSync(DATES, `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), lastLawCheck })}\n`);
fs.writeFileSync(new URL('statutes.json', import.meta.url), `[\n${statutes.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`);
