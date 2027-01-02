// What a rental shows on /rentals, as pure rules over the server's
// public listing (GET /listings/public and /listings/public/:slug): the
// price and facts lines, the address, highlights, grouped features,
// costs, and the contact form's body. Only what the listing has: nothing
// is guessed, estimated or filled in. No DOM, no network.

import { formTrapField } from '../../nohm/form-traps.js';

/** "$1,550" from cents (cents shown only when there are some). */
export function dollars(cents) {
  const n = Math.round(Number(cents) || 0) / 100;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** "$1,550/mo". */
export const rentLine = (l) => `${dollars(l.rentCents)}/mo`;

const plural = (n, one, many) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** "4 Beds · 2 Baths · 1,720 Sqft" ("Studio" for 0 beds); only what's known. */
export function factsLine(l) {
  const parts = [];
  if (l.beds === 0) parts.push('Studio');
  else if (l.beds !== null && l.beds !== undefined) parts.push(plural(l.beds, 'Bed', 'Beds'));
  if (l.baths !== null && l.baths !== undefined) parts.push(plural(l.baths, 'Bath', 'Baths'));
  if (l.sqft) parts.push(`${Number(l.sqft).toLocaleString('en-US')} Sqft`);
  return parts.join(' · ');
}

/** The street and unit (the listing page's heading), or null. */
export function streetLine(l) {
  const s = [l.street, l.unit].filter(Boolean).join(' ').trim();
  return s || null;
}

/** "Fayetteville, AR 72701": the listing's own place (its data, not a coverage claim). */
export function placeLine(l) {
  return `${[l.city, l.state].filter(Boolean).join(', ')} ${l.zipCode || ''}`.trim();
}

/** The address in one line, for the share sheet and the map. */
export function fullAddress(l) {
  return [streetLine(l), placeLine(l)].filter(Boolean).join(', ');
}

/** "Available now" or "Available Nov 1" (the listing's date, as the listing page says it). */
export function availableLine(l, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(l.availableOn || '')) return null;
  const d = new Date(`${l.availableOn}T12:00:00Z`);
  if (d.getTime() <= now.getTime()) return 'Available now';
  return `Available ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}

export const PET_WORDS = {
  NONE: 'No pets',
  CATS: 'Cats OK',
  DOGS: 'Dogs OK',
  CATS_AND_DOGS: 'Cats and dogs OK',
  ASK: 'Pets: ask the landlord',
};

export const HOME_WORDS = { HOUSE: 'House', CONDO: 'Apartment or condo', TOWNHOUSE: 'Townhouse' };

/** Chips for Highlights: from the listing's own facts only. */
export function highlights(l, now = new Date()) {
  return [
    l.homeType && HOME_WORDS[l.homeType],
    l.pets && PET_WORDS[l.pets],
    l.leaseMonths ? `${l.leaseMonths}-month lease` : null,
    l.sqft ? `${Number(l.sqft).toLocaleString('en-US')} sq ft` : null,
    availableLine(l, now),
  ].filter(Boolean);
}

/**
 * The home, the lease and the pet policy, grouped beside the landlord's
 * amenities (amenityGroups); an empty group is left out.
 */
export function featureGroups(l, now = new Date()) {
  const groups = [
    {
      title: 'The home',
      items: [
        l.homeType && HOME_WORDS[l.homeType],
        l.beds === 0 ? 'Studio' : l.beds != null ? plural(l.beds, 'bedroom', 'bedrooms') : null,
        l.baths != null ? plural(l.baths, 'bathroom', 'bathrooms') : null,
        l.sqft ? `${Number(l.sqft).toLocaleString('en-US')} square feet` : null,
      ],
    },
    {
      title: 'Lease',
      items: [l.leaseMonths ? `${l.leaseMonths}-month lease` : null, availableLine(l, now)],
    },
    { title: 'Pets', items: [l.pets && PET_WORDS[l.pets]] },
  ];
  return groups.map((g) => ({ ...g, items: g.items.filter(Boolean) })).filter((g) => g.items.length);
}

const words = (key) => {
  const t = String(key).replace(/[_-]+/g, ' ').trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/**
 * GET /listings/public/options as { amenities, utilities }, each a Map of
 * key → { label, group }. The entries may be flat ({ key, label, group })
 * or under their group ({ label, items: [...] }); null (an older server)
 * gives empty maps, and a key then reads as its own words.
 */
export function readOptions(res) {
  const read = (list, names) => {
    const map = new Map();
    const walk = (xs, group) => {
      for (const x of Array.isArray(xs) ? xs : []) {
        if (!x || typeof x !== 'object') continue;
        const inner = [x.items, x.options, x.amenities, x.utilities].find(Array.isArray);
        if (inner) walk(inner, x.label || x.title || x.name || x.group || group);
        else if (typeof x.key === 'string') {
          const g = x.group || group || null;
          map.set(x.key, { label: String(x.label || words(x.key)), group: g ? names.get(g) || (/^[A-Z_]+$/.test(g) ? words(g) : String(g)) : null });
        }
      }
    };
    walk(list, null);
    return map;
  };
  const r = res && typeof res === 'object' ? res : {};
  const names = new Map((Array.isArray(r.groups) ? r.groups : []).filter((g) => g && g.key && g.label).map((g) => [g.key, String(g.label)]));
  return { amenities: read(r.amenities, names), utilities: read(r.utilities || r.utilitiesIncluded, names) };
}

const keysOf = (v) => (Array.isArray(v) ? v.filter((k) => typeof k === 'string' && k) : []);

/** Whether a listing's page needs the options' words at all. */
export const needsOptions = (l) => keysOf(l.amenities).length + keysOf(l.utilitiesIncluded).length > 0;

/** The amenities the landlord picked, under the server's groups: [{ title, items }]. */
export function amenityGroups(l, options = readOptions(null)) {
  const groups = new Map();
  for (const k of new Set(keysOf(l.amenities))) {
    const o = options.amenities.get(k) || { label: words(k), group: null };
    const title = o.group || 'Amenities';
    groups.set(title, [...(groups.get(title) || []), o.label]);
  }
  return [...groups].map(([title, items]) => ({ title, items }));
}

/** The utilities in the rent ("Water, Trash"), or null when the listing names none. */
export function utilitiesLine(l, options = readOptions(null)) {
  const list = [...new Set(keysOf(l.utilitiesIncluded))].map((k) => options.utilities.get(k)?.label || words(k));
  return list.length ? list.join(', ') : null;
}

/** Said for anything a listing doesn't state. */
export const CONTACT_FOR_DETAILS = 'Contact for details';

const isCents = (n) => Number.isInteger(n) && n >= 0;

/** The landlord's listed fees that can be read, or null when the listing says nothing about fees (or an older server). */
function feesOf(l) {
  if (!Array.isArray(l.fees)) return null;
  return l.fees.filter((f) => f && typeof f.label === 'string' && f.label.trim() && isCents(f.cents) && (f.cadence === 'MONTHLY' || f.cadence === 'ONE_TIME'));
}

const feeNote = (f) => [f.required ? null : 'Optional', f.refundable ? 'Refundable' : f.cadence === 'ONE_TIME' ? 'Not refundable' : null].filter(Boolean).join('. ') || null;
const feeRow = (f) => ({ label: f.label.trim(), value: dollars(f.cents), ...(feeNote(f) ? { note: feeNote(f) } : {}) });

/** "$1,625/mo with required fees", when the month costs more than the rent; else null. */
export function withFeesLine(l) {
  return isCents(l.monthlyTotalCents) && l.monthlyTotalCents > l.rentCents ? `${dollars(l.monthlyTotalCents)}/mo with required fees` : null;
}

/**
 * Costs & Fees in three parts: [{ title, rows: [{ label, value, note?, total? }] }].
 * Each month, to move in, and applying. The totals are the server's own
 * (monthlyTotalCents, moveInTotalCents), shown only when it sends them;
 * anything the listing doesn't state is "Contact for details", never an
 * estimate.
 */
export function costGroups(l, options) {
  const fees = feesOf(l);
  const pick = (cadence, required) => (fees || []).filter((f) => f.cadence === cadence && Boolean(f.required) === required);
  const sum = (list) => list.reduce((n, f) => n + f.cents, 0);

  const monthly = [{ label: 'Monthly rent', value: dollars(l.rentCents) }, ...pick('MONTHLY', true).map(feeRow)];
  if (pick('MONTHLY', true).length && isCents(l.monthlyTotalCents)) monthly.push({ label: 'Total each month', value: dollars(l.monthlyTotalCents), total: true });
  monthly.push(...pick('MONTHLY', false).map(feeRow));
  monthly.push({ label: 'Utilities included', value: utilitiesLine(l, options) || CONTACT_FOR_DETAILS });

  const once = pick('ONE_TIME', true);
  const moveIn = [];
  const deposit = isCents(l.depositCents) ? l.depositCents : null;
  if (isCents(l.moveInTotalCents)) {
    // The first month as the server counted it: the rent, or the rent
    // with its required monthly fees.
    const first = l.moveInTotalCents - (deposit || 0) - sum(once);
    if (first === l.rentCents) moveIn.push({ label: 'First month’s rent', value: dollars(first) });
    else if (first === l.monthlyTotalCents) moveIn.push({ label: 'First month', value: dollars(first), note: 'Rent and required monthly fees.' });
  }
  moveIn.push({ label: 'Security deposit', value: deposit !== null ? dollars(deposit) : CONTACT_FOR_DETAILS });
  moveIn.push(...once.map(feeRow));
  if (isCents(l.moveInTotalCents)) moveIn.push({ label: 'Total to move in', value: dollars(l.moveInTotalCents), total: true, ...(deposit === null ? { note: 'Not counting a deposit. Ask the landlord.' } : {}) });
  moveIn.push(...pick('ONE_TIME', false).map(feeRow));
  if (!fees) moveIn.push({ label: 'Other fees', value: CONTACT_FOR_DETAILS });
  else if (!fees.length) moveIn.push({ label: 'Other fees', value: 'None listed' });

  let apply;
  if (l.asksApplication === false) apply = { label: 'Application', value: 'No application', note: 'The landlord invites you to your lease on NOHM.' };
  // The application goes to the landlord once their own check is paid for
  // (the server's `checkRequired`): what it costs, and that filling in is free.
  else if (l.checkRequired === true) apply = { label: 'Background and credit check', value: isCents(l.applicationFeeCents) ? dollars(l.applicationFeeCents) : 'Price shown before you pay', note: 'Filling in the application is free. You pay for your check when it is ready to send.' };
  else if (l.applicationFeeCents === 0 || l.applicationFree === true) apply = { label: 'Application fee', value: 'No fee', note: 'Applying is free.' };
  else if (typeof l.applicationFeeCents === 'number') apply = { label: 'Application fee', value: dollars(l.applicationFeeCents), note: 'Paid when you apply on NOHM.' };
  else apply = { label: 'Application fee', value: CONTACT_FOR_DETAILS };

  return [{ title: 'Each month', rows: monthly }, { title: 'To move in', rows: moveIn }, { title: 'To apply', rows: [apply] }];
}

/**
 * The landlord's published requirements, as the server words them:
 * { method, sections: [{ title, lines }], footer }, or null (none yet, or
 * a server that doesn't say).
 */
export function requirements(l) {
  const c = l.criteria;
  if (!c || typeof c !== 'object') return null;
  const texts = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()) : []);
  const sections = (Array.isArray(c.sections) ? c.sections : [])
    .map((s) => ({ title: String((s && s.title) || ''), lines: texts(s && s.lines) }))
    .filter((s) => s.lines.length);
  if (!sections.length) return null;
  return { method: typeof c.methodLabel === 'string' ? c.methodLabel : null, sections, footer: texts(c.footer) };
}

/** The link to share: the server's short one (/r/CODE), else this site's page for it. */
export function shareTarget(l, origin = 'https://nohm.app') {
  return safeUrl(l.shareUrl) || `${origin}/rentals/?l=${encodeURIComponent(l.slug)}`;
}

/** Where Apply goes: the listing's share page (/r/CODE), at its form; an older server's has only its url. */
export function applyHref(l) {
  const u = safeUrl(l.shareUrl) || safeUrl(l.url);
  return u ? `${u.split('#')[0]}#apply` : null;
}

