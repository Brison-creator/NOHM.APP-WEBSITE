// The listing's facts without a browser: what each step checks before it
// is sent (the same limits as the server's ListingDto), which step is next,
// and how the facts are said. Pure, so tools/list-your-rental tests it in
// Node. The server checks everything again and decides.

import { centsOf, ymdOf, dollars, bedsWords, bathsWords, ymdWords } from '../../join/lib/landlord.js';

export const STEPS = [
  ['home', 'The home'],
  ['costs', 'The costs'],
  ['photos', 'Photos'],
  ['amenities', 'What it has'],
  ['about', 'Description'],
  ['renters', 'Who can apply'],
  ['preview', 'Preview'],
];

/** The steps this server has: no amenities from an older one, no criteria while its switch is off. */
export function stepsFor({ options, criteria } = {}) {
  return STEPS.filter(([k]) => (k !== 'amenities' || (options && options.amenities.length)) && (k !== 'renters' || criteria));
}

export const HOME_TYPES = [['HOUSE', 'House'], ['CONDO', 'Apartment or condo'], ['TOWNHOUSE', 'Townhouse']];
export const PETS = [['ASK', 'Ask me'], ['NONE', 'No pets'], ['CATS', 'Cats OK'], ['DOGS', 'Dogs OK'], ['CATS_AND_DOGS', 'Cats and dogs OK']];
export const LEASES = [1, 3, 6, 9, 12, 18, 24];
export const MAX_PHOTOS = 20;
export const MAX_FEES = 10;
export const DESCRIPTION_MAX = 5000;

const wordOf = (list, key) => (list.find(([k]) => k === key) || [])[1] || null;
export const petWords = (k) => wordOf(PETS, k);
export const homeTypeWords = (k) => wordOf(HOME_TYPES, k);
export const leaseWords = (n) => `${n}-month lease`;

/** The home step: { ok, errors, body, valid }. `valid`: the answers that stand on their own (autosaved as they're given). */
export function homeInput({ homeType, beds, baths, sqft }) {
  const errors = {};
  const valid = {};
  if (HOME_TYPES.some(([k]) => k === homeType)) valid.homeType = homeType;
  else errors.homeType = 'Pick one.';
  const b = beds === '' || beds == null ? NaN : Number(beds);
  if (Number.isInteger(b) && b >= 0 && b <= 20) valid.beds = b;
  else errors.beds = 'Pick the bedrooms.';
  const ba = baths === '' || baths == null ? NaN : Number(baths);
  if (ba > 0 && ba <= 20) valid.baths = ba;
  else errors.baths = 'Pick the bathrooms.';
  const sq = String(sqft ?? '').replace(/[,\s]/g, '');
  if (!sq) valid.sqft = null;
  else if (/^\d+$/.test(sq) && Number(sq) >= 50 && Number(sq) <= 50000) valid.sqft = Number(sq);
  else errors.sqft = 'From 50 to 50,000, or leave it empty.';
  return result(errors, valid);
}

function result(errors, valid) {
  const ok = Object.keys(errors).length === 0;
  return { ok, errors, valid, body: ok ? valid : null };
}

/** One fee row as the server keeps it, or why it can't be: { fee } or { error }; both null for a row left blank. */
export function feeInput({ label, amount, cadence, refundable, required }) {
  const name = String(label || '').trim().replace(/\s+/g, ' ');
  if (!name && !String(amount || '').trim()) return { fee: null, error: null };
  if (!name) return { fee: null, error: 'Say what the fee is for.' };
  if (name.length > 40) return { fee: null, error: 'Keep the name to 40 characters.' };
  const cents = centsOf(amount);
  if (!cents) return { fee: null, error: 'Enter the amount.' };
  if (cents > 5_000_000) return { fee: null, error: 'That amount is too high.' };
  return { fee: { label: name, cents, cadence: cadence === 'ONE_TIME' ? 'ONE_TIME' : 'MONTHLY', refundable: Boolean(refundable), required: Boolean(required) }, error: null };
}

