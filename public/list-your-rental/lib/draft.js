// What a landlord typed, kept safe.
//
// Before an account: only the address, in this browser (START_KEY), taken
// up once by addRental and then removed.
//
// After it: the listing's draft is the server's. Every answer is first
// written here (pending, by account and rental), then sent; an answer is
// dropped from here only when the server has it. The server starts a
// listing only with a rent and a date, so the home's facts wait here until
// the costs step, then go in the one request that makes the draft. Saves
// go one at a time, so two can't make two drafts or land out of order.

export const START_KEY = 'nohm.list.start';
const PREFIX = 'nohm.list.';

export function readKept(store, key) {
  try { return JSON.parse(store.getItem(key) || 'null'); } catch { return null; }
}
export function keep(store, key, value) {
  try {
    if (value == null) store.removeItem(key);
    else store.setItem(key, JSON.stringify(value));
  } catch { /* storage off: it still works for this page load */ }
}
/** Signing out on a shared computer: nothing of theirs stays. */
export function forgetAll(store) {
  try {
    for (const k of Object.keys(store)) if (k.startsWith(PREFIX)) store.removeItem(k);
  } catch { /* storage off */ }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * @param listing  the server's open listing, or null
 * @param create(body) makes it; `update(id, body)` changes it; both resolve to the listing
 * @param onStatus('saved'|'local'|'saving'|'error')
 */
export function createDraft({ store, key, listing = null, create, update, onStatus = () => {} }) {
  const kept = readKept(store, key);
  // Left here by a save that failed. If the listing has changed since (the
  // app, another phone), what the server has is newer: this is let go.
  let pending = kept && kept.pending && (kept.base || null) === ((listing && listing.updatedAt) || null) ? kept.pending : {};
  let current = listing;
  let running = null;
  let status = 'saved';
  const say = (s) => { status = s; onStatus(s); };
  const write = () => keep(store, key, Object.keys(pending).length ? { pending, base: (current && current.updatedAt) || null } : null);
  if (kept && !Object.keys(pending).length) write();

  async function run() {
    while (Object.keys(pending).length) {
      if (!current && !(pending.rentCents && pending.availableOn)) { say('local'); return current; }
      const sent = { ...pending };
      say('saving');
      let res;
      try {
        res = current ? await update(current.id, sent) : await create(sent);
      } catch (ex) {
        say('error');
        throw ex;
      }
      current = res;
      // Changed again while it was on its way: that answer still has to go.
      for (const k of Object.keys(sent)) if (same(pending[k], sent[k])) delete pending[k];
      write();
    }
    say('saved');
    return current;
  }

  return {
    /** The listing with what is still on its way laid over it. */
    get values() { return { ...(current || {}), ...pending }; },
    get listing() { return current; },
    get status() { return status; },
    get waiting() { return Object.keys(pending).length > 0; },
    /** The server answered some other way (a photo, publishing). */
    take(l) { if (l && l.id) { current = l; write(); } },
    set(patch) {
      for (const [k, v] of Object.entries(patch)) {
        if (current && same(current[k] ?? null, v ?? null)) delete pending[k];
        else pending[k] = v;
      }
      write();
    },
    /** An answer the server refused for good: not sent again. */
    drop(k) { delete pending[k]; write(); },
    flush() {
      // A save under way picks up what was just set when it loops.
      if (!running) running = run().finally(() => { running = null; });
      return running;
    },
  };
}
