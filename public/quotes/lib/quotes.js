// /quotes/start without a browser: the rules of "Get 3 quotes free" on the
// web (owner, 2026-12-21: homeowners start a Three Quotes request on the
// site, the way landlords set up a rental on /join/landlord). Pure: no DOM,
// no network, so tools/quotes tests every rule in Node.
//
// The server decides everything that matters: which jobs there are and
// what each asks (its templates, GET /three-quotes/web/categories), whether
// a pro near the home can quote the job (POST /three-quotes/web/coverage),
// and the request itself (the app's own POST /replacement-requests). A
// Three Quotes request is sent to pros only after the photo walkthrough,
// which the server takes from the NOHM app's camera alone: the site starts
// the request and saves its answers, and says so. It never says a request
// was sent, and never promises quotes where no pro takes part.

// ── Where a visitor came from, and the counted steps ────────────────

/** 'fb-quotes', 'ig-quotes', 'google-quotes' or 'web': for the count, never who. */
export function quotesSource(search, tags) {
  const q = new URLSearchParams(search || '');
  new URLSearchParams(tags || '').forEach((v, k) => { if (!q.has(k)) q.set(k, v); });
  const src = (q.get('utm_source') || '').toLowerCase();
  if (src === 'instagram' || src === 'ig') return 'ig-quotes';
  if (src === 'facebook' || src === 'fb' || q.has('fbclid')) return 'fb-quotes';
  if (src === 'google' || q.has('gclid')) return 'google-quotes';
  return 'web';
}

/**
 * The steps the site's logs count (HEAD /quotes/start/?step=…), in the
 * order they happen: the job and its answers, the account, the home, then
 * one of the two endings. `request_sent` is the request saved on the
 * server where a pro can quote it (it goes to pros from the app, after
 * the photos); `no_coverage` is a home no pro quotes for yet.
 */
export const COUNTED_STEPS = ['job_set', 'account_done', 'address_set', 'request_sent', 'no_coverage'];

/** The HEAD ping's address for a step, or null for a step that isn't counted. */
export function stepPing(step, src) {
  if (!COUNTED_STEPS.includes(step)) return null;
  return `/quotes/start/?step=${encodeURIComponent(step)}&src=${encodeURIComponent(src || 'web')}`;
}

// ── The steps ───────────────────────────────────────────────────────

/** The four numbered steps: "Step 2 of 4". The result is the screen after them. */
export const STEPS = [
  { key: 'job', label: 'Job' },
  { key: 'details', label: 'Details' },
  { key: 'account', label: 'Account' },
  { key: 'address', label: 'Home' },
];

export function stepNumber(step) {
  const i = STEPS.findIndex((s) => s.key === step);
  return i < 0 ? null : i + 1;
}

// ── The jobs (GET /three-quotes/web/categories) ─────────────────────

/** The server's list as the picker shows it: replacements, then projects, each in the server's order. */
export function groupCategories(list) {
  const all = (Array.isArray(list) ? list : []).filter((c) => c && c.key && c.label);
  const groups = [
    { key: 'REPLACEMENT', title: 'Replace something', items: all.filter((c) => c.workflowFamily !== 'PROJECT_SERVICE') },
    { key: 'PROJECT_SERVICE', title: 'Home projects', items: all.filter((c) => c.workflowFamily === 'PROJECT_SERVICE') },
  ];
  return groups.filter((g) => g.items.length);
}

export function categoryByKey(list, key) {
  return (Array.isArray(list) ? list : []).find((c) => c && c.key === key) || null;
}

/** "3 photos and a 15-second video", from the server's count of the walkthrough's steps. */
export function walkthroughWords(c) {
  const w = (c && c.walkthrough) || {};
  const photos = Number(w.photos) || 0;
  const videos = Number(w.videos) || 0;
  const p = photos ? `${photos} photo${photos === 1 ? '' : 's'}` : '';
  const v = videos === 1 ? 'a 15-second video' : videos ? `${['', '', 'two', 'three', 'four'][videos] || videos} 15-second videos` : '';
  return [p, v].filter(Boolean).join(' and ') || 'a few photos';
}

// ── The answers ─────────────────────────────────────────────────────