/** The costs step. `extras`: the server takes utilities and fees (an older one refuses fields it doesn't know). */
export function costsInput({ rent, deposit, availableOn, leaseMonths, pets, utilities = [], fees = [] }, extras) {
  const errors = {};
  const valid = {};
  const rentCents = centsOf(rent);
  if (rentCents == null || rentCents < 100) errors.rent = 'Enter the monthly rent.';
  else if (rentCents > 5_000_000) errors.rent = 'Rent can be up to $50,000 a month.';
  else valid.rentCents = rentCents;
  const dep = String(deposit ?? '').trim();
  const depCents = dep ? centsOf(dep) : null;
  if (dep && (depCents == null || depCents > 10_000_000)) errors.deposit = 'Enter an amount, or leave it empty.';
  else valid.depositCents = depCents;
  const day = ymdOf(availableOn);
  if (day) valid.availableOn = day;
  else errors.availableOn = 'Pick the day it’s available.';
  const months = Number(leaseMonths);
  if (Number.isInteger(months) && months >= 1 && months <= 36) valid.leaseMonths = months;
  if (petWords(pets)) valid.pets = pets;
  if (extras) {
    valid.utilitiesIncluded = [...utilities];
    const rows = fees.map(feeInput);
    errors.fees = rows.map((r) => r.error);
    if (!errors.fees.some(Boolean)) {
      delete errors.fees;
      valid.fees = rows.map((r) => r.fee).filter(Boolean);
    }
  }
  return result(errors, valid);
}

export function descriptionInput(text) {
  const t = String(text || '').trim();
  if (t.length > DESCRIPTION_MAX) return result({ description: 'Keep it under 5,000 characters.' }, {});
  return result({}, { description: t });
}

/**
 * The server's GET /listings/public/options as { amenities, utilities },
 * each [{ group, items: [{ key, label }] }]; null for an older server.
 * Takes the keys as one flat list (each with its group) or already grouped.
 */
export function readOptions(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const grouped = (list) => {
    const out = [];
    const put = (group, o) => {
      if (!o || typeof o.key !== 'string' || typeof o.label !== 'string') return;
      let g = out.find((x) => x.group === group);
      if (!g) out.push((g = { group, items: [] }));
      g.items.push({ key: o.key, label: o.label });
    };
    for (const o of Array.isArray(list) ? list : []) {
      const inner = o && (o.items || o.options);
      if (Array.isArray(inner)) inner.forEach((i) => put(o.label || o.group || '', i));
      else put((o && (o.groupLabel || o.group)) || '', o);
    }
    return out;
  };
  const amenities = grouped(raw.amenities);
  const utilities = grouped(raw.utilities || raw.utilitiesIncluded);
  return amenities.length || utilities.length ? { amenities, utilities } : null;
}

/** The labels of the chosen keys, in the server's order. */
export function labelsOf(groups, keys) {
  const on = new Set(keys || []);
  return (groups || []).flatMap((g) => g.items).filter((i) => on.has(i.key)).map((i) => i.label);
}

/** What still stands between a listing and Publish: [{ step, text }]. */
export function missing(l, { criteria } = {}) {
  const out = [];
  if (!l || l.beds == null || l.baths == null) out.push({ step: 'home', text: 'Add the bedrooms and bathrooms.' });
  if (!l || !l.id || !(l.rentCents > 0) || !l.availableOn) out.push({ step: 'costs', text: 'Add the rent and the day it’s available.' });
  if (!l || !(l.photos || []).length) out.push({ step: 'photos', text: 'Add at least one photo.' });
  if (criteria && !(criteria.current && criteria.noticeAcknowledged)) out.push({ step: 'renters', text: 'Choose who can apply.' });
  return out;
}

/** Whether a step can be opened with what there is (a link, a reload, the phone's Back). */
export function stepOpen(step, l, steps) {
  if (!steps.some(([k]) => k === step)) return false;
  if (step === 'home') return true;
  if (step === 'costs') return Boolean(l && l.beds != null && l.baths != null);
  return Boolean(l && l.id);
}

/** The first step with something still to do, for a landlord back to a draft. */
export function nextStep(l, steps, { criteria } = {}) {
  const has = (k) => steps.some(([s]) => s === k);
  const first = missing(l, { criteria })[0];
  if (first && first.step !== 'renters') return first.step;
  if (has('amenities') && !(l.amenities || []).length && !String(l.description || '').trim()) return 'amenities';
  if (!String(l.description || '').trim()) return 'about';
  return first && has('renters') ? 'renters' : 'preview';
}

/**
 * A new listing's first answers, offered and never saved on their own: what
 * the rental's last listing said, and the rent already set on the rental.
 */
