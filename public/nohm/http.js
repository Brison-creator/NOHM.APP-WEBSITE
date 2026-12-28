// One HTTP client for the NOHM server. Adds the bearer token, turns
// every failure into an ApiError with the server's `code`, and on a
// 401 that says the session expired refreshes once and retries, the way
// the app's dio_client does.
//
// Which 401s refresh: code SESSION_EXPIRED, or no code at all (a server
// from before the codes). Any other 401 (a wrong text code, say) is the
// answer to that request and is not sent again: a retry would spend
// another of the code's attempts.
//
// A paused, blocked or deleted account (a code starting ACCOUNT_, on the
// 401 itself or on a 403 from the refresh) signs the browser out and
// hands the server's message to onAccountStop, so the page can say why
// instead of quietly dropping the person at the sign-in screen.
//
// X-NOHM-Context (which side of the app is asking: "rentals" or "home")
// is sent only when the page asks for it (`context`, /join/landlord's
// "rentals"), and only with a signed-in call: the server's CORS has
// allowed it since 2026-10-12 (backend src/common/http/cors.ts). Without
// it the server uses the person's primary role, so an account with both
// a home and rentals could file a landlord's new rental as a home.

/** Said for the server's own "ThrottlerException: Too Many Requests" (its sign-in limits are counted over 15 minutes). */
export const TOO_MANY = 'Too many tries from here. Wait about 15 minutes, then try again.';

/** Said when the server is down or restarting and has no words of its own (never "Internal server error" or a gateway's page). */
export const TROUBLE = 'NOHM didn’t answer just now. Try again in a moment.';
const NO_WORDS = /^(internal server error|bad gateway|service unavailable|gateway time-?out)$/i;

/** Said when nothing came back in time: a request without a limit leaves "Sending…" up for minutes. */
export const TOO_SLOW = 'NOHM is taking too long to answer. Check your connection and try again.';
const WAIT_MS = 30_000;
/** Photos and documents go up slowly on a phone. */
const WAIT_UPLOAD_MS = 300_000;

const CANT_REACH = "Can't reach NOHM right now. Check your connection and try again.";

export class ApiError extends Error {
  constructor(status, body, fallback) {
    const limited = status === 429 && !(body && typeof body.message === 'string' && !/^ThrottlerException/.test(body.message));
    const down = status >= 500 && !(body && typeof body.message === 'string' && !NO_WORDS.test(body.message.trim()));
    const message = (limited && TOO_MANY) || (down && TROUBLE) || (body && typeof body.message === 'string' && body.message) || (Array.isArray(body && body.message) ? body.message.join(' ') : null) || fallback || `Request failed (${status})`;
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = (body && body.code) || null;
    this.body = body || null;
  }
}

/**
 * The server couldn't be asked (offline, down, restarting, too many tries),
 * which says nothing about the person: never a reason to sign them out.
 */
export function serverTrouble(ex) {
  return Boolean(ex && !ex.accountStop && (ex.status === 0 || ex.status === 408 || ex.status === 429 || ex.status >= 500));
}

/** Whether a failed response should be answered with a token refresh. */
export function shouldRefresh(status, body) {
  if (status !== 401) return false;
  const code = body && body.code;
  return !code || code === 'SESSION_EXPIRED';
}

/** A paused, blocked or deleted account: ACCOUNT_PAUSED, ACCOUNT_BLOCKED, ACCOUNT_DELETED… */
export function isAccountStop(body) {
  return Boolean(body && typeof body.code === 'string' && body.code.startsWith('ACCOUNT_'));
}

function parse(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    // A gateway's own HTML page is not a message for anyone.
    return /^\s*</.test(text) ? null : { message: text };
  }
}

export function createHttp({ baseUrl, session, fetchImpl = fetch, onAccountStop = () => {}, context = null, waitMs = WAIT_MS, waitUploadMs = WAIT_UPLOAD_MS }) {
  const base = String(baseUrl).replace(/\/+$/, '');
  let refreshing = null;

  /** The response and its whole text, or an ApiError 0: offline, or nothing back within `wait`. */
  async function ask(path, init, wait = waitMs) {
    const stopper = new AbortController();
    let late = false;
    let timer;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => { late = true; stopper.abort(); reject(new Error('too slow')); }, wait);
    });
    try {
      return await Promise.race([
        (async () => {
          const res = await fetchImpl(`${base}${path}`, { ...init, signal: stopper.signal });
          return { res, text: await res.text() };
        })(),
        limit,
      ]);
    } catch {
      throw new ApiError(0, null, late ? TOO_SLOW : CANT_REACH);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Signed out because of the account itself: say so, with the server's words. */
  function stop(status, body) {
    session.clear();
    const err = new ApiError(status, body, 'This account can’t be used right now.');
    err.accountStop = true;
    try { onAccountStop(err); } catch { /* the page's handler must not hide the error */ }
    return err;
  }

  /**
   * Resolves true (new tokens), false (signed out), or an ApiError: a stopped
   * account, or a server that couldn't be asked. That one keeps the sign-in: a
   * restart of the server must not sign everyone out.
   */
  async function refresh() {
    if (!session.refreshToken) return false;
    if (!refreshing) {
      refreshing = (async () => {
        let answer;
        try {
          answer = await ask('/auth/refresh', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken: session.refreshToken }),
          });
        } catch (ex) {
          return ex;
        }
        const { res, text } = answer;
        const body = parse(text);
        if (!res.ok) {
          if (res.status === 403 && isAccountStop(body)) return stop(403, body);
          const err = new ApiError(res.status, body);
          if (serverTrouble(err)) return err;
          session.clear();
          return false;
        }
        session.setTokens(body);
        return true;
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  async function send(method, path, { body, form, auth = true, retry = true } = {}) {
    const headers = {};
    const withToken = auth && Boolean(session.accessToken);
    if (withToken) headers.Authorization = `Bearer ${session.accessToken}`;
    if (withToken && context) headers['X-NOHM-Context'] = context;
    let payload;
    if (form) payload = form; // FormData: the browser sets the multipart boundary
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const { res, text } = await ask(path, { method, headers, body: payload }, form ? waitUploadMs : waitMs);
    const data = parse(text);
    if (res.ok) return data;
    if (withToken && res.status === 401 && isAccountStop(data)) throw stop(401, data);
    if (withToken && retry && session.refreshToken && shouldRefresh(res.status, data)) {
      const r = await refresh();
      if (r instanceof ApiError) throw r;
      if (r) return send(method, path, { body, form, auth, retry: false });
    }
    throw new ApiError(res.status, data);
  }

  return {
    get: (path, opts) => send('GET', path, opts),
    post: (path, body, opts) => send('POST', path, { ...opts, body }),
    patch: (path, body, opts) => send('PATCH', path, { ...opts, body }),
    put: (path, body, opts) => send('PUT', path, { ...opts, body }),
    postForm: (path, form, opts) => send('POST', path, { ...opts, form }),
    delete: (path, opts) => send('DELETE', path, opts),
  };
}
