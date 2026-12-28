// /join/landlord without a browser: the rules of the landlord's web setup
// (owner, 2026-12-21: "the ZipRecruiter playbook": add the rental, its
// rent and its details on the web, see what NOHM already knows about it,
// then the free month with its real date; owner, 2026-12-22: two tap
// questions first and the account form last). Pure: no DOM, no network, so
// tools/join tests every rule in Node. The server decides everything that
// matters (the rental, the rent, the plan, its price and its trial); these
// only read its answers and say them.

// ── Where a new landlord came from ──────────────────────────────────
// For the count (never who). The ad's tags are the address's own, or the
// ones /menu.js kept for the tab from the visit's first page.

/** 'fb-landlords', 'ig-landlords', 'card' (the handout's QR), or 'web'. */
export function landlordSource(search, tags) {
  const q = new URLSearchParams(search || '');
  new URLSearchParams(tags || '').forEach((v, k) => { if (!q.has(k)) q.set(k, v); });
  const src = (q.get('utm_source') || '').toLowerCase();
  if (src === 'instagram' || src === 'ig') return 'ig-landlords';
  if (src === 'facebook' || src === 'fb' || q.has('fbclid')) return 'fb-landlords';
  if ((q.get('from') || '').startsWith('card')) return 'card';
  return 'web';
}

/**
 * The ad's name for the counts (utm_content: the address's own, else the tab's
 * tags, which /menu.js keeps while the steps change), so each count says which
 * ad sent it. Only a plain link name; anything else is left out.
 */
export function adTag(search, tags) {
  const ad = new URLSearchParams(search || '').get('utm_content') || new URLSearchParams(tags || '').get('utm_content') || '';
  return /^[A-Za-z0-9_.-]{1,60}$/.test(ad) ? ad : '';
}

// ── The one-screen start (a test, owner, 2026-12-25: "Make one ad the new design.") ──
// Visitors from these ads, and anyone with ?start=phone, get the ad's line,
// the app's Home and one phone field first, and the two questions after the
// account. Everyone else: the questions first, as before.

/** The ads (utm_content) whose visitors get the one-screen start. */
export const AD_START_ADS = ['7104-back-direct', '1147-autopilot-direct', 'manager-fee-direct', 'founder-ask-direct'];

/** Which start this visit gets: 'ad-start' or 'questions-first' (the counts' `variant`). */
export function startVariant(search, tags) {
  if (new URLSearchParams(search || '').get('start') === 'phone') return 'ad-start';
  return AD_START_ADS.includes(adTag(search, tags)) ? 'ad-start' : 'questions-first';
}

const adPart = (ad) => (ad ? `&utm_content=${encodeURIComponent(ad)}` : '');

/**
 * The steps the site's logs count (HEAD /join/landlord/?step=…), in order,
 * so the ad report shows where landlords stop. Counts only, never who.
 */
export const COUNTED_STEPS = ['rental_added', 'rent_set', 'details_set', 'offer_seen', 'offer_started', 'done'];

/** Counted too: the first screen shown to someone not signed in (either start), the account step shown (signing up, not in), and "Skip for now" on the setup. */
export const OTHER_COUNTED_STEPS = ['first_seen', 'account_seen', 'setup_skipped'];

/** The ways to sign up that are counted when someone starts one. */
export const SIGNUP_METHODS = ['phone', 'google', 'email'];

/** The HEAD ping's address for a step, or null for a step that isn't counted. */
export function stepPing(step, src, ad) {
  if (!COUNTED_STEPS.includes(step) && !OTHER_COUNTED_STEPS.includes(step)) return null;
  return `/join/landlord/?step=${encodeURIComponent(step)}&src=${encodeURIComponent(src || 'web')}${adPart(ad)}`;
}