export function startingFrom({ lastLeased, planned } = {}) {
  const out = {};
  for (const k of ['homeType', 'beds', 'baths', 'sqft', 'depositCents', 'leaseMonths', 'pets', 'description', 'amenities', 'utilitiesIncluded', 'fees', 'rentCents']) {
    if (lastLeased && lastLeased[k] != null) out[k] = lastLeased[k];
  }
  if (planned && planned.rentCents > 0) {
    out.rentCents = planned.rentCents;
    if (planned.startsOn) out.availableOn = String(planned.startsOn).slice(0, 10);
  }
  return out;
}

/** "3 beds · 2 baths · 1,400 sq ft". */
export function factsLine(l) {
  return [
    l.beds != null ? bedsWords(l.beds) : null,
    l.baths != null ? bathsWords(l.baths) : null,
    l.sqft ? `${Number(l.sqft).toLocaleString('en-US')} sq ft` : null,
  ].filter(Boolean).join(' · ');
}

/** "Available now" once the day has come, else "Available March 1, 2027". */
export function availableWords(ymd, today) {
  if (!ymd) return '';
  return String(ymd).slice(0, 10) <= today ? 'Available now' : `Available ${ymdWords(ymd)}`;
}

/** A fee as renters read it: "$25 a month, required". */
export function feeWords(f) {
  const bits = [`${dollars(f.cents)}${f.cadence === 'MONTHLY' ? ' a month' : ' once'}`, f.required ? 'required' : 'optional'];
  if (f.refundable) bits.push('refundable');
  return bits.join(', ');
}

/** The preview's cost rows, and the server's two totals when it gives them (never worked out here). */
export function costRows(l) {
  const rows = [['Rent', `${dollars(l.rentCents)} a month`]];
  rows.push(['Deposit', l.depositCents == null ? 'Not listed' : dollars(l.depositCents)]);
  for (const f of l.fees || []) rows.push([f.label, feeWords(f)]);
  const totals = [];
  if (l.monthlyTotalCents > 0) totals.push(['Each month', dollars(l.monthlyTotalCents)]);
  if (l.moveInTotalCents > 0) totals.push(['To move in', dollars(l.moveInTotalCents)]);
  return { rows, totals };
}

/** A picker row's words: [state, button]. */
export function rentalState(listing) {
  if (!listing) return ['Not listed', 'List it'];
  if (listing.status === 'LISTED') return listing.live === false ? [hiddenWords(listing.hiddenBecause), 'Open'] : ['Listed', 'Share'];
  if (listing.status === 'PAUSED') return ['Paused', 'Open'];
  return ['Draft', 'Continue'];
}

/** Why a published listing isn't showing (the server's hiddenBecause). */
export function hiddenWords(why) {
  return {
    LEASED: 'Not showing: this rental has a tenant',
    RENTAL_REMOVED: 'Not showing: the rental was removed',
    LANDLORD_UNAVAILABLE: 'Not showing: your account needs attention',
  }[why] || 'Not showing';
}

/** Whether a typed address is this rental's: its number and first street word. */
export function sameStreet(typed, street) {
  const key = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).slice(0, 2).join(' ');
  const k = key(typed);
  return /^\d+\w* \w/.test(k) && k === key(street);
}

/** Only a web address is ever linked or copied. */
export function webUrl(u) {
  try {
    const x = new URL(String(u));
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null;
  } catch {
    return null;
  }
}

/** The link to share: the short one, or the page's own on an older server. */
export const shareLink = (l) => webUrl(l && (l.shareUrl || l.url));
/**
 * Where a saved photo can be seen. The storage itself is private, so a live
 * listing's photos are read from its public copy (backend listing-share.ts
 * publicPhotoUrl); a draft's stays as the server gave it.
 */
export function photoSrc(l, url, apiBase) {
  const m = /\/listings\/[A-Za-z0-9]+\/([A-Za-z0-9-]+\.(?:jpg|png|webp))$/.exec(url);
  return m && l && l.live && l.slug ? `${apiBase}/listings/public/${encodeURIComponent(l.slug)}/photos/${m[1]}` : url;
}

/** The QR picture and the flyer hang off the short link; null without one. */
export function shareExtra(l, what) {
  const u = webUrl(l && l.shareUrl);
  return u ? `${u.replace(/\/+$/, '')}/${what}` : null;
}
