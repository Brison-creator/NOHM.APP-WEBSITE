// One function per step of /join (pros). Each gets the app `a` and
// returns the screen. The server's dashboard is the truth about where
// the person is; these screens show it and send the next thing.

import { h, append, field, button, clear } from '../../nohm/dom.js';
import { RADII, DOC_TYPES, docTypesFor, profileProblems, profileBody, profileFormFrom, submitBlockers, docsMissing, statusCopy, attestationProblem, proInviteCode, proInviteCodeProblem, inviteStatusLine, payLaterFrom, PAY_LATER_WORDS, docMetaFor, tradeLicenseIsOptional } from '../lib/pro-flow.js';
import { prettyPhone } from '../../nohm/format.js';

const LOCAL_STUB = /^(localhost|127\.0\.0\.1)$/;

function head(title, sub) {
  return h('header.b-head', [h('h1.b-h1', title), sub ? h('p.b-sub', sub) : null]);
}
function foot(a, next, { label = 'Continue', disabled = false, skip } = {}) {
  return h('div.b-foot', [a.canGoBack() ? button('Back', { kind: 'sec', onClick: () => a.back() }) : skip ? button(skip.label, { kind: 'sec', onClick: skip.onClick }) : null, next ? button(label, { onClick: next, disabled, key: 'next' }) : null]);
}

/** Step dots across the top of every screen after the account. */
export function stepsBar(current) {
  const names = [['profile', 'Profile'], ['documents', 'Documents'], ['payouts', 'Payouts'], ['agreement', 'Agreement'], ['review', 'Submit']];
  const idx = names.findIndex(([k]) => k === current);
  return h('ol.b-steps', names.map(([k, label], i) => h('li', { class: i < idx ? 'done' : i === idx ? 'now' : '' }, label)));
}

// ── Invite code (optional) ────────────────────────────────────────
// Shown once the pro account exists (right after sign-up, or from the
// profile's link). Look the code up, then accept it. Whether it works
// (unused, not expired, sent to this account's phone) is the server's
// answer; a refusal shows the server's message.

export function inviteScreen(a) {
  const code = field({ label: 'Invite code', name: 'proInviteCode', autocomplete: 'off', maxlength: 64, hint: 'From the text whoever invited you sent.' });
  const err = h('p.b-err', { role: 'alert' });
  const found = h('p.b-line');
  const preview = h('div.b-preview');
  const lookup = button('Look up code', { key: 'invite-lookup', submit: true });
  let shown = null;

  // A pending invite for this account's phone, if the server has one.
  a.api.contractorInvites.checkPhone().then((r) => {
    if (!r || !r.hasInvite || !r.inviteCode || code.value) return;
    code.input.value = r.inviteCode;
    found.textContent = r.invitedByName ? `${r.invitedByName} invited you. Look it up to accept.` : 'There’s an invite for your number. Look it up to accept.';
  }).catch(() => { /* optional: type it instead */ });

  // One blue button at a time: once a code is shown, Accept is the main one.
  const unshow = () => { clear(preview); shown = null; lookup.classList.remove('sec'); };
  function drawPreview(inv, c) {
    clear(preview);
    shown = c;
    lookup.classList.add('sec');
    const accept = button('Accept invite', { key: 'invite-accept' });
    accept.addEventListener('click', async () => {
      err.textContent = '';
      accept.busy(true, 'Accepting…');
      try {
        await a.api.contractorInvites.accept(shown);
        a.toast(inv.invitedByName ? `Invite accepted. ${inv.invitedByName} will see you joined.` : 'Invite accepted.');
        await a.continueOnboarding();
      } catch (ex) { err.textContent = ex.message; accept.busy(false); }
    });
    const status = inviteStatusLine(inv.status);
    append(preview, [h('div.b-card', [h('b', inv.invitedByName ? `From ${inv.invitedByName}` : 'NOHM invite'), inv.contractorName ? h('p', `For ${inv.contractorName}`) : null, status ? h('p.b-small', status) : null]), accept]);
  }

  const submit = async (e) => {
    e && e.preventDefault();
    err.textContent = '';
    const p = proInviteCodeProblem(code.value);
    code.setError(p);
    if (p) return;
    const c = proInviteCode(code.value);
    lookup.busy(true, 'Looking up…');
    try {
      drawPreview(await a.api.contractorInvites.byCode(c), c);
    } catch (ex) { unshow(); err.textContent = ex.message; } finally { lookup.busy(false); }
  };
  code.input.addEventListener('input', () => { if (shown && proInviteCode(code.value) !== shown) unshow(); });

  return h('section.b-screen', [
    head('Have an invite code?', 'If a landlord or homeowner invited you to NOHM, enter their code. Optional: skip it if you don’t have one.'),
    found,
    h('form.b-form', { onSubmit: submit, novalidate: true }, [code.el, lookup]),
    preview,
    err,
    h('div.b-foot', [button('Skip', { kind: 'sec', key: 'invite-skip', onClick: () => a.continueOnboarding() })]),
  ]);
}

