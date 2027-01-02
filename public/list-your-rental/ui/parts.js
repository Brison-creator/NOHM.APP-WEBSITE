// The pieces every /list-your-rental screen is made of: the frame with its
// progress, Back and pinned button, the choices, and the words for an error.

import { h, button } from '../../nohm/dom.js';

const ICON = {
  pin: 'M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10zM12 8.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  check: 'M5 12.5l4.2 4.2L19 7',
  camera: 'M4 8h3l2-2.5h6L17 8h3v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  home: 'M4 11l8-7 8 7v9H4zM9 20v-6h6v6',
};

export function icon(name, cls = 'lp-ic') {
  const NS = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', cls);
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICON[name]);
  s.append(p);
  return s;
}

/** What went wrong, in words to read. A busy server isn't the landlord's doing. */
export function friendly(ex) {
  if (!ex) return 'Something went wrong. Try again.';
  if (ex.plain) return ex.message;
  if (ex.status === 0) return ex.message || 'Can’t reach NOHM right now. Check your connection and try again.';
  if (ex.status >= 500) return 'NOHM didn’t answer just now. What you saved is kept. Try again in a moment.';
  return ex.message || 'That didn’t go through. Try again.';
}

export const errLine = (key) => h('p.b-err', { role: 'alert', dataset: key ? { key } : undefined });
export const smallErr = () => h('span.b-err', { role: 'alert' });
export const inline = (words, key, onClick) => h('button.b-inline', { type: 'button', dataset: { key }, onClick }, words);

/** A screen: its words, then the button pinned at the bottom of a phone. */
export function screen(content, cta = [], { head = null } = {}) {
  return h('section.b-screen.lp-screen', [head, h('div.lp-body', content), cta.length ? h('div.lp-cta', cta) : null]);
}

export const backRow = (onBack, extra = null) => h('div.ly-top', [
  onBack ? h('button.b-inline.ly-back', { type: 'button', dataset: { key: 'back' }, onClick: onBack }, [icon('back', 'ly-chev'), 'Back']) : h('span'),
  extra,
]);

/** "Step 3 of 7" with a segment a step. */
export function progress(steps, step) {
  const i = steps.findIndex(([k]) => k === step);
  return h('div.lp-count', [
    h('p.lp-count-text', `Step ${i + 1} of ${steps.length}: ${steps[i][1]}`),
    h('ol.lp-segs', { 'aria-hidden': 'true' }, steps.map((_, n) => h('li', { class: n < i ? 'done' : n === i ? 'now' : '' }))),
  ]);
}

/**
 * Makes `options` ([[key, button]]) one radio group in `host`: one Tab stop
 * (the chosen one, else the first), and the arrow keys go round and choose.
 */
export function radios(host, options, value, onPick) {
  const buttons = options.map(([, b]) => b);
  const mark = (now) => {
    const at = Math.max(0, options.findIndex(([k]) => k === now));
    options.forEach(([k, b], n) => { b.classList.toggle('on', k === now); b.setAttribute('aria-checked', String(k === now)); b.tabIndex = n === at ? 0 : -1; });
  };
  const choose = (k) => { mark(k); onPick(k); };
  for (const [k, b] of options) { b.setAttribute('role', 'radio'); b.addEventListener('click', () => choose(k)); }
  host.setAttribute('role', 'radiogroup');
  host.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const from = buttons.indexOf(e.target);
    if (!step || from < 0) return;
    e.preventDefault();
    const to = (from + step + buttons.length) % buttons.length;
    buttons[to].focus();
    choose(options[to][0]);
  });
  mark(value);
  host.append(...buttons);
}

/** One of a few, as chips. `value()` is the picked key or null. */
export function pickOne({ label, name, options, value, onPick, hint }) {
  let now = value ?? null;
  const err = smallErr();
  const chips = options.map(([k, words]) => [k, h('button.b-chip.ly-chip', { type: 'button', dataset: { key: `${name}-${k}` } }, words)]);
  const group = h('div.ly-chips', { 'aria-labelledby': `l-${name}` });
  radios(group, chips, now, (k) => { now = k; err.textContent = ''; if (onPick) onPick(k); });
  return {
    el: h('div.b-field', [h('span.b-label', { id: `l-${name}` }, label), group, hint ? h('span.b-hint', hint) : null, err]),
    input: chips[0][1],
    value: () => now,
    setError: (m) => { err.textContent = m || ''; },
  };
}

