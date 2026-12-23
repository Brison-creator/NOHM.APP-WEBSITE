// /record: a homeowner's private link (nohm.app/record/?t=<token>). The
// contractor, who has no NOHM account, fills in a short work order
// about what they did at that home and taps Send; it is saved on the
// home's record, labelled "Entered by the contractor. Not checked by
// NOHM." Rules in lib/form.js; the server (work-orders/link/:token)
// decides everything again. Elements and textContent only, never as
// markup: everything shown here was typed by someone.

import { h, clear } from '../nohm/dom.js';
import { apiBaseFor } from '../nohm/api.js';
import { savePrefill } from '../nohm/pro-prefill.js';
import { ACCEPT, COPY, OTHER, STORE_LINKS, canShrink, failureOf, fileProblem, firstProblem, fitWithin, isPdf, itemsFor, joinLink, joinPrefill, localDay, payloadFields, phonePretty, problems, startValues, stillTooBig, streetOf, tokenFrom, totalProblem, withTrade } from './lib/form.js';

const config = window.NOHM_BOOK || {};
const apiBase = String(apiBaseFor(location.hostname, location.search, config.apiBase)).replace(/\/+$/, '');
const root = document.getElementById('record');
const token = tokenFrom(location.search);
const today = localDay();
const DRAFT = token ? `nohm.record.${token.slice(0, 16)}` : null;

const show = (screen) => { clear(root).append(screen); window.scrollTo(0, 0); const t = screen.querySelector('h1'); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); } };

// ─── The store badges (the site's .store-cta; a download is never a text button) ──

function badges() {
  const badge = (cls, href, label, src, w) => h('li', h(`a.store-badge.${cls}`, { href, 'aria-label': label }, h('img', { src, width: w, height: 48, alt: '' })));
  return h('div.store-cta.store-cta--center', h('ul.store-cta__badges', [
    badge('store-badge--app-store', STORE_LINKS.ios, 'Download NOHM on the App Store', '/img/badges/app-store.svg', 144),
    badge('store-badge--google-play', STORE_LINKS.android, 'Get NOHM on Google Play', '/img/badges/google-play.png', 161),
  ]));
}

// ─── Screens that aren't the form ────────────────────────────────────

function goneScreen() {
  return h('section.b-screen.r-gone', [h('h1.b-h1', 'This link has already been used or has expired.'), h('p.b-sub', 'Ask the homeowner for a new one.')]);
}

function retryScreen(message) {
  return h('section.b-screen.r-gone', [h('h1.b-h1', 'We couldn’t open this link.'), h('p.b-sub', message), h('div.r-send', h('button.b-btn', { type: 'button', onClick: start }, 'Try again'))]);
}

function sentScreen(values, trade) {
  const invite = h('div.r-invite', [
    h('p', COPY.invite),
    badges(),
    h('a.r-web', { href: joinLink(values, trade), onClick: () => savePrefill(window.sessionStorage, joinPrefill(values, trade)) }, 'or join on the web'),
    h('div.r-nothanks', h('button.b-btn.sec', { type: 'button', onClick: () => { clear(invite).append(h('p', 'You’re all set. You can close this page.')); } }, 'No thanks, I’m done')),
  ]);
  const tick = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  tick.setAttribute('viewBox', '0 0 24 24');
  tick.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M5 12.5l4.5 4.5L19 7.5');
  tick.append(path);
  return h('section.b-screen.r-done', [h('div.r-tick', tick), h('h1.b-h1', COPY.sent), h('p.b-sub', 'The homeowner can see it now. Thank you.'), invite]);
}

// ─── Pictures: shrink a large one before it is sent ──────────────────

async function shrink(file) {
  if (!canShrink(file)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const size = fitWithin(bitmap.width, bitmap.height, 2000);
    // Small already, in pixels and bytes: send it as it is.
    if (!size.scaled && file.size <= 1.2 * 1024 * 1024) { bitmap.close?.(); return file; }
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, size.width, size.height);
    bitmap.close?.();
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file; // The server still checks it.
  }
}

// ─── The form ────────────────────────────────────────────────────────

