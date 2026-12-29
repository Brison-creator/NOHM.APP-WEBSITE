// "Not ready? We get it." on /join/landlord's first screen (owner,
// 2026-12-29: people leave before they commit, "but they always find a way
// back to Nohm"): an email address, and one email with the link comes to it.
// Never a second one ("We don't message after the link"; the server holds
// that: waitlist/link). Closed until asked for, so the sign-up above stays
// the only form on the screen.

import { h, clear, button } from '../../nohm/dom.js';
import { isEmail } from '../../nohm/format.js';
import { emailField } from '../../nohm/rescue.js';
import { humanCheck } from '../../nohm/human.js';
import { formTrap } from '../../nohm/form-traps.js';

export const LINK_WORDS = {
  title: 'Not ready? We get it.',
  sub: 'We’ll email you the link so you can find your way back to NOHM. One email, that’s it.',
  open: 'Send me the link',
  send: 'Send it',
  done: 'Sent. Check your email.',
  doneSub: 'No rush. You’ll know your way back to NOHM.',
};

const QUIET = matchMedia('(prefers-reduced-motion: reduce)');

/** The small "Not ready?" by the top of the screen: the box, open, on screen. */
export function openLinkBox() {
  const box = document.querySelector('.lp-link');
  if (!box) return;
  box.dispatchEvent(new CustomEvent('open-link'));
  box.scrollIntoView({ block: 'center', behavior: QUIET.matches ? 'auto' : 'smooth' });
}

/** The box. `onSent` counts it, never who. */
export function linkBox(a, onSent) {
  const box = h('section.lp-link', { 'aria-label': LINK_WORDS.title });
  const say = (title, sub) => [h('h2', title), h('p', sub)];
  // Timed from the screen, not from the box opening: a phone fills an address
  // in with one tap, and too fast is taken for a robot and quietly dropped.
  const trap = formTrap();

  const form = () => {
    const email = emailField({ label: 'Your email', name: 'linkEmail', type: 'email', autocomplete: 'email', inputmode: 'email' });
    const err = h('p.b-err', { role: 'alert' });
    const btn = button(LINK_WORDS.send, { key: 'link-send', submit: true });
    const human = humanCheck(a.webConfig);
    const submit = async (e) => {
      e.preventDefault();
      err.textContent = '';
      const address = email.value.trim().toLowerCase();
      email.setError(isEmail(address) ? '' : 'A real email address');
      if (!isEmail(address)) return void email.input.focus();
      if (!human.ready(err)) return;
      btn.busy(true, 'Sending…');
      try {
        await a.api.auth.landlordLink(address, human.token(), trap.fields());
        onSent();
        clear(box);
        box.append(h('div', { role: 'status' }, say(LINK_WORDS.done, LINK_WORDS.doneSub)));
      } catch (ex) {
        if (ex.code === 'BAD_EMAIL') email.setError(ex.message);
        else err.textContent = ex.status >= 500 || ex.status === 404 ? 'It didn’t send. Try again in a minute.' : ex.message;
        human.reset();
      } finally {
        btn.busy(false);
      }
    };
    const el = h('form.b-form', { onSubmit: submit, novalidate: true }, [email.el, human.el, err, btn, trap.el]);
    return { el, focus: () => email.input.focus({ preventScroll: true }) };
  };

  const open = () => {
    if (box.querySelector('form, [role=status]')) return;
    const f = form();
    box.querySelector('[data-key=link-open]').replaceWith(f.el);
    f.focus();
  };
  box.addEventListener('open-link', open);
  box.append(...say(LINK_WORDS.title, LINK_WORDS.sub), button(LINK_WORDS.open, { kind: 'sec', key: 'link-open', onClick: open }));
  return box;
}
