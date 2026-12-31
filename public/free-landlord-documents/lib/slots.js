// The sponsor billboards on /free-landlord-documents: which sponsor is on
// (sponsors.js), and hanging its picture on the board the page was built
// with. Elements only, never HTML strings; the picture is always a file of
// this site. The rules at the top run in Node (tools/docs/docs.test.mjs).

export const SLOTS = ['banner', 'card', 'page'];
export const LABEL = 'Sponsored';
const IMAGE = /^\/free-landlord-documents\/sponsors\/[a-z0-9][a-z0-9-]*\.(png|jpe?g|webp)$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Today in Central time, YYYY-MM-DD. */
export const today = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** What is wrong with a sponsor's block; [] when it can be shown. */
export function sponsorProblems(s) {
  const out = [];
  if (!s || typeof s !== 'object') return ['not a block'];
  if (!SLOTS.includes(s.slot)) out.push('slot');
  if (!String(s.name || '').trim()) out.push('name');
  if (!String(s.alt || '').trim()) out.push('alt');
  if (!IMAGE.test(s.image || '')) out.push('image');
  if (!/^https:\/\/[^\s/]+\.[^\s]+$/.test(s.link || '')) out.push('link');
  if (!DAY.test(s.start || '') || !DAY.test(s.end || '') || s.start > s.end) out.push('dates');
  return out;
}

/** The sponsor on a slot that day, or null (an empty billboard). */
export const sponsorFor = (list, slot, day) =>
  list.find((s) => sponsorProblems(s).length === 0 && s.slot === slot && s.start <= day && day <= s.end) || null;

/** Hangs a sponsor on its board: the picture, the link, and "Sponsored" on the lower edge. */
export function hang(board, s, doc = globalThis.document) {
  const img = doc.createElement('img');
  img.setAttribute('src', s.image);
  img.setAttribute('alt', '');
  board.querySelector('.board__face').replaceChildren(img);
  board.querySelector('.board__label').textContent = LABEL;
  board.classList.add('board--sold');
  board.setAttribute('href', s.link);
  board.setAttribute('target', '_blank');
  board.setAttribute('rel', 'sponsored noopener');
  board.setAttribute('aria-label', `${LABEL}: ${s.name}, ${s.alt}`);
}

/** Every slot on the page. An empty one is left as built. */
export function fillSlots(root, list, day = today(), doc = globalThis.document) {
  for (const board of root.querySelectorAll('[data-slot]')) {
    const s = sponsorFor(list, board.getAttribute('data-slot'), day);
    if (s) hang(board, s, doc);
  }
}