// ── Profile + trades ──────────────────────────────────────────────

export function profileScreen(a) {
  const f0 = profileFormFrom(a.state.dashboard, a.state.user, a.state.prefill);
  const trades = a.state.trades;
  const tradeSelect = (name, label, value, allowNone) => {
    const sel = h('select', { name, id: `f-${name}` }, [allowNone ? h('option', { value: '' }, 'None') : h('option', { value: '' }, 'Pick one'), ...trades.map((t) => h('option', { value: t.id, selected: t.id === value }, t.label + (t.licenseRequired ? ' (license required)' : '')))]);
    const err = h('span.b-err', { id: `e-${name}` });
    const el = h('label.b-field', { htmlFor: `f-${name}` }, [h('span.b-label', label), sel, err]);
    return { el, input: sel, get value() { return sel.value; }, setError(m) { err.textContent = m || ''; el.classList.toggle('bad', Boolean(m)); } };
  };
  const radius = (() => {
    let val = Number(f0.serviceRadius) || 20;
    const chips = h('div.b-chips');
    const err = h('span.b-err');
    const draw = () => { clear(chips); for (const r of RADII) chips.append(h('button.b-chip', { type: 'button', class: r === val ? 'on' : '', dataset: { radius: r }, onClick: () => { val = r; draw(); } }, `${r} miles`)); };
    draw();
    return { el: h('div.b-field', [h('span.b-label', 'How far you’ll drive from that ZIP'), chips, err]), get value() { return val; }, setError(m) { err.textContent = m || ''; } };
  })();

  const f = {
    firstName: field({ label: 'First name', name: 'firstName', value: f0.firstName, autocomplete: 'given-name' }),
    lastName: field({ label: 'Last name', name: 'lastName', value: f0.lastName, autocomplete: 'family-name' }),
    businessName: field({ label: 'Business name', name: 'businessName', value: f0.businessName, maxlength: 40, hint: 'What homeowners see. Your own name is fine if you work solo.' }),
    primaryTradeId: tradeSelect('primaryTradeId', 'Your main trade', f0.primaryTradeId, false),
    secondaryTradeId: tradeSelect('secondaryTradeId', 'A second trade (optional)', f0.secondaryTradeId, true),
    baseZip: field({ label: 'Home base ZIP', name: 'baseZip', value: f0.baseZip, inputmode: 'numeric', maxlength: 5, autocomplete: 'postal-code' }),
    serviceRadius: radius,
    yearsExperience: field({ label: 'Years in the trade', name: 'yearsExperience', value: String(f0.yearsExperience), inputmode: 'numeric', maxlength: 2 }),
    licenseNumber: field({ label: 'License number (if your trade needs one)', name: 'licenseNumber', value: f0.licenseNumber, maxlength: 50 }),
    serviceCallFeeRange: field({ label: 'Service call fee', name: 'serviceCallFeeRange', value: f0.serviceCallFeeRange, placeholder: '$89', maxlength: 20, hint: 'What you charge to come out, before any work.' }),
    hourlyRateRange: field({ label: 'Hourly rate', name: 'hourlyRateRange', value: f0.hourlyRateRange, placeholder: '$95', maxlength: 20 }),
    bio: field({ label: 'About you (optional)', name: 'bio', type: 'textarea', value: f0.bio, maxlength: 500, placeholder: 'What you do best, how long you’ve done it, what homeowners can expect.' }),
  };
  f.bio.input.rows = 3;
  const err = h('p.b-err', { role: 'alert' });
  const btn = button('Save and continue', { key: 'next', submit: true });
  const submit = async (e) => {
    e && e.preventDefault();
    const values = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.value]));
    const problems = profileProblems(values);
    Object.entries(f).forEach(([k, v]) => v.setError(problems[k]));
    if (Object.keys(problems).length) { err.textContent = 'A few fields need a look.'; return; }
    btn.busy(true, 'Saving…');
    try {
      await a.api.contractors.updateProfile(profileBody(values));
      await a.refresh();
      a.go('documents');
    } catch (ex) { err.textContent = ex.message; } finally { btn.busy(false); }
  };
  return h('section.b-screen', [
    stepsBar('profile'),
    head('Your profile', 'What homeowners see when you take their job.'),
    h('p.b-small', [h('button.b-inline', { type: 'button', dataset: { key: 'have-invite' }, onClick: () => a.go('invite') }, 'Have an invite code?')]),
    h('form.b-form', { onSubmit: submit, novalidate: true }, [h('div.b-two', [f.firstName.el, f.lastName.el]), f.businessName.el, f.primaryTradeId.el, f.secondaryTradeId.el, h('div.b-two', [f.baseZip.el, f.yearsExperience.el]), f.serviceRadius.el, f.licenseNumber.el, h('div.b-two', [f.serviceCallFeeRange.el, f.hourlyRateRange.el]), f.bio.el, err, h('div.b-foot', [a.canGoBack() ? button('Back', { kind: 'sec', onClick: () => a.back() }) : null, btn])]),
  ]);
}

