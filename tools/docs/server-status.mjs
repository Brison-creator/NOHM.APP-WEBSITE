// Tells the server what this site says: the refresh date and the last law check
// (refreshed.json), printed on every form, and the forms on hold (holds.json),
// which it then won't give out. Writes one file in a nohm-backend checkout, to be
// committed and deployed there.
//
//   node tools/docs/server-status.mjs <nohm-backend checkout>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const STATUS_FILE = 'src/modules/legal-forms/blank-forms.status.ts';
const json = (p) => JSON.parse(fs.readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8'));

/** The file's words with the three values in them. */
export function withStatus(source, { date, lastLawCheck }, holds) {
  const q = (s) => `'${s}'`;
  for (const day of [date, lastLawCheck]) if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`Not a day: ${day}`);
  for (const h of holds) if (!/^[a-z-]+$/.test(h.state) || !/^[a-z-]+$/.test(h.document)) throw new Error(`Not a hold: ${JSON.stringify(h)}`);
  const list = holds.length ? `[\n${holds.map((h) => `    { state: ${q(h.state)}, document: ${q(h.document)} },\n`).join('')}  ]` : '[]';
  const out = source.replace(/export const BLANK_FORMS_STATUS: BlankFormsStatus = \{[^]*\};\n$/, () =>
    `export const BLANK_FORMS_STATUS: BlankFormsStatus = {\n  refreshed: ${q(date)},\n  lastLawCheck: ${lastLawCheck ? q(lastLawCheck) : 'null'},\n  holds: ${list},\n};\n`);
  if (!out.includes(`refreshed: ${q(date)},`)) throw new Error(`${STATUS_FILE} isn’t as expected`);
  return out;
}

export function writeStatus(backend) {
  const file = path.join(path.resolve(backend), STATUS_FILE);
  fs.writeFileSync(file, withStatus(fs.readFileSync(file, 'utf8'), json('../../public/free-landlord-documents/refreshed.json'), json('holds.json')));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error('Usage: node tools/docs/server-status.mjs <nohm-backend checkout>');
  writeStatus(process.argv[2]);
  console.log(`Written: ${STATUS_FILE}. Commit and deploy it there, before this site.`);
}
