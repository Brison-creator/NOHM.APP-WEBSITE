// The agreement before a first download on /free-landlord-documents (owner,
// 2026-12-31): its words, the checks on what is typed, and what this browser
// keeps. With no page in it: tools/seo/build.mjs and tools/docs/agree.test.mjs
// run it too.

/**
 * The version of AGREE and HONEST. Change any of their words and change this
 * (the day's date): every browser is asked again, and the server's record says
 * which words were agreed to. This file's history has the words of each.
 */
export const DOC_TERMS_VERSION = '2026-12-31';
/** The same for DISCLOSURE. It is recorded; nobody is asked again for it. */
export const DISCLOSURE_VERSION = '2026-12-31';

/** The app's own words before a landlord uses its legal forms (server: legal-forms/forms-terms.ts), as they are there. */
export const AGREE = 'By agreeing, you accept that you use NOHM’s legal forms and notices at your own risk, that you are responsible for what you serve and file, and you agree not to hold NOHM, its owners or its employees responsible for any loss, claim or outcome from using them.';
/** Also under the documents on every page. */
export const HONEST = 'These are general templates, not legal advice. You fill them in, check them against your own state and local rules, and send them yourself. NOHM doesn’t send or serve them. You use them at your own risk.';
export const CODE_NOTE = 'We email you a code to confirm it’s you.';
export const DISCLOSURE = 'We keep your name and email with this agreement, and we may email you about NOHM for landlords. Unsubscribe any time.';

/** Said beside the name: the server prints it (nohm-backend legal-forms/public-documents/public-documents.ts, publicDocumentPdf). */
export const STAMP_NOTE = 'Your name and the date go at the foot of every page you download.';

export const NAME_MAX = 100;
const line = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** The name as it is sent, or '' when it isn't one yet: at least two letters, in any alphabet. */
export function nameFrom(typed) {
  const name = line(typed);
  return name.length <= NAME_MAX && /\p{L}[^\p{L}]*\p{L}/u.test(name) ? name : '';
}
/** The email as it is sent, or '' when it can't be one. */
export function emailFrom(typed) {
  const email = line(typed).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(email) && email.length <= 254 ? email : '';
}
/** The six digits, however they were pasted, or ''. */
export function codeFrom(typed) {
  const code = String(typed ?? '').replace(/\D/g, '');
  return code.length === 6 ? code : '';
}

// Kept in this browser: the name shown under the picker, and the server's
// receipt. Never the email.
const KEY = 'nohm-docs-agreed';
/** The agreement this browser has for today's words, or null. */
export function savedAgreement(store, version = DOC_TERMS_VERSION) {
  try {
    const kept = JSON.parse(store().getItem(KEY));
    return kept && kept.version === version && nameFrom(kept.name) && kept.receipt && typeof kept.receipt === 'string' ? kept : null;
  } catch { return null; }
}
export function saveAgreement(agreement, store) {
  try { store().setItem(KEY, JSON.stringify(agreement)); } catch { /* a private window: it lasts for this page */ }
}

export function forgetAgreement(store) {
  try { store().removeItem(KEY); } catch { /* nothing was kept */ }
}

/** A failed send, check or download, in the page's words. */
export function problem(ex) {
  const said = {
    CODE_WRONG: 'That code isn’t right. Check the email and try again.',
    CODE_EXPIRED: 'That code has expired. Send a new one.',
    CODE_TRIES: 'Too many tries. Send a new code.',
    APPLE_SIGN_IN_ENDED: 'That Apple sign-in ran out. Try again, or use a code by email.',
    NOT_AVAILABLE: 'That document isn’t available for that state right now.',
    EMAIL_NOT_PROVEN: 'That sign-in didn’t confirm an email. Use a code by email.',
  }[ex && ex.code];
  if (said) return said;
  if (ex && ex.status === 429) return 'Too many tries from here. Wait an hour, then try again.';
  if (ex && ex.status === 503) return 'We couldn’t send the code. Try again in a minute.';
  // Google's token refused, or something typed that the server won't take.
  if (ex && ex.status === 401) return 'That sign-in didn’t go through. Try again, or use a code by email.';
  return (ex && ex.status === 400 && 'Check your name and email, then try again.') || (ex && ex.message) || 'Something went wrong. Try again.';
}