/** "How do you plan to pay for it?": the app's four answers, word for word (models/three_quotes/request.dart). */
export const PAY_CHOICES = [
  { value: 'DIRECT_PAYMENT', label: 'Pay directly' },
  { value: 'HOMEOWNER_FINANCING', label: 'Use my bank or credit union' },
  { value: 'CONTRACTOR_FINANCING_REQUIRED', label: 'I need financing from the contractor' },
  { value: 'FINANCING_OPTIONS_REQUESTED', label: 'Not sure — show financing when available' },
];
export const PAY_QUESTION = 'How do you plan to pay for it?';
export const PAY_NOTE = 'This helps pros include the right payment and financing options. No credit check or application happens here.';

/** A category question the site can ask: one choice from the server's options. */
export function askable(q) {
  return Boolean(q && q.key && q.type === 'single_choice' && Array.isArray(q.options) && q.options.length);
}

/**
 * What the details step asks for a category, in the app's order: the
 * server's questions, its second-quote question when it has one, then how
 * they plan to pay. A question the site can't ask (a number) is left for
 * the app, which asks whatever is still missing.
 */
export function questionsFor(c) {
  if (!c) return [];
  const out = (c.questions || []).filter(askable).map((q) => ({ id: `q:${q.key}`, kind: 'answer', key: q.key, prompt: q.prompt, options: q.options.map((o) => ({ value: String(o.value), label: String(o.label) })) }));
  if (c.upgrade && c.upgrade.question) out.push({ id: 'upgrade', kind: 'upgrade', prompt: c.upgrade.question, note: c.upgrade.supportingCopy || '', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] });
  out.push({ id: 'pay', kind: 'pay', prompt: PAY_QUESTION, note: PAY_NOTE, options: PAY_CHOICES });
  return out;
}

/** The draft's value for one of questionsFor()'s rows, or null. */
export function valueOf(draft, q) {
  const d = draft || {};
  if (q.kind === 'answer') return (d.answers && d.answers[q.key]) || null;
  if (q.kind === 'upgrade') return d.upgrade === true ? 'yes' : d.upgrade === false ? 'no' : null;
  return d.pay || null;
}

/** The draft with one answer set. */
export function withAnswer(draft, q, value) {
  const d = { ...(draft || {}) };
  if (q.kind === 'answer') d.answers = { ...(d.answers || {}), [q.key]: value };
  else if (q.kind === 'upgrade') d.upgrade = value === 'yes';
  else d.pay = value;
  return d;
}

/**
 * How far the details step is: { asked, answered, missing (the first row
 * not answered), ok }. `ok` also needs the two things the app asks before
 * it starts a request: "yes, this is a replacement / a real project"
 * (eligible) and the walkthrough's own confirmation (ready).
 */
export function detailsProgress(c, draft) {
  const rows = questionsFor(c);
  const valid = (q) => { const v = valueOf(draft, q); return v != null && q.options.some((o) => o.value === v); };
  const missing = rows.find((q) => !valid(q)) || null;
  const answered = rows.filter(valid).length;
  const d = draft || {};
  return { asked: rows.length, answered, missing, ok: Boolean(c) && !missing && d.eligible === true && d.ready === true };
}

/** A draft kept in this browser, cleaned: only what this category asks, no free text. */
export function cleanDraft(raw, categories) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const c = categoryByKey(categories, d.categoryKey);
  if (!c) return { key: typeof d.key === 'string' && d.key.length >= 8 ? d.key : null };
  const out = { categoryKey: c.key, eligible: d.eligible === true, ready: d.ready === true, answers: {}, key: typeof d.key === 'string' && d.key.length >= 8 ? d.key : null };
  for (const q of questionsFor(c)) {
    const v = valueOf(d, q);
    if (v != null && q.options.some((o) => o.value === v)) Object.assign(out, withAnswer(out, q, v));
  }
  return out;
}

// ── What the site sends ─────────────────────────────────────────────

/** POST /replacement-requests: the app's own body (the two confirmations are asked on the details step). */
export function createBody(draft, propertyId) {
  return { propertyId, categoryKey: draft.categoryKey, idempotencyKey: draft.key, preflightAccepted: true, eligibilityConfirmed: true };
}

/** PATCH /replacement-requests/:id: the answers, as the app's walkthrough saves them. */
export function answersBody(c, draft) {
  const body = { intendedPaymentMethod: draft.pay };
  const answers = {};
  for (const q of questionsFor(c)) if (q.kind === 'answer' && valueOf(draft, q) != null) answers[q.key] = valueOf(draft, q);
  if (Object.keys(answers).length) body.answers = answers;
  if (c.upgrade && typeof draft.upgrade === 'boolean') body.efficiencyOptionRequested = draft.upgrade;
  return body;
}

