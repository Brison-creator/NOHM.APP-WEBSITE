// The rules of /record, the work order a contractor fills in from a
// homeowner's private link (no NOHM account). Pure: no DOM, no network.
// The lists come from the server (GET work-orders/link/:token); these
// checks mirror the server's (backend src/modules/home-work-records),
// which checks everything again whatever this page did.

export const OTHER = 'Other';

/** The wording the page must use, in one place (tools/record tests hold it). */
export const COPY = {
  // Owner, 2026-12-23, word for word.
  intro: 'The homeowner wants to save this work order to their permanent record. Please fill in the details accurately.',
  aboutYou: 'Your info will be available to the homeowner for any other issues they may have, so fill in your details so they can use you again.',
  // Owner, 2026-12-23: "the homeowner uses the same contractor when they
  // have info saved x percentage of the time". The figure is the
  // survey's, read on its page on 2026-12-23; never a NOHM number.
  repeat: '68% of homeowners say they’d hire the same company again.',
  repeatSource: 'Housecall Pro survey of 1,040 U.S. homeowners, 2025.',
  label: 'Entered by the contractor. Not checked by NOHM.',
  gone: 'This link has already been used or has expired. Ask the homeowner for a new one.',
  sent: 'Sent. It’s on the home’s record.',
  invite: 'Interested in becoming a NOHM contractor? Download the app today.',
  shared: 'Your name, business, phone and anything else you enter are shared with this homeowner only, on their home’s record. It is saved as “Entered by the contractor. Not checked by NOHM.” This link works once.',
};

/** The link's token from the address (?t=), or null when it isn't one. */
export function tokenFrom(search) {
  const t = new URLSearchParams(search || '').get('t') || '';
  return /^[A-Za-z0-9_-]{40,64}$/.test(t) ? t : null;
}

/** Trimmed, with runs of spaces made one. */
export const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** A few sentences: spaces collapsed, line breaks kept (one blank line at most). */
export const tidyText = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/** A US phone as ten digits, or null. */
export function tenDigits(s) {
  const d = String(s ?? '').replace(/\D/g, '');
  const ten = d.length === 11 && d[0] === '1' ? d.slice(1) : d;
  return /^[2-9]\d{9}$/.test(ten) ? ten : null;
}

