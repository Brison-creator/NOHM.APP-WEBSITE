// Where a renter was in their results, so Back (and a listing's "Rentals"
// link) opens the same homes at the same place. One entry per page in the
// browser's history, named by the key the search keeps in history.state:
// { href, y, res, at }. Kept in this tab's sessionStorage only. Pure but
// for the storage it is handed: tools/rentals tests it in Node.

const STORE = 'rentals:results';
const KEEP = 10;
/** An answer older than this is asked for again (the place on the page still stands). */
export const FRESH_MS = 5 * 60_000;

export function resultsMemory(storage, now = () => Date.now()) {
  const read = () => {
    try {
      const v = JSON.parse(storage().getItem(STORE));
      if (v && Array.isArray(v.pages)) return v;
    } catch {
      /* storage off, or not ours */
    }
    return { pages: [], resume: null };
  };
  const write = (v) => {
    try {
      storage().setItem(STORE, JSON.stringify(v));
    } catch {
      /* storage off or full: Back still opens the same search, at its top */
    }
  };
  return {
    key: () => Math.random().toString(36).slice(2, 10),
    /** Adds to (or starts) the entry for [key]; the newest is the last one. */
    save(key, patch) {
      const v = read();
      const was = v.pages.find((p) => p.key === key) || { key, y: 0 };
      const next = { ...was, ...patch, ...('res' in patch ? { at: now() } : {}) };
      write({ ...v, pages: [...v.pages.filter((p) => p.key !== key), next].slice(-KEEP) });
    },
    /** The entry for [key] at [href]; its `res` is null once it's stale. */
    get(key, href) {
      const p = read().pages.find((x) => x.key === key);
      if (!p || p.href !== href) return null;
      return { ...p, res: p.res && now() - p.at < FRESH_MS ? p.res : null };
    },
    /** The results page looked at last, for "Rentals" on a listing. */
    last() {
      const p = read().pages.at(-1);
      return p && /^\/rentals\/(zip\/\d{5}(\?[\w=&%.-]*)?)?$/.test(p.href) ? p : null;
    },
    /** The next search page opened takes up where [key] was (a link, not the browser's Back). */
    resume(key) {
      write({ ...read(), resume: key });
    },
    /** That key, once. */
    takeResume() {
      const v = read();
      if (v.resume) write({ ...v, resume: null });
      return v.resume || null;
    },
  };
}