// ── What came back ──────────────────────────────────────────────────

/** A request still to be finished and sent (the app's drafts). */
export function isOpenDraft(r) {
  return Boolean(r && r.id && !r.archived && !r.submittedAt && ['DRAFT', 'CAPTURE_IN_PROGRESS'].includes(r.status));
}

/** A request sent from the app and still out for quotes. */
export function isSent(r) {
  return Boolean(r && r.id && r.submittedAt && ['SUBMITTED', 'CONTRACTOR_SLOTS_OPEN', 'QUOTING_IN_PROGRESS', 'QUOTES_READY'].includes(r.status));
}

/**
 * The request this browser's visit is about, from GET /replacement-requests
 * (the app's My requests): the one it started if it's still open, else the
 * newest open draft, else the newest one sent.
 */
export function pickRequest(list, preferId) {
  const all = Array.isArray(list) ? list : [];
  const mine = preferId && all.find((r) => r.id === preferId && (isOpenDraft(r) || isSent(r)));
  return mine || all.find(isOpenDraft) || all.find(isSent) || null;
}

/** A create refused because the county has no live market, or the job isn't offered there. */
export function isNoMarket(ex) {
  return Boolean(ex && (ex.code === 'MARKET_NOT_AVAILABLE' || ex.code === 'CATEGORY_NOT_IN_MARKET'));
}

/** A create refused because this home already has this request open: its id. */
export function existingRequestId(ex) {
  return ex && ex.code === 'ACTIVE_REQUEST_EXISTS' && ex.body && ex.body.requestId ? String(ex.body.requestId) : null;
}

/**
 * The ending, from the server's coverage answer for this home:
 *   'saved'       a pro near the home quotes this job, and the request is
 *                 saved: the photo walkthrough in the app sends it;
 *   'no-coverage' no pro does yet: nothing is sent, nothing is promised.
 * Anything but an explicit yes is a no.
 */
export function outcomeOf(coverage) {
  return coverage && coverage.covered === true ? 'saved' : 'no-coverage';
}

/** An account that can't ask for quotes yet (a pro or a renter with no home side). */
export function needsHomeSide(user) {
  if (!user) return false;
  const caps = Array.isArray(user.caps) && user.caps.length ? user.caps : [user.role];
  return !caps.includes('HOMEOWNER') && !caps.includes('PROPERTY_MANAGER');
}

/**
 * The first step not done (so someone who comes back, or signs in half
 * way, picks up where they are):
 *   a request already saved or sent → its result; an ending already
 *   reached → it; no job picked → job; answers missing → details; not
 *   signed in → account; an account with no home side → add-side; then
 *   the home.
 */
export function quotesStepFor({ category, draft, signedIn, needsSide, request, outcome } = {}) {
  if (signedIn && request) return 'result';
  if (signedIn && outcome === 'no-coverage') return 'result';
  if (!category) return 'job';
  if (!detailsProgress(category, draft).ok) return 'details';
  if (!signedIn) return 'account';
  if (needsSide) return 'add-side';
  return 'address';
}

// ── Homes ───────────────────────────────────────────────────────────

/** A home the account can ask quotes for (its structure confirmed, still on NOHM). */
export function usableHome(p) {
  return Boolean(p && p.id && p.structureStatus !== 'PENDING_STRUCTURE' && !p.removesAt && !p.isRetired && !p.deletedAt);
}

export function homesOf(list) {
  const all = list && Array.isArray(list.properties) ? list.properties : Array.isArray(list) ? list : [];
  return all.filter(usableHome);
}

/** "104 Oak St" and "Fayetteville, AR 72701" from a home or a place. */
export function addressLines(p) {
  const full = String((p && (p.formattedAddress || p.description || p.addressLine1)) || '').replace(/, (USA|United States)$/i, '');
  const [first, ...rest] = full.split(',').map((s) => s.trim()).filter(Boolean);
  return { line: first || '', rest: rest.join(', ') };
}

/** The words for a failed call: the server's own, or a calm retry line. Never a dead end. */
export function friendly(ex) {
  if (!ex) return 'Something went wrong. Try again.';
  if (ex.status === 0 || ex.status == null) return 'Can’t reach NOHM right now. Check your connection and try again.';
  if (ex.status >= 500 || ex.status === 429) return 'NOHM didn’t answer just now. Your answers are kept. Try again in a moment.';
  return ex.message || 'That didn’t go through. Try again.';
}
