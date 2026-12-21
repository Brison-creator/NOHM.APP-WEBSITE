// node --test tools/join
// The pro and renter onboarding rules without a browser.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { proStepFor, submitBlockers, payLaterFrom, PAY_LATER_WORDS, docsMissing, docTypesFor, profileProblems, profileBody, profileFormFrom, statusCopy, attestationProblem, docMetaFor, tradeLicenseIsOptional } from '../../public/join/lib/pro-flow.js';
import { inviteCodeProblem, otpProblem, renterStepFor, inviteLine } from '../../public/join/lib/renter-flow.js';

const PLUMB = { id: 't-plumb', name: 'PLUMBING', label: 'Plumbing', licenseRequired: true };
const HANDY = { id: 't-appl', name: 'APPLIANCE', label: 'Appliance', licenseRequired: false };

test('the dashboard decides the step: profile → payouts → agreement → review → status', () => {
  assert.equal(proStepFor(null), 'profile');
  const c = { publicProfile: false, tradesSelected: false, stripeConnect: false, attestation: false };
  const dash = (patch, status = 'DRAFT') => ({ applicationStatus: status, checklist: { ...c, ...patch } });
  assert.equal(proStepFor(dash({})), 'profile');
  assert.equal(proStepFor(dash({ publicProfile: true })), 'profile', 'trades are part of the profile');
  assert.equal(proStepFor(dash({ publicProfile: true, tradesSelected: true })), 'payouts');
  assert.equal(proStepFor(dash({ publicProfile: true, tradesSelected: true, stripeConnect: true })), 'agreement');
  assert.equal(proStepFor(dash({ publicProfile: true, tradesSelected: true, stripeConnect: true, attestation: true })), 'review');
  assert.equal(proStepFor(dash({}, 'PENDING_DOC_REVIEW')), 'status');
  assert.equal(proStepFor(dash({}, 'APPROVED')), 'status');
  assert.equal(proStepFor(dash({ publicProfile: true, tradesSelected: true }, 'ACTION_REQUIRED')), 'payouts', 'action required reopens the steps');
});

test('the to-do list is the server checklist items not done yet', () => {
  assert.deepEqual(submitBlockers({}).map((b) => b.step), ['profile', 'profile', 'payouts', 'agreement']);
  assert.deepEqual(submitBlockers({ publicProfile: true, tradesSelected: true, stripeConnect: true, attestation: true, headshot: false }), []);
});

// Owner, 2026-12-22: "the stripe connected account can wait and they
// won't be able to get paid till they add it... just add 'Set up later'".
// The server decides (GET /pro-pay-waiting, PRO_PAYOUTS_LATER_ENABLED).
test('payouts that can wait: only when the server says so', () => {
  const off = { canWait: false, chose: false, setUpLater: PAY_LATER_WORDS.setUpLater, note: PAY_LATER_WORDS.note };
  assert.deepEqual(payLaterFrom(null), off, 'an older server, or no answer');
  assert.deepEqual(payLaterFrom({ enabled: false, choseLaterAt: '2026-12-22T10:00:00.000Z' }), off, 'the switch off, whatever was chosen before');
  const on = payLaterFrom({ enabled: true, choseLaterAt: null, words: { setUpLater: 'Set up later', setUpLaterNote: 'Server words.' } });
  assert.deepEqual(on, { canWait: true, chose: false, setUpLater: 'Set up later', note: 'Server words.' });
  assert.equal(payLaterFrom({ enabled: true, choseLaterAt: '2026-12-22T10:00:00.000Z' }).chose, true);
  assert.equal(payLaterFrom({ enabled: true }).note, PAY_LATER_WORDS.note, 'the site’s copy when the server sends none');
});