/** The HEAD ping for a sign-up started, by method (never what was typed), or null. */
export function startPing(method, src, ad) {
  if (!SIGNUP_METHODS.includes(method)) return null;
  return `/join/landlord/?step=signup_started&v=${method}&src=${encodeURIComponent(src || 'web')}${adPart(ad)}`;
}

// ── The two questions before the account ────────────────────────────
// Owner, 2026-12-22 ("just do it like they do"): easy taps first, the
// account form last. The answers are counted (HEAD /join/landlord/?step=
// q_rentals&v=2-4), never tied to a person: the server has no field for
// them, so nothing is sent to it.

/** The questions, in order; `v` is what the count carries, `label` what the tile says. */
export const QUESTIONS = [
  {
    key: 'rentals', step: 'q-rentals', ping: 'q_rentals', param: 'qr',
    title: 'How many rentals do you have?',
    options: [
      { v: '1', label: '1' },
      { v: '2-4', label: '2–4' },
      { v: '5-10', label: '5–10' },
      { v: '10plus', label: 'More than 10' },
      { v: 'none', label: 'None yet' },
    ],
  },
  {
    key: 'pay', step: 'q-pay', ping: 'q_pay', param: 'qp',
    title: 'How do your tenants pay rent now?',
    options: [
      { v: 'cash', label: 'Cash or check' },
      { v: 'zelle', label: 'Zelle, Venmo or Cash App' },
      { v: 'app', label: 'Another app' },
      { v: 'none', label: 'I don’t have a tenant yet' },
    ],
  },
];

const questionOf = (key) => QUESTIONS.find((q) => q.key === key) || null;
const allowed = (q, v) => typeof v === 'string' && q.options.some((o) => o.v === v);

/** Only the answers the tiles offer: { rentals?, pay? } (anything else is dropped). */
export function cleanAnswers(raw) {
  const out = {};
  for (const q of QUESTIONS) if (raw && allowed(q, raw[q.key])) out[q.key] = raw[q.key];
  return out;
}

/**
 * The answers so far: what the tab kept (sessionStorage's JSON) and, where
 * it has none, the address's own ?qr= / ?qp= (the page opened again in
 * Chrome from Facebook's browser carries them, so nobody is asked twice).
 */
export function answersFrom(stored, search) {
  let kept = {};
  try { kept = JSON.parse(stored || '{}') || {}; } catch { kept = {}; }
  const q = new URLSearchParams(search || '');
  const fromAddress = {};
  for (const x of QUESTIONS) fromAddress[x.key] = q.get(x.param);
  return { ...cleanAnswers(fromAddress), ...cleanAnswers(kept) };
}