/** The Contact form's message, written for them. */
export function defaultMessage(l) {
  return `Hello, I'd like more information about ${streetLine(l) || fullAddress(l)}.`;
}

/**
 * The texting note shown under the phone when they ask for an
 * application: word for word the listing page's Apply note (server
 * listing-page.ts, registered with the carriers: docs/TWILIO-TOLL-FREE.md).
 */
export const APPLY_TEXT_NOTE = 'By applying you agree to get texts from NOHM about this application. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out, HELP for help.';

/** Under the form: how the message travels. */
export const PRIVACY_NOTE = 'Your message and how to reach you go to the landlord through NOHM. NOHM never shows the landlord’s personal number.';

const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const isPhone = (s) => {
  let d = String(s).replace(/\D/g, '');
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d);
};

/**
 * The form's problems by field ({} when it can be sent). Asking for an
 * application needs a mobile number (the link comes by text); otherwise
 * an email or a phone.
 */
export function contactProblems(f) {
  const p = {};
  const t = (v) => String(v || '').trim();
  if (!t(f.firstName)) p.firstName = 'Enter your first name.';
  if (!t(f.lastName)) p.lastName = 'Enter your last name.';
  if (t(f.email) && !isEmail(t(f.email))) p.email = 'Enter a valid email.';
  if (t(f.phone) && !isPhone(t(f.phone))) p.phone = 'Enter a US mobile number.';
  if (f.requestApplication && !t(f.phone)) p.phone = 'Enter your mobile number: the application link comes by text.';
  if (!t(f.email) && !t(f.phone) && !p.phone) p.email = 'Enter your email or mobile number.';
  if (t(f.moveIn) && !/^\d{4}-\d{2}-\d{2}$/.test(t(f.moveIn))) p.moveIn = 'Pick a date.';
  if (t(f.message).length > 2000) p.message = 'Keep it under 2,000 characters.';
  return p;
}

