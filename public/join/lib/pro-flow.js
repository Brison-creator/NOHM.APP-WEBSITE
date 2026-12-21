// The pro (contractor) onboarding rules: which step the server's
// dashboard says comes next, what the profile form needs, and the
// exact PATCH /contractors/profile body. Pure, tested in Node.
//
// The server owns the application: DRAFT → PENDING_DOC_REVIEW →
// (ACTION_REQUIRED | PENDING_BG_CHECK) → APPROVED | REJECTED. A pro
// receives jobs only when the server sets dispatchEligible. The site
// just walks the four things the server needs before review (profile +
// trades, payouts through Stripe, the agreement, submit) and collects
// the documents the review will ask for.

//
// The safety pledge (the server's PRO_SAFETY_PLEDGE_ENABLED): while it is
// on, the dashboard carries `safetyPledge` and the checklist a
// `safetyPledge` item, and a new pro answers one sworn question after the
// agreement. Every word of that step is the server's
// (GET /contractors/safety-pledge `wording`); nothing about it is typed
// here. Off, neither is there and nothing below changes.

export const PRO_STEPS = ['account', 'profile', 'documents', 'payouts', 'agreement', 'pledge', 'review', 'status'];

/** The server wants the safety pledge answered now (false when it's off). */
export function pledgeAsked(dash) {
  return Boolean(dash && dash.safetyPledge && dash.safetyPledge.ask);
}

/** The steps a pro walks, in order: the pledge only while the server has it on. */
export function proWalk(dash) {
  const on = Boolean(dash && dash.safetyPledge);
  return ['profile', 'documents', 'payouts', 'agreement', ...(on ? ['pledge'] : []), 'review'];
}

export const RADII = [10, 20, 30];

export const DOC_TYPES = {
  HEADSHOT: { label: 'Your headshot', line: 'A clear photo of your face. Homeowners see it when you take their job.', required: true },
  DRIVERS_LICENSE: { label: "Driver's license", line: 'Front of the card. Reviewed, never shown to homeowners.', required: true },
  TRADE_LICENSE: { label: 'Trade license', line: 'Your state license for the trade you picked.', required: false },
  INSURANCE_PROOF: { label: 'Proof of insurance', line: 'Certificate of liability insurance.', required: false },
};

/**
 * Document types to show. Whether a trade license is needed is the
 * server's answer (GET /contractors/dashboard tradeLicenseRequired).
 * When it isn't, every pro still has the slot, last and marked optional
 * (tradeLicenseOptional; owner, 2026-12-22: "need an add license on
 * every trade regardless — they can skip it or add it").
 */
export function docTypesFor(tradeLicenseRequired, tradeLicenseOptional) {
  const out = ['HEADSHOT', 'DRIVERS_LICENSE'];
  if (tradeLicenseRequired) out.push('TRADE_LICENSE');
  out.push('INSURANCE_PROOF');
  if (!tradeLicenseRequired && tradeLicenseOptional) out.push('TRADE_LICENSE');
  return out;
}

/** The pro's trades need no license: they may add one or skip it. */
export function tradeLicenseIsOptional(dash) {
  return Boolean(dash && dash.tradeLicenseOptional && !dash.tradeLicenseRequired);
}

/** A document's row: its label and line, and whether it says "optional". */
export function docMetaFor(type, dash) {
  const meta = DOC_TYPES[type];
  if (type !== 'TRADE_LICENSE') return { ...meta, optional: !meta.required };
  // The owner's words (2026-12-22), the server's when it sends them
  // (tradeLicenseHint), so they can change without a site release.
  const optional = tradeLicenseIsOptional(dash);
  const sent = dash && typeof dash.tradeLicenseHint === 'string' ? dash.tradeLicenseHint.trim() : '';
  const line = sent || (optional
    ? 'If your state requires a license to practice your trade, please upload it here.'
    : 'Your trade requires a license. Please upload it here.');
  return { ...meta, line, optional };
}