/** Any of a list, as chips, by group. `value()` is the chosen keys. */
export function pickMany({ groups, value, name, onChange }) {
  const on = new Set(value || []);
  return {
    el: h('div.ly-groups', groups.map((g, n) => h('div', { role: 'group', 'aria-labelledby': `g-${name}-${n}` }, [
      h('h2.ly-h2', { id: `g-${name}-${n}` }, g.group),
      h('div.ly-chips', g.items.map((i) => h('button.b-chip.ly-chip', {
        type: 'button', 'aria-pressed': String(on.has(i.key)), class: on.has(i.key) ? 'on' : '', dataset: { key: `${name}-${i.key}` },
        onClick: (e) => {
          const has = on.has(i.key);
          if (has) on.delete(i.key); else on.add(i.key);
          e.currentTarget.classList.toggle('on', !has);
          e.currentTarget.setAttribute('aria-pressed', String(!has));
          if (onChange) onChange([...on]);
        },
      }, i.label))),
    ]))),
    value: () => [...on],
  };
}

export function select({ label, name, options, value, placeholder = null }) {
  const err = smallErr();
  const input = h('select', { id: `f-${name}`, name }, [
    placeholder ? h('option', { value: '', disabled: true, selected: value == null }, placeholder) : null,
    ...options.map(([k, words]) => h('option', { value: String(k), selected: value != null && String(value) === String(k) }, words)),
  ]);
  return { el: h('label.b-field', { htmlFor: `f-${name}` }, [h('span.b-label', label), input, err]), input, setError: (m) => { err.textContent = m || ''; } };
}

/** A dollar amount. */
export function money({ label, name, cents, hint, optional = false }) {
  const err = smallErr();
  const input = h('input', { type: 'text', id: `f-${name}`, name, inputMode: 'decimal', autocomplete: 'off', placeholder: '0', value: moneyText(cents) });
  return {
    el: h('label.b-field.ly-money', { htmlFor: `f-${name}` }, [h('span.b-label', [label, optional ? h('span.lp-opt', ' (optional)') : null]), h('span.lp-money-in', [h('span.ly-dollar', { 'aria-hidden': 'true' }, '$'), input]), hint ? h('span.b-hint', hint) : null, err]),
    input,
    setError: (m) => { err.textContent = m || ''; },
  };
}
export const moneyText = (cents) => (cents == null ? '' : cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

/** Each field's message, and the first one in view. */
export function showErrors(fields, errors) {
  let first = null;
  for (const [k, f] of Object.entries(fields)) {
    const m = typeof errors[k] === 'string' ? errors[k] : '';
    f.setError(m);
    if (m && !first) first = f;
  }
  if (first) { first.input.scrollIntoView({ block: 'center' }); first.input.focus({ preventScroll: true }); }
  return Boolean(first);
}

/** A button that runs `fn`, busy while it does; an error goes to `err`. */
export function actionButton(label, { key, busy = 'One moment…', err, kind, fn }) {
  const b = button(label, { key, kind });
  b.addEventListener('click', async () => {
    err.textContent = '';
    b.busy(true, busy);
    try { await fn(b); } catch (ex) { err.textContent = friendly(ex); err.scrollIntoView({ block: 'nearest' }); } finally { b.busy(false); }
  });
  return b;
}

/** The pinned button stays above the phone's keyboard (its height as --lp-kb). */
export function keyboardAware() {
  const vv = window.visualViewport;
  if (!vv) return;
  const set = () => {
    const covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--lp-kb', `${covered > 80 ? covered : 0}px`);
  };
  vv.addEventListener('resize', set);
  vv.addEventListener('scroll', set);
  set();
}