// ── Documents ─────────────────────────────────────────────────────

export function documentsScreen(a) {
  const dash = a.state.dashboard || {};
  const docs = (dash.documents || []).reduce((m, d) => ((m[d.docType] = d), m), {});
  const list = h('div.b-list');
  const err = h('p.b-err', { role: 'alert' });
  const locked = dash.applicationStatus === 'PENDING_DOC_REVIEW' || dash.applicationStatus === 'PENDING_BG_CHECK';

  for (const type of docTypesFor(dash.tradeLicenseRequired, dash.tradeLicenseOptional)) {
    const meta = docMetaFor(type, dash);
    const have = docs[type];
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/heic,image/heif,application/pdf', hidden: true, id: `f-doc-${type}` });
    const state = h('small', have ? (have.reviewStatus === 'REJECTED' ? `Rejected${have.rejectionNotes ? `: ${have.rejectionNotes}` : ''}. Upload a new one.` : have.reviewStatus === 'APPROVED' ? 'Approved' : 'Uploaded, waiting for review') : meta.line);
    const row = h('div.b-choice.b-doc', { class: have && have.reviewStatus !== 'REJECTED' ? 'on' : '', dataset: { doc: type } }, [
      h('span', [h('b', [meta.label, meta.optional ? h('span.b-muted', ' · optional') : '']), state]),
      locked ? null : h('button.b-btn.sec.b-mini', { type: 'button', onClick: () => input.click(), dataset: { upload: type } }, have ? 'Replace' : 'Upload'),
      input,
    ]);
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      if (file.size > 10 * 1024 * 1024) return (err.textContent = `${file.name} is over 10 MB.`);
      state.textContent = 'Uploading…';
      try {
        await a.api.contractors.uploadDocument(type, file);
        await a.refresh();
        a.rerender();
      } catch (ex) { err.textContent = ex.message; state.textContent = meta.line; }
    });
    list.append(row);
  }
  const missing = docsMissing(dash.checklist, dash.tradeLicenseRequired).filter((t) => DOC_TYPES[t].required);
  return h('section.b-screen', [
    stepsBar('documents'),
    head('Your documents', 'A headshot and driver’s license are needed before you can take jobs. The rest can wait, but they speed up review.'),
    list,
    err,
    h('p.b-small', 'JPEG, PNG, HEIC or PDF, up to 10 MB. Reviewed by NOHM, never shown to homeowners (except the headshot).'),
    foot(a, () => a.go('payouts'), { label: missing.length ? 'Continue, upload later' : 'Continue' }),
  ]);
}