/**
 * The words about payouts that can wait, in one place. The server's own
 * (GET /pro-pay-waiting `words`) are shown when it sends them.
 */
export const PAY_LATER_WORDS = {
  setUpLater: 'Set up later',
  note: 'You can take jobs now. Your pay waits for you until you add your bank.',
  row: 'Later',
};

/**
 * Whether payouts can wait, from GET /pro-pay-waiting (owner,
 * 2026-12-22: "the stripe connected account can wait... just add 'Set up
 * later'"). The server decides (PRO_PAYOUTS_LATER_ENABLED); an older
 * server, the switch off or no answer all read as "no", and payouts are
 * a step as they always were.
 */
export function payLaterFrom(pay) {
  const on = !!pay && pay.enabled === true;
  const words = (pay && pay.words) || {};
  return {
    /** Payouts are never in the way of the application. */
    canWait: on,
    /** The pro already tapped "Set up later": don't stop on the step again. */
    chose: on && !!pay.choseLaterAt,
    setUpLater: words.setUpLater || PAY_LATER_WORDS.setUpLater,
    note: words.setUpLaterNote || PAY_LATER_WORDS.note,
  };
}

/**
 * Where the person is, from GET /contractors/dashboard. Null when there's
 * no dashboard yet. [later]: payLaterFrom's answer; a pro who chose to
 * set payouts up later goes on past that step.
 */
export function proStepFor(dash, later) {
  if (!dash) return 'profile';
  const st = dash.applicationStatus;
  // Sent for review from an app that couldn't show the pledge: answer it here.
  if (st && st !== 'DRAFT' && st !== 'ACTION_REQUIRED') return pledgeAsked(dash) ? 'pledge' : 'status';
  const c = dash.checklist || {};
  if (!c.publicProfile || !c.tradesSelected) return 'profile';
  if (!c.stripeConnect && !(later && later.chose)) return 'payouts';
  if (!c.attestation) return 'agreement';
  if (pledgeAsked(dash)) return 'pledge';
  return 'review';
}

/**
 * The server's checklist items not done yet, each with the step that
 * does it. Shown as a to-do list; whether the application can be
 * submitted is the server's answer to POST /contractors/submit-review.
 * [later]: payLaterFrom's answer; payouts that can wait are not on it.
 */
export function submitBlockers(checklist, later) {
  const c = checklist || {};
  const out = [];
  if (!c.publicProfile) out.push({ step: 'profile', label: 'Your profile' });
  if (!c.tradesSelected) out.push({ step: 'profile', label: 'Your trade' });
  if (!c.stripeConnect && !(later && later.canWait)) out.push({ step: 'payouts', label: 'Payouts (Stripe)' });
  if (!c.attestation) out.push({ step: 'agreement', label: 'The NOHM Standard agreement' });
  if (c.safetyPledge === false) out.push({ step: 'pledge', label: 'The safety pledge' });
  return out;
}

/**
 * Documents still missing for dispatch (headshot and license) or asked
 * for (a trade license the trade needs, insurance). An optional trade
 * license is never missing.
 */
export function docsMissing(checklist, tradeLicenseRequired) {
  const c = checklist || {};
  const have = { HEADSHOT: c.headshot, DRIVERS_LICENSE: c.driversLicense, TRADE_LICENSE: c.tradeLicense, INSURANCE_PROOF: c.insurance };
  return docTypesFor(tradeLicenseRequired).filter((t) => !have[t]);
}