test('payouts that can wait: the step is offered once, then never in the way', () => {
  const c = { publicProfile: true, tradesSelected: true, stripeConnect: false, attestation: false };
  const dash = (patch = {}) => ({ applicationStatus: 'DRAFT', checklist: { ...c, ...patch } });
  const waiting = payLaterFrom({ enabled: true, choseLaterAt: null });
  const chose = payLaterFrom({ enabled: true, choseLaterAt: '2026-12-22T10:00:00.000Z' });
  // As before without the switch, with or without the argument.
  assert.equal(proStepFor(dash()), 'payouts');
  assert.equal(proStepFor(dash(), payLaterFrom(null)), 'payouts');
  // On: the payouts step still comes first (adding the bank is offered)…
  assert.equal(proStepFor(dash(), waiting), 'payouts');
  // …and once "Set up later" was chosen, the pro goes on.
  assert.equal(proStepFor(dash(), chose), 'agreement');
  assert.equal(proStepFor(dash({ attestation: true }), chose), 'review');
  // The to-do list: payouts are on it only when they can't wait.
  assert.deepEqual(submitBlockers(c).map((b) => b.step), ['payouts', 'agreement']);
  assert.deepEqual(submitBlockers(c, payLaterFrom(null)).map((b) => b.step), ['payouts', 'agreement']);
  assert.deepEqual(submitBlockers(c, waiting).map((b) => b.step), ['agreement']);
  assert.deepEqual(submitBlockers({ ...c, attestation: true }, waiting), []);
});

test('documents: headshot and license always; trade license when the server says the trade needs one', () => {
  assert.deepEqual(docTypesFor(true), ['HEADSHOT', 'DRIVERS_LICENSE', 'TRADE_LICENSE', 'INSURANCE_PROOF']);
  assert.deepEqual(docTypesFor(false), ['HEADSHOT', 'DRIVERS_LICENSE', 'INSURANCE_PROOF']);
  assert.deepEqual(docsMissing({ headshot: true, driversLicense: false, tradeLicense: null, insurance: false }, true), ['DRIVERS_LICENSE', 'TRADE_LICENSE', 'INSURANCE_PROOF']);
  assert.deepEqual(docsMissing({ headshot: true, driversLicense: true, insurance: true }, false), []);
});

test('documents: a trade that needs no license still has the trade license slot, last, optional, never missing', () => {
  const plumber = { tradeLicenseRequired: false, tradeLicenseOptional: true, checklist: { headshot: true, driversLicense: true, tradeLicense: null, insurance: true } };
  const electrician = { tradeLicenseRequired: true, tradeLicenseOptional: false };
  assert.deepEqual(docTypesFor(false, true), ['HEADSHOT', 'DRIVERS_LICENSE', 'INSURANCE_PROOF', 'TRADE_LICENSE']);
  assert.deepEqual(docTypesFor(true, false), ['HEADSHOT', 'DRIVERS_LICENSE', 'TRADE_LICENSE', 'INSURANCE_PROOF']);
  assert.deepEqual(docTypesFor(true, true), ['HEADSHOT', 'DRIVERS_LICENSE', 'TRADE_LICENSE', 'INSURANCE_PROOF'], 'required wins: one slot');
  assert.deepEqual(docTypesFor(false), ['HEADSHOT', 'DRIVERS_LICENSE', 'INSURANCE_PROOF'], 'a server from before the optional slot');
  assert.deepEqual(docsMissing(plumber.checklist, plumber.tradeLicenseRequired), [], 'nothing waits on it');
  assert.equal(tradeLicenseIsOptional(plumber), true);
  assert.equal(tradeLicenseIsOptional(electrician), false);
  assert.equal(docMetaFor('TRADE_LICENSE', plumber).optional, true);
  assert.equal(docMetaFor('TRADE_LICENSE', plumber).line, 'If your state requires a license to practice your trade, please upload it here.');
  assert.equal(docMetaFor('TRADE_LICENSE', electrician).line, 'Your trade requires a license. Please upload it here.');
  assert.equal(docMetaFor('TRADE_LICENSE', { ...plumber, tradeLicenseHint: 'The server’s words.' }).line, 'The server’s words.');
  assert.equal(docMetaFor('TRADE_LICENSE', electrician).optional, false, 'a license the trade needs is not called optional');
  assert.equal(docMetaFor('INSURANCE_PROOF', plumber).optional, true);
  assert.equal(docMetaFor('HEADSHOT', plumber).optional, false);
});

