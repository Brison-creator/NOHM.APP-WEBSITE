// A stand-in NOHM server for trying /book without the real one:
//   node tools/book/stub-server.mjs [port]
// Serves public/ and answers the endpoints /book calls with the shapes
// the real controllers return. It records every request at
// GET /__log so a test can check exactly what the page sent. Nothing
// here is the real server; the real rules live in the-nohm-application-1.1.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const PORT = Number(process.argv[2] || process.env.PORT || 8787);
const log = [];
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webp': 'image/webp' };

const TRADES = [
  { id: 't-hvac', name: 'HVAC', label: 'HVAC', isActive: true, bookable: true, sortOrder: 1, licenseRequired: true, enabledByMarket: true },
  { id: 't-plumb', name: 'PLUMBING', label: 'Plumbing', isActive: true, bookable: true, sortOrder: 2, licenseRequired: true, enabledByMarket: true },
  { id: 't-elec', name: 'ELECTRICAL', label: 'Electrical', isActive: true, bookable: true, sortOrder: 3 },
  { id: 't-roof', name: 'ROOFING', label: 'Roofing', isActive: true, bookable: true, sortOrder: 4 },
  { id: 't-appl', name: 'APPLIANCE', label: 'Appliance', isActive: true, bookable: true, sortOrder: 5, licenseRequired: false, enabledByMarket: true },
  { id: 't-make', name: 'MAKE_READY', label: 'Make Ready', isActive: true, bookable: false, sortOrder: 6 },
];
// Owner, 2026-10-29: Express $30 and NOHM NOW $60 for good, no discount;
// Standard 48 hours or more out (standardLeadHours, being added to the
// server's GET /config/pricing).
let PRICING = {
  EXPRESS_PRIORITY_FEE: { key: 'EXPRESS_PRIORITY_FEE', baseAmountCents: 3000, currentAmountCents: 3000, hasLiveDiscount: false, savingsCents: 0, promoLabel: null, promoDescription: null, promoEndsAt: null },
  NOHM_NOW_FEE: { key: 'NOHM_NOW_FEE', baseAmountCents: 6000, currentAmountCents: 6000, hasLiveDiscount: false, savingsCents: 0, promoLabel: null, promoDescription: null, promoEndsAt: null },
  standardLeadHours: 48,
};
// A made-up test key: the page must use whatever the server publishes.
const STUB_STRIPE_KEY = 'pk_test_stubFromServer123';
const ACCOUNT_MESSAGES = {
  ACCOUNT_PAUSED: 'Your NOHM account is paused. Email support@nohm.app to turn it back on.',
  ACCOUNT_BLOCKED: 'This NOHM account has been blocked. Email support@nohm.app if you think that’s a mistake.',
  ACCOUNT_DELETED: 'This NOHM account was deleted.',
};
const SIGNUP_ROLES = ['HOMEOWNER', 'PROPERTY_MANAGER', 'TENANT', 'CONTRACTOR'];
const TAKEN_PHONE = '+15125550100';
const NO_ACCOUNT_PHONE = '+15125550111';
const USER = { id: 'u1', firstName: 'Ava', lastName: 'Ng', email: 'ava@example.com', phone: '+15125550123', role: 'HOMEOWNER' };
const world = { properties: [], jobs: {}, hasCard: process.env.STUB_HAS_CARD !== 'false', seq: 1041, offers: {}, role: 'HOMEOWNER', pro: freshPro(), stripeDone: false, tenant: { linked: false }, otpSent: {}, webConfig: 'ok', phoneOtp: {}, proInvites: freshProInvites() };
function freshPro() {
  return { contractorId: 'C-000042', applicationStatus: 'DRAFT', dispatchEligible: false, shiftStatus: 'OFF_SHIFT', profile: { businessName: 'Not Provided', baseZip: null, serviceRadius: null, attestedAt: null, attestedName: null, stripeComplete: false, videoCompleted: false }, trades: [], documents: [] };
}
function proChecklist(p) {
  const docs = Object.fromEntries(p.documents.map((d) => [d.docType, d]));
  const primary = p.trades[0];
  return { checklist: {
    publicProfile: Boolean(p.profile.businessName && p.profile.businessName !== 'Not Provided' && p.profile.baseZip && p.profile.serviceRadius),
    tradesSelected: p.trades.length > 0, activationFeePaid: false, stripeConnect: p.profile.stripeComplete,
    headshot: Boolean(docs.HEADSHOT), driversLicense: Boolean(docs.DRIVERS_LICENSE), tradeLicense: primary && primary.licenseRequired ? Boolean(docs.TRADE_LICENSE) : null, insurance: Boolean(docs.INSURANCE_PROOF),
    videoCompleted: p.profile.videoCompleted, attestation: Boolean(p.profile.attestedAt),
    // The safety pledge's item: only while the server has it on (/__pledge?on=1).
    ...(world.pledgeOn ? { safetyPledge: !pledgeSummary(p).ask } : {}) }, tradeLicenseRequired: Boolean(primary && primary.licenseRequired), tradeLicenseOptional: !(primary && primary.licenseRequired),
    ...(world.pledgeOn ? { safetyPledge: pledgeSummary(p) } : {}) };
}
// The safety pledge (backend src/modules/pro-safety-pledge): the server's
// words as a fixture. The site holds none of them; it draws what it's sent.
const PLEDGE_WORDING = {
  version: 'v2', title: 'Safety pledge', intro: 'NOHM pros work inside people’s homes. Answer truthfully.',
  question: 'Have you ever been convicted of, or pleaded guilty or no contest to, any of these?',
  items: ['A violent crime (such as assault, robbery, kidnapping, domestic violence or homicide)', 'A sex offense, or you are required to register as a sex offender', 'A crime against a child, an elderly person or a disabled person', 'Burglary, home invasion, or theft or fraud against a customer'],
  answers: { no: 'No, none of these', yes: 'Yes' },
  yes: { prompt: 'Please explain, and attach any relevant information, for a case-by-case review.', explanationLabel: 'What happened, when, and the outcome', attachmentsLabel: 'Attach photos or PDFs (optional, up to 5)', attachmentsButton: 'Add a photo or PDF' },
  oath: 'I swear that my answer is true and complete. I understand NOHM will permanently remove me if it is false.',
  nameLabel: 'Type your full legal name', dateLabel: 'Date', signButton: 'Sign and continue',
  nameMismatch: 'Type your full legal name. The last name must match the one on your NOHM account.',
  afterNo: { title: 'Thank you.', line: 'Your safety pledge is signed.' },
  afterYes: { title: 'Thank you for being honest.', line: 'NOHM will review your answer and get back to you.' },
  declined: { title: 'Application update', line: 'Thank you for being honest with us. After a case-by-case review, NOHM can’t approve your application.' },
  support: 'Questions? Write to support@nohm.app.', hash: 'stub',
};
const PLEDGE_LIMITS = { explanationMin: 20, explanationMax: 2000, maxAttachments: 5, maxAttachmentBytes: 10 * 1024 * 1024, attachmentTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'] };
function pledgeState(p) {
  if (!p.pledge) return p.applicationStatus === 'APPROVED' ? 'NOT_ASKED' : 'NOT_ANSWERED';
  return p.pledge.answer === 'YES' ? 'REVIEW_NEEDED' : 'SIGNED_NO';
}
function pledgeSummary(p) {
  const state = pledgeState(p);
  const ask = state === 'NOT_ANSWERED' && p.applicationStatus !== 'REJECTED';
  return { state, ask, required: ask };
}
function pledgeView(p) {
  const s = pledgeSummary(p);
  const after = s.state === 'SIGNED_NO' ? PLEDGE_WORDING.afterNo : s.state === 'REVIEW_NEEDED' ? PLEDGE_WORDING.afterYes : null;
  const u = world.user || USER;
  return { ...s, wording: PLEDGE_WORDING, limits: PLEDGE_LIMITS, accountName: `${u.firstName} ${u.lastName}`, signed: p.pledge ? { answer: p.pledge.answer, signedAt: p.pledge.signedAt, version: 'v2' } : null, after: after ? { ...after, support: PLEDGE_WORDING.support } : null };
}
// Pro invites (contractor-invites.service.ts): codes are cuids, case-sensitive.
function freshProInvites() {
  const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
  return {
    ckinvray0001: { contractorPhone: '+15015550199', contractorName: 'Ray Diaz', invitedByName: 'Kristi M', invitedByUserId: 'u-kristi', status: 'PENDING', expiresAt },
    ckinvother002: { contractorPhone: '+15015550111', contractorName: 'Sam Lee', invitedByName: 'Kristi M', invitedByUserId: 'u-kristi', status: 'PENDING', expiresAt },
  };
}
// propertyAddress is the home's formattedAddress, city and state included, as the server sends it.
const INVITE = { inviteCode: '482913', tenantName: 'Ava Ng', propertyAddress: '11008 Chambers Rd, Bauxite, AR 72011, USA', propertyCity: 'Bauxite', propertyState: 'AR', landlordName: 'Kristi M.', rentAmount: 1250, leaseStartDate: '2026-11-01', leaseDueDay: 1, leaseEndDate: null };

/** A home as GET /properties and the property writes answer it: no time zone. */
function asPropertyResponse({ timezone, timezoneSource, ...rest }) {
  return rest;
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      if ((req.headers['content-type'] || '').startsWith('application/json')) {
        try { return resolve(JSON.parse(raw.toString() || '{}')); } catch { return resolve({}); }
      }
      const fields = {};
      for (const m of raw.toString('latin1').matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)\r\n/g)) if (!m[0].includes('filename=')) fields[m[1]] = m[2];
      const files = multipartFiles(raw, req.headers['content-type'] || '');
      resolve({ _bytes: raw.length, _contentType: req.headers['content-type'] || '', _fields: fields, _files: files });
    });
  });
}

