// The only file on these pages that talks to a server, and only NOHM's:
// public/document-terms (nohm-backend docs/architecture/document-terms.md).
import { createHttp } from '/nohm/http.js';
import { createApi, apiBaseFor } from '/nohm/api.js';
import { DISCLOSURE_VERSION, DOC_TERMS_VERSION } from './terms.js';

// Nobody is signed in here, and nothing here signs anyone in.
const nobody = { accessToken: null, refreshToken: null, clear() {}, setTokens() {} };
const base = apiBaseFor(window.location.hostname, window.location.search, 'https://api.nohm.io/api/v1');
const http = createHttp({ baseUrl: base, session: nobody });

/** The sign-in settings and Apple's first step, as /join has them. */
export const api = createApi(http, nobody);

// What the agreement's record may say it was for (the server's document-terms
// rules): one of these, or 'all'. Any other document's agreement is for 'all';
// each download still names its own document.
const RECORDED = ['move-in-checklist', 'notice-of-entry', 'rent-increase-notice', 'all'];
const agreement = ({ name, document, state }) => ({ name, document: RECORDED.includes(document) ? document : 'all', state, termsVersion: DOC_TERMS_VERSION, disclosureVersion: DISCLOSURE_VERSION });
/** Emails a code. `about`: { name, document, state }. */
export const sendCode = (about, email) => http.post('/public/document-terms/start', { ...agreement(about), email });
/** The code: { receipt }. */
export const checkCode = (email, code) => http.post('/public/document-terms/verify', { email, code, termsVersion: DOC_TERMS_VERSION });
/** `proof`: { provider: 'google', idToken } or { provider: 'apple', handoff, verifier }. → { receipt }. */
export const checkProvider = (about, proof) => http.post('/public/document-terms/verify-provider', { ...agreement(about), ...proof });
/**
 * The address of one state's document, made for whoever agreed: it opens
 * once, within 15 minutes. `about`: { document, state }. The browser goes to it
 * itself, which is how an iPhone saves a file.
 */
export const fileLink = async ({ document, state }, receipt) => base + (await http.post('/public/document-terms/download', { receipt, document, state })).file;