/** The address's query with the answers in it (?qr=2-4&qp=zelle), everything else kept. */
export function searchWithAnswers(search, answers) {
  const q = new URLSearchParams(search || '');
  const clean = cleanAnswers(answers);
  for (const x of QUESTIONS) {
    if (clean[x.key]) q.set(x.param, clean[x.key]);
    else q.delete(x.param);
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** Where someone not signed in starts: the first question not answered, else the account. */
export function entryStep(answers) {
  const clean = cleanAnswers(answers);
  for (const q of QUESTIONS) if (!clean[q.key]) return q.step;
  return 'account';
}

/** After the account (the one-screen start): the first question from `from` on not answered yet, or null. */
export function questionAfter(answers, from = 0) {
  const clean = cleanAnswers(answers);
  const q = QUESTIONS.slice(from).find((x) => !clean[x.key]);
  return q ? q.step : null;
}

/** The HEAD ping for an answer (`?step=q_rentals&v=2-4&src=web`), or null for one the tiles don't offer. */
export function answerPing(key, value, src, ad) {
  const q = questionOf(key);
  if (!q || !allowed(q, value)) return null;
  return `/join/landlord/?step=${q.ping}&v=${encodeURIComponent(value)}&src=${encodeURIComponent(src || 'web')}${adPart(ad)}`;
}

/** The new-account ping, with the two answers when there are any (counts, never who). */
export function signupPing(src, answers, ad) {
  const clean = cleanAnswers(answers);
  let url = `/join/landlord/?signup=done&src=${encodeURIComponent(src || 'web')}`;
  for (const q of QUESTIONS) if (clean[q.key]) url += `&${q.param}=${encodeURIComponent(clean[q.key])}`;
  return url + adPart(ad);
}

// ── The steps ───────────────────────────────────────────────────────

/**
 * Two counts, never one: what stands between a visitor and an account ("Step 1
 * of 3": the two questions and the account), then, once the account exists,
 * the rental's own optional setup ("Set up your rental (optional): 1 of 4").
 * Someone from an ad is never shown the setup's steps before the account.
 */
export const ACCOUNT_STEPS = ['q-rentals', 'q-pay', 'account'];
export const SETUP_STEPS = ['address', 'rent', 'details', 'offer'];

/**
 * Where a step is in its own count: { n, of, setup }. 'payoff' belongs to the
 * step it follows, 'checkout' to the offer; null for done.
 */
export function stepCount(step) {
  const key = step === 'payoff' ? 'details' : step === 'checkout' ? 'offer' : step;
  for (const list of [ACCOUNT_STEPS, SETUP_STEPS]) {
    const i = list.indexOf(key);
    if (i >= 0) return { n: i + 1, of: list.length, setup: list === SETUP_STEPS };
  }
  return null;
}

/** The count's words. */
export function countWords({ n, of, setup }) {
  return setup ? `Set up your rental (optional): step ${n} of ${of}` : `Step ${n} of ${of}`;
}

// ── The ad they tapped, over the first question ─────────────────────
// Facebook ads open this page directly, so its first line is the ad's own
// (?utm_content=<ad>); anything else gets the plain one. `note` is the small
// print a line needs to be true.

/** The $7,104: a manager at 10% of $1,500 on four rentals, less twelve months of the plan at $7.99. */
const MANAGER_YEAR_CENTS = 720000;
const BACK_CLAIM_CENTS = 710400;

const MANAGER_LINE = { line: 'Why give a manager 10%?', note: 'Example: a manager at 10% of $1,500 rent is $150 a month. Payment fees apply.' };
const AD_LINES = {
  '7104-back-direct': { line: '4 rentals. $7,104 a year back in your pocket.' },
  '1147-autopilot-direct': {
    line: '11:47 PM. Your tenant needs a plumber. You need sleep.',
    note: 'Autopilot is a paid plan. NOHM pros are limited in some areas for now; you can invite the contractors you already use.',
  },
  'manager-fee-direct': MANAGER_LINE,
  'take-back-10-direct': MANAGER_LINE,
  'repair-call-direct': { line: 'Tired of the 11 PM repair call?' },
  'stressful-direct': { line: 'Own the property. Get your life back.' },
  // The founder's own ask (owner, 2026-12-26: "We can use that on everything that's a good ad").
  'founder-ask-direct': { line: 'We need your help. Try it for a week and tell us what’s wrong with it.', note: 'We’re a startup company in Arkansas. Keep what you use now and run NOHM next to it.' },
};
export const DEFAULT_AD_LINE = { line: 'The free app for landlords who run it themselves.' };

/**
 * The line for this visit: { line, note? }. The address's utm_content wins
 * over the tab's tags. The $7,104 line shows only while the plan's price
 * makes it true (it stops by itself when pricing.js goes to $14.99).
 */
export function adLine(search, tags, pricing, now) {
  const ad = new URLSearchParams(search || '').get('utm_content') || new URLSearchParams(tags || '').get('utm_content') || '';
  const found = Object.hasOwn(AD_LINES, ad) ? AD_LINES[ad] : DEFAULT_AD_LINE;
  if (ad !== '7104-back-direct') return found;
  const year = centsOf(planPriceWords(pricing, now)) * 12;
  if (Math.floor((MANAGER_YEAR_CENTS - year) / 100) * 100 !== BACK_CLAIM_CENTS) return DEFAULT_AD_LINE;
  return { ...found, note: `Example: a manager at 10% of $1,500 rent on four rentals is ${dollars(MANAGER_YEAR_CENTS)} a year; NOHM rent collection is ${dollars(year)}. Payment fees apply.` };
}

/** The $7,104 example's three figures as words, or null once the plan's price no longer makes the claim true (the same rule as adLine). */
export function backExample(pricing, now) {
  const year = centsOf(planPriceWords(pricing, now)) * 12;
  if (Math.floor((MANAGER_YEAR_CENTS - year) / 100) * 100 !== BACK_CLAIM_CENTS) return null;
  return { manager: dollars(MANAGER_YEAR_CENTS), nohm: dollars(year), back: dollars(BACK_CLAIM_CENTS) };
}

/** The manager's-fee example as words: 10% of $1,500 rent for a month, against the plan's month. The figures live here, beside the ad's own (the screens carry none). */
export function managerExample(pricing, now) {
  return { pct: '10%', rent: '$1,500', fee: '$150', nohm: planPriceWords(pricing, now) };
}

/** A rental that is really on NOHM (its structure confirmed, so the app lists it). */
export function isConfirmed(p) {
  return Boolean(p && p.id && p.structureStatus && p.structureStatus !== 'PENDING_STRUCTURE' && !p.removesAt && !p.isRetired);
}

/**
 * The rental this setup is about, from GET /properties (the Rentals side):
 * the one this browser was working on if it's still there, else the newest
 * confirmed rental, else an unfinished address (a shell to confirm).
 */
export function pickRental(properties, preferId) {
  const list = Array.isArray(properties) ? properties : [];
  const confirmed = list.filter(isConfirmed);
  const mine = preferId && confirmed.find((p) => p.id === preferId);
  if (mine) return { rental: mine, pending: null };
  const newest = confirmed.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
  if (newest) return { rental: newest, pending: null };
  const pending = list.find((p) => p && p.id && p.structureStatus === 'PENDING_STRUCTURE') || null;
  return { rental: null, pending };
}

/** Rent set on the rental: the planned rent (GET /rentals/:id/planned-rent, or the columns on GET /properties). */
export function rentIsSet(planned) {
  const cents = planned && (planned.rentCents ?? planned.plannedRentCents);
  return Number.isInteger(cents) && cents > 0;
}

export const DESCRIPTION_MIN = 30;
export const DESCRIPTION_MAX = 1000;

/** The listing's details are in: beds, baths and a description (what the details step asks). */
export function detailsAreSet(listing) {
  return Boolean(listing && listing.beds != null && listing.baths != null && String(listing.description || '').trim().length >= DESCRIPTION_MIN);
}

/**
 * The first step still to do, from what the server has (so a landlord who
 * left half way, or signed in on another phone, picks up where they are):
 * no rental → address; no rent → rent; no details → details; the offer
 * not answered here and no plan yet → offer; else done. The app may set a
 * rent with no start day, and the server won't start a listing without one:
 * until a listing is open, that is still the rent step.
 */
export function landlordStepFor({ rental, planned, listing, offerAnswered, planStarted } = {}) {
  if (!isConfirmed(rental)) return 'address';
  const rent = planned || rental;
  if (!rentIsSet(rent) || !(rent.startsOn || rent.plannedRentStartsOn || listing)) return 'rent';
  if (!detailsAreSet(listing)) return 'details';
  if (!offerAnswered && !planStarted) return 'offer';
  return 'done';
}

// ── Rent ────────────────────────────────────────────────────────────

/** The most the web takes for a month's rent: the listing's own limit ($50,000). */
export const RENT_MAX_CENTS = 5_000_000;

/** "1450", "$1,450.50", "1450.5" → cents; null when it isn't an amount. */
export function centsOf(text) {
  const s = String(text ?? '').replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

/** A real calendar day "YYYY-MM-DD", or null. */
export function ymdOf(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || '').trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? m[0] : null;
}

/**
 * The rent step's answers, checked the way the server checks them
 * (planned-rent.ts: whole cents above $0, due day 1–28, a real start day;
 * the listing: $1 to $50,000 and a date it's available). All three are
 * asked: { ok, body: { rentCents, dueDay, startsOn }, errors }.
 */
export function rentInput({ amount, dueDay, startsOn }) {
  const errors = {};
  const rentCents = centsOf(amount);
  if (rentCents == null || rentCents < 100) errors.amount = 'Enter the monthly rent.';
  else if (rentCents > RENT_MAX_CENTS) errors.amount = 'Rent can be up to $50,000 a month.';
  const day = Number(dueDay);
  if (!Number.isInteger(day) || day < 1 || day > 28) errors.dueDay = 'Rent is due on a day from the 1st to the 28th.';
  const start = ymdOf(startsOn);
  if (!start) errors.startsOn = 'Pick the day it’s available and rent starts.';
  const ok = Object.keys(errors).length === 0;
  return { ok, errors, body: ok ? { rentCents, dueDay: day, startsOn: start } : null };
}

/** "1st", "2nd", "3rd", "21st", "28th". */
export function ordinal(n) {
  const v = n % 100;
  const s = v >= 11 && v <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  return `${n}${s}`;
}

// ── Details (the listing the app keeps for the rental) ──────────────

/** The details step's choices: Studio to 10 bedrooms, 1 to 6 bathrooms by halves. */
export const BEDS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const BATHS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6];

/** "Studio", "1 bed", "3 beds". */
export function bedsWords(n) {
  return n === 0 ? 'Studio' : `${n} bed${n === 1 ? '' : 's'}`;
}

/** "1 bath", "2.5 baths". */
export function bathsWords(n) {
  return `${n} bath${n === 1 ? '' : 's'}`;
}

/**
 * The details step's answers, checked as the server's listing checks them
 * (beds 0–20 whole, baths 0–20, square feet 50–50,000 or none, a
 * description up to 5,000; here a short one, DESCRIPTION_MIN to
 * DESCRIPTION_MAX). { ok, body: { beds, baths, sqft, description }, errors }.
 */
export function detailsInput({ beds, baths, sqft, description }) {
  const errors = {};
  const b = beds === '' || beds == null ? NaN : Number(beds);
  if (!Number.isInteger(b) || b < 0 || b > 20) errors.beds = 'Pick the bedrooms.';
  const ba = baths === '' || baths == null ? NaN : Number(baths);
  if (!Number.isFinite(ba) || ba <= 0 || ba > 20 || Math.round(ba * 2) !== ba * 2) errors.baths = 'Pick the bathrooms.';
  let sq = null;
  const sqText = String(sqft ?? '').replace(/[,\s]/g, '');
  if (sqText) {
    sq = /^\d+$/.test(sqText) ? Number(sqText) : NaN;
    if (!Number.isInteger(sq) || sq < 50 || sq > 50000) errors.sqft = 'Square feet from 50 to 50,000, or leave it empty.';
  }
  const text = String(description || '').trim();
  if (text.length < DESCRIPTION_MIN) errors.description = `A few words about the place: at least ${DESCRIPTION_MIN} characters.`;
  else if (text.length > DESCRIPTION_MAX) errors.description = `Keep it under ${DESCRIPTION_MAX.toLocaleString('en-US')} characters.`;
  const ok = Object.keys(errors).length === 0;
  return { ok, errors, body: ok ? { beds: b, baths: ba, sqft: sq, description: text } : null };
}

/** The photos that didn't upload, and why, or null: [{ name, message }], as book/lib/photos.js uploadEach gives them. */
export function photosFailedWords(failed) {
  if (!failed || !failed.length) return null;
  const why = [...new Set(failed.map((f) => String(f.message || '').trim().replace(/([^.!?])$/, '$1.')).filter(Boolean))].join(' ');
  const what = failed.length === 1 ? `${failed[0].name || 'One photo'} didn’t upload.` : `${failed.length} photos didn’t upload.`;
  return `${what} ${why ? `${why} ` : ''}Your details are saved; you can add photos in the app.`;
}

/** The listing the details step saves: its details plus the rent and the day it's available. */
export function listingBody(details, rent) {
  return { rentCents: rent.rentCents, availableOn: rent.startsOn, beds: details.beds, baths: details.baths, sqft: details.sqft, description: details.description };
}

/** The rent as the planned rent has it, as the rent step and the listing want it. */
export function rentOf(planned) {
  if (!rentIsSet(planned)) return null;
  const startsOn = planned.startsOn ? String(planned.startsOn).slice(0, 10) : null;
  return { rentCents: planned.rentCents, dueDay: planned.dueDay || 1, startsOn };
}

// ── Money and words ─────────────────────────────────────────────────

/** "$1,450", "$1,450.50", "$245,000". */
export function dollars(cents) {
  const n = Math.round(Number(cents) || 0);
  const whole = Math.floor(n / 100).toLocaleString('en-US');
  return n % 100 ? `$${whole}.${String(n % 100).padStart(2, '0')}` : `$${whole}`;
}

/** An estimate said as one: "$245,000", to the nearest $1,000. */
export function roughDollars(cents) {
  return dollars(Math.round((Number(cents) || 0) / 100000) * 100000);
}

/** The rental's line: "104 Oak St" (and its unit). */
export function streetOf(p) {
  if (!p) return '';
  const line = String(p.addressLine1 || p.formattedAddress || '').split(',')[0].trim();
  return p.unit ? `${line}, ${p.unit}` : line;
}

// ── Dates, in Central time (America/Chicago) ────────────────────────

export const TZ = 'America/Chicago';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** { y, m (1–12), d, weekday } of an instant, in Central time. */
export function chicagoDay(at) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'long' }).formatToParts(at);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { y: Number(get('year')), m: Number(get('month')), d: Number(get('day')), weekday: get('weekday') };
}