test('profile form: the server’s rules, named per field', () => {
  const p = profileProblems({});
  assert.deepEqual(Object.keys(p).sort(), ['baseZip', 'businessName', 'firstName', 'lastName', 'primaryTradeId', 'serviceRadius']);
  // Placeholder names ("n/a", "test") are the server's to refuse; the site only checks length.
  assert.equal(profileProblems({ firstName: 'Ray', lastName: 'Diaz', businessName: 'n/a', baseZip: '72011', serviceRadius: 20, primaryTradeId: 't' }).businessName, undefined);
  assert.equal(profileProblems({ firstName: 'Ray', lastName: 'Diaz', businessName: 'Diaz Plumbing', baseZip: '7201', serviceRadius: 20, primaryTradeId: 't' }).baseZip, 'A 5-digit ZIP');
  assert.equal(profileProblems({ firstName: 'Ray', lastName: 'Diaz', businessName: 'Diaz Plumbing', baseZip: '72011', serviceRadius: 25, primaryTradeId: 't' }).serviceRadius, 'Pick 10, 20 or 30 miles');
  assert.ok(profileProblems({ firstName: 'Ray', lastName: 'Diaz', businessName: 'Diaz Plumbing', baseZip: '72011', serviceRadius: 20, primaryTradeId: 't', secondaryTradeId: 't' }).secondaryTradeId);
  assert.ok(profileProblems({ firstName: 'Ray', lastName: 'Diaz', businessName: 'Diaz Plumbing', baseZip: '72011', serviceRadius: 20, primaryTradeId: 't', yearsExperience: '99' }).yearsExperience);
  const good = { firstName: ' Ray ', lastName: 'Diaz', businessName: ' Diaz Plumbing ', baseZip: '72011', serviceRadius: '20', primaryTradeId: 't-plumb', secondaryTradeId: '', bio: '', licenseNumber: 'M-1234', yearsExperience: '11', serviceCallFeeRange: '$95', hourlyRateRange: '' };
  assert.deepEqual(profileProblems(good), {});
  assert.deepEqual(profileBody(good), { firstName: 'Ray', lastName: 'Diaz', businessName: 'Diaz Plumbing', baseZip: '72011', serviceRadius: 20, primaryTradeId: 't-plumb', licenseNumber: 'M-1234', yearsExperience: 11, serviceCallFeeRange: '$95' });
});

test('a returning pro’s form comes from the dashboard; "Not Provided" reads as empty', () => {
  const f = profileFormFrom({ user: { firstName: 'Ray', lastName: 'Diaz' }, profile: { businessName: 'Not Provided', baseZip: '72011', serviceRadius: 30, yearsExperience: 0 }, trades: [PLUMB] });
  assert.equal(f.businessName, '');
  assert.equal(f.serviceRadius, 30);
  assert.equal(f.primaryTradeId, 't-plumb');
  assert.equal(f.yearsExperience, 0);
  assert.equal(profileFormFrom(null, { firstName: 'A', lastName: 'B' }).firstName, 'A');
});

test('status copy and the signature', () => {
  assert.match(statusCopy({ applicationStatus: 'PENDING_DOC_REVIEW' }).title, /Under review/);
  assert.match(statusCopy({ applicationStatus: 'APPROVED', dispatchEligible: true }).title, /live/);
  assert.match(statusCopy({ applicationStatus: 'REJECTED' }).title, /Not this time/);
  assert.doesNotMatch(statusCopy({ applicationStatus: 'PENDING_DOC_REVIEW' }).line, /text you|24 hours/);
  // The server checks 2 to 100 characters; the site asks no more of a signature.
  assert.equal(attestationProblem('ray diaz'), null);
  assert.equal(attestationProblem('Ray D. Diaz Jr.'), null);
  assert.match(attestationProblem('R'), /full name/);
});