// The file parts of a multipart body: field, name, type, size, and the
// image's pixel size (JPEG or PNG) so a test can see what was sent.
function multipartFiles(raw, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/.exec(contentType);
  if (!m) return [];
  const boundary = Buffer.from(`--${m[1] || m[2]}`);
  const out = [];
  let at = raw.indexOf(boundary);
  while (at !== -1) {
    const start = at + boundary.length;
    if (raw.slice(start, start + 2).toString() === '--') break;
    const next = raw.indexOf(boundary, start);
    if (next === -1) break;
    const part = raw.slice(start + 2, next - 2);
    const sep = part.indexOf('\r\n\r\n');
    const head = part.slice(0, sep).toString('latin1');
    const filename = /filename="([^"]*)"/.exec(head);
    if (filename) {
      const data = part.slice(sep + 4);
      out.push({ field: (/name="([^"]*)"/.exec(head) || [])[1], name: filename[1], type: ((/Content-Type:\s*([^\r\n]+)/i.exec(head) || [])[1] || '').trim(), size: data.length, ...imageSize(data) });
    }
    at = next;
  }
  return out;
}
function imageSize(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return {};
}
// The server's request cap (common/http/request-limits.ts): anything
// declared over 25 MB is refused before it's read.
const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;

// The real server's ValidationPipe (whitelist + forbidNonWhitelisted):
// a field it doesn't know, or a required one missing, is a 400. Field
// lists from the DTOs (backend/src/modules/**/dto).
const DEVICE = ['deviceId', 'deviceName', 'deviceType', 'appVersion'];
const BODIES = {
  'POST /auth/login/email-password': { required: ['email', 'password', 'deviceId'], optional: [...DEVICE, 'deviceSecret'] },
  'POST /auth/login/verify-device-otp': { required: ['email', 'code', 'deviceId'], optional: [...DEVICE, 'trustDevice'] },
  'POST /auth/login/send-otp': { required: ['phone'] },
  'POST /auth/login/verify-otp': { required: ['phone', 'code', 'deviceId'], optional: DEVICE },
  'POST /auth/login/email/send-code': { required: ['email'] },
  'POST /auth/login/email/verify-code': { required: ['email', 'code', 'deviceId'], optional: [...DEVICE, 'deviceSecret'] },
  'POST /auth/email-signup/send-otp': { required: ['firstName', 'lastName', 'email', 'phone', 'password', 'role'] },
  'POST /auth/email-signup/verify-otp': { required: ['phone', 'code', 'firstName', 'lastName', 'email', 'password', 'role', ...DEVICE] },
  'POST /auth/phone-signup/send-otp': { required: ['phone', 'role'] },
  'POST /auth/phone-signup/verify-otp': { required: ['phone', 'code', 'firstName', 'lastName', 'role', ...DEVICE], optional: ['email'] },
  'POST /auth/landlord-signup': { required: ['fullName', 'email', 'acceptedTerms', ...DEVICE], optional: ['ref'] },
  'POST /waitlist/landlord/link': { required: ['email'] },
  'POST /auth/google/landlord-signup': { required: ['idToken', ...DEVICE], optional: ['acceptedTerms', 'ref'] },
  'POST /auth/send-phone-otp': { required: ['phoneNumber'] },
  'POST /auth/verify-phone-otp': { required: ['phoneNumber', 'code'] },
  'POST /users/me/email/verify': { required: ['code'] },
  'POST /properties/check-type': { required: ['googlePlaceId', 'formattedAddress', 'latitude', 'longitude'] },
  'POST /properties/shell': { required: ['googlePlaceId', 'formattedAddress', 'latitude', 'longitude'] },
  'POST /jobs': { required: ['propertyId', 'title', 'description', 'tradeId', 'idempotencyKey'], optional: ['urgency', 'scheduledDate', 'scheduledTimeWindow', 'photos', 'isExpress', 'shownFeeCents', 'useCreditsForExpressFee', 'diagnosticQuestion'] },
  'POST /now/dispatch': { required: ['availabilityId', 'propertyId', 'tradeId', 'issueSummary'], optional: ['shownFeeCents', 'emergencyId'] },
  'POST /contractors/attestation': { required: ['attestedName'] },
  'POST /contractor-invites/accept': { required: ['inviteCode'] },
  'POST /recruit/interest': { required: ['firstName', 'lastName', 'phone', 'tradeId'], optional: ['email', 'businessName', 'zip', 'source'] },
};
function bodyProblem(method, p, body) {
  const rule = BODIES[`${method} ${p}`] || (method === 'POST' && /^\/properties\/[^/]+\/confirm$/.test(p) ? { required: ['structureType'] } : null);
  if (!rule || !body || body._contentType) return null;
  const allowed = new Set([...rule.required, ...(rule.optional || [])]);
  for (const k of Object.keys(body)) if (!allowed.has(k)) return `property ${k} should not exist`;
  for (const k of rule.required) if (body[k] === undefined || body[k] === '') return `${k} should not be empty`;
  return null;
}
// The spam checks' { formTrap: { hp, ms } } (public/nohm/form-traps.js):
// taken only on these routes; on any other the server's whitelist refuses
// it like any unknown field. A filled decoy is a 400 TRY_AGAIN. The stub
// doesn't judge `ms` (a headless run fills a form faster than a person).
// Legacy mode takes it too, though the old server would refuse it: the
// site ships only after the server takes formTrap (docs/spam-protection.md).
const FORM_TRAP_ROUTES = /^\/auth\/(email-signup|phone-signup|social-signup|login)\/send-otp$|^\/auth\/login\/email-password$|^\/recruit\/interest$|^\/waitlist\/landlord\/link$/;
const TRY_AGAIN = 'That didn’t go through. Wait a moment, then try again.';
function formTrapProblem(method, p, body) {
  if (!body || body._contentType || !Object.prototype.hasOwnProperty.call(body, 'formTrap')) return null;
  if (method !== 'POST' || !FORM_TRAP_ROUTES.test(p)) return [400, { message: ['property formTrap should not exist'] }];
  const t = body.formTrap;
  delete body.formTrap;
  const ok = t && typeof t === 'object' && !Array.isArray(t) && Object.keys(t).sort().join() === 'hp,ms' && typeof t.hp === 'string' && Number.isInteger(t.ms) && t.ms >= 0;
  if (!ok) return [400, { message: ['formTrap must be { hp: string, ms: whole milliseconds }'] }];
  if (t.hp !== '') return [400, { code: 'TRY_AGAIN', message: TRY_AGAIN }];
  return null;
}
// A throwaway address (the server's disposable-email list): 400 BAD_EMAIL.
const THROWAWAY = /@(mailinator\.com|throwaway\.test)$/i;
const BAD_EMAIL = 'Use an email address you check. Throwaway addresses can’t be used.';