/** "Wednesday, January 20, 2027": an instant's day in Central time. */
export function longDate(at) {
  const c = chicagoDay(at);
  return `${c.weekday}, ${MONTHS[c.m - 1]} ${c.d}, ${c.y}`;
}

/** "Wed, Jan 20, 2027": an instant's day in Central time, short. */
export function shortDate(at) {
  const c = chicagoDay(at);
  return `${c.weekday.slice(0, 3)}, ${MONTHS[c.m - 1].slice(0, 3)} ${c.d}, ${c.y}`;
}

/** "January 1, 2027" from "2027-01-01". */
export function ymdWords(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '');
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
}

/** Today in Central time as "YYYY-MM-DD" (the date field's first value). */
export function todayYmd(now) {
  const c = chicagoDay(now);
  return `${c.y}-${String(c.m).padStart(2, '0')}-${String(c.d).padStart(2, '0')}`;
}

/**
 * The free month's length: the server's (RENTAL_PLAN_TRIAL_DAYS, Stripe's
 * trial_period_days on the plan), the same 30 days as pricing.js
 * rentals.trialDays and the plan terms ("the 30-day free month").
 */
export const TRIAL_DAYS = 30;

/**
 * When a free month started now ends: Stripe ends a trial exactly
 * TRIAL_DAYS × 24 hours after it starts, and charges then. Said as that
 * instant's day in Central time, it is never later than the charge (a
 * calendar month would be: Dec 21 + 1 month is Jan 21, a day after the
 * card is charged on Jan 20).
 */
