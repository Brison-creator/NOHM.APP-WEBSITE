// Copying, honestly. copyText() resolves true only when the browser said
// the words are on the clipboard; on false the page shows them selected so
// the person can copy by hand (manualCopy). Never says "copied" on a guess.

import { h } from './dom.js';

/** The older way, for browsers (and Facebook's own) that refuse the Clipboard API. */
function copyByCommand(text, doc) {
  const box = doc.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  doc.body.appendChild(box);
  const had = doc.activeElement;
  try {
    box.select();
    box.setSelectionRange(0, text.length);
    return doc.execCommand('copy') === true;
  } catch {
    return false;
  } finally {
    box.remove();
    if (had && had.focus) had.focus({ preventScroll: true });
  }
}

export async function copyText(text, { nav = navigator, doc = document } = {}) {
  if (!text) return false;
  try {
    if (nav.clipboard && nav.clipboard.writeText) {
      await nav.clipboard.writeText(text);
      return true;
    }
  } catch { /* refused: the older way */ }
  return copyByCommand(text, doc);
}

/**
 * The phone's own share sheet: 'shared', 'closed' (they closed it: say
 * nothing), or 'none' (there isn't one, or it failed: copy instead).
 */
export async function nativeShare(data, nav = navigator) {
  if (typeof nav.share !== 'function') return 'none';
  try {
    await nav.share(data);
    return 'shared';
  } catch (ex) {
    return ex && ex.name === 'AbortError' ? 'closed' : 'none';
  }
}

/** The words in a box, selected, for copying by hand. */
export function manualCopy(text, label) {
  const id = `copy-${Math.random().toString(36).slice(2, 8)}`;
  const box = h('textarea', { id, readOnly: true, rows: Math.min(10, Math.max(2, Math.ceil(text.length / 38))), value: text });
  const pick = () => { box.focus({ preventScroll: true }); box.select(); box.setSelectionRange(0, text.length); };
  box.addEventListener('click', pick);
  setTimeout(pick, 0);
  return h('label.b-field.manual-copy', { htmlFor: id, role: 'group' }, [h('span.b-label', label), box]);
}
