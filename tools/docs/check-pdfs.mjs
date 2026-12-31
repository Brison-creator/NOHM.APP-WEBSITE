// Every sample paper (make-pdfs.mjs) opened and checked: a form to type in, and
// at the foot of every page its three lines (the form's number and the page,
// whose copy it is, and the template line), with nothing of the paper's on them.
//
//   node tools/docs/check-pdfs.mjs <nohm-backend checkout> <the folder of samples>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const plain = (s) => s.replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
// The server's words: public-documents.ts (the stamp) and document-paper.ts
// (footers, STANDING_LINE). The instructions sheet says INSTRUCTIONS where a
// page of the form says which page it is.
const NUMBER = /NOHM FORM [A-Z]{2}-[A-Z-]+ · REV\. \d{2}\/\d{4} (INSTRUCTIONS|PAGE (\d+) OF (\d+))(?= Downloaded from NOHM)/;
const FOOT = [
  /Downloaded from NOHM by Sample Landlord on [A-Z][a-z]+ \d{1,2}, \d{4}, under NOHM's document terms \(nohm\.app\/terms\)\. Form refreshed [A-Z][a-z]+ \d{4}\. (Law check: [A-Z][a-z]+ \d{4}\. )?Current version at freelandlorddocuments\.com\./,
  'General template, not legal advice. The landlord fills it in, checks state and local rules, delivers it and uses it at their own risk. NOHM does not send or serve it.',
];
// Under the rule at the foot (78): the number and the page (68), the stamp's
// one or two lines, the template line, and nothing else. Measured 2026-12-31.
const RULE = 78;
const ROOM = ['68 68 58.4 49.1', '68 68 58.4 49.1 39.8'];
// pdf.js wants its own process: every page's words, for every file.
const READ = `const { PDFParse } = require('pdf-parse'); const fs = require('fs');
(async () => { const out = {}; for (const f of JSON.parse(fs.readFileSync(0, 'utf8'))) { const p = new PDFParse({ data: new Uint8Array(fs.readFileSync(f)) }); out[f] = (await p.getText()).pages.map((x) => x.text); await p.destroy(); } process.stdout.write(JSON.stringify(out)); })();`;

/** What is wrong with the lines at the foot of one paper's pages (each page's words), one line each. */
export function footProblems(pages) {
  const bad = [];
  const said = pages.map(plain);
  const numbers = said.map((s) => s.match(NUMBER));
  const form = numbers.filter((m) => m && m[2]);
  let n = 0;
  said.forEach((s, i) => {
    const m = numbers[i];
    if (!m) bad.push(`page ${i + 1}: the form's number and the page are missing`);
    // The instructions come first; then the form's pages count from 1.
    else if (m[2] ? Number(m[2]) !== (n += 1) || Number(m[3]) !== form.length : n > 0) bad.push(`page ${i + 1}: "${m[1]}" is not its place`);
    for (const w of FOOT) if (typeof w === 'string' ? !s.includes(w) : !w.test(s)) bad.push(`page ${i + 1}: "${String(w).slice(0, 30)}…" is missing`);
  });
  if (!form.length) bad.push('no page of the form');
  return bad;
}

/** The problems found, one line each. */
export async function checkPdfs(backend, dir) {
  const root = path.resolve(backend);
  const { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } = createRequire(path.join(root, 'package.json'))('pdf-lib');
  const names = fs.readdirSync(dir).filter((x) => x.endsWith('.pdf')).sort().map((f) => path.resolve(dir, f));
  const words = JSON.parse(execFileSync(process.execPath, ['-e', READ], { cwd: root, input: JSON.stringify(names), encoding: 'utf8', maxBuffer: 1 << 29 }));
  const bad = [];
  let pages = 0, lowest = Infinity;
  for (const name of names) {
    const f = path.basename(name);
    const pdf = await PDFDocument.load(fs.readFileSync(name));
    if (!pdf.getForm().getFields().some((x) => !x.isReadOnly())) bad.push(`${f}: nothing to type in`);
    if (words[name].length !== pdf.getPageCount()) bad.push(`${f}: not every page could be read`);
    bad.push(...footProblems(words[name]).map((x) => `${f} ${x}`));
    for (const [i, page] of pdf.getPages().entries()) {
      pages += 1;
      const c = page.node.Contents();
      const streams = c?.asArray ? c.asArray().map((r) => pdf.context.lookup(r)) : [c];
      const code = streams.map((s) => Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getUnencodedContents()).toString('latin1')).join('\n');
      const inRoom = [...code.matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm/g)].map((m) => Number(m[1])).filter((y) => y < RULE).map((y) => Math.round(y * 10) / 10).join(' ');
      if (!ROOM.includes(inRoom)) bad.push(`${f} page ${i + 1}: something is on the lines at the foot (${inRoom})`);
      for (const a of page.node.Annots()?.asArray() ?? []) {
        const r = pdf.context.lookup(a).lookup(PDFName.of('Rect')).asRectangle();
        lowest = Math.min(lowest, r.y);
        if (r.y < RULE + 2) bad.push(`${f} page ${i + 1}: a blank reaches the lines at the foot (${r.y})`);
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