function formScreen(summary) {
  const trades = summary.trades || [];
  const limits = summary.limits || {};
  let values = { ...startValues(summary, today), ...readDraft() };
  if (!trades.some((t) => t.name === values.tradeName)) values = withTrade(values, trades, '');
  const files = []; // { kind: 'invoice' | 'photos', file, url }
  const fields = {};
  let sending = false;

  const set = (k, v) => { values = { ...values, [k]: v }; saveDraft(values); if (fields[k]) fields[k].setError(''); };

  function wrap(name, label, control, { optional, hint } = {}) {
    control.id = `f-${name}`;
    control.name = name;
    const err = h('span.b-err', { id: `e-${name}`, role: 'alert' });
    control.setAttribute('aria-describedby', `e-${name}`);
    const el = h('label.b-field', { htmlFor: `f-${name}` }, [h('span.b-label', [label, optional ? h('span.r-opt', ' (optional)') : null]), control, hint ? h('span.b-hint', hint) : null, err]);
    fields[name] = { el, control, setError(msg) { err.textContent = msg || ''; el.classList.toggle('bad', Boolean(msg)); } };
    return el;
  }

  function select(name, label, options, { placeholder = 'Choose one', optional, onChange } = {}) {
    const sel = h('select', {}, [h('option', { value: '' }, placeholder), ...options.map((o) => h('option', { value: o.value }, o.label))]);
    sel.value = values[name] || '';
    sel.addEventListener('change', () => { set(name, sel.value); if (onChange) onChange(sel.value); });
    return wrap(name, label, sel, { optional });
  }

  function input(name, label, attrs = {}, opts = {}) {
    const el = h('input', { type: 'text', value: values[name] || '', ...attrs });
    el.addEventListener('input', () => set(name, el.value));
    return wrap(name, label, el, opts);
  }

  // Free text: the phone's own spell check and auto-correct on.
  function words(name, label, { optional, hint, max, rows = 3 } = {}) {
    const el = h('textarea', { rows, maxLength: max, spellcheck: true, autocapitalize: 'sentences', autocorrect: 'on' });
    el.value = values[name] || '';
    el.addEventListener('input', () => set(name, el.value));
    return wrap(name, label, el, { optional, hint });
  }

  // "What you worked on" follows the trade.
  const workedOnHost = h('div');
  const otherHost = h('div');
  function drawWorkedOn() {
    const items = itemsFor(trades, values.tradeName);
    clear(workedOnHost).append(select('workedOn', 'What you worked on', items.map((i) => ({ value: i, label: i })), { placeholder: values.tradeName ? 'Choose one' : 'Choose a trade first', onChange: drawOther }));
    drawOther();
  }
  function drawOther() {
    clear(otherHost);
    delete fields.workedOnOther;
    if (values.workedOn === OTHER) otherHost.append(input('workedOnOther', 'What was it?', { maxLength: 80, autocapitalize: 'sentences', spellcheck: true, autocorrect: 'on' }));
  }

  // Attachments.
  const fileErr = h('p.b-err', { role: 'alert', id: 'e-files' });
  const count = h('p.r-count');
  const slots = {};
  function slot(kind, title, note, addLabel) {
    const thumbs = h('div.b-thumbs');
    const picker = h('input', { type: 'file', accept: ACCEPT[kind], multiple: true, tabIndex: -1, 'aria-hidden': 'true' });
    const add = h('button.b-addphoto', { type: 'button', onClick: () => picker.click() }, addLabel);
    picker.addEventListener('change', async () => {
      const picked = [...picker.files];
      picker.value = '';
      fileErr.textContent = '';
      add.disabled = true;
      for (const raw of picked) {
        const why = fileProblem(raw, kind, { count: files.length, maxFiles: limits.maxFiles, fileMaxBytes: limits.fileMaxBytes });
        if (why) { fileErr.textContent = why; continue; }
        const file = await shrink(raw);
        const big = stillTooBig(file.size, limits.fileMaxBytes) || totalProblem([...files.map((f) => f.file), file]);
        if (big) { fileErr.textContent = big; continue; }
        files.push({ kind, file, url: isPdf(file) ? null : URL.createObjectURL(file) });
      }
      add.disabled = false;
      drawFiles();
    });
    slots[kind] = { thumbs, add };
    return h('div.r-slot', { dataset: { slot: kind } }, [h('b', [title, h('span.r-opt', ' (optional)')]), h('small', note), thumbs, add, picker]);
  }
  function drawFiles() {
    for (const kind of Object.keys(slots)) {
      clear(slots[kind].thumbs);
      files.filter((f) => f.kind === kind).forEach((f) => {
        const remove = h('button', { type: 'button', 'aria-label': `Remove ${f.file.name || 'file'}`, onClick: () => { if (f.url) URL.revokeObjectURL(f.url); files.splice(files.indexOf(f), 1); fileErr.textContent = ''; drawFiles(); } }, '×');
        slots[kind].thumbs.append(f.url ? h('div.b-thumb', [h('img', { src: f.url, alt: f.file.name || 'Attached picture' }), remove]) : h('div.b-thumb.pdf', [h('span', f.file.name || 'PDF'), remove]));
      });
    }
    const max = limits.maxFiles || 8;
    count.textContent = files.length ? `${files.length} of ${max} files attached.` : `Up to ${max} files.`;
  }

  const topErr = h('p.r-top-err', { role: 'alert' });
  const send = h('button.b-btn', { type: 'submit' }, 'Send');

  async function submit(ev) {
    ev.preventDefault();
    if (sending) return;
    topErr.textContent = '';
    const errors = problems(values, { trades, actions: summary.actions || [], priceRanges: summary.priceRanges || [], limits, today });
    if (showErrors(errors)) return;
    const body = new FormData();
    for (const [k, v] of payloadFields(values)) body.append(k, v);
    for (const f of files) body.append(f.kind, f.file, f.file.name || (f.kind === 'invoice' ? 'invoice' : 'photo'));
    sending = true;
    send.disabled = true;
    send.textContent = 'Sending…';
    let res = null;
    let data = null;
    try {
      res = await fetch(`${apiBase}/work-orders/link/${token}`, { method: 'POST', body, referrerPolicy: 'no-referrer' });
      data = await res.json().catch(() => null);
    } catch { res = null; }
    sending = false;
    send.disabled = false;
    send.textContent = 'Send';
    if (res && res.ok) {
      clearDraft();
      files.forEach((f) => f.url && URL.revokeObjectURL(f.url));
      show(sentScreen(values, trades.find((t) => t.name === values.tradeName)));
      return;
    }
    const fail = failureOf(res ? res.status : 0, data);
    if (fail.kind === 'gone') { clearDraft(); show(goneScreen()); return; }
    if (fail.kind === 'invalid' && fail.fields.files) fileErr.textContent = fail.fields.files;
    if (fail.kind === 'invalid' && showErrors(fail.fields)) return;
    topErr.textContent = fail.message;
    topErr.scrollIntoView({ block: 'center' });
  }

  /** Puts each reason under its field and goes to the first; false when none landed. */
  function showErrors(errors) {
    let landed = false;
    for (const [k, msg] of Object.entries(errors)) if (fields[k]) { fields[k].setError(msg); landed = true; }
    const first = firstProblem(errors);
    if (!landed || !first || !fields[first]) return landed;
    topErr.textContent = 'A few things need another look. They’re marked above.';
    fields[first].el.scrollIntoView({ block: 'center' });
    fields[first].control.focus({ preventScroll: true });
    return true;
  }

  const street = streetOf(summary.address);
  const phone = input('phone', 'Phone', { type: 'tel', inputMode: 'tel', autocomplete: 'tel', maxLength: 20, placeholder: '(555) 555-0123' });
  fields.phone.control.addEventListener('blur', () => { const p = phonePretty(fields.phone.control.value); fields.phone.control.value = p; set('phone', p); });

  const screen = h('section.b-screen', [
    h('div.b-head', [h('h1.b-h1', street ? `Work order for ${street}` : 'Work order'), h('p.b-sub', COPY.intro)]),
    h('div.r-ask', h('dl', [
      h('div', [h('dt', 'Homeowner'), h('dd', summary.homeownerFirstName || 'The homeowner')]),
      h('div', [h('dt', 'Home'), h('dd', summary.address || '')]),
      summary.note ? h('div', [h('dt', 'What was asked'), h('dd', summary.note)]) : null,
    ])),
    h('form.r-form', { noValidate: true, onSubmit: submit }, [
      h('h2.r-h2', 'The work'),
      select('tradeName', 'Trade', trades.map((t) => ({ value: t.name, label: t.label })), { onChange: (name) => { values = withTrade(values, trades, name); saveDraft(values); drawWorkedOn(); } }),
      workedOnHost,
      otherHost,
      select('action', 'What you did', (summary.actions || []).map((a) => ({ value: a.code, label: a.label }))),
      input('workDate', 'Date of work', { type: 'date', max: today, min: '1990-01-01' }),
      words('issueFound', 'Issue found', { max: limits.textMax || 1000, hint: 'What was wrong when you got there.' }),
      words('workDone', 'What was done', { max: limits.textMax || 1000, hint: 'What you repaired, replaced, serviced or inspected.' }),
      words('partsUsed', 'Parts used', { optional: true, max: limits.textMax || 1000, rows: 2, hint: 'Brand, model or part numbers help the homeowner later.' }),
      select('priceRange', 'Price range', (summary.priceRanges || []).map((p) => ({ value: p.code, label: p.label })), { optional: true, placeholder: 'Leave empty' }),
      words('warranty', 'Warranty on the work', { optional: true, max: limits.warrantyMax || 300, rows: 2, hint: 'For example: 1 year on labor.' }),

      h('h2.r-h2', 'Attachments'),
      slot('invoice', 'Invoice or receipt', 'A photo, a screenshot or a PDF.', '+ Add invoice or receipt'),
      slot('photos', 'Photos of the work', 'From your camera or your photos.', '+ Add photos'),
      count,
      fileErr,

      h('h2.r-h2', 'About you'),
      h('p.r-lede', COPY.aboutYou),
      h('p.r-stat', [h('strong', COPY.repeat), h('small', COPY.repeatSource)]),
      input('contractorName', 'Your name', { autocomplete: 'name', autocapitalize: 'words', maxLength: 80 }),
      input('businessName', 'Business name', { autocomplete: 'organization', autocapitalize: 'words', maxLength: 120 }),
      phone,
      input('email', 'Email', { type: 'email', inputMode: 'email', autocomplete: 'email', autocapitalize: 'none', maxLength: 120 }, { optional: true }),
      input('licenseNumber', 'License number', { autocapitalize: 'characters', autocomplete: 'off', maxLength: 40 }, { optional: true }),

      h('div.r-send', [topErr, send, h('p.b-small', COPY.shared)]),
    ]),
    h('div.r-invite', [h('p', COPY.invite), badges()]),
  ]);
  drawWorkedOn();
  drawFiles();
  return screen;
}