test('renter codes and steps', () => {
  assert.equal(inviteCodeProblem('482913'), null);
  assert.ok(inviteCodeProblem('4829'));
  assert.equal(otpProblem('123456'), null);
  assert.ok(otpProblem('abc'));
  assert.equal(renterStepFor({ hasProperty: true }), 'done');
  assert.equal(renterStepFor({ hasProperty: false }), 'invite');
  assert.equal(inviteLine({ rentAmount: 1250, leaseDueDay: 1, leaseStartDate: '2026-11-01T00:00:00.000Z' }), '$1,250 on the 1st · from Nov 1, 2026');
  assert.equal(inviteLine({ rentAmount: 900, leaseDueDay: 3 }), '$900 on the 3rd');
});

test('pro invite code: trimmed, case kept, only the server’s 4-character rule checked here', async () => {
  const { proInviteCode, proInviteCodeProblem, inviteStatusLine } = await import('../../public/join/lib/pro-flow.js');
  assert.equal(proInviteCode('  ckInv0001 '), 'ckInv0001');
  assert.equal(proInviteCodeProblem('abc'), 'The invite code from the text you got.');
  assert.equal(proInviteCodeProblem(' abcd '), null);
  assert.equal(proInviteCodeProblem('x'.repeat(65)), 'That doesn’t look like an invite code.');
  assert.equal(inviteStatusLine('PENDING'), null);
  assert.match(inviteStatusLine('ACCEPTED'), /already been used/);
  assert.match(inviteStatusLine('EXPIRED'), /expired/);
});

test('pro invite endpoints: preview by code, accept with { inviteCode } only', async () => {
  const { createApi } = await import('../../public/nohm/api.js');
  const seen = [];
  const http = { get: async (p) => (seen.push(['GET', p]), {}), post: async (p, b) => (seen.push(['POST', p, b]), {}) };
  const api = createApi(http, { deviceFields: () => ({}) });
  await api.contractorInvites.byCode('ck/1 2');
  await api.contractorInvites.accept('ckinvray0001');
  assert.deepEqual(seen, [['GET', '/contractor-invites/code/ck%2F1%202'], ['POST', '/contractor-invites/accept', { inviteCode: 'ckinvray0001' }]]);
});

test('one shared clearPending for /book and /join; signingUp tells a sign-up from a sign-in', async () => {
  const { clearPending, signingUp } = await import('../../public/nohm/account.js');
  const state = { accountMode: 'signup-code', pendingSignup: { phone: '+1' }, pendingPhoneSignup: { phone: '+1' }, pendingLogin: { email: 'a' }, pendingGoogle: { idToken: 't', phone: '+1' }, user: 'kept' };
  assert.equal(signingUp(state), true);
  clearPending(state);
  assert.deepEqual(state, { accountMode: null, pendingSignup: null, pendingPhoneSignup: null, pendingLogin: null, pendingGoogle: null, user: 'kept' });
  assert.equal(signingUp(state), false);
  assert.equal(signingUp({ pendingGoogle: { idToken: 't' } }), false, 'Google before a phone is given is not a sign-up yet');
  assert.equal(signingUp({ pendingPhoneSignup: {} }), true);
  const fs = await import('node:fs');
  for (const f of ['public/book/app.js', 'public/join/app.js']) assert.doesNotMatch(fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), /pendingPhoneSignup = null/, `${f} uses the shared clearPending`);
  assert.equal(fs.readFileSync(new URL('../../public/nohm/account.js', import.meta.url), 'utf8').split('By continuing you agree').length - 1, 1, 'one Terms/Privacy/SMS line');
});
