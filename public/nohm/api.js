// Every NOHM endpoint the website uses (/book and /join), by name. Paths and bodies
// match the server's controllers (the-nohm-application-1.1/backend);
// nothing here decides anything, it only carries requests. Public
// routes pass auth:false so a stale token can't 401 them.

import { formTrapField } from './form-traps.js';

/**
 * Which server the page talks to. `?api=` is honored on localhost only
 * (for tools/book/stub-server.mjs); on nohm.app a link can never point
 * the page, and people's sign-ins, at someone else's server.
 */
export function apiBaseFor(hostname, search, configured) {
  const local = /^(localhost|127\.0\.0\.1)$/.test(hostname || '');
  const override = local ? new URLSearchParams(search || '').get('api') : null;
  return override || configured;
}

export function createApi(http, session, { signupRef } = {}) {
  const dev = () => session.deviceFields();
  // A Reddit post's code for the sign-up's last step (nohm/ref.js), when
  // the page has one and the server takes it; otherwise nothing is added.
  const ref = async () => {
    const r = signupRef ? await Promise.resolve(signupRef()).catch(() => null) : null;
    return r ? { ref: r } : {};
  };

  // The server's switches, asked once a page (Apple's button, the landlord
  // quick sign-up); a failed call is asked again.
  let switches = null;
  const features = () => {
    if (!switches) switches = http.get('/config/features', { auth: false }).catch((ex) => { switches = null; throw ex; });
    return switches;
  };

  return {
    // ── Catalog (public) ────────────────────────────────────────
    trades: () => http.get('/trades', { auth: false }),
    pricing: () => http.get('/config/pricing', { auth: false }),
    /** { stripePublishableKey, googleClientId, turnstileSiteKey }: the server's public settings for the site. */
    webConfig: () => http.get('/config/web', { auth: false }),
    /** The server's switches; the site reads webAppleSignIn (nohm/apple.js) and landlordQuickSignup (/join/landlord). */
    features,

    // ── Account ─────────────────────────────────────────────────
    auth: {
      checkExists: (email) => http.post('/auth/check-exists', { email }, { auth: false }),
      /** Email sign-up, step 1: texts a code to the phone. 409 when the email or phone is taken. */
      // `human`: the "I'm human" box's token (nohm/human.js), when the server asks for one.
      // `trap`: the spam checks' { formTrap } (nohm/form-traps.js fields()). Only these five
      // calls take it (the server refuses the field anywhere else): the four send-otps and
      // the password sign-in.
      emailSignupSendOtp: (body, human, trap) => http.post('/auth/email-signup/send-otp', { ...body, ...(human ? { humanToken: human } : {}), ...formTrapField(trap) }, { auth: false }),
      /** Step 2: the code plus the same fields again creates the account and signs in. */
      emailSignupVerify: async (body, code) => http.post('/auth/email-signup/verify-otp', { ...body, code, ...dev(), ...(await ref()) }, { auth: false }),
      /** Phone sign-up, step 1: { phone, role } → a code to the phone. 409 when the phone is taken. */
      phoneSignupSendOtp: ({ phone, role }, human, trap) => http.post('/auth/phone-signup/send-otp', { phone, role, ...(human ? { humanToken: human } : {}), ...formTrapField(trap) }, { auth: false }),
      /** Step 2: { phone, firstName, lastName, role, email? } plus the code creates the account and signs in. */
      phoneSignupVerify: async (body, code) => http.post('/auth/phone-signup/verify-otp', { ...body, code, ...dev(), ...(await ref()) }, { auth: false }),
      // Landlord quick sign-up (LandlordSignupController; 404 while the server's switch is off): the account from a
      // name and an email, or Google's token, with no phone and no code. The email one takes the "I'm human" box and
      // NOT the decoy (an unknown field is a 400), and only with the Terms ticked. An email typed in proves nothing:
      // until the phone or the email is proven, the server refuses a listing and a plan (403 VERIFY_PHONE_FIRST).
      landlordSignup: async ({ fullName, email }, human) => http.post('/auth/landlord-signup', { fullName, email, acceptedTerms: true, ...dev(), ...(human ? { humanToken: human } : {}), ...(await ref()) }, { auth: false }),
      /** "Not ready? We get it.": one email with the link, and never another. */
      landlordLink: (email, human, trap) => http.post('/waitlist/landlord/link', { email, ...(human ? { humanToken: human } : {}), ...(trap || {}) }, { auth: false }),
      googleLandlordSignup: async (idToken) => http.post('/auth/google/landlord-signup', { idToken, ...dev(), ...(await ref()) }, { auth: false }),
      /** Signed in: a code to a phone, then the number is the account's. A wrong code is a 400. */
      sendPhoneProof: (phoneNumber) => http.post('/auth/send-phone-otp', { phoneNumber }),
      checkPhoneProof: (phoneNumber, code) => http.post('/auth/verify-phone-otp', { phoneNumber, code }),
      /** Or a code to the account's own email. */
      sendEmailProof: () => http.post('/users/me/email/send-code'),
      checkEmailProof: (code) => http.post('/users/me/email/verify', { code }),
      loginEmailPassword: async (email, password, human, trap) => {
        const deviceSecret = session.deviceSecret(email);
        const res = await http.post('/auth/login/email-password', { email, password, ...dev(), ...(deviceSecret ? { deviceSecret } : {}), ...(human ? { humanToken: human } : {}), ...formTrapField(trap) }, { auth: false });
        session.saveDeviceSecret(email, res && res.deviceSecret);
        return res;
      },
      /** The server trusts this browser for the email once a code is entered here; keep what it gives. */
      loginVerifyDeviceOtp: async (email, code) => {
        const res = await http.post('/auth/login/verify-device-otp', { email, code, ...dev(), trustDevice: true }, { auth: false });
        session.saveDeviceSecret(email, res && res.deviceSecret);
        return res;
      },
      loginSendOtp: (phone, human, trap) => http.post('/auth/login/send-otp', { phone, ...(human ? { humanToken: human } : {}), ...formTrapField(trap) }, { auth: false }),
      loginVerifyOtp: (phone, code) => http.post('/auth/login/verify-otp', { phone, code, ...dev() }, { auth: false }),
      /** A sign-in code by email, no password (the app's "Email me a code"). The same answer whether or not the address has an account. Takes no box token or decoy: the server refuses unknown fields. */
      loginEmailSendCode: (email) => http.post('/auth/login/email/send-code', { email }, { auth: false }),
      /** The emailed code: a session, or `otp_required` when a new browser still needs the code texted to the account's phone. */
      loginEmailVerifyCode: async (email, code) => {
        const deviceSecret = session.deviceSecret(email);
        const res = await http.post('/auth/login/email/verify-code', { email, code, ...dev(), ...(deviceSecret ? { deviceSecret } : {}) }, { auth: false });
        session.saveDeviceSecret(email, res && res.deviceSecret);
        return res;
      },
      googleSignin: (idToken, role = 'HOMEOWNER') => http.post('/auth/google/signin', { idToken, role, ...dev() }, { auth: false }),
      socialSignupSendOtp: (phone, human, trap) => http.post('/auth/social-signup/send-otp', { phone, ...(human ? { humanToken: human } : {}), ...formTrapField(trap) }, { auth: false }),
      googleSignupWithPhone: (idToken, phone, code, role = 'HOMEOWNER') => http.post('/auth/google/signup-with-phone', { idToken, phone, code, role, ...dev() }, { auth: false }),
      // Apple on the web (nohm/apple.js): Apple's address; the return from it traded for a session
      // (or needs_signup, as Google's); a new person's account with their phone's code.
      appleStart: ({ returnTo, challenge }) => http.post('/auth/apple/web/start', { returnTo, challenge }, { auth: false }),
      appleFinish: (handoff, verifier) => http.post('/auth/apple/web/finish', { handoff, verifier, ...dev() }, { auth: false }),
      appleSignupWithPhone: (signupToken, phone, code, role = 'HOMEOWNER') => http.post('/auth/apple/web/signup-with-phone', { signupToken, phone, code, role, ...dev() }, { auth: false }),
      me: () => http.get('/auth/me'),
      logout: () => http.post('/auth/logout'),
      /** Adds a side (TENANT: the app's "Moving into a rental?") to this account: POST /me/profiles/:cap. */
      addSide: (cap) => http.post(`/me/profiles/${encodeURIComponent(cap)}`, {}),
    },

    // ── The home ────────────────────────────────────────────────
    places: {
      autocomplete: (input) => http.get(`/places/autocomplete?input=${encodeURIComponent(input)}`),
      /** Before there is an account: suggestions only. */
      suggest: (input) => http.get(`/places/public/autocomplete?input=${encodeURIComponent(input)}`, { auth: false }),
      details: (placeId) => http.get(`/places/details?placeId=${encodeURIComponent(placeId)}`),
    },
    properties: {
      list: () => http.get('/properties'),
      checkType: (body) => http.post('/properties/check-type', body),
      shell: (body) => http.post('/properties/shell', body),
      /** structureType is the person's answer (SINGLE here; multi-unit homes are set up in the app). `extra`: a landlord's unit ({ unitLabels, unitCount }). */
      confirm: (id, structureType, extra = {}) => http.post(`/properties/${encodeURIComponent(id)}/confirm`, { structureType, ...extra }),
    },

    // ── A landlord's rental (/join/landlord; the same routes as the app) ──
    rentals: {
      /** GET/PUT /rentals/:propertyId/planned-rent: { rentCents, dueDay, startsOn } (app 2.2.2 "Set rent"). */
      plannedRent: (id) => http.get(`/rentals/${encodeURIComponent(id)}/planned-rent`),
      setPlannedRent: (id, body) => http.put(`/rentals/${encodeURIComponent(id)}/planned-rent`, body),
      /** { listing, lastLeased }: the rental's open listing (a DRAFT until it's published in the app). */
      listing: (id) => http.get(`/rentals/listings/property/${encodeURIComponent(id)}`),
      /** Makes the open listing, or changes it: { rentCents, availableOn, beds, baths, sqft, description }. */
      saveListing: (id, body) => http.post(`/rentals/listings/property/${encodeURIComponent(id)}`, body),
      /** One photo per request (field `file`, 10 MB), added to the listing. */
      addListingPhoto: (listingId, file) => {
        const form = new FormData();
        form.append('file', file, file.name);
        return http.postForm(`/rentals/listings/${encodeURIComponent(listingId)}/photos`, form);
      },
      /** Each rental's estimated value and how it was reached (only the landlord's own). */
      portfolioValue: () => http.get('/rentals/portfolio-value'),
      /** A state's landlord rules: topics with their figures, as general information. */
      lawState: (code) => http.get(`/landlord-law/states/${encodeURIComponent(code)}`),
      /** The plans, their prices and terms, and each rental's (404 while the server's switch is off). */
      plans: () => http.get('/rentals/plans'),
      planPreview: (changes) => http.get(`/rentals/plans/preview?changes=${encodeURIComponent(changes.map((c) => `${c.propertyId}:${c.plan}`).join(','))}`),
      /** POST /rentals/plans: the change with the total shown and the terms agreed to. */
      enroll: (body) => http.post('/rentals/plans', body),
    },

    // ── Card on file ────────────────────────────────────────────
    // `forWhat` 'rentals': the landlord's rental card (the one the plan is charged to).
    stripe: {
      paymentMethod: (forWhat) => http.get(`/stripe/customer/payment-method${forWhat ? `?for=${encodeURIComponent(forWhat)}` : ''}`),
      setupIntent: (forWhat) => http.post(`/stripe/customer/setup-intent${forWhat ? `?for=${encodeURIComponent(forWhat)}` : ''}`),
      confirmCard: (forWhat) => http.post(`/stripe/customer/confirm-card${forWhat ? `?for=${encodeURIComponent(forWhat)}` : ''}`),
    },

    // ── NOHM Credits (read-only here) ───────────────────────────
    credits: {
      /** { balance (spendable), pendingBalance, totalBalance }, in whole credits. */
      balance: () => http.get('/nohmcredit/balance'),
    },

    // ── Booking ─────────────────────────────────────────────────
    jobs: {
      cancellationTerms: (q) => http.get(`/jobs/cancellation-terms?${new URLSearchParams(q)}`),
      create: (body) => http.post('/jobs', body),
      get: (id) => http.get(`/jobs/${encodeURIComponent(id)}`),
      /**
       * One photo per request (field `files`; the server appends it to
       * the job). Several in one request could pass the server's 25 MB
       * request cap and lose them all; see book/lib/photos.js.
       */
      uploadPhoto: (id, file) => {
        const form = new FormData();
        form.append('files', file, file.name);
        return http.postForm(`/jobs/${encodeURIComponent(id)}/photos`, form);
      },
      matchedContractors: (id) => http.get(`/jobs/${encodeURIComponent(id)}/matched-contractors`),
      selectContractor: (id, contractorId) => http.post(`/jobs/${encodeURIComponent(id)}/select-contractor`, { contractorId }),
    },
    now: {
      live: (tradeId, propertyId) => http.get(`/now/live?${new URLSearchParams({ tradeId, propertyId })}`),
      demand: (tradeId, propertyId) => http.post('/now/demand', { tradeId, propertyId }),
      dispatch: (body) => http.post('/now/dispatch', body),
      job: (id) => http.get(`/now/jobs/${encodeURIComponent(id)}`),
    },

    // ── Pros: onboarding (modules/contractors, modules/stripe) ───
    contractors: {
      dashboard: () => http.get('/contractors/dashboard'),
      profile: () => http.get('/contractors/profile'),
      /** PATCH, but firstName, lastName, businessName, baseZip and serviceRadius are always required. */
      updateProfile: (body) => http.patch('/contractors/profile', body),
      checklist: () => http.get('/contractors/checklist'),
      attestation: (attestedName) => http.post('/contractors/attestation', { attestedName }),
      // `safetyPledge: true`: this site can show the safety pledge step, so
      // the server may refuse a submit that is missing it (older apps, which
      // can't, are let through and told where to answer).
      submitReview: () => http.post('/contractors/submit-review', { safetyPledge: true }),
      // The safety pledge (404 while the server has it off): the words to
      // show and where this pro stands; then the signed answer, as JSON, or
      // as a form with up to five `files` when a Yes has attachments.
      safetyPledge: () => http.get('/contractors/safety-pledge'),
      signSafetyPledge: ({ body, files }) => {
        if (!files || !files.length) return http.post('/contractors/safety-pledge', body);
        const form = new FormData();
        for (const [k, v] of Object.entries(body)) form.append(k, v);
        for (const f of files) form.append('files', f, f.name);
        return http.postForm('/contractors/safety-pledge', form);
      },
      documents: () => http.get('/contractors/documents'),
      uploadDocument: (docType, file) => {
        const form = new FormData();
        form.append('docType', docType);
        form.append('file', file, file.name);
        return http.postForm('/contractors/documents', form);
      },
      deleteDocument: (id) => http.delete(`/contractors/documents/${encodeURIComponent(id)}`),
    },
    stripeConnect: {
      create: () => http.post('/stripe/connect/create'),
      refresh: () => http.post('/stripe/connect/refresh'),
      status: () => http.get('/stripe/connect/status'),
    },
    // "Set up later" payouts for pros (the server's pro-pay-waiting
    // module): whether payouts can wait, and the pro choosing later.
    payWaiting: {
      mine: () => http.get('/pro-pay-waiting'),
      later: () => http.post('/pro-pay-waiting/later'),
    },
    contractorInvites: {
      checkPhone: () => http.get('/contractor-invites/check-phone'),
      byCode: (code) => http.get(`/contractor-invites/code/${encodeURIComponent(code)}`),
      accept: (inviteCode) => http.post('/contractor-invites/accept', { inviteCode }),
    },

    // ── Renters: the landlord's invite (modules/tenants) ─────────
    tenants: {
      myInvites: () => http.get('/tenants/my-invites'),
      invite: (code) => http.get(`/tenants/invite/${encodeURIComponent(code)}`),
      sendOtp: (code) => http.post(`/tenants/invite/${encodeURIComponent(code)}/send-otp`),
      accept: (code, otpCode) => http.post(`/tenants/invite/${encodeURIComponent(code)}/accept`, { otpCode }),
      myProperty: () => http.get('/tenants/my-property'),
    },
  };
}