/** Problems with the profile form, keyed by field; {} when it's fine. */
export function profileProblems(f) {
  const e = {};
  if (!(f.firstName || '').trim()) e.firstName = 'First name';
  if (!(f.lastName || '').trim()) e.lastName = 'Last name';
  const biz = (f.businessName || '').trim();
  if (biz.length < 2 || biz.length > 40) e.businessName = '2 to 40 characters';
  if (!/^\d{5}$/.test((f.baseZip || '').trim())) e.baseZip = 'A 5-digit ZIP';
  if (!RADII.includes(Number(f.serviceRadius))) e.serviceRadius = 'Pick 10, 20 or 30 miles';
  if (!f.primaryTradeId) e.primaryTradeId = 'Pick your main trade';
  if (f.secondaryTradeId && f.secondaryTradeId === f.primaryTradeId) e.secondaryTradeId = 'A different trade, or none';
  if ((f.bio || '').length > 500) e.bio = 'Up to 500 characters';
  if ((f.licenseNumber || '').length > 50) e.licenseNumber = 'Up to 50 characters';
  if (f.yearsExperience !== '' && f.yearsExperience !== undefined && f.yearsExperience !== null) {
    const y = Number(f.yearsExperience);
    if (!Number.isInteger(y) || y < 0 || y > 70) e.yearsExperience = '0 to 70';
  }
  for (const k of ['serviceCallFeeRange', 'hourlyRateRange']) {
    if ((f[k] || '').length > 20) e[k] = 'Up to 20 characters';
  }
  return e;
}

/** PATCH /contractors/profile body: required fields always, optional ones only when filled. */
export function profileBody(f) {
  const body = {
    firstName: f.firstName.trim(),
    lastName: f.lastName.trim(),
    businessName: f.businessName.trim(),
    baseZip: f.baseZip.trim(),
    serviceRadius: Number(f.serviceRadius),
    primaryTradeId: f.primaryTradeId,
  };
  if (f.secondaryTradeId) body.secondaryTradeId = f.secondaryTradeId;
  const bio = (f.bio || '').trim();
  if (bio) body.bio = bio;
  const lic = (f.licenseNumber || '').trim();
  if (lic) body.licenseNumber = lic;
  if (f.yearsExperience !== '' && f.yearsExperience !== undefined && f.yearsExperience !== null) body.yearsExperience = Number(f.yearsExperience);
  for (const k of ['serviceCallFeeRange', 'hourlyRateRange']) {
    const v = (f[k] || '').trim();
    if (v) body[k] = v;
  }
  return body;
}

/** The form, pre-filled from a dashboard (a returning pro). */
export function profileFormFrom(dash, user, prefill) {
  const p = (dash && dash.profile) || {};
  const u = (dash && dash.user) || user || {};
  const trades = (dash && dash.trades) || [];
  // What they typed on nohm.app/pro, where the server has nothing yet.
  const pre = prefill || {};
  return {
    firstName: u.firstName || '',
    lastName: u.lastName || '',
    businessName: p.businessName && p.businessName !== 'Not Provided' ? p.businessName : pre.businessName || '',
    baseZip: p.baseZip || pre.zip || '',
    serviceRadius: p.serviceRadius || 20,
    primaryTradeId: trades[0] ? trades[0].id : pre.tradeId || '',
    secondaryTradeId: trades[1] ? trades[1].id : '',
    bio: p.bio || '',
    licenseNumber: p.licenseNumber || '',
    yearsExperience: p.yearsExperience ?? '',
    serviceCallFeeRange: p.serviceCallFeeRange || '',
    hourlyRateRange: p.hourlyRateRange || '',
  };
}

/** Plain words for an application status. */
export function statusCopy(dash) {
  const st = dash && dash.applicationStatus;
  if (dash && dash.dispatchEligible) return { title: "You're live on NOHM.", line: 'Go on shift in the app to start getting jobs.' };
  switch (st) {
    case 'PENDING_DOC_REVIEW':
      return { title: 'Under review.', line: 'NOHM is checking your profile and documents. The app and this page show the result.' };
    case 'PENDING_BG_CHECK':
      return { title: 'Almost there.', line: 'Your identity check is in progress. The app shows it the moment it clears.' };
    case 'ACTION_REQUIRED':
      return { title: 'One more thing.', line: 'The review needs something from you. The items below say what.' };
    case 'APPROVED':
      return { title: 'Approved.', line: 'Upload your headshot and driver’s license below if you haven’t; once they’re checked you can take jobs.' };
    case 'REJECTED':
      return { title: 'Not this time.', line: 'Your application wasn’t approved. Email support@nohm.app if you think that’s a mistake.' };
    default:
      return { title: 'Finish setting up.', line: 'A few steps left before review.' };
  }
}

