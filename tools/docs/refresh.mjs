// The monthly refresh of /free-landlord-documents, in one command:
//
//   node tools/docs/refresh.mjs <nohm-backend checkout> [--commit]
//
// Draws every document again from the server's current code, checks them, gives the
// server and the pages today's date and runs every suite. It stops, and puts the
// files back in both checkouts, if anything is wrong. README.md, "Monthly refresh".
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkPdfs } from './check-pdfs.mjs';
import { STATUS_FILE, writeStatus } from './server-status.mjs';

const SITE = fileURLToPath(new URL('../../', import.meta.url));
const COPY = path.join(SITE, 'tools/seo/legal-forms.json');
const [where, flag] = process.argv.slice(2);
const BACKEND = where && path.resolve(where);
if (!BACKEND || !fs.existsSync(path.join(BACKEND, 'src/modules/legal-forms')) || !fs.existsSync(path.join(BACKEND, 'node_modules/ts-node')))
  throw new Error('Usage: node tools/docs/refresh.mjs <nohm-backend checkout with its packages installed> [--commit]');

const gitIn = (cwd) => (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
const git = gitIn(SITE), server = gitIn(BACKEND);
if (git('status', '--porcelain').trim() || server('status', '--porcelain').trim()) throw new Error('Commit or put away the changes in both checkouts first.');
const node = (...args) => execFileSync(process.execPath, args, { cwd: SITE, stdio: 'inherit' });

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

// Which documents the server gives out in which states, the ones on hold too, and a print of each one's words.
const blanks = () => Object.fromEntries(JSON.parse(fs.readFileSync(path.join(SITE, 'tools/docs/statutes.json'), 'utf8')).filter((x) => x.pdf).map((x) => [`${x.state} ${x.document}`, x.words]));

const before = blanks();
const samples = fs.mkdtempSync(path.join(os.tmpdir(), 'nohm-forms-'));
try {
  const words = refreshCopy();
  node('tools/docs/make-pdfs.mjs', BACKEND, samples);
  const after = blanks();
  const gone = Object.keys(before).filter((f) => !(f in after)), added = Object.keys(after).filter((f) => !(f in before));
  // A state that lost or gained a document is a decision for a person.
  if (gone.length || added.length) throw new Error(`The list of documents changed. Gone: ${gone.join(', ') || 'none'}. New: ${added.join(', ') || 'none'}. Read README.md, "Monthly refresh".`);
  const bad = await checkPdfs(BACKEND, samples);
  if (bad.length) throw new Error(bad.join('\n'));
  writeStatus(BACKEND);
  node('tools/seo/build.mjs');
  node('tools/site/home.mjs');
  const suites = fs.readdirSync(path.join(SITE, 'tools')).map((d) => path.join('tools', d)).filter((d) => fs.statSync(path.join(SITE, d)).isDirectory())
    .flatMap((d) => fs.readdirSync(path.join(SITE, d)).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(d, f)));
  // NOHM_BACKEND: docs.test.mjs then asks the server's code itself, for every document and state.
  if (spawnSync(process.execPath, ['--test', ...suites], { cwd: SITE, stdio: 'inherit', env: { ...process.env, NOHM_BACKEND: BACKEND } }).status) throw new Error('A suite failed (above).');

  const changed = Object.keys(after).filter((f) => after[f] !== before[f]);
  const { date } = JSON.parse(fs.readFileSync(path.join(SITE, 'public/free-landlord-documents/refreshed.json'), 'utf8'));
  const holds = JSON.parse(fs.readFileSync(path.join(SITE, 'tools/docs/holds.json'), 'utf8')).length;
  const month = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const title = `Free landlord documents: monthly refresh ${month}`;
  const body = [
    `${changed.length} of ${Object.keys(after).length} documents changed. The forms' words on the site ${words ? 'changed too' : 'did not change'}.${holds ? ` On hold: ${holds}.` : ''}`,
    `Made from nohm-backend ${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: BACKEND, encoding: 'utf8' }).trim()}.`,
    ...changed.map((f) => `- ${f}`),
  ].join('\n');
  console.log(`\n${title}\n\n${body}`);
  if (flag === '--commit') {
    git('add', '-A');
    // The server's side first: it is the one that prints the date.
    if (server('status', '--porcelain').trim()) server('commit', '-q', '-m', title, '--', STATUS_FILE);
    if (git('status', '--porcelain').trim()) git('commit', '-q', '-m', title, '-m', body);
    else console.log('Refreshed today already: nothing to commit.');
  }
} catch (e) {
  git('checkout', '--', '.');
  git('clean', '-fdq', 'public', 'tools');
  server('checkout', '--', STATUS_FILE);
  console.error(`\nNothing was changed. ${e.message}`);
  process.exitCode = 1;
} finally {
  fs.rmSync(samples, { recursive: true, force: true });
}