export function trialEndsAt(now, days = TRIAL_DAYS) {
  return new Date(now.getTime() + days * 86_400_000);
}

/** The founding price's cutoff: midnight starting March 20, 2027, Central (CDT). The server's FOUNDING_PRICE_CUTOFF. */
export const FOUNDING_CUTOFF = new Date('2027-03-20T05:00:00.000Z');
export const FOUNDING_CENTS = 799;
export const FOUNDING_AFTER_CENTS = 1499;

/**
 * The rent-collection price as the site says it now ("$7.99"): pricing.js's
 * rentals.plan when the page has it, else the founding price until the
 * cutoff and the regular price after. Said beside every "free" on the
 * sign-up (owner, 2026-12-22: free-led wording always carries the price).
 */
export function planPriceWords(pricing, now) {
  const plan = pricing && pricing.rentals && Number(pricing.rentals.plan);
  if (plan > 0) return dollars(Math.round(plan * 100));
  return dollars(foundingOpen(now) ? FOUNDING_CENTS : FOUNDING_AFTER_CENTS);
}

/** A plan started now keeps the founding price (24 months). */
export function foundingOpen(now) {
  return now.getTime() < FOUNDING_CUTOFF.getTime();
}

function ymdKey(y, m, d) {
  return y * 10000 + m * 100 + d;
}

