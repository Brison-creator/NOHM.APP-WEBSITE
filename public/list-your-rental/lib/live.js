// "Your rental is live!" is said only once the page renters open has
// answered 200 (asked with HEAD, which the server doesn't count as
// someone looking). Anything else is said as it is, with another try.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 'live' (a 200), 'down' (any other answer), or 'unknown' (no answer we could read). */
export async function pageAnswers(url, { fetchImpl = fetch, tries = 5, wait = 1200, pause = sleep } = {}) {
  let last = 'unknown';
  for (let i = 0; i < tries; i += 1) {
    if (i) await pause(wait);
    try {
      const res = await fetchImpl(url, { method: 'HEAD', cache: 'no-store', credentials: 'omit' });
      if (res.status === 200) return 'live';
      last = 'down';
    } catch {
      last = 'unknown';
    }
  }
  return last;
}
