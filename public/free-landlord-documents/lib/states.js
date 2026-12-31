// What a picked state means on /free-landlord-documents, with no page in it:
// the search, the words on each card, the count and the filter. Runs in Node
// too (tools/docs/picker.test.mjs).

const plain = (s) => s.toLowerCase().replace(/[^a-z ]+/g, '').replace(/\s+/g, ' ').trim();
// What people type for a place whose name is something else.
const ALSO = { DC: ' washington dc' };

/** The states a search finds: a postal code or the start of a word first, then anywhere in the name. */
export function findStates(states, query) {
  const q = plain(query);
  if (!q) return states;
  const words = (s) => ` ${plain(s.name)}${ALSO[s.code] || ''}`;
  const code = states.filter((s) => s.code.toLowerCase() === q);
  const start = states.filter((s) => !code.includes(s) && words(s).includes(` ${q}`));
  const found = [...code, ...start];
  return found.length ? found : states.filter((s) => words(s).includes(q));
}

/**
 * Where a document is for a state: 'pdf', 'app', 'none' (no such form there),
 * 'wait' (no PDF there yet, and the app has no such form) or 'held' (on hold,
 * tools/docs/holds.json). `missing` is the states a PDF leaves out where the app
 * makes the form, or the states the app's form leaves out; `wait` the states a
 * PDF isn't given out in yet.
 */
export function whereIs(kind, missing, state, held = [], wait = []) {
  if (state && held.includes(state)) return 'held';
  if (state && kind === 'pdf' && wait.includes(state)) return 'wait';
  if (!state || !missing.includes(state)) return kind;
  return kind === 'pdf' ? 'app' : 'none';
}

/** The words on a document's button or line. */
export const wordsFor = (where, name) => ({
  pdf: `Download for ${name}`,
  app: `Made in the app for ${name}`,
  none: `Not made for ${name}`,
  wait: `Being confirmed for ${name}`,
  held: `Being updated for ${name}`,
}[where]);

/** "Arkansas: 12 to download, 3 in the app, 2 being confirmed." */
export function summary(name, places) {
  const n = (where) => places.filter((p) => p === where).length;
  return `${name}: ${n('pdf')} to download, ${n('app')} in the app${n('wait') ? `, ${n('wait')} being confirmed` : ''}${n('held') ? `, ${n('held')} being updated` : ''}.`;
}

/** Whether a card shows under a filter chip: 'all', 'pdf' or 'app'. */
export const shows = (filter, where) => filter === 'all' || filter === where;

// The pick is kept in this browser only, and only as the state's name.
const KEY = 'nohm-docs-state';
export function savedState(states, store) {
  try {
    const slug = store().getItem(KEY);
    return states.find((s) => s.slug === slug) || null;
  } catch { return null; }
}
export function saveState(state, store) {
  try { store().setItem(KEY, state.slug); } catch { /* a private window: the pick lasts for this page */ }
}