// ── Payouts (Stripe Connect) ──────────────────────────────────────

export function payoutsScreen(a) {
  const dash = a.state.dashboard || {};
  const err = h('p.b-err', { role: 'alert' });
  const status = h('p.b-line');
  const btn = button('Set up payouts with Stripe', { key: 'stripe' });
  let polling = null;

  async function check() {
    try {
      const s = await a.api.stripeConnect.status();
      if (s.stripeComplete) {
        clearInterval(polling);
        await a.refresh();
        a.go('agreement');
        return true;
      }
      if (s.hasAccount) { status.textContent = 'Stripe still needs something: open it again to finish.'; btn.busy(false); btn.textContent = 'Finish Stripe setup'; }
    } catch (ex) { err.textContent = ex.message; }
    return false;
  }
  btn.addEventListener('click', async () => {
    // Open the tab inside the tap (iOS Safari and popup blockers refuse a
    // window.open that comes after an await), then send it to Stripe once
    // the server returns the link. If it was blocked anyway, the link is
    // shown to tap instead.
    const tab = window.open('', '_blank');
    btn.busy(true, 'Opening Stripe…');
    try {
      const s = await a.api.stripeConnect.status().catch(() => ({ hasAccount: false }));
      const link = s.hasAccount ? await a.api.stripeConnect.refresh() : await a.api.stripeConnect.create();
      const url = new URL(link.url);
      if (!/\.stripe\.com$/.test(url.hostname) && !LOCAL_STUB.test(url.hostname)) throw new Error('That link didn’t come from Stripe.');
      if (tab) {
        tab.opener = null;
        tab.location.href = url.href;
        status.textContent = 'Stripe opened in a new tab. Finish there; this page updates on its own.';
      } else {
        clear(status);
        append(status, ['Your browser blocked the new tab. ', h('a', { href: url.href, target: '_blank', rel: 'noopener' }, 'Open Stripe'), ' and finish there; this page updates on its own.']);
      }
      clearInterval(polling);
      polling = setInterval(check, 5000);
      btn.busy(false);
      btn.textContent = 'Reopen Stripe';
    } catch (ex) { if (tab) tab.close(); err.textContent = ex.message; btn.busy(false); }
  });
  if (dash.checklist && dash.checklist.stripeConnect) status.textContent = 'Payouts are set up.';
  else check();
  const onLeave = () => clearInterval(polling);
  a.onLeave(onLeave);

  // "Set up later" (owner, 2026-12-22): only while the server says
  // payouts can wait. The choice is noted on the server so the step
  // isn't asked again; going on never waits on that.
  const later = a.state.payLater || payLaterFrom(null);
  const done = dash.checklist && dash.checklist.stripeConnect;
  const laterBtn = later.canWait && !done ? button(later.setUpLater, { kind: 'sec', key: 'later' }) : null;
  if (laterBtn)
    laterBtn.addEventListener('click', async () => {
      laterBtn.busy(true);
      clearInterval(polling);
      try { a.state.payLater = payLaterFrom(await a.api.payWaiting.later()); } catch { /* still on to the agreement */ }
      a.state.payLater = { ...(a.state.payLater || later), chose: true };
      a.go('agreement');
    });

  return h('section.b-screen', [
    stepsBar('payouts'),
    head('Get paid', 'NOHM pays you through Stripe: the homeowner pays NOHM, Stripe deposits to your bank. Takes about five minutes and your ID.'),
    h('div.b-card', [h('b', 'Stripe handles the identity check'), h('p', 'Stripe asks for what it needs to pay you: your details and a bank account. NOHM never sees the numbers.')]),
    status,
    laterBtn ? h('p.b-small', { dataset: { key: 'later-note' } }, later.note) : null,
    err,
    h('div.b-foot', [a.canGoBack() ? button('Back', { kind: 'sec', onClick: () => a.back() }) : null, laterBtn, done ? button('Continue', { onClick: () => a.go('agreement'), key: 'next' }) : btn]),
  ]);
}

