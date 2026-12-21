// node --test tools/join
// The pro safety pledge on /join: a step only while the server has it on,
// every word the server's, and exactly the fields the server takes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { proStepFor, proWalk, pledgeAsked, submitBlockers, pledgeProblems, pledgeCounter, pledgeBody } from '../../public/join/lib/pro-flow.js';
import { createApi } from '../../public/nohm/api.js';

const DONE = { publicProfile: true, tradesSelected: true, stripeConnect: true, attestation: true };
const LIMITS = { explanationMin: 20, explanationMax: 2000, maxAttachments: 5, maxAttachmentBytes: 10 * 1024 * 1024, attachmentTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'] };
const asked = { state: 'NOT_ANSWERED', ask: true, required: true };
const file = (name, type = 'image/jpeg', size = 1000) => ({ name, type, size });

test('switched off on the server: no step, no to-do, the same walk as before', () => {
  const dash = { applicationStatus: 'DRAFT', checklist: DONE };
  assert.equal(pledgeAsked(dash), false);
  assert.equal(proStepFor(dash), 'review');
  assert.deepEqual(proWalk(dash), ['profile', 'documents', 'payouts', 'agreement', 'review']);
  assert.deepEqual(submitBlockers(DONE), []);
  assert.equal(proStepFor({ applicationStatus: 'PENDING_DOC_REVIEW', checklist: DONE }), 'status');
});

test('switched on: the pledge comes after the agreement and before submit', () => {
  const on = (checklist, safetyPledge = asked) => ({ applicationStatus: 'DRAFT', checklist: { ...checklist, safetyPledge: !safetyPledge.ask }, safetyPledge });
  assert.equal(proStepFor(on({ ...DONE, attestation: false })), 'agreement');
  assert.equal(proStepFor(on(DONE)), 'pledge');
  assert.deepEqual(proWalk(on(DONE)), ['profile', 'documents', 'payouts', 'agreement', 'pledge', 'review']);
  assert.deepEqual(submitBlockers(on(DONE).checklist), [{ step: 'pledge', label: 'The safety pledge' }]);
  // Answered (either way): on to submit.
  for (const state of ['SIGNED_NO', 'REVIEW_NEEDED']) {
    const dash = on(DONE, { state, ask: false, required: false });
    assert.equal(proStepFor(dash), 'review');
    assert.deepEqual(submitBlockers(dash.checklist), []);
  }
});

test('sent for review from an app that couldn’t show it: the pledge is asked here, then the status', () => {
  const sent = { applicationStatus: 'PENDING_DOC_REVIEW', checklist: { ...DONE, safetyPledge: false }, safetyPledge: asked };
  assert.equal(proStepFor(sent), 'pledge');
  assert.equal(proStepFor({ ...sent, safetyPledge: { state: 'SIGNED_NO', ask: false } }), 'status');
  // A pro already approved is never asked.
  assert.equal(proStepFor({ applicationStatus: 'APPROVED', checklist: { ...DONE, safetyPledge: true }, safetyPledge: { state: 'NOT_ASKED', ask: false } }), 'status');
});

test('the form: an answer and a full name; a Yes also needs the explanation', () => {
  assert.deepEqual(Object.keys(pledgeProblems({}, LIMITS)).sort(), ['answer', 'typedName']);
  assert.deepEqual(pledgeProblems({ answer: 'NO', typedName: 'Ray Diaz' }, LIMITS), {});
  assert.equal(pledgeProblems({ answer: 'NO', typedName: 'Ray' }, LIMITS).typedName, 'Type your full legal name: first and last.');
  // A No never asks for an explanation.
  assert.deepEqual(pledgeProblems({ answer: 'NO', typedName: 'Ray Diaz', explanation: '' }, LIMITS), {});
  const yes = { answer: 'YES', typedName: 'Ray Diaz' };
  assert.equal(pledgeProblems({ ...yes, explanation: 'too short' }, LIMITS).explanation, 'Please explain in at least 20 characters.');
  assert.equal(pledgeProblems({ ...yes, explanation: 'x'.repeat(2001) }, LIMITS).explanation, 'Up to 2,000 characters.');
  assert.deepEqual(pledgeProblems({ ...yes, explanation: 'x'.repeat(20) }, LIMITS), {});
  assert.deepEqual(pledgeProblems({ ...yes, explanation: 'x'.repeat(2000), files: Array.from({ length: 5 }, (_, i) => file(`${i}.jpg`)) }, LIMITS), {});
});

test('attachments: optional, up to five photos or PDFs of 10 MB or less', () => {
  const yes = { answer: 'YES', typedName: 'Ray Diaz', explanation: 'x'.repeat(40) };
  assert.equal(pledgeProblems({ ...yes, files: Array.from({ length: 6 }, (_, i) => file(`${i}.jpg`)) }, LIMITS).files, 'Up to 5 files.');
  assert.equal(pledgeProblems({ ...yes, files: [file('a.html', 'text/html')] }, LIMITS).files, 'Photos (JPG, PNG, WebP or HEIC) or PDFs only.');
  assert.equal(pledgeProblems({ ...yes, files: [file('big.pdf', 'application/pdf', 11 * 1024 * 1024)] }, LIMITS).files, 'Each file must be 10 MB or smaller.');
  assert.deepEqual(pledgeProblems({ ...yes, files: [file('court.pdf', 'application/pdf')] }, LIMITS), {});
});

test('the counter', () => {
  assert.equal(pledgeCounter('', LIMITS), '0 / 2,000');
  assert.equal(pledgeCounter('  hello  ', LIMITS), '5 / 2,000');
  assert.equal(pledgeCounter('x'.repeat(1234), LIMITS), '1,234 / 2,000');
});

test('what is sent: only the server’s fields; a No carries no explanation or files', () => {
  assert.deepEqual(pledgeBody({ answer: 'NO', typedName: '  Ray   Diaz ', explanation: 'left over from a Yes', files: [file('a.jpg')] }, 'v2'), { body: { version: 'v2', answer: 'NO', typedName: 'Ray Diaz' }, files: [] });
  const yes = pledgeBody({ answer: 'YES', typedName: 'Ray Diaz', explanation: '  It was in 2009; probation done.  ', files: [file('a.jpg')] }, 'v2');
  assert.deepEqual(yes.body, { version: 'v2', answer: 'YES', typedName: 'Ray Diaz', explanation: 'It was in 2009; probation done.' });
  assert.equal(yes.files.length, 1);
});

test('the calls: JSON without files, a form with `files` when a Yes has them; submit says the site can show the step', async () => {
  const calls = [];
  const http = {
    get: async (path) => { calls.push(['GET', path]); return {}; },
    post: async (path, body) => { calls.push(['POST', path, body]); return {}; },
    postForm: async (path, form) => { calls.push(['FORM', path, [...form.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : v.name])]); return {}; },
  };
  const api = createApi(http, {});
  await api.contractors.safetyPledge();
  await api.contractors.signSafetyPledge({ body: { version: 'v2', answer: 'NO', typedName: 'Ray Diaz' }, files: [] });
  await api.contractors.signSafetyPledge({ body: { version: 'v2', answer: 'YES', typedName: 'Ray Diaz', explanation: 'x'.repeat(30) }, files: [new File(['x'], 'court.pdf', { type: 'application/pdf' })] });
  await api.contractors.submitReview();
  assert.deepEqual(calls, [
    ['GET', '/contractors/safety-pledge'],
    ['POST', '/contractors/safety-pledge', { version: 'v2', answer: 'NO', typedName: 'Ray Diaz' }],
    ['FORM', '/contractors/safety-pledge', [['version', 'v2'], ['answer', 'YES'], ['typedName', 'Ray Diaz'], ['explanation', 'x'.repeat(30)], ['files', 'court.pdf']]],
    ['POST', '/contractors/submit-review', { safetyPledge: true }],
  ]);
});

test('the site holds none of the pledge’s words, and never says NOHM ran a background check', () => {
  const src = ['public/join/ui/pro-screens.js', 'public/join/lib/pro-flow.js', 'public/join/app.js'].map((f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')).join('\n');
  for (const words of ['convicted', 'no contest', 'I swear', 'sex offen', 'Thank you for being honest', 'case-by-case']) {
    assert.ok(!src.includes(words), `"${words}" belongs to the server's wording, not the site`);
  }
  const screen = src.slice(src.indexOf('// ── Safety pledge'), src.indexOf('// ── Review and submit'));
  assert.ok(screen.length > 500);
  assert.ok(!/background check|screened|verified/i.test(screen.replace(/\/\/.*$/gm, '')), 'the pledge screen is the pro’s own statement');
  // 16px inputs (no iOS zoom) come from .b-field; the name field fills from the browser.
  assert.match(screen, /autocomplete: 'name'/);
});
