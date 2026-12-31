// Every sample form (make-pdfs.mjs) opened and checked: a form to type in, and
// at the foot of every page the terms, whose copy it is and the note, with
// nothing of the paper's on them.
//
//   node tools/docs/check-pdfs.mjs <nohm-backend checkout> <the folder of samples>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const plain = (s) => s.replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
const FOOT = [
  "NOHM document. By using this form, the landlord agrees to NOHM's document terms and uses it at their own risk. nohm.app/terms",
  /Downloaded from NOHM by Sample Landlord on [A-Z][a-z]+ \d{1,2}, \d{4}\. Agreed to NOHM's document terms\. Form refreshed [A-Z][a-z]+ \d{4}\. (Law check: [A-Z][a-z]+ \d{4}\. )?Get the current version at freelandlorddocuments\.com\./,
  "General template, not legal advice. Fill it in, check it against your own state and local rules, and send it yourself. NOHM doesn't send or serve it.",
];
// pdf.js wants its own process: every page's words, for every file.
const READ = `const { PDFParse } = require('pdf-parse'); const fs = require('fs');
(async () => { const out = {}; for (const f of JSON.parse(process.argv[1])) { const p = new PDFParse({ data: new Uint8Array(fs.readFileSync(f)) }); out[f] = (await p.getText()).pages.map((x) => x.text); await p.destroy(); } process.stdout.write(JSON.stringify(out)); })();`;

/** The problems found, one line each. */
export async function checkPdfs(backend, dir) {
  const root = path.resolve(backend);
  const { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } = createRequire(path.join(root, 'package.json'))('pdf-lib');
  const names = fs.readdirSync(dir).filter((x) => x.endsWith('.pdf')).sort().map((f) => path.resolve(dir, f));
  const words = JSON.parse(execFileSync(process.execPath, ['-e', READ, JSON.stringify(names)], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }));
  const bad = [];
  let pages = 0, lowest = Infinity;
  for (const name of names) {
    const f = path.basename(name);
    const pdf = await PDFDocument.load(fs.readFileSync(name));
    if (!pdf.getForm().getFields().some((x) => !x.isReadOnly())) bad.push(`${f}: nothing to type in`);
    for (const [i, page] of pdf.getPages().entries()) {
      pages += 1;
      const said = plain(words[name][i] ?? '');
      for (const w of FOOT) if (typeof w === 'string' ? !said.includes(w) : !w.test(said)) bad.push(`${f} page ${i + 1}: "${String(w).slice(0, 30)}…" is missing`);
      const c = page.node.Contents();
      const streams = c?.asArray ? c.asArray().map((r) => pdf.context.lookup(r)) : [c];
      const code = streams.map((s) => Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getUnencodedContents()).toString('latin1')).join('\n');
      // The room kept for the foot holds the terms, the stamp's one or two lines, and nothing else.
      const inRoom = [...code.matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm/g)].map((m) => Number(m[1])).filter((y) => y > 52 && y < 86).join(' ');
      if (!['77 67.5', '77 67.5 59'].includes(inRoom)) bad.push(`${f} page ${i + 1}: something is on the lines at the foot (${inRoom})`);
      for (const a of page.node.Annots()?.asArray() ?? []) {
        const r = pdf.context.lookup(a).lookup(PDFName.of('Rect')).asRectangle();
        lowest = Math.min(lowest, r.y);
        if (r.y < 85) bad.push(`${f} page ${i + 1}: a blank reaches the lines at the foot (${r.y})`);
      }
    }
  }
  console.log(`${names.length} PDFs, ${pages} pages checked, lowest blank at ${Math.round(lowest)}, ${bad.length} problems`);
  return bad;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bad = await checkPdfs(process.argv[2], process.argv[3]);
  if (bad.length) { console.error(bad.join('\n')); process.exitCode = 1; }
}
