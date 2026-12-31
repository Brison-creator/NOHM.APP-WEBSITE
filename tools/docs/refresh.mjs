// The monthly refresh of /free-landlord-documents, in one command:
//
//   node tools/docs/refresh.mjs <nohm-backend checkout> [--commit]
//
// Makes every PDF again from the server's current forms, checks them, rebuilds
// the pages with today's date and runs every suite. It stops, and puts the
// files back, if anything is wrong. README.md, "Monthly refresh".
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkPdfs } from './check-pdfs.mjs';

const SITE = fileURLToPath(new URL('../../', import.meta.url));
const FILES = path.join(SITE, 'public/free-landlord-documents/files');
const COPY = path.join(SITE, 'tools/seo/legal-forms.json');
const [where, flag] = process.argv.slice(2);
const BACKEND = where && path.resolve(where);
if (!BACKEND || !fs.existsSync(path.join(BACKEND, 'src/modules/legal-forms')) || !fs.existsSync(path.join(BACKEND, 'node_modules/ts-node')))
  throw new Error('Usage: node tools/docs/refresh.mjs <nohm-backend checkout with its packages installed> [--commit]');

const git = (...args) => execFileSync('git', args, { cwd: SITE, encoding: 'utf8' });
if (git('status', '--porcelain').trim()) throw new Error('Commit or put away the changes in this checkout first.');
const node = (...args) => execFileSync(process.execPath, args, { cwd: SITE, stdio: 'inherit' });
const list = () => Object.fromEntries(fs.readdirSync(FILES, { recursive: true }).filter((f) => f.endsWith('.pdf')).sort()
  .map((f) => [f, createHash('sha256').update(fs.readFileSync(path.join(FILES, f))).digest('hex')]));

// The site's copy of the forms' words (tools/seo/export-legal-forms.md). Its
// date moves only when a word did: the forms pages show it as "Updated".
function refreshCopy() {
  const need = createRequire(path.join(BACKEND, 'package.json'));
  need('ts-node').register({ transpileOnly: true, cwd: BACKEND, projectSearchDir: BACKEND });
  const c = need(path.join(BACKEND, 'src/modules/legal-forms/forms/catalog.ts'));
  const keep = ['key', 'groupLabel', 'label', 'explain', 'when', 'citations', 'notes', 'generic', 'court', 'sources'];
  const states = c.statesIndex().map((s) => {
    const v = c.stateView(c.formSetFor(s.code));
    return { code: v.state.code, name: v.state.name, forms: v.forms.map((f) => Object.fromEntries(keep.map((k) => [k, f[k]]))) };
  });
  const old = JSON.parse(fs.readFileSync(COPY, 'utf8'));
  if (JSON.stringify(old.states) === JSON.stringify(states)) return false;
  fs.writeFileSync(COPY, JSON.stringify({ _about: old._about, _exported: new Date().toISOString().slice(0, 10), states }, null, 1));
  return true;
}

// Which blank PDFs there should be, the ones on hold too (they have no file).
const wanted = () => JSON.parse(fs.readFileSync(path.join(SITE, 'tools/docs/statutes.json'), 'utf8')).filter((x) => x.pdf).map((x) => `${x.state} ${x.document}`);

const before = list(), had = wanted();
try {
  const words = refreshCopy();
  fs.rmSync(FILES, { recursive: true });
  node('tools/docs/make-pdfs.mjs', BACKEND, FILES);
  const after = list();
  const has = wanted();
  const gone = had.filter((f) => !has.includes(f)), added = has.filter((f) => !had.includes(f));
  // A state that lost or gained its PDF is a decision for a person.
  if (gone.length || added.length) throw new Error(`The list of PDFs changed. Gone: ${gone.join(', ') || 'none'}. New: ${added.join(', ') || 'none'}. Read README.md, "Monthly refresh".`);
  const bad = await checkPdfs(BACKEND, FILES);
  if (bad.length) throw new Error(bad.join('\n'));
  node('tools/seo/build.mjs');
  node('tools/site/home.mjs');
  const suites = fs.readdirSync(path.join(SITE, 'tools')).map((d) => path.join('tools', d)).filter((d) => fs.statSync(path.join(SITE, d)).isDirectory())
    .flatMap((d) => fs.readdirSync(path.join(SITE, d)).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(d, f)));
  if (spawnSync(process.execPath, ['--test', ...suites], { cwd: SITE, stdio: 'inherit' }).status) throw new Error('A suite failed (above).');

  const changed = Object.keys(after).filter((f) => after[f] !== before[f]);
  const { date } = JSON.parse(fs.readFileSync(path.join(FILES, '../refreshed.json'), 'utf8'));
  const holds = JSON.parse(fs.readFileSync(path.join(SITE, 'tools/docs/holds.json'), 'utf8')).length;
  const month = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const title = `Free landlord documents: monthly refresh ${month}`;
  const body = [
    `${changed.length} of ${Object.keys(after).length} PDFs changed. The forms' words on the site ${words ? 'changed too' : 'did not change'}.${holds ? ` On hold: ${holds}.` : ''}`,
    `Made from nohm-backend ${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: BACKEND, encoding: 'utf8' }).trim()}.`,
    ...changed.map((f) => `- ${f}`),
  ].join('\n');
  console.log(`\n${title}\n\n${body}`);
  if (flag === '--commit') {
    git('add', '-A');
    if (git('status', '--porcelain').trim()) git('commit', '-q', '-m', title, '-m', body);
    else console.log('Refreshed today already: nothing to commit.');
  }
} catch (e) {
  git('checkout', '--', '.');
  git('clean', '-fdq', 'public', 'tools');
  console.error(`\nNothing was changed. ${e.message}`);
  process.exitCode = 1;
}
