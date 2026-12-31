// What the monthly law check still has to do, and whether its log is in order.
// law-check.md is the procedure.
//
//   node tools/docs/law-check.mjs [day]     lists what the log lacks for a check finished that day (today)
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const listOf = (c) => (Array.isArray(c) ? c : c ? [c] : []);

/** What is wrong with one entry of law-check-log.json. */
export function logProblems(x) {
  const bad = [];
  if (!DAY.test(x.date)) bad.push('date: YYYY-MM-DD');
  if (!/^[A-Z]{2}$/.test(x.state)) bad.push('state: two letters');
  if (!/^https:\/\//.test(x.source)) bad.push('source: the address that was read');
  if (typeof x.changed !== 'string') bad.push('changed: what changed, or ""');
  if (!['high', 'medium', 'low'].includes(x.confidence)) bad.push('confidence: high, medium or low');
  if (!['none', 'needs owner review'].includes(x.action)) bad.push('action: none, or needs owner review');
  if (x.changed && x.action === 'none' && !x.why) bad.push('why: why a change needs nothing');
  return bad;
}

/** The states and citations with no entry in the 31 days up to `day`. */
export function lawCheckGaps(statutes, log, day) {
  const from = new Date(Date.parse(`${day}T00:00:00Z`) - 31 * 864e5).toISOString().slice(0, 10);
  const run = log.filter((x) => x.date > from && x.date <= day && !logProblems(x).length);
  const gaps = [];
  for (const state of [...new Set(statutes.map((x) => x.state))]) {
    const mine = run.filter((x) => x.state === state);
    const read = new Set(mine.flatMap((x) => listOf(x.citation)));
    const cited = new Set(statutes.filter((x) => x.state === state).flatMap((x) => x.citations));
    // Every state needs its row for new laws, the one with no citation.
    if (!mine.some((x) => !listOf(x.citation).length)) gaps.push(`${state}: new laws`);
    for (const c of cited) if (!read.has(c)) gaps.push(`${state}: ${c}`);
  }
  return gaps;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const json = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
  const gaps = lawCheckGaps(json('statutes.json'), json('law-check-log.json'), process.argv[2] || new Date().toISOString().slice(0, 10));
  console.log(gaps.length ? `${gaps.join('\n')}\n${gaps.length} still to check` : 'Every state and every law cited has been checked.');
}