// scheduledDate is the homeowner's local midnight; the server adds the
// window's start hour itself (time-window.util.ts).
const LOCAL_MIDNIGHT = /^\d{4}-\d{2}-\d{2}T00:00:00[+-]\d{2}:\d{2}$/;

function api(method, url, body, req) {
  const auth = req.headers.authorization || null;
  const p = url.pathname.replace('/api/v1', '');
  // Legacy mode: the server live before 3b5f675 has no /config/web and no phone sign-up.
  if (world.legacy && (p === '/config/web' || p.startsWith('/auth/phone-signup/'))) return [404, { message: `Cannot ${method} /api/v1${p}`, error: 'Not Found', statusCode: 404 }];
  const trapped = formTrapProblem(method, p, body);
  if (trapped) return trapped;
  // common/human-check runs before validation: it takes the token off the
  // body, and with the box on a code is sent only with a passed check.
  if (/^\/auth\/(email-signup|phone-signup|social-signup|login)\/send-otp$|^\/auth\/login\/email-password$|^\/auth\/landlord-signup$|^\/waitlist\/landlord\/link$/.test(p) && body && !body._contentType) {
    const token = body.humanToken;
    delete body.humanToken;
    if (world.webConfig === 'human' && token !== 'tok-human') return [403, { code: 'HUMAN_CHECK', message: 'Please confirm you’re human, then try again.' }];
  }
  // nohm.app/pro's form (recruit-interest.controller.ts): website only, so
  // WebOnlyHumanCheckGuard asks every request once the box is on.
  if (p === '/recruit/interest' && method === 'POST' && body && !body._contentType) {
    const token = body.humanToken;
    delete body.humanToken;
    if (world.webConfig === 'human' && token !== 'tok-human') return [403, { code: 'HUMAN_CHECK', message: 'Please confirm you’re human, then try again.' }];
  }
  const bad = bodyProblem(method, p, body);
  if (bad) return [400, { message: [bad] }];
  const needAuth = () => (auth === 'Bearer acc-1' ? null : json);
  if (p === '/trades' && method === 'GET') return [200, TRADES];
  // "Not ready? We get it." (waitlist/link): always ok, but for a throwaway address.
  if (p === '/waitlist/landlord/link' && method === 'POST') {
    if (THROWAWAY.test(body.email)) return [400, { code: 'BAD_EMAIL', message: BAD_EMAIL }];
    if (body.email === 'down@example.com') return [500, { message: 'Internal server error' }];
    return [200, { ok: true }];
  }
  if (p === '/recruit/interest' && method === 'POST') {
    if (!/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(body.phone)) return [400, { code: 'BAD_PHONE', message: 'Enter a 10-digit US mobile number.' }];
    if (!TRADES.some((t) => t.id === body.tradeId)) return [400, { code: 'BAD_TRADE', message: 'Choose your trade.' }];
    if (body.zip !== undefined && !/^\d{5}$/.test(body.zip)) return [400, { message: ['zip must match /^\\d{5}$/ regular expression'] }];
    return [200, { ok: true }];
  }
  if (p === '/config/pricing' && method === 'GET') return [200, PRICING];
  // GET /config/web (app-version/web-config.controller.ts): public; null for a value the server doesn't have.
  if (p === '/config/web' && method === 'GET') {
    if (world.webConfig === 'fail') return [503, { message: 'Service Unavailable' }];
    if (world.webConfig === 'empty') return [200, { stripePublishableKey: null, googleClientId: null }];
    // "I'm human" on (server TURNSTILE_SITE_KEY): send-otp then needs the box's token.
    if (world.webConfig === 'human') return [200, { stripePublishableKey: STUB_STRIPE_KEY, googleClientId: null, turnstileSiteKey: '0x4AAAAAAAstubSiteKey' }];
    return [200, { stripePublishableKey: STUB_STRIPE_KEY, googleClientId: null }];
  }
  // The server's switches: Apple off, the landlord quick sign-up on (as live) unless /__quick?on=off.
  if (p === '/config/features' && method === 'GET') return [200, { webAppleSignIn: false, landlordQuickSignup: world.quick !== false }];
  // Landlord quick sign-up (auth/landlord-signup): 404 while off; the account is unproven until a phone or the email is.
  if (/^\/auth\/(google\/)?landlord-signup$/.test(p)) {
    if (world.quick === false) return [404, { statusCode: 404, message: 'Not Found' }];
    const google = p.includes('google');
    if (!google) {
      if (body.acceptedTerms !== true) return [400, { message: ['Agree to the Terms of Service and Privacy Policy to continue.'] }];
      if (THROWAWAY.test(body.email)) return [400, { code: 'BAD_EMAIL', message: BAD_EMAIL }];
      if (body.email === 'taken@example.com') return [409, { statusCode: 409, code: 'EMAIL_HAS_ACCOUNT', message: 'This email already has an account. Please sign in with your email and password.' }];
    }
    world.role = 'PROPERTY_MANAGER';
    const words = google ? ['Pat', 'Google'] : body.fullName.trim().split(/\s+/);
    world.user = { ...USER, firstName: words.length > 1 ? words.slice(0, -1).join(' ') : words[0], lastName: words.length > 1 ? words[words.length - 1] : '', email: google ? 'pat@gmail.com' : body.email, phone: null, role: world.role, contactUnproven: !google, hasGoogle: google };
    return [200, { accessToken: 'acc-1', refreshToken: 'ref-1', user: world.user }];
  }
  if (p === '/auth/check-exists') return [200, { exists: body.email === 'taken@example.com' }];
  if (p === '/auth/email-signup/send-otp' && THROWAWAY.test(body.email)) return [400, { code: 'BAD_EMAIL', message: BAD_EMAIL }];
  if (p === '/auth/email-signup/send-otp') return body.email === 'taken@example.com' ? [409, { message: 'Email already registered' }] : [200, { message: 'OTP sent' }];
  if (p === '/auth/email-signup/verify-otp') { if (body.code !== '123456') return [400, { message: 'Invalid or expired code' }]; world.role = body.role || 'HOMEOWNER'; world.user = { ...USER, firstName: body.firstName, lastName: body.lastName, email: body.email, phone: body.phone, role: world.role }; return [201, { accessToken: 'acc-1', refreshToken: 'ref-1', user: world.user }]; }
  // Phone sign-up (auth.controller.ts, auth-signup.service.ts): a taken phone is a 409 before any text.
  if (p === '/auth/phone-signup/send-otp') {
    if (!/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(body.phone)) return [400, { message: ['phone must be a valid phone number'] }];
    if (!SIGNUP_ROLES.includes(body.role)) return [400, { message: ['role must be a signup account type'] }];
    if (body.phone === TAKEN_PHONE) return [409, { statusCode: 409, code: 'PHONE_HAS_ACCOUNT', message: 'This phone number already has an account. Please sign in with your email and password.' }];
    world.phoneOtp[body.phone] = true;
    return [200, { message: 'OTP sent successfully' }];
  }
  if (p === '/auth/phone-signup/verify-otp') {
    if (body.email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) return [400, { message: ['email must be an email'] }];
    if (body.firstName.length > 60 || body.lastName.length > 60) return [400, { message: ['firstName must be shorter than or equal to 60 characters'] }];
    if (!SIGNUP_ROLES.includes(body.role)) return [400, { message: ['role must be a signup account type'] }];
    if (body.email !== undefined && THROWAWAY.test(body.email)) return [400, { code: 'BAD_EMAIL', message: BAD_EMAIL }];
    if (!world.phoneOtp[body.phone] || body.code !== '123456') return [401, { message: 'Invalid OTP' }];
    if (body.email === 'taken@example.com') return [409, { message: 'This email already has an account. Please sign in with your email and password.' }];
    world.role = body.role;
    world.user = { ...USER, firstName: body.firstName, lastName: body.lastName, email: body.email || null, phone: body.phone, role: world.role };
    return [200, { accessToken: 'acc-1', refreshToken: 'ref-1', user: world.user }];
  }
  // A right password on an account with no phone (landlord quick sign-up), and one texted a new-browser code.
  if (p === '/auth/login/email-password' && body.password === 'password1' && body.email === 'nophone@example.com') return [400, { code: 'NO_PHONE_USE_EMAIL_CODE', message: 'This account has no phone number. Sign in with a code to your email instead.' }];
  if (p === '/auth/login/email-password' && body.password === 'password1' && body.email === 'newbrowser@example.com') return [200, { status: 'otp_required', maskedPhone: '+1***0123' }];
  // No account on the number: auth-login.service.ts sendLoginOtp says so.
  if (p === '/auth/login/send-otp' && body.phone === NO_ACCOUNT_PHONE) return [401, { statusCode: 401, message: 'Account not found', error: 'Unauthorized' }];
  if (p === '/auth/login/send-otp') return [200, { message: 'OTP sent successfully' }];
  if (p === '/auth/login/verify-otp') return body.code === '123456' ? [200, { accessToken: 'acc-1', refreshToken: 'ref-1', user: USER }] : [401, { message: 'Invalid or expired code' }];
  // The emailed sign-in code (auth.controller.ts login/email/*): one answer for every address; a landlord with a phone is then texted a code.
  if (p === '/auth/login/email/send-code') return [200, { message: 'If this email has a NOHM account, we sent it a sign-in code.' }];
  if (p === '/auth/login/email/verify-code') {
    if (body.code !== '123456') return [401, { message: 'Invalid or expired code' }];
    if (body.email === 'newbrowser@example.com') return [200, { status: 'otp_required', maskedPhone: '+1***0123' }];
    return [200, { status: 'authenticated', accessToken: 'acc-1', refreshToken: 'ref-1', user: USER, deviceSecret: 'secret-secret-secret' }];
  }
  if (p === '/auth/login/verify-device-otp') return body.code === '123456' ? [200, { accessToken: 'acc-1', refreshToken: 'ref-1', user: USER }] : [401, { message: 'Invalid or expired code' }];
  if (p === '/auth/login/email-password') return body.password === 'password1' ? [200, { status: 'authenticated', accessToken: 'acc-1', refreshToken: 'ref-1', user: USER }] : [401, { message: 'Invalid credentials' }];
  // The accounts batch's codes: a paused/blocked/deleted account is refused at refresh with 403 ACCOUNT_*.
  if (p === '/auth/refresh') {
    if (world.accountStop && world.accountStop.at === 'refresh') return [403, { code: world.accountStop.code, message: ACCOUNT_MESSAGES[world.accountStop.code] }];
    return body.refreshToken === 'ref-1' ? [200, { accessToken: 'acc-1', refreshToken: 'ref-1' }] : [401, { code: 'SESSION_EXPIRED', message: 'Your session has ended. Please sign in again.' }];
  }
  if (p === '/auth/logout') return [200, { success: true }];
  if (auth !== 'Bearer acc-1') return [401, { code: 'SESSION_EXPIRED', message: 'Unauthorized' }];
  // A token that just expired (/__expire-once), or an account stopped on every signed-in call.
  if (world.accountStop && world.accountStop.at === 'request') return [401, { code: world.accountStop.code, message: ACCOUNT_MESSAGES[world.accountStop.code] }];
  if (world.expireOnce) { world.expireOnce = false; return [401, { code: 'SESSION_EXPIRED', message: 'Your session has ended. Please sign in again.' }]; }
  // The server's role guards (RolesGuard on the account's caps).
  const guard = [
    [/^\/contractors\//, ['CONTRACTOR']],
    [/^\/stripe\/connect\//, ['CONTRACTOR']],
    // my-invites: any signed-in account since 2026-11-03 (its own phone's).
    [/^\/tenants\/my-property$/, ['TENANT']],
    [/^\/properties(\/|$)/, ['HOMEOWNER', 'PROPERTY_MANAGER']],
    [/^\/jobs$/, ['HOMEOWNER', 'PROPERTY_MANAGER']],
  ].find(([re]) => re.test(p));
  const held = [world.role, ...(world.added || [])];
  if (guard && !guard[1].some((r) => held.includes(r))) return [403, { message: 'Forbidden resource' }];
  // "Moving into a rental?" (me.controller.ts POST /me/profiles/:capability): a side
  // added to the account; holding it already is a 409.
  if (method === 'POST' && p === '/me/profiles/TENANT') {
    if (held.includes('TENANT')) return [409, { message: 'You already have this.' }];
    world.added = [...(world.added || []), 'TENANT'];
    return [201, { caps: [...held, 'TENANT'] }];
  }
  // /auth/me carries the homes as stored rows, each with its `timezone`
  // (property-timezone.ts); GET /properties and the property writes don't
  // (property-queries.service.ts mapToPropertyResponse).
  if (p === '/auth/me') return [200, { user: { ...(world.user || USER), role: world.role, caps: held, homeownerProfile: { properties: world.properties } } }];
  // The account's phone, proven with a texted code (auth/landlord-signup/phone-proof.service.ts).
  if (/^\/auth\/(send|verify)-phone-otp$/.test(p)) {
    if (world.quick === false) return [404, { statusCode: 404, message: 'Not Found' }];
    if (body.phoneNumber === '+15015550177') return [409, { statusCode: 409, code: 'PHONE_HAS_ACCOUNT', message: 'A NOHM account already uses this number. Use a different one.' }];
    if (p.includes('/send-')) return [200, { success: true }];
    if (body.code !== '123456') return [400, { statusCode: 400, code: 'CODE_INVALID', message: 'That code is wrong or has expired. Send a new one.' }];
    world.user = { ...(world.user || USER), phone: body.phoneNumber, phoneVerified: true, contactUnproven: false };
    return [200, { verified: true, user: { ...world.user, role: world.role, caps: held } }];
  }
  // ── Pros ──
  if (p === '/contractors/dashboard') { const pr = world.pro; return [200, { contractorId: pr.contractorId, applicationStatus: pr.applicationStatus, dispatchEligible: pr.dispatchEligible, shiftStatus: pr.shiftStatus, ...proChecklist(pr), profile: (({ attestedName, ...rest }) => rest)(pr.profile), user: { ...(world.user || USER), role: 'CONTRACTOR' }, trades: pr.trades, documents: pr.documents }]; }
  if (p === '/contractors/profile' && method === 'PATCH') {
    const req = ['firstName', 'lastName', 'businessName', 'baseZip', 'serviceRadius'];
    for (const k of req) if (body[k] === undefined || body[k] === '') return [400, { message: [`${k} should not be empty`] }];
    const allowed = new Set([...req, 'primaryTradeId', 'secondaryTradeId', 'bio', 'licenseNumber', 'serviceCallFeeRange', 'hourlyRateRange', 'yearsExperience']);
    for (const k of Object.keys(body)) if (!allowed.has(k)) return [400, { message: [`property ${k} should not exist`] }];
    if (!/^\d{5}$/.test(body.baseZip)) return [400, { message: ['baseZip must be a 5-digit ZIP code'] }];
    if (![10, 20, 30].includes(body.serviceRadius)) return [400, { message: ['serviceRadius must be one of the following values: 10, 20, 30'] }];
    if (world.pro.applicationStatus === 'PENDING_DOC_REVIEW') return [403, { message: 'Profile is locked during review' }];
    Object.assign(world.pro.profile, { businessName: body.businessName, baseZip: body.baseZip, serviceRadius: body.serviceRadius, bio: body.bio || null, licenseNumber: body.licenseNumber || null, yearsExperience: body.yearsExperience ?? null, serviceCallFeeRange: (body.serviceCallFeeRange || '').replace(/[^\d.]/g, '') || null, hourlyRateRange: (body.hourlyRateRange || '').replace(/[^\d.]/g, '') || null });
    world.pro.trades = [body.primaryTradeId, body.secondaryTradeId].filter(Boolean).map((id) => TRADES.find((t) => t.id === id)).filter(Boolean);
    return [200, { ...world.pro.profile, trades: world.pro.trades }];
  }
  if (p === '/contractors/documents' && method === 'POST') {
    if (world.pro.applicationStatus === 'PENDING_DOC_REVIEW') return [403, { message: 'Documents are locked during review' }];
    const docType = body._fields && body._fields.docType;
    if (!['HEADSHOT', 'DRIVERS_LICENSE', 'TRADE_LICENSE', 'INSURANCE_PROOF'].includes(docType)) return [400, { message: 'Invalid docType' }];
    world.pro.documents = world.pro.documents.filter((d) => d.docType !== docType);
    const doc = { id: `doc-${docType}`, docType, fileName: 'x', reviewStatus: 'PENDING', rejectionNotes: null };
    world.pro.documents.push(doc);
    return [201, doc];
  }
  if (p === '/contractors/documents' && method === 'GET') return [200, world.pro.documents];
  if (p === '/contractors/attestation') { if (world.pro.profile.attestedAt) return [403, { message: 'Already attested' }]; world.pro.profile.attestedAt = new Date().toISOString(); world.pro.profile.attestedName = body.attestedName; return [201, { attestedAt: world.pro.profile.attestedAt, attestedName: body.attestedName }]; }
  // The safety pledge: 404 while off, as the server's.
  if (p === '/contractors/safety-pledge') {
    if (!world.pledgeOn) return [404, { message: 'Not Found' }];
    if (method === 'GET') return [200, pledgeView(world.pro)];
    const f = body._fields || body;
    const files = body._files || [];
    const allowed = new Set(['version', 'answer', 'typedName', 'explanation']);
    for (const k of Object.keys(f)) if (!allowed.has(k)) return [400, { message: [`property ${k} should not exist`] }];
    if (world.pro.pledge) return world.pro.pledge.answer === f.answer ? [200, pledgeView(world.pro)] : [409, { code: 'ALREADY_ANSWERED', message: 'You have already answered the safety pledge. Questions? Write to support@nohm.app.' }];
    if (f.version !== PLEDGE_WORDING.version) return [409, { code: 'TEXT_CHANGED', message: 'The safety pledge has changed. Please read it again.' }];
    if (!['NO', 'YES'].includes(f.answer)) return [400, { message: ['answer must be one of the following values: NO, YES'] }];
    const last = (world.user || USER).lastName.toLowerCase();
    const typed = String(f.typedName || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
    if (typed.length < 2 || !typed.slice(1).includes(last)) return [400, { code: 'NAME_MISMATCH', message: PLEDGE_WORDING.nameMismatch }];
    if (f.answer === 'YES') {
      const n = String(f.explanation || '').trim().length;
      if (n < 20 || n > 2000) return [400, { code: 'EXPLANATION_NEEDED', message: 'Please explain in 20 to 2,000 characters.' }];
      if (files.length > 5) return [400, { message: 'Attach up to 5 photos or PDFs.' }];
    }
    world.pro.pledge = { answer: f.answer, signedAt: new Date().toISOString() };
    return [200, pledgeView(world.pro)];
  }
  if (p === '/contractors/video-complete') { world.pro.profile.videoCompleted = true; return [201, { videoCompleted: true }]; }
  if (p === '/contractors/submit-review') { const c = proChecklist(world.pro).checklist; const miss = ['publicProfile', 'tradesSelected', 'stripeConnect', 'attestation'].filter((k) => !c[k]); if (c.safetyPledge === false && body && body.safetyPledge === true) miss.push('Safety pledge'); if (miss.length) return [400, { message: `Incomplete steps: ${miss.join(', ')}` }]; world.pro.applicationStatus = 'PENDING_DOC_REVIEW'; return [201, { applicationStatus: 'PENDING_DOC_REVIEW' }]; }
  if (p === '/stripe/connect/create' || p === '/stripe/connect/refresh') { world.stripeAccount = true; return [201, { url: `http://localhost:${PORT}/stripe/return/`, expiresAt: new Date(Date.now() + 300000).toISOString() }]; }
  if (p === '/stripe/connect/status') { if (world.stripeDone) world.pro.profile.stripeComplete = true; return [200, world.stripeAccount ? { hasAccount: true, stripeComplete: world.stripeDone, chargesEnabled: world.stripeDone, payoutsEnabled: world.stripeDone, detailsSubmitted: world.stripeDone } : { hasAccount: false, stripeComplete: false, payoutEnabled: false }]; }
  // ── Pro invites (contractor-invites.controller.ts; signed in, no role guard) ──
  if (p === '/contractor-invites/check-phone') {
    const phone = (world.user || USER).phone;
    const hit = Object.entries(world.proInvites).find(([, v]) => v.contractorPhone === phone && v.status === 'PENDING');
    return [200, hit ? { hasInvite: true, inviteCode: hit[0], contractorName: hit[1].contractorName, invitedByName: hit[1].invitedByName } : { hasInvite: false }];
  }
  let ci = /^\/contractor-invites\/code\/([^/]+)$/.exec(p);
  if (ci && method === 'GET') {
    const inv = world.proInvites[decodeURIComponent(ci[1])];
    return inv ? [200, { contractorName: inv.contractorName, status: inv.status, expiresAt: inv.expiresAt, invitedByName: inv.invitedByName }] : [404, { message: 'Invite code not found.' }];
  }
  if (p === '/contractor-invites/accept' && method === 'POST') {
    if (typeof body.inviteCode !== 'string' || body.inviteCode.length < 4) return [400, { message: ['inviteCode must be longer than or equal to 4 characters'] }];
    const inv = world.proInvites[body.inviteCode];
    if (!inv) return [404, { message: 'Invite code not found.' }];
    if (inv.status !== 'PENDING') return [400, { message: 'This invite has already been used or expired.' }];
    if (world.role !== 'CONTRACTOR') return [403, { message: 'Only a pro account can accept a pro invite.' }];
    if ((world.user || USER).phone !== inv.contractorPhone) return [403, { message: 'This invite was sent to a different phone number.' }];
    if (world.pro.invitedByUserId) return [400, { message: 'You have already joined NOHM through an invite.' }];
    inv.status = 'ACCEPTED';
    world.pro.invitedByUserId = inv.invitedByUserId;
    return [201, { success: true, invitedByUserId: inv.invitedByUserId }];
  }
  // ── Renters ──
  if (p === '/tenants/my-invites') return [200, world.tenant.linked ? [] : [INVITE]];
  let im = /^\/tenants\/invite\/(\d+)$/.exec(p);
  if (im && method === 'GET') return im[1] === INVITE.inviteCode ? [200, INVITE] : [404, { message: 'Invite not found' }];
  im = /^\/tenants\/invite\/(\d+)\/send-otp$/.exec(p);
  if (im) { if (im[1] !== INVITE.inviteCode) return [404, { message: 'Invite not found' }]; world.otpSent[im[1]] = true; return [201, { success: true, expiresIn: 300 }]; }
  im = /^\/tenants\/invite\/(\d+)\/accept$/.exec(p);
  if (im) { if (!world.otpSent[im[1]]) return [400, { message: 'Request a code first' }]; if (body.otpCode !== '123456') return [401, { code: 'INVALID_CODE', message: 'Invalid code. 4 attempts remaining' }]; world.tenant.linked = true; return [201, { success: true, leaseId: 'lease-1', property: { id: 'p-9', address: INVITE.propertyAddress, city: INVITE.propertyCity, state: INVITE.propertyState } }]; }
  if (p === '/tenants/my-property') return [200, world.tenant.linked ? { hasProperty: true, property: { id: 'p-9', hin: '7QWE3HNKY', address: INVITE.propertyAddress, city: INVITE.propertyCity, state: INVITE.propertyState, zipCode: '72011' }, lease: { id: 'lease-1', rentAmount: 1250, startDate: '2026-11-01', endDate: null, dueDay: 1 }, landlord: { name: 'Kristi M.', phone: '+15015550100' } } : { hasProperty: false }];
  // GET /nohmcredit/balance (nohmcredit.service.ts getBalance): whole credits.
  if (p === '/nohmcredit/balance') return [200, { balance: world.credits || 0, pendingBalance: 0, totalBalance: world.credits || 0 }];
  if (p === '/properties' && method === 'GET') return [200, { properties: world.properties.map(asPropertyResponse), total: world.properties.length }];
  if (p === '/stripe/customer/payment-method') return [200, world.hasCard ? { hasCard: true, last4: '4242', brand: 'visa' } : { hasCard: false }];
  if (p === '/stripe/customer/setup-intent') return [201, { clientSecret: 'seti_secret', customerId: 'cus_1' }];
  if (p === '/stripe/customer/confirm-card') { world.hasCard = true; return [201, { success: true, last4: '4242', brand: 'visa' }]; }
  if (p === '/places/autocomplete') return [200, { predictions: [{ placeId: 'pl-1', mainText: '11008 Chambers Rd', secondaryText: 'Bauxite, AR, USA', description: '11008 Chambers Rd, Bauxite, AR, USA' }] }];
  if (p === '/places/details') return [200, { placeId: 'pl-1', formattedAddress: '11008 Chambers Rd, Bauxite, AR 72011, USA', latitude: 34.55, longitude: -92.5 }];
  if (p === '/properties/check-type') return [201, { isMultiFamily: false, propertyType: 'SINGLE_FAMILY', existingProperty: false, message: 'ok' }];
  if (p === '/properties/shell') { const prop = { id: 'p-1', hin: null, structureStatus: 'PENDING_STRUCTURE', formattedAddress: body.formattedAddress, city: 'Bauxite', state: 'AR', zipCode: '72011' }; return [201, prop]; }
  // Bauxite, AR is Central time; the shell stores the zone from the coordinates.
  if (p === '/properties/p-1/confirm') { const prop = { id: 'p-1', hin: '4K7-M2Q-9XC', structureStatus: 'CONFIRMED_SINGLE', formattedAddress: '11008 Chambers Rd, Bauxite, AR 72011, USA', city: 'Bauxite', state: 'AR', zipCode: '72011', timezone: 'America/Chicago', timezoneSource: 'COORDINATES' }; world.properties = [prop]; return [201, asPropertyResponse(prop)]; }
  if (p === '/jobs/cancellation-terms' && url.searchParams.has('scheduledDate') && !LOCAL_MIDNIGHT.test(url.searchParams.get('scheduledDate'))) return [400, { message: 'scheduledDate must be local midnight with its offset' }];
  if (p === '/jobs/cancellation-terms') return [200, { tier: 'SCHEDULED', version: 1, feeCents: 7500, disclosure: 'Free to cancel up to 24 hours before your arrival window. After that, a $75 service call fee applies. Always free if your pro misses the window.' }];
  if (p === '/jobs' && method === 'POST') {
    if (!world.hasCard) return [400, { code: 'PAYMENT_METHOD_REQUIRED', message: 'Add a card to book.', action: 'ADD_CARD' }];
    if (world.conflicts > 0) { world.conflicts--; return [409, { message: 'This request was already used. Try again.' }]; }
    if (body.isExpress && body.shownFeeCents !== PRICING.EXPRESS_PRIORITY_FEE.currentAmountCents) return [400, { code: 'PRICE_CHANGED', amountCents: PRICING.EXPRESS_PRIORITY_FEE.currentAmountCents, message: 'Price changed' }];
    if (!body.isExpress && !LOCAL_MIDNIGHT.test(body.scheduledDate || '')) return [400, { message: ['scheduledDate must be local midnight with its offset'] }];
    // Standard is never same day, counted in the home's own time (standard-day.ts).
    if (!body.isExpress) {
      const home = world.properties.find((x) => x.id === body.propertyId);
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: (home && home.timezone) || 'America/Chicago' }).format(new Date(world.now || Date.now()));
      if (body.scheduledDate.slice(0, 10) <= today) return [400, { code: 'STANDARD_NOT_SAME_DAY', message: 'Standard service starts tomorrow. For a pro today, choose NOHM Express.' }];
    }
    const existing = Object.values(world.jobs).find((j) => j.idempotencyKey === body.idempotencyKey);
    if (existing) return [201, existing];
    const id = `j-${++world.seq}`;
    const job = { id, jobNumber: `NOHM-${world.seq}`, status: 'AWAITING_ACCEPTANCE', priority: body.isExpress ? 'EXPRESS' : 'STANDARD', selectedContractorId: null, candidateContractorIds: [], ...body, photos: [] };
    const expiresAt = new Date(Date.now() + 15 * 60000).toISOString();
    world.jobs[id] = job;
    if (world.preferred) {
      // The home's Preferred Pro for the trade gets it first
      // (preferred-pro-offers.service.ts offerFirst): the job names them
      // as selected and their offer is the only one, typed PREFERRED.
      Object.assign(job, { selectedContractorId: 'c-7', candidateContractorIds: ['c-7'], offerAttemptIndex: 1, offerExpiresAt: expiresAt });
      world.offers[id] = [{ id: `o-${id}-7`, jobId: id, contractorId: 'c-7', offerType: 'PREFERRED', attemptNumber: 1, response: null, respondedAt: null, expiresAt, contractor: { id: 'c-7', businessName: 'Benton Plumbing Co', profilePhotoUrl: null, averageRating: 5, ratingCount: 2, completedJobsCount: 2, yearsExperience: 8, hasNohmProBadge: false, user: { firstName: 'Marcus', lastName: 'R.' } } }];
    } else {
      // Standard: matched pros, each with an open STANDARD offer, for the homeowner to choose from.
      world.offers[id] = [{ id: `o-${id}-1`, jobId: id, contractorId: 'c-1', offerType: body.isExpress ? 'EXPRESS' : 'STANDARD', attemptNumber: 1, response: null, respondedAt: null, expiresAt, contractor: { id: 'c-1', businessName: 'Diaz Plumbing', averageRating: 4.9, completedJobsCount: 212, yearsExperience: 11, hasNohmProBadge: true, user: { firstName: 'Ray', lastName: 'D.' } } }];
      if (body.isExpress) Object.assign(job, { selectedContractorId: 'c-1', candidateContractorIds: ['c-1'], offerAttemptIndex: 1, offerExpiresAt: expiresAt });
    }
    return [201, job];
  }
  // POST /jobs/:id/photos (jobs.controller.ts): multer field `files`, up to 5,
  // each at most 10 MB and image/(jpeg|png|webp|heic|heif); appended; 200.
  let m = /^\/jobs\/([^/]+)\/photos$/.exec(p);
  if (m && method === 'POST') {
    const j = world.jobs[m[1]];
    if (!j) return [404, { message: 'Job not found' }];
    const files = body._files || [];
    if (files.some((f) => f.field !== 'files')) return [400, { message: 'Unexpected field' }];
    if (files.length > 5) return [400, { message: 'Too many files' }];
    if (!files.length) return [400, { message: 'File is required' }];
    const big = files.find((f) => f.size > 10 * 1024 * 1024);
    if (big) return [400, { message: `Validation failed (current file size is ${big.size}, expected size is less than 10485760)` }];
    if (files.some((f) => !/^image\/(jpeg|png|webp|heic|heif)$/.test(f.type))) return [400, { message: 'Validation failed (expected type is /^image\\/(jpeg|png|webp|heic|heif)$/)' }];
    world.photoPosts = (world.photoPosts || 0) + 1;
    if (world.photoFailAt === world.photoPosts) return [413, { statusCode: 413, message: 'That upload is too large.' }];
    for (const f of files) j.photos.push(`https://cdn.test/${m[1]}/${f.name}`);
    return [200, j];
  }
  m = /^\/jobs\/([^/]+)\/matched-contractors$/.exec(p);
  if (m) return world.jobs[m[1]] ? [200, { job: world.jobs[m[1]], offers: world.offers[m[1]] || [] }] : [404, { message: 'Job not found' }];
  m = /^\/jobs\/([^/]+)\/select-contractor$/.exec(p);
  if (m) { const j = world.jobs[m[1]]; if (!j) return [404, { message: 'Job not found' }]; j.selectedContractorId = body.contractorId; return [200, { success: true }]; }
  m = /^\/jobs\/([^/]+)$/.exec(p);
  if (m && method === 'GET') return world.jobs[m[1]] ? [200, world.jobs[m[1]]] : [404, { message: 'Job not found' }];
  if (p === '/now/live') return [200, { kind: 'PROS', pros: [{ availabilityId: 'av-1', contractorProfileId: 'c-2', contractorName: 'Express Plumbing', completedJobs: 88, averageRating: 4.8, etaMinutes: 22, hasNohmProBadge: true }] }];
  if (p === '/now/demand') return [201, { pinged: 3 }];
  if (p === '/now/dispatch') {
    if (!world.hasCard) return [400, { code: 'PAYMENT_METHOD_REQUIRED', message: 'Add a card to book.' }];
    if (body.shownFeeCents !== PRICING.NOHM_NOW_FEE.currentAmountCents) return [400, { code: 'PRICE_CHANGED', amountCents: PRICING.NOHM_NOW_FEE.currentAmountCents, message: 'Price changed' }];
    const id = `j-${++world.seq}`;
    const job = { id, jobNumber: `NOHM-${world.seq}`, status: 'DISPATCHED', priority: 'NOW', ...body, photos: [] };
    world.jobs[id] = job;
    return [201, job];
  }
  return [404, { message: `No stub for ${method} ${p}` }];
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-NOHM-Context', 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' }); return res.end(); }
  if (url.pathname === '/__log') return json(res, 200, log);
  if (url.pathname === '/__reset') { log.length = 0; world.properties = []; world.jobs = {}; world.hasCard = url.searchParams.get('card') !== 'false'; world.seq = 1041; world.role = 'HOMEOWNER'; world.added = []; world.user = null; world.conflicts = 0; PRICING.EXPRESS_PRIORITY_FEE.currentAmountCents = 3000; PRICING.EXPRESS_PRIORITY_FEE.hasLiveDiscount = false; PRICING.standardLeadHours = 48; world.pro = freshPro(); world.pledgeOn = false; world.stripeDone = false; world.stripeAccount = false; world.tenant = { linked: false }; world.otpSent = {}; world.webConfig = 'ok'; world.photoPosts = 0; world.photoFailAt = 0; world.credits = 0; world.phoneOtp = {}; world.proInvites = freshProInvites(); world.accountStop = null; world.expireOnce = false; world.legacy = false; world.preferred = false; world.now = null; world.quick = true; return json(res, 200, { ok: true }); }
  if (url.pathname === '/__quick') { world.quick = url.searchParams.get('on') !== 'off'; return json(res, 200, { ok: true }); }
  // /__now?t=<ISO>: the server's clock, for a run whose browser clock is set too (none: the real time).
  if (url.pathname === '/__now') { const t = url.searchParams.get('t'); world.now = t ? Date.parse(t) : null; return json(res, 200, { ok: true }); }
  // /__preferred?on=1: the home has a Preferred Pro for every trade, so a new Standard or Express job goes to them first.
  if (url.pathname === '/__preferred') { world.preferred = url.searchParams.get('on') !== '0'; return json(res, 200, { ok: true, preferred: world.preferred }); }
  // /__lead?h=72: the server's standardLeadHours (none: leave it out, as a server without it does).
  if (url.pathname === '/__lead') { const h = url.searchParams.get('h'); if (h) PRICING.standardLeadHours = Number(h); else delete PRICING.standardLeadHours; return json(res, 200, { ok: true }); }
  if (url.pathname === '/__express-price') { const c = Number(url.searchParams.get('cents')); PRICING.EXPRESS_PRIORITY_FEE.currentAmountCents = c; PRICING.EXPRESS_PRIORITY_FEE.hasLiveDiscount = c < PRICING.EXPRESS_PRIORITY_FEE.baseAmountCents; return json(res, 200, { ok: true }); }
  if (url.pathname === '/__conflicts') { world.conflicts = Number(url.searchParams.get('n') || 0); return json(res, 200, { ok: true }); }
  if (url.pathname === '/__photo-fail') { world.photoFailAt = Number(url.searchParams.get('nth') || 0); world.photoPosts = 0; return json(res, 200, { ok: true }); }
  // /__legacy/on, /__legacy/off (or ?on=on|off)
  if (url.pathname === '/__legacy' || url.pathname.startsWith('/__legacy/')) { const v = url.pathname.split('/')[2] || url.searchParams.get('on') || 'on'; world.legacy = v === 'on' || v === '1'; return json(res, 200, { ok: true, legacy: world.legacy }); }
  if (url.pathname === '/__expire-once') { world.expireOnce = true; return json(res, 200, { ok: true }); }
  if (url.pathname === '/__account-stop') { world.accountStop = { code: url.searchParams.get('code'), at: url.searchParams.get('at') || 'request' }; if (url.searchParams.get('expire')) world.expireOnce = true; return json(res, 200, { ok: true }); }
  // /__pledge?on=1: the server has the pro safety pledge switched on (off by default).
  if (url.pathname === '/__pledge') { world.pledgeOn = url.searchParams.get('on') !== '0'; return json(res, 200, { ok: true, pledge: world.pledgeOn }); }
  if (url.pathname === '/__role') { world.role = url.searchParams.get('r') || 'HOMEOWNER'; return json(res, 200, { ok: true }); }
  if (url.pathname === '/__credits') { world.credits = Number(url.searchParams.get('n') || 0); return json(res, 200, { ok: true }); }
  if (url.pathname === '/__webconfig') { world.webConfig = url.searchParams.get('mode') || 'ok'; return json(res, 200, { ok: true }); }
  if (url.pathname === '/__stripe-done') { world.stripeDone = true; return json(res, 200, { ok: true }); }
  if (url.pathname.startsWith('/api/v1/')) {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > UPLOAD_MAX_BYTES) {
      log.push({ method: req.method, path: url.pathname.replace('/api/v1', ''), auth: req.headers.authorization || null, body: { _bytes: declared }, status: 413 });
      req.resume();
      return json(res, 413, { statusCode: 413, message: 'That upload is too large.' });
    }
    const body = await readBody(req);
    const entry = { method: req.method, path: url.pathname.replace('/api/v1', '') + url.search, auth: req.headers.authorization || null, body };
    // The spam checks' field, kept beside the body (api() takes it off, like humanToken).
    if (body && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body, 'formTrap')) entry.formTrap = body.formTrap;
    log.push(entry);
    let [status, out] = api(req.method, url, body, req);
    // Legacy mode: the old server's 401s carry no code (Nest's plain UnauthorizedException).
    if (world.legacy && status === 401 && out && out.code) out = { message: out.message, statusCode: 401 };
    entry.status = status;
    if (status === 400) {
      entry.error = out;
      console.log(`400 ${req.method} ${entry.path} ${JSON.stringify(out)}`);
    }
    return json(res, status, out);
  }
  let file = path.join(ROOT, decodeURIComponent(url.pathname));
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`stub NOHM at http://localhost:${PORT}  (/book uses window.NOHM_BOOK.apiBase; override with ?api=)`));