/**
 * The body for POST /listings/public/:slug/inquire (only the fields it
 * takes). `trap`: the spam checks' { formTrap } (nohm/form-traps.js fields()).
 */
export function contactBody(f, humanToken, trap) {
  const t = (v) => String(v || '').trim();
  return {
    firstName: t(f.firstName).slice(0, 60),
    lastName: t(f.lastName).slice(0, 60),
    ...(t(f.email) ? { email: t(f.email) } : {}),
    ...(t(f.phone) ? { phone: t(f.phone) } : {}),
    ...(t(f.moveIn) ? { moveIn: t(f.moveIn) } : {}),
    ...(t(f.message) ? { message: t(f.message).slice(0, 2000) } : {}),
    requestApplication: Boolean(f.requestApplication),
    ...(humanToken ? { humanToken } : {}),
    ...formTrapField(trap),
  };
}

/**
 * What the server's answer means for the person:
 *   { token }             their new application: continue at its page
 *   { applicationTexted } they had one: the link went to their phone
 *   { sent }              the landlord has the message
 */
export function contactOutcome(res, listingUrl, serverRoot) {
  if (res && typeof res.token === 'string' && /^[A-Za-z0-9_-]+$/.test(res.token)) {
    return { kind: 'apply', title: 'Your application is ready.', text: 'Continue to it now. We also texted you the link.', href: applicationUrl(listingUrl, res.token, serverRoot) };
  }
  if (res && res.applicationTexted) return { kind: 'texted', title: 'Check your texts.', text: 'You already started an application for this rental. We texted you the link.' };
  return { kind: 'sent', title: 'Message sent.', text: 'The landlord gets it through NOHM and will reply to you.' };
}