// ─── A draft in this tab, so a reload doesn't lose what was typed ────

function readDraft() {
  try { const d = JSON.parse(sessionStorage.getItem(DRAFT) || 'null'); return d && typeof d === 'object' ? d : {}; } catch { return {}; }
}
function saveDraft(values) {
  try { sessionStorage.setItem(DRAFT, JSON.stringify(values)); } catch { /* storage blocked: nothing kept */ }
}
function clearDraft() {
  try { sessionStorage.removeItem(DRAFT); } catch { /* fine */ }
}

// ─── Start ───────────────────────────────────────────────────────────

async function start() {
  if (!token) { show(goneScreen()); return; }
  show(h('section.b-screen', h('p.b-loading', 'Opening…')));
  let res = null;
  let data = null;
  try {
    res = await fetch(`${apiBase}/work-orders/link/${token}`, { referrerPolicy: 'no-referrer' });
    data = await res.json().catch(() => null);
  } catch { res = null; }
  if (res && res.ok && data && Array.isArray(data.trades)) { show(formScreen(data)); return; }
  const fail = failureOf(res ? res.status : 0, data);
  if (fail.kind === 'gone') show(goneScreen());
  else show(retryScreen(fail.kind === 'busy' ? fail.message : 'Check your connection and try again.'));
}

start();