/** Attestation name: the person types their full name to sign (the server's 2 to 100 characters). */
export function attestationProblem(name) {
  const n = (name || '').trim();
  if (n.length < 2) return 'Type your full name to sign.';
  if (n.length > 100) return 'Up to 100 characters.';
  return null;
}

/**
 * Problems with the pledge form, keyed by field; {} when it can be sent.
 * `limits` is the server's (explanationMin/Max, maxAttachments,
 * maxAttachmentBytes, attachmentTypes). Whether the typed name matches the
 * account is the server's answer, shown as it says it.
 */
export function pledgeProblems(f, limits) {
  const l = limits || {};
  const e = {};
  if (f.answer !== 'NO' && f.answer !== 'YES') e.answer = 'Choose an answer.';
  const words = (f.typedName || '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) e.typedName = 'Type your full legal name: first and last.';
  else if ((f.typedName || '').trim().length > 120) e.typedName = 'Up to 120 characters.';
  if (f.answer === 'YES') {
    const n = (f.explanation || '').trim().length;
    const min = l.explanationMin || 20;
    const max = l.explanationMax || 2000;
    if (n < min) e.explanation = `Please explain in at least ${min} characters.`;
    else if (n > max) e.explanation = `Up to ${max.toLocaleString('en-US')} characters.`;
    const files = f.files || [];
    const types = l.attachmentTypes || [];
    if (files.length > (l.maxAttachments || 5)) e.files = `Up to ${l.maxAttachments || 5} files.`;
    else if (files.some((x) => types.length && !types.includes(x.type))) e.files = 'Photos (JPG, PNG, WebP or HEIC) or PDFs only.';
    else if (files.some((x) => x.size > (l.maxAttachmentBytes || 10 * 1024 * 1024))) e.files = 'Each file must be 10 MB or smaller.';
  }
  return e;
}

/** "12 / 2,000": the explanation's counter. */
export function pledgeCounter(text, limits) {
  const max = (limits && limits.explanationMax) || 2000;
  return `${(text || '').trim().length.toLocaleString('en-US')} / ${max.toLocaleString('en-US')}`;
}

/**
 * What POST /contractors/safety-pledge is sent: exactly these fields (the
 * server refuses any other). A No never carries an explanation or files.
 */
export function pledgeBody(f, version) {
  const body = { version, answer: f.answer, typedName: f.typedName.trim().replace(/\s+/g, ' ') };
  if (f.answer === 'YES') body.explanation = f.explanation.trim();
  return { body, files: f.answer === 'YES' ? [...(f.files || [])] : [] };
}

/**
 * A pro invite code as typed: trimmed, case kept (the server's codes
 * are case-sensitive). Whether it's valid, unused and for this phone is
 * the server's answer (GET /contractor-invites/code/:code, POST
 * /contractor-invites/accept).
 */
export function proInviteCode(code) {
  return String(code || '').trim();
}

/** Only the server's own shape rule (AcceptInviteDto: at least 4 characters). */
export function proInviteCodeProblem(code) {
  const c = proInviteCode(code);
  if (c.length < 4) return 'The invite code from the text you got.';
  if (c.length > 64) return 'That doesn’t look like an invite code.';
  return null;
}

/** Plain words for an invite's status from the preview. */
export function inviteStatusLine(status) {
  switch (status) {
    case 'PENDING': return null;
    case 'ACCEPTED': return 'This invite has already been used.';
    case 'EXPIRED': return 'This invite has expired.';
    case 'CANCELLED': return 'This invite was cancelled.';
    default: return status ? `This invite shows as ${String(status).toLowerCase()}.` : null;
  }
}