// ── Agreement ─────────────────────────────────────────────────────

export function agreementScreen(a) {
  const dash = a.state.dashboard || {};
  const user = dash.user || a.state.user || {};
  const name = field({ label: 'Type your full name to sign', name: 'attestedName', autocomplete: 'name', placeholder: `${user.firstName || ''} ${user.lastName || ''}`.trim() });
  const err = h('p.b-err', { role: 'alert' });
  const btn = button('I agree', { key: 'agree' });
  const already = dash.checklist && dash.checklist.attestation;
  btn.addEventListener('click', async () => {
    const p = attestationProblem(name.value);
    if (p) return name.setError(p);
    btn.busy(true, 'Signing…');
    try {
      await a.api.contractors.attestation(name.value.trim());
      await a.refresh();
      a.go('review');
    } catch (ex) { err.textContent = ex.status === 403 ? 'Already signed.' : ex.message; } finally { btn.busy(false); }
  });
  return h('section.b-screen', [
    stepsBar('agreement'),
    head('The NOHM Standard', 'How every NOHM pro works. Read it, then sign with your name.'),
    h('div.b-card.b-standard', [
      h('b', 'The NOHM Standard'),
      h('ul', ['Shows up on time', 'Communicates clearly', 'Price before work', 'Your OK for extras', 'Respects your home', 'Professional work', 'Documents the job', 'Payment in NOHM', 'Makes it right'].map((t) => h('li', t))),
      h('p', 'Same company or someone new, the standard never changes. Pros earn their spot; they can\u2019t buy it. Meeting the Standard keeps you in good standing.'),
      h('p', 'NOHM steps in on no-shows, unsafe conduct and unapproved charges.'),
    ]),
    h('p.b-small', ['The full terms: ', h('a', { href: '/terms' }, 'Terms of Service'), ' · ', h('a', { href: '/step-in' }, 'When NOHM steps in'), '.']),
    already ? h('p.b-line', `Signed${dash.profile && dash.profile.attestedAt ? ` on ${new Date(dash.profile.attestedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}.`) : name.el,
    err,
    h('div.b-foot', [a.canGoBack() ? button('Back', { kind: 'sec', onClick: () => a.back() }) : null, already ? button('Continue', { onClick: () => a.go('review'), key: 'next' }) : btn]),
  ]);
}

// ── Review and submit ─────────────────────────────────────────────

export function reviewScreen(a) {
  const dash = a.state.dashboard || {};
  const p = dash.profile || {};
  const later = a.state.payLater || payLaterFrom(null);
  const blockers = submitBlockers(dash.checklist, later);
  const missingDocs = docsMissing(dash.checklist, dash.tradeLicenseRequired);
  const err = h('p.b-err', { role: 'alert' });
  const btn = button('Submit for review', { key: 'submit' });
  btn.addEventListener('click', async () => {
    btn.busy(true, 'Submitting…');
    try {
      await a.api.contractors.submitReview();
      await a.refresh();
      a.go('status');
    } catch (ex) { err.textContent = ex.message; btn.busy(false); }
  });
  const row = (label, value, step) => h('div.b-row', [h('span.b-muted', label), h('span', value), step ? h('button.b-edit', { type: 'button', onClick: () => a.go(step) }, 'Edit') : null]);
  return h('section.b-screen', [
    stepsBar('review'),
    head('Ready for review?', 'NOHM looks it over and the result shows here and in the app.'),
    h('div.b-card', [
      row('Business', p.businessName || '', 'profile'),
      row('Trades', (dash.trades || []).map((t) => t.label).join(', '), 'profile'),
      row('Area', p.baseZip ? `${p.baseZip} · ${p.serviceRadius} miles` : '', 'profile'),
      row('Payouts', dash.checklist && dash.checklist.stripeConnect ? 'Stripe connected' : later.canWait ? PAY_LATER_WORDS.row : 'Not yet', 'payouts'),
      row('Agreement', dash.checklist && dash.checklist.attestation ? 'Signed' : 'Not yet', 'agreement'),
      row('Documents', missingDocs.length ? `${missingDocs.length} to upload` : 'All uploaded', 'documents'),
    ]),
    blockers.length ? h('div.b-card.alert', [h('b', 'Still to do'), ...blockers.map((b) => h('p', [h('a', { href: '#', onClick: (e) => { e.preventDefault(); a.go(b.step); } }, b.label)]))]) : null,
    missingDocs.length ? h('p.b-small', 'You can submit without documents; the review will ask for the headshot and driver’s license before you take jobs.') : null,
    err,
    h('div.b-foot', [a.canGoBack() ? button('Back', { kind: 'sec', onClick: () => a.back() }) : null, btn]),
  ]);
}

// ── Status ────────────────────────────────────────────────────────

export function statusScreen(a) {
  const dash = a.state.dashboard || {};
  const copy = statusCopy(dash);
  const p = dash.profile || {};
  const missingDocs = docsMissing(dash.checklist, dash.tradeLicenseRequired);
  const rejected = (dash.documents || []).filter((d) => d.reviewStatus === 'REJECTED');
  const canUpload = dash.applicationStatus !== 'PENDING_DOC_REVIEW' && dash.applicationStatus !== 'PENDING_BG_CHECK';
  // Nothing missing, but an optional trade license can still be added.
  const canAddLicense = tradeLicenseIsOptional(dash) && !(dash.documents || []).some((d) => d.docType === 'TRADE_LICENSE');
  return h('section.b-screen', [
    head(copy.title, copy.line),
    h('div.b-card', [h('b', p.businessName || ''), h('p', `${dash.contractorId || ''}${dash.trades && dash.trades.length ? ' · ' + dash.trades.map((t) => t.label).join(', ') : ''}`), p.baseZip ? h('p.b-small', `${p.baseZip} · ${p.serviceRadius} miles`) : null]),
    rejected.length ? h('div.b-card.alert', [h('b', 'Needs a new upload'), ...rejected.map((d) => h('p', `${DOC_TYPES[d.docType] ? DOC_TYPES[d.docType].label : d.docType}${d.rejectionNotes ? `: ${d.rejectionNotes}` : ''}`))]) : null,
    canUpload && (missingDocs.length || rejected.length) ? button('Upload documents', { kind: 'sec', onClick: () => a.go('documents'), key: 'docs' })
      : canUpload && canAddLicense ? button('Add a trade license (optional)', { kind: 'sec', onClick: () => a.go('documents'), key: 'docs' }) : null,
    dash.applicationStatus === 'ACTION_REQUIRED' ? button('Finish the steps', { kind: 'sec', onClick: () => a.go('profile') }) : null,
    h('div.b-card.blue', [h('b', 'Jobs come through the app.'), h('p', 'Go on shift, take offers, write estimates, get paid. Install it now so you’re ready the day you’re approved.'), h('a.b-btn', { href: a.storeUrl() }, 'Get the NOHM app')]),
    h('p.b-small', ['Signed in as ', h('b', a.state.user ? a.state.user.email || prettyPhone(a.state.user.phone) : ''), ' · ', h('button.b-inline', { type: 'button', onClick: () => a.signOut() }, 'Sign out')]),
  ]);
}
