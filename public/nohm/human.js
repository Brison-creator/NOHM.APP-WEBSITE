// "I'm human": Cloudflare Turnstile on the forms that send a text or
// email code (sign-up, sign-in by code, password sign-in). The server
// checks the box's token before it sends anything (server
// common/human-check). The site key comes from the server
// (GET /config/web → turnstileSiteKey); without one there is no box and
// the server doesn't ask for it either.

import { h } from './dom.js';
import { reveal } from './rescue.js';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading = null;

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SCRIPT;
      s.async = true;
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('no turnstile')));
      s.onerror = () => { loading = null; reject(new Error('Turnstile didn’t load')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

/** Said when the box is there but not ticked yet. */
export const TICK_FIRST = 'Confirm you’re human first (the box above the button).';
/** Said when Cloudflare's script didn't load, so there is no box to tick. */
export const BOX_MISSING = 'The “I’m human” box didn’t load. Refresh the page and try again.';

/**
 * The box for one form: { el, needed(), token(), ready(err), reset() }.
 * needed() is true once the server gave a site key; token() is '' until
 * the visitor passes. Tokens work once: reset() after every send.
 * ready(err) is asked before every send: false when the box still needs
 * its tick, with the box outlined and the reason in `err`, both on the
 * screen. Put `err` right after `el`, above the button: under the button
 * is off a phone's screen, and the tap looks dead.
 */
export function humanCheck(webConfig) {
  const host = h('div.b-human', { hidden: true });
  let widget = null;
  let token = '';
  let needed = false;
  let missing = false;
  let told = null; // the form's message while it says to tick the box
  const load = () => webConfig()
    .then((cfg) => {
      if (!cfg.turnstileSiteKey || needed) return;
      needed = true;
      host.hidden = false;
      return loadTurnstile().then((ts) => {
        widget = ts.render(host, {
          sitekey: cfg.turnstileSiteKey,
          theme: 'light',
          size: 'flexible',
          callback: (t) => { token = t; settled(); },
          'expired-callback': () => { token = ''; },
          'error-callback': () => { token = ''; },
        });
      }).catch(() => { missing = true; });
    })
    .catch(() => {});
  const settled = () => {
    host.classList.remove('bad');
    if (told && told.textContent === TICK_FIRST) told.textContent = '';
    told = null;
  };
  load();
  return {
    el: host,
    needed: () => needed,
    token: () => token,
    ready(err) {
      if (!needed || token) return true;
      err.textContent = missing ? BOX_MISSING : TICK_FIRST;
      told = err;
      host.classList.toggle('bad', !missing);
      reveal(host, err);
      return false;
    },
    reset() {
      token = '';
      if (widget !== null && window.turnstile) window.turnstile.reset(widget);
      // No box yet: the settings may not have loaded, and the server just
      // refused the send for want of it. Asked again (an answer already in
      // is not), so the box is there for the next try.
      if (!needed) load();
    },
  };
}