/**
 * The application page (rental-application/:token): on the server that
 * serves the listing page (l/:slug). A short link's host (nohm.app/r/CODE)
 * isn't the server, so then it's [serverRoot], the API's own address.
 */
export function applicationUrl(listingUrl, token, serverRoot) {
  const m = /^(https?:\/\/[^/]+(?:\/[^/]+)*?)\/l\/[^/]+$/.exec(String(listingUrl || ''));
  const root = m ? m[1] : safeUrl(serverRoot);
  return root ? `${root.replace(/\/+$/, '')}/rental-application/${encodeURIComponent(token)}` : null;
}

/** Only links the server's listing could carry: https (http on localhost for tests). */
export function safeUrl(u) {
  try {
    const url = new URL(String(u));
    if (url.protocol === 'https:') return url.href;
    if (url.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(url.hostname)) return url.href;
  } catch {
    /* not a URL */
  }
  return null;
}

/** A map point only when the listing has one that's on Earth. */
export function mapPoint(l) {
  const lat = Number(l.latitude);
  const lng = Number(l.longitude);
  if (l.latitude == null || l.longitude == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return [lat, lng];
}

/**
 * What the visitor reads when Contact fails, from the server's answer
 * (an ApiError: status, code, message).
 */
export function contactError(x) {
  const status = x && x.status;
  const said = x && typeof x.message === 'string' && x.message ? x.message : null;
  if (status === 429) return 'Too many messages from here. Try again in an hour.';
  if (status === 404) return 'This rental is no longer listed.';
  // The application didn't start (the landlord still has the message), or
  // applying here needs the human check: the server says which.
  if (status === 409 || status === 403 || status === 400) return said || 'Please check the form and try again.';
  return 'Can’t reach NOHM right now. Try again.';
}

/**
 * The page's head for one rental: its own address on the site as the
 * canonical and share link, its title, and indexed only while it's live
 * (a gone listing, or an error, is noindex).
 */
export function listingHead(slug, title, live, origin = 'https://nohm.app') {
  const url = `${origin}/rentals/?l=${encodeURIComponent(slug)}`;
  return { canonical: url, ogUrl: url, title, robots: live ? 'index,follow' : 'noindex,follow' };
}
