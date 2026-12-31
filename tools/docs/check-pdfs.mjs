// Every blank PDF opened and checked: a form to type in, both lines at the foot
// of every page, and nothing of the paper's on top of them.
//
//   node tools/docs/check-pdfs.mjs <nohm-backend checkout> public/free-landlord-documents/files
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export const FOOT = [
  ["NOHM document. By using this form, the landlord agrees to NOHM's document terms and uses it at their own risk. nohm.app/terms", 59],
  ["General template, not legal advice. Fill it in, check it against your own state and local rules, and send it yourself. NOHM doesn't send or serve it.", 16],
];

/** The problems found, one line each. */
export async function checkPdfs(backend, dir) {
  const { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } = createRequire(path.join(path.resolve(backend), 'package.json'))('pdf-lib');
  const bad = [];
  let files = 0, pages = 0, lowest = Infinity;
  for (const f of fs.readdirSync(dir, { recursive: true }).filter((x) => x.endsWith('.pdf')).sort()) {
    const pdf = await PDFDocument.load(fs.readFileSync(path.join(dir, f)));
    files += 1;
    if (!pdf.getForm().getFields().length) bad.push(`${f}: nothing to type in`);
    for (const [i, page] of pdf.getPages().entries()) {
      pages += 1;
      const c = page.node.Contents();
      const streams = c?.asArray ? c.asArray().map((r) => pdf.context.lookup(r)) : [c];
      const code = streams.map((s) => Buffer.from(s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getUnencodedContents()).toString('latin1')).join('\n');
      // Each text drawn: where, and its words.
      const texts = [...code.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm\s*<([0-9A-Fa-f]+)> Tj/g)].map((m) => [Buffer.from(m[3], 'hex').toString('latin1').replace(/\x92/g, "'"), Number(m[2])]);
      for (const [words, y] of FOOT) if (!texts.some(([t, at]) => t === words && at === y)) bad.push(`${f} page ${i + 1}: "${words.slice(0, 30)}…" is missing`);
      for (const [t, y] of texts) if (y > 53 && y < 70 && t !== FOOT[0][0]) bad.push(`${f} page ${i + 1}: "${t}" is on the terms line`);
      for (const a of page.node.Annots()?.asArray() ?? []) {
        const r = pdf.context.lookup(a).lookup(PDFName.of('Rect')).asRectangle();
        lowest = Math.min(lowest, r.y);
        if (r.y < 67) bad.push(`${f} page ${i + 1}: a blank reaches the terms line (${r.y})`);
      }
    }
  }
  console.log(`${files} PDFs, ${pages} pages checked, lowest blank at ${Math.round(lowest)}, ${bad.length} problems`);
  return bad;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bad = await checkPdfs(process.argv[2], process.argv[3]);
  if (bad.length) { console.error(bad.join('\n')); process.exitCode = 1; }
}