/** "(501) 555-0134" as it is typed. */
export function phonePretty(s) {
  const d = String(s ?? '').replace(/\D/g, '').replace(/^1(?=\d{10})/, '').slice(0, 10);
  if (d.length < 4) return d;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** Today on the person's own calendar, "YYYY-MM-DD". */
export function localDay(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** The trade's "What you worked on" list; Other alone for one we don't know. */
export function itemsFor(trades, tradeName) {
  const t = (trades || []).find((x) => x.name === tradeName);
  return t && Array.isArray(t.items) && t.items.length ? t.items : [OTHER];
}

/** What the form starts with: the homeowner's trade, today's date. */
export function startValues(summary, today) {
  const trades = (summary && summary.trades) || [];
  const tradeName = trades.some((t) => t.name === summary.tradeName) ? summary.tradeName : '';
  return { tradeName, workedOn: '', workedOnOther: '', action: '', workDate: today, issueFound: '', workDone: '', partsUsed: '', priceRange: '', warranty: '', contractorName: '', businessName: '', phone: '', email: '', licenseNumber: '' };
}

/** Changing the trade clears a "worked on" that isn't on the new trade's list. */
export function withTrade(values, trades, tradeName) {
  const keep = itemsFor(trades, tradeName).includes(values.workedOn);
  return { ...values, tradeName, workedOn: keep ? values.workedOn : '', workedOnOther: keep ? values.workedOnOther : '' };
}

const MAX = { workedOnOther: 80, contractorName: 80, businessName: 120, licenseNumber: 40, email: 120 };

/** What's wrong, by field, in plain words; {} when it can be sent. */
export function problems(values, { trades = [], actions = [], priceRanges = [], limits = {}, today }) {
  const v = values || {};
  const e = {};
  const textMax = limits.textMax || 1000;
  const warrantyMax = limits.warrantyMax || 300;
  const trade = trades.find((t) => t.name === v.tradeName);
  if (!trade) e.tradeName = 'Choose a trade.';
  if (!v.workedOn || !itemsFor(trades, v.tradeName).includes(v.workedOn)) e.workedOn = 'Choose what you worked on.';
  else if (v.workedOn === OTHER) {
    const own = oneLine(v.workedOnOther);
    if (!own) e.workedOnOther = 'Say what you worked on.';
    else if (own.length > MAX.workedOnOther) e.workedOnOther = `Keep this under ${MAX.workedOnOther} characters.`;
  }
  if (!actions.some((a) => a.code === v.action)) e.action = 'Choose what you did.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.workDate || '')) e.workDate = 'Choose the date of the work.';
  else if (today && v.workDate > today) e.workDate = 'The date can’t be in the future.';
  else if (v.workDate < '1990-01-01') e.workDate = 'Choose a date after 1990.';

  const text = (key, max, missing) => {
    const t = tidyText(v[key]);
    if (!t) { if (missing) e[key] = missing; } else if (t.length > max) e[key] = `Keep this under ${max.toLocaleString('en-US')} characters.`;
  };
  text('issueFound', textMax, 'Say what the issue was.');
  text('workDone', textMax, 'Say what was done.');
  text('partsUsed', textMax, null);
  text('warranty', warrantyMax, null);
  if (v.priceRange && !priceRanges.some((p) => p.code === v.priceRange)) e.priceRange = 'Choose a price range from the list.';

  const line = (key, missing) => {
    const t = oneLine(v[key]);
    if (!t) { if (missing) e[key] = missing; } else if (t.length > MAX[key]) e[key] = `Keep this under ${MAX[key]} characters.`;
  };
  line('contractorName', 'Enter your name.');
  line('businessName', 'Enter your business name.');
  line('licenseNumber', null);
  if (!oneLine(v.phone)) e.phone = 'Enter a phone number.';
  else if (!tenDigits(v.phone)) e.phone = 'Enter a 10-digit phone number.';
  const email = oneLine(v.email);
  if (email && (email.length > MAX.email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))) e.email = 'Enter an email address like name@example.com, or leave it empty.';
  return e;
}

/** The order the fields are on the page: the first one wrong gets the focus. */
export const FIELD_ORDER = ['tradeName', 'workedOn', 'workedOnOther', 'action', 'workDate', 'issueFound', 'workDone', 'partsUsed', 'priceRange', 'warranty', 'files', 'contractorName', 'businessName', 'phone', 'email', 'licenseNumber'];

export function firstProblem(errors) {
  return FIELD_ORDER.find((k) => errors[k]) || Object.keys(errors)[0] || null;
}

/**
 * The form as the server takes it: [name, value] pairs, tidied, an
 * empty optional left out, "worked on" in the person's own words only
 * with Other. Never a date or time of sending: the server stamps that.
 */
export function payloadFields(values) {
  const v = values || {};
  const out = [];
  const put = (k, val) => { if (val) out.push([k, val]); };
  put('tradeName', v.tradeName);
  put('workedOn', v.workedOn);
  if (v.workedOn === OTHER) put('workedOnOther', oneLine(v.workedOnOther));
  put('action', v.action);
  put('workDate', v.workDate);
  put('issueFound', tidyText(v.issueFound));
  put('workDone', tidyText(v.workDone));
  put('partsUsed', tidyText(v.partsUsed));
  put('priceRange', v.priceRange);
  put('warranty', tidyText(v.warranty));
  put('contractorName', oneLine(v.contractorName));
  put('businessName', oneLine(v.businessName));
  put('phone', tenDigits(v.phone) || '');
  put('email', oneLine(v.email).toLowerCase());
  put('licenseNumber', oneLine(v.licenseNumber));
  return out;
}

// ─── Attachments ─────────────────────────────────────────────────────

const PHOTO = /^image\/(jpeg|png|webp|heic|heif)$/;
const PHOTO_NAME = /\.(jpe?g|png|webp|heic|heif)$/i;
/** What the two file pickers offer. */
export const ACCEPT = { invoice: 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.heic,.heif,.pdf', photos: 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif' };

export const isPhoto = (f) => PHOTO.test(f.type || '') || (!f.type && PHOTO_NAME.test(f.name || ''));
export const isPdf = (f) => f.type === 'application/pdf' || (!f.type && /\.pdf$/i.test(f.name || ''));
/** A picture this browser can shrink itself (HEIC only where the phone hands it over as JPEG). */
export const canShrink = (f) => /^image\/(jpeg|png|webp)$/.test(f.type || '');

const mb = (bytes) => Math.round(bytes / (1024 * 1024));

/** Why one more file can't be added to [kind] ('invoice' | 'photos'), or null. */
export function fileProblem(file, kind, { count = 0, maxFiles = 8, fileMaxBytes = 5 * 1024 * 1024 } = {}) {
  if (count >= maxFiles) return `You can attach up to ${maxFiles} files.`;
  const photo = isPhoto(file);
  if (kind === 'photos' && !photo) return 'Photos must be JPG, PNG, WebP or HEIC pictures.';
  if (kind === 'invoice' && !photo && !isPdf(file)) return 'An invoice must be a picture, a screenshot or a PDF.';
  if (!file.size) return 'That file is empty.';
  // A picture we can shrink is shrunk before it is measured (app.js).
  if (!canShrink(file) && file.size > fileMaxBytes) return isPdf(file) ? `That PDF is over ${mb(fileMaxBytes)} MB. Send a photo of the invoice instead.` : `That photo is over ${mb(fileMaxBytes)} MB. Send a screenshot of it instead.`;
  return null;
}

/** A shrunk picture that is still too big. */
export function stillTooBig(size, fileMaxBytes = 5 * 1024 * 1024) {
  return size > fileMaxBytes ? `That picture is over ${mb(fileMaxBytes)} MB even after shrinking. Try a screenshot of it instead.` : null;
}

/** The size to draw a picture at so its longer side is at most [max]. */
export function fitWithin(width, height, max = 2000) {
  const longer = Math.max(width, height);
  if (!longer || longer <= max) return { width, height, scaled: false };
  const k = max / longer;
  return { width: Math.round(width * k), height: Math.round(height * k), scaled: true };
}

/** The whole request must stay under the server's 25 MB; a little room is left. */
export const TOTAL_MAX_BYTES = 24 * 1024 * 1024;
export function totalProblem(files) {
  const total = (files || []).reduce((n, f) => n + (f.size || 0), 0);
  return total > TOTAL_MAX_BYTES ? 'Together these files are too large to send. Remove one and try again.' : null;
}

// ─── What the server said ────────────────────────────────────────────

/**
 * A failed call, as what the page does next: 'gone' (the link is used,
 * expired, cancelled or unknown, or the feature is off: the same 404),
 * 'invalid' (fields to fix), 'busy' (too many tries), 'large', 'retry'.
 */
export function failureOf(status, body) {
  const b = body || {};
  if (status === 404 || status === 410) return { kind: 'gone', message: COPY.gone };
  if (status === 400) {
    const fields = b.fields && typeof b.fields === 'object' ? b.fields : {};
    const message = Array.isArray(b.message) ? b.message.filter((m) => typeof m === 'string').join(' ') : typeof b.message === 'string' ? b.message : '';
    return { kind: 'invalid', fields, message: message || 'Something on the form needs another look.' };
  }
  if (status === 413) return { kind: 'large', message: 'These files are too large to send. Remove one and try again.' };
  if (status === 429) return { kind: 'busy', message: 'That’s a lot of tries. Wait a few minutes and try again.' };
  return { kind: 'retry', message: 'We couldn’t send it. Check your connection and try again. Nothing was lost.' };
}

// ─── After Send: joining NOHM ────────────────────────────────────────

/** "Ray Diaz" as first and last name. */
export function splitName(name) {
  const parts = oneLine(name).split(' ').filter(Boolean);
  return { firstName: parts[0] || '', lastName: parts.slice(1).join(' ') };
}

/**
 * The web sign-up's link with what they just typed carried in it. /join
 * reads no query parameters today (it prefills from this tab's
 * storage, joinPrefill below), so these are there for when it does.
 */
export function joinLink(values, trade) {
  const q = new URLSearchParams({ from: 'record' });
  const add = (k, val) => { if (val) q.set(k, val); };
  add('name', oneLine(values.contractorName));
  add('business', oneLine(values.businessName));
  add('phone', tenDigits(values.phone) || '');
  add('trade', trade ? trade.name : '');
  return `/join/?${q.toString()}`;
}

/** What /join's own prefill takes (nohm/pro-prefill.js), from this form. */
export function joinPrefill(values, trade) {
  const { firstName, lastName } = splitName(values.contractorName);
  return { firstName, lastName, phone: tenDigits(values.phone) || '', email: oneLine(values.email).toLowerCase(), businessName: oneLine(values.businessName).slice(0, 40), tradeId: (trade && trade.id) || '' };
}

/** The store badges' links, counted like every other page's. */
export const STORE_LINKS = { ios: '/get/?to=ios&from=record', android: '/get/?to=android&from=record' };

/** "12 Oak St" of "12 Oak St, Little Rock, AR". */
export function streetOf(address) {
  return oneLine(String(address || '').split(',')[0]);
}