/**
 * The month of the first rent due inside the free month: the first due
 * day (1–28) on or after today and the day rent starts, on or before the
 * day the free month ends (Central time). "January", or null when the
 * first rent falls after it.
 */
export function firstRentMonth({ now, dueDay, startsOn, trialEnds }) {
  const today = chicagoDay(now);
  let from = { y: today.y, m: today.m, d: today.d };
  const s = /^(\d{4})-(\d{2})-(\d{2})/.exec(startsOn || '');
  if (s && ymdKey(+s[1], +s[2], +s[3]) > ymdKey(from.y, from.m, from.d)) from = { y: +s[1], m: +s[2], d: +s[3] };
  const due = Number(dueDay) >= 1 && Number(dueDay) <= 28 ? Number(dueDay) : 1;
  let y = from.y;
  let m = from.m;
  if (from.d > due) {
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  const end = chicagoDay(trialEnds);
  return ymdKey(y, m, due) <= ymdKey(end.y, end.m, end.d) ? MONTHS[m - 1] : null;
}

// ── The offer (GET /rentals/plans) ──────────────────────────────────

/**
 * What the offer step can say for this account, from the server's plan
 * view (null when it didn't load):
 *   { kind: 'trial', priceCents, locked, afterCents, trialEnds, termsVersion, termsLines }
 *     the flat plan with its free month, startable on the web;
 *   { kind: 'started' }  a plan is already on (nothing to offer);
 *   { kind: 'none' }     nothing to sell (a Founding Partner, or a $0 plan);
 *   { kind: 'app' }      the plan is the app's to start (NOHM Rentals or
 *                        Business pricing, an account that agreed to a plan
 *                        before, so its free month isn't certain, or a
 *                        cancel standing): never offered here as free.
 * `locked`: started now, the plan keeps $7.99 for 24 months (before the
 * March 20, 2027 cutoff, at the founding price); after the cutoff the
 * server's own price, with no lock.
 */
export function offerFor(view, now) {
  if (!view || view.enabled === false || view.pricingModel !== 'PLANS_V2' || !view.prices) return { kind: 'app' };
  if (view.foundingPartner) return { kind: 'none' };
  const rentals = Array.isArray(view.rentals) ? view.rentals : [];
  const running = view.subscription && view.subscription.status && !['canceled', 'incomplete_expired'].includes(view.subscription.status);
  if (rentals.some((r) => r.entitlements && r.entitlements.financial) || (view.storePlan && view.storePlan.active) || running) return { kind: 'started' };
  const base = Number(view.prices.baseCents);
  if (!(base > 0)) return { kind: 'none' };
  // The free month is once per account (the server's neverSubscribed):
  // one that agreed to the plan before, or is cancelling, may not get it.
  if (view.cancelRequested || view.subscription || (view.terms && view.terms.acceptedVersion) || view.foundingPrice) return { kind: 'app' };
  if (!view.terms || !view.terms.version || !Array.isArray(view.terms.lines)) return { kind: 'app' };
  const open = foundingOpen(now);
  return {
    kind: 'trial',
    priceCents: base,
    locked: open && base === FOUNDING_CENTS,
    afterCents: FOUNDING_AFTER_CENTS,
    trialEnds: trialEndsAt(now),
    termsVersion: view.terms.version,
    termsLines: view.terms.lines,
  };
}

/** The offer's words (title "Collect January rent free."). */
export function offerWords(offer, { now, dueDay, startsOn }) {
  const month = firstRentMonth({ now, dueDay, startsOn, trialEnds: offer.trialEnds });
  const price = `${dollars(offer.priceCents)}/mo`;
  return {
    title: month ? `Collect ${month} rent free.` : 'Your first month is free.',
    until: `Your free month runs until ${longDate(offer.trialEnds)}.`,
    then: offer.locked ? `Then ${price}, locked for 24 months. Cancel anytime.` : `Then ${price}. Cancel anytime.`,
    // The founding price said as the site says it (CLAUDE.md "How the price is said").
    founding: offer.locked ? `Founding price: join before March 20, 2027 and keep ${dollars(FOUNDING_CENTS)}/mo for 24 months. Then ${dollars(offer.afterCents)}/mo.` : null,
    // The plan terms' own promise: "Cancel before it ends and you are never charged."
    charge: `$0 today. Cancel before ${longDate(offer.trialEnds)} and you’re never charged.`,
  };
}

/** Whether the server's answer to POST /rentals/plans started the plan. */
export function planStartedBy(res) {
  if (!res) return false;
  if (['trialing', 'active'].includes(res.subscriptionStatus)) return true;
  return Array.isArray(res.rentals) && res.rentals.some((r) => r.entitlements && r.entitlements.financial);
}

// ── What NOHM already knows (the payoff) ────────────────────────────

/** The rental's estimated value from GET /rentals/portfolio-value, or null when the server has none for it. */
export function valueFor(portfolio, propertyId) {
  const r = portfolio && Array.isArray(portfolio.rentals) ? portfolio.rentals.find((x) => x && x.propertyId === propertyId) : null;
  return r && Number(r.valueCents) > 0 ? { cents: Number(r.valueCents), how: typeof r.how === 'string' ? r.how : '' } : null;
}

/** The state's rules shown, in this order, from GET /landlord-law/states/:code. */
export const LAW_TOPICS = ['securityDeposit', 'lateFees', 'endingTenancy'];

/**
 * The state's landlord rules in a few rows ({ label, value }), straight
 * from the server's figures (one from a topic, two for late fees, at most
 * four); null when the server has none (the payoff leaves them out).
 */
export function lawHighlights(state) {
  if (!state || !Array.isArray(state.topics)) return null;
  const rows = [];
  for (const key of LAW_TOPICS) {
    const t = state.topics.find((x) => x && x.key === key);
    const nums = t && Array.isArray(t.numbers) ? t.numbers.filter((n) => n && n.label && n.value) : [];
    for (const n of nums.slice(0, key === 'lateFees' ? 2 : 1)) rows.push({ label: String(n.label), value: String(n.value) });
  }
  if (!rows.length) return null;
  return { name: String(state.name || state.code || ''), rows: rows.slice(0, 4), disclaimer: typeof state.disclaimer === 'string' && state.disclaimer ? state.disclaimer : 'General information, not legal advice.' };
}

/** A two-letter US state from the rental, or null. */
export function stateCodeOf(p) {
  const s = String((p && p.state) || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(s) ? s : null;
}
