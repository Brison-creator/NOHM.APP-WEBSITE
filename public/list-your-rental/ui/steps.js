// The listing, a step a screen. Each step's answers go to the draft
// (lib/draft.js) as they're given and are all there before the next one
// opens. A listing that is already live changes only with the button.

import { h, clear, button, field } from '../../nohm/dom.js';
import { BEDS, BATHS, bedsWords, bathsWords, dollars, streetOf, todayYmd } from '../../join/lib/landlord.js';
import { preparePhoto, splitToLimit } from '../../book/lib/photos.js';
import * as F from '../lib/facts.js';
import { choicesWith, formOf, requirementsFrom } from '../lib/criteria.js';
import { screen, backRow, progress, icon, errLine, smallErr, inline, friendly, actionButton, radios, pickOne, pickMany, select, money, moneyText, showErrors } from './parts.js';

const SAVE_WORDS = {
  saved: 'Saved',
  saving: 'Saving…',
  local: 'Kept in this browser until you add the rent',
  error: 'Not saved yet',
};

/** The frame of a step: Back, the save line, the progress and the one button. */
function step(a, key, content, { next = 'Continue', busy = 'Saving…', fn, err, disabled = false }) {
  const go = actionButton(next, { key: 'next', busy, err, fn: async () => {
    const ok = await fn();
    if (ok !== false) a.nextFrom(key);
  } });
  go.disabled = disabled;
  const saved = h('span.ly-saved', { role: 'status', dataset: { key: 'saved' } });
  const say = (s) => { saved.textContent = a.live ? 'This listing is live' : a.draft.listing || a.draft.waiting ? SAVE_WORDS[s] : ''; };
  say(a.draft.waiting && !a.draft.listing ? 'local' : a.draft.status);
  a.onSaveState = say;
  const view = screen([h('p.ly-where', streetOf(a.rental)), ...content, err], [go], { head: h('div', [backRow(() => a.backFrom(key), saved), progress(a.steps, key)]) });
  view.go = go;
  return view;
}

/** Answers that stand on their own, kept as they're given. Errors here are quiet: the button says them. */
function autosave(a, valid) {
  if (a.live) return;
  a.given(valid);
  clearTimeout(a.saveTimer);
  a.saveTimer = setTimeout(() => a.save({ quiet: true }).catch(() => {}), 500);
}

/** Saves for the button: what the server won't take isn't kept waiting behind it. */
async function commit(a, body, how) {
  clearTimeout(a.saveTimer);
  a.given(body);
  try {
    return await a.save(how);
  } catch (ex) {
    if (ex.status === 400) for (const k of Object.keys(body)) a.draft.drop(k);
    throw ex;
  }
}

// ── The home ───────────────────────────────────────────────────────

export function homeStep(a) {
  const v = a.values;
  const err = errLine();
  const keep = () => autosave(a, F.homeInput(read()).valid);
  const f = {
    homeType: pickOne({ label: 'What is it?', name: 'type', options: F.HOME_TYPES, value: v.homeType, onPick: () => keep() }),
    beds: select({ label: 'Bedrooms', name: 'beds', options: BEDS.map((n) => [n, bedsWords(n)]), value: v.beds, placeholder: 'Choose' }),
    baths: select({ label: 'Bathrooms', name: 'baths', options: BATHS.map((n) => [n, bathsWords(n)]), value: v.baths, placeholder: 'Choose' }),
    sqft: field({ label: 'Square feet (optional)', name: 'sqft', inputmode: 'numeric', autocomplete: 'off', value: v.sqft ? String(v.sqft) : '', placeholder: '1,200' }),
  };
  const read = () => ({ homeType: f.homeType.value(), beds: f.beds.input.value, baths: f.baths.input.value, sqft: f.sqft.value });
  for (const k of ['beds', 'baths', 'sqft']) f[k].input.addEventListener('change', () => { f[k].setError(''); keep(); });
  return step(a, 'home', [
    h('h1.b-h1', 'Tell renters about the home.'),
    h('div.lp-form', [f.homeType.el, h('div.lp-two', [f.beds.el, f.baths.el]), f.sqft.el]),
  ], { err, fn: async () => {
    const r = F.homeInput(read());
    if (showErrors(f, r.errors)) return false;
    await commit(a, r.body);
    return true;
  } });
}

// ── The costs ──────────────────────────────────────────────────────

function feeRow(fee, n, { onChange, onRemove }) {
  const id = `fee-${n}`;
  const err = smallErr();
  const label = h('input', { type: 'text', id: `f-${id}`, name: id, maxLength: 40, placeholder: 'Trash, parking, pet rent', value: fee.label || '', autocomplete: 'off' });
  const amount = h('input', { type: 'text', id: `f-${id}-amount`, inputMode: 'decimal', autocomplete: 'off', placeholder: '0', value: moneyText(fee.cents) });
  const cadence = h('select', { id: `f-${id}-cadence` }, [['MONTHLY', 'Each month'], ['ONE_TIME', 'One time']].map(([k, w]) => h('option', { value: k, selected: fee.cadence === k }, w)));
  const required = h('input', { type: 'checkbox', checked: fee.required !== false });
  const refundable = h('input', { type: 'checkbox', checked: Boolean(fee.refundable) });
  const row = h('fieldset.ly-fee', [
    h('legend.ly-sr', `Fee ${n}`),
    h('label.b-field', { htmlFor: label.id }, [h('span.b-label', 'Fee'), label]),
    h('div.lp-two', [
      h('label.b-field.ly-money', { htmlFor: amount.id }, [h('span.b-label', 'Amount'), h('span.lp-money-in', [h('span.ly-dollar', { 'aria-hidden': 'true' }, '$'), amount])]),
      h('label.b-field', { htmlFor: cadence.id }, [h('span.b-label', 'How often'), cadence]),
    ]),
    h('div.ly-ticks', [h('label', [required, 'Everyone pays it']), h('label', [refundable, 'Refundable']), inline('Remove', `${id}-remove`, () => onRemove(entry))]),
    err,
  ]);
  row.addEventListener('change', () => { err.textContent = ''; onChange(); });
  const entry = { el: row, label, read: () => ({ label: label.value, amount: amount.value, cadence: cadence.value, required: required.checked, refundable: refundable.checked }), setError: (m) => { err.textContent = m || ''; } };
  return entry;
}

export function costsStep(a) {
  const v = a.values;
  const extras = Boolean(a.options);
  const err = errLine();
  const today = todayYmd(a.now());
  const f = {
    rent: money({ label: 'Monthly rent', name: 'rent', cents: v.rentCents }),
    deposit: money({ label: 'Security deposit', name: 'deposit', cents: v.depositCents, optional: true }),
    availableOn: field({ label: 'Available from', name: 'available', type: 'date', value: v.availableOn ? String(v.availableOn).slice(0, 10) : '' }),
    lease: select({ label: 'Lease', name: 'lease', options: (F.LEASES.includes(v.leaseMonths) || !v.leaseMonths ? F.LEASES : [...F.LEASES, v.leaseMonths].sort((x, y) => x - y)).map((n) => [n, n === 1 ? '1 month' : `${n} months`]), value: v.leaseMonths || 12 }),
    pets: select({ label: 'Pets', name: 'pets', options: F.PETS, value: v.pets || 'ASK' }),
  };
  const now = inline('It’s available now', 'available-now', () => { f.availableOn.input.value = today; f.availableOn.setError(''); keep(); });
  let rows = [];
  let made = 0;
  const list = h('div.ly-fees');
  const add = button('Add a fee', { kind: 'sec', key: 'add-fee', onClick: () => { put({ cadence: 'MONTHLY', required: true }).label.focus(); } });
  const put = (fee) => {
    made += 1;
    const r = feeRow(fee, made, { onChange: () => keep(), onRemove: (x) => { rows = rows.filter((y) => y !== x); x.el.remove(); add.hidden = false; keep(); } });
    rows.push(r);
    list.append(r.el);
    add.hidden = rows.length >= F.MAX_FEES;
    return r;
  };
  for (const fee of v.fees || []) put(fee);
  const utilities = extras && a.options.utilities.length ? pickMany({ groups: a.options.utilities, value: v.utilitiesIncluded, name: 'utility', onChange: () => keep() }) : null;
  const read = () => F.costsInput({
    rent: f.rent.input.value, deposit: f.deposit.input.value, availableOn: f.availableOn.value, leaseMonths: f.lease.input.value, pets: f.pets.input.value,
    utilities: utilities ? utilities.value() : [], fees: rows.map((r) => r.read()),
  }, extras);
  const keep = () => autosave(a, read().valid);
  for (const x of Object.values(f)) x.input.addEventListener('change', () => { x.setError(''); keep(); });

  return step(a, 'costs', [
    h('h1.b-h1', 'What does it cost?'),
    h('p.b-sub', 'Renters see every cost before they apply.'),
    h('div.lp-form', [
      f.rent.el, f.deposit.el,
      h('div', [f.availableOn.el, now]),
      h('div.lp-two', [f.lease.el, f.pets.el]),
      extras ? h('div.ly-block', [h('h2.lp-h2', 'Fees beside the rent'), h('p.b-small', 'Trash, parking, a move-in fee. Leave it empty if there are none.'), list, add]) : null,
      utilities ? h('div.ly-block', [h('h2.lp-h2', 'Included in the rent'), utilities.el]) : null,
    ]),
  ], { err, fn: async () => {
    const r = read();
    rows.forEach((x, n) => x.setError((r.errors.fees || [])[n]));
    if (showErrors(f, r.errors)) return false;
    if (r.errors.fees) { rows[r.errors.fees.findIndex(Boolean)].label.focus(); return false; }
    await commit(a, r.body);
    return true;
  } });
}

// ── The photos ─────────────────────────────────────────────────────

/** A picture of a saved photo: this phone's own copy when it just went up, else the server's. */
function photoImg(a, url, alt) {
  const img = h('img', { src: a.localPhotos.get(url) || F.photoSrc(a.draft.listing, url, a.apiBase), alt, loading: 'lazy' });
  img.addEventListener('error', () => img.replaceWith(h('span.ly-nopic', { role: 'img', 'aria-label': `${alt}, saved` }, [icon('home', 'ly-home')])), { once: true });
  return img;
}

export function photosStep(a) {
  const err = errLine('photos');
  const note = h('p.b-small', { role: 'status', hidden: true });
  const grid = h('div.ly-photos');
  // The ones on their way or that didn't make it: { file, src, why }.
  const queue = a.photoQueue;
  const saved = () => a.draft.listing.photos || [];
  const picker = h('input', { type: 'file', id: 'f-photos', accept: 'image/jpeg,image/png,image/webp', multiple: true, class: 'ly-sr', 'aria-label': 'Choose photos' });
  const add = h('button.lp-addphoto', { type: 'button', dataset: { key: 'add-photos' }, onClick: () => picker.click() }, [icon('camera'), h('span', [h('b', 'Add photos'), h('small', `Up to ${F.MAX_PHOTOS}. The first one is your cover.`)])]);
  let moving = false;

  async function arrange(photos, words) {
    if (moving || a.uploading) return;
    moving = true;
    err.textContent = '';
    draw();
    try {
      const l = await a.listings.setPhotos(a.draft.listing.id, photos);
      a.draft.take(l);
      a.toast(words);
    } catch (ex) { if (!a.toProve(ex)) err.textContent = friendly(ex); } finally { moving = false; draw(); }
  }

  function draw() {
    if (!view) return;
    const busy = moving || Boolean(a.uploading);
    clear(grid);
    saved().forEach((url, i, all) => grid.append(h('figure.ly-photo', [
      photoImg(a, url, `Photo ${i + 1}`),
      i === 0 ? h('figcaption', 'Cover') : null,
      h('div.ly-photo-do', [
        i > 0 ? h('button', { type: 'button', disabled: busy, 'aria-label': `Make photo ${i + 1} the cover`, onClick: () => arrange([url, ...all.filter((x) => x !== url)], 'That’s the cover now.') }, 'Make cover') : null,
        h('button', { type: 'button', disabled: busy, 'aria-label': `Remove photo ${i + 1}`, onClick: () => arrange(all.filter((x) => x !== url), 'Photo removed.') }, 'Remove'),
      ]),
    ])));
    queue.forEach((q) => grid.append(h('figure.ly-photo', { class: q.why ? 'bad' : 'wait' }, [
      h('img', { src: q.src, alt: q.file.name }),
      h('figcaption', q.why ? 'Didn’t upload' : 'Uploading…'),
      q.why ? h('p.ly-why', q.why) : null,
      q.why ? h('div.ly-photo-do', [
        h('button', { type: 'button', dataset: { key: 'photo-again' }, onClick: () => { q.why = null; send(); } }, 'Try again'),
        h('button', { type: 'button', onClick: () => { queue.splice(queue.indexOf(q), 1); URL.revokeObjectURL(q.src); draw(); } }, 'Leave out'),
      ]) : null,
    ])));
    const waiting = queue.some((q) => !q.why);
    view.go.disabled = waiting;
    view.go.textContent = waiting ? 'Uploading photos…' : saved().length ? 'Continue' : 'Add photos later';
    add.hidden = saved().length + queue.length >= F.MAX_PHOTOS;
  }

  /** One at a time, each on its own: one that fails is said, the rest still go. */
  function send() {
    draw();
    if (a.uploading) return;
    a.uploading = (async () => {
      for (let q; (q = queue.find((x) => !x.why)); ) {
        try {
          const before = new Set(saved());
          const l = await a.listings.addPhoto(a.draft.listing.id, await preparePhoto(q.file));
          a.draft.take(l);
          const url = saved().find((x) => !before.has(x));
          if (url) a.localPhotos.set(url, q.src);
          queue.splice(queue.indexOf(q), 1);
        } catch (ex) {
          q.why = friendly(ex);
          if (a.toProve(ex)) break;
        }
        a.photosChanged();
      }
    })().finally(() => { a.uploading = null; a.photosChanged(); });
  }

  picker.addEventListener('change', () => {
    const { take, dropped } = splitToLimit(picker.files, saved().length + queue.length, F.MAX_PHOTOS);
    for (const file of take) queue.push({ file, src: URL.createObjectURL(file), why: null });
    note.hidden = !dropped;
    note.textContent = dropped ? `Up to ${F.MAX_PHOTOS} photos. ${dropped} not added.` : '';
    picker.value = '';
    send();
  });

  let view = null;
  view = step(a, 'photos', [
    h('h1.b-h1', 'Add photos.'),
    h('p.b-sub', 'Front of the home first, then the rooms. You need one to publish.'),
    h('div.ly-photos-in', [add, picker, note, grid]),
  ], { err, fn: async () => true });
  a.photosChanged = draw;
  a.onLeave(() => { a.photosChanged = () => {}; });
  draw();
  return view;
}

// ── What it has, and the description ───────────────────────────────

export function amenitiesStep(a) {
  const err = errLine();
  const picks = pickMany({ groups: a.options.amenities, value: a.values.amenities, name: 'amenity', onChange: (keys) => autosave(a, { amenities: keys }) });
  return step(a, 'amenities', [
    h('h1.b-h1', 'What does it have?'),
    h('p.b-sub', 'Tap everything that’s there. Skip what isn’t.'),
    picks.el,
  ], { err, fn: () => commit(a, { amenities: picks.value() }).then(() => true) });
}

export function aboutStep(a) {
  const err = errLine();
  const text = field({ label: 'Description', name: 'description', type: 'textarea', value: a.aboutTyped ?? a.values.description ?? '', maxlength: F.DESCRIPTION_MAX, placeholder: 'Example: Brick home on a quiet street. New floors, central heat and air, washer and dryer hookups, fenced backyard.', hint: 'Describe the home, not who should live there. Leave out phone numbers and links: renters message you through NOHM.' });
  text.input.rows = 8;
  text.input.addEventListener('input', () => { a.aboutTyped = text.value; text.setError(''); });
  text.input.addEventListener('change', () => {
    const r = F.descriptionInput(text.value);
    if (!r.ok || a.live) return;
    commit(a, r.body, { quiet: true }).catch((ex) => { if (ex.status === 400) text.setError(ex.message); });
  });
  return step(a, 'about', [
    h('h1.b-h1', 'Describe it.'),
    h('p.b-sub', 'A few honest lines: rooms, updates, yard, parking.'),
    h('div.lp-form', [text.el]),
  ], { err, fn: async () => {
    const r = F.descriptionInput(text.value);
    if (showErrors({ description: text }, r.errors)) return false;
    try { await commit(a, r.body); } catch (ex) {
      if (ex.status !== 400) throw ex;
      return !showErrors({ description: text }, { description: ex.message });
    }
    a.aboutTyped = null;
    return true;
  } });
}

// ── Who can apply ──────────────────────────────────────────────────

const sections = (list) => h('dl.ly-rules', (list || []).flatMap((s) => [h('dt', s.title), ...(s.lines || []).map((t) => h('dd', t))]));

function ownForm(a, c) {
  const base = (c.current && c.current.requirements) || c.recommended.requirements;
  const v = formOf(base);
  const pick = (label, name, key) => select({ label, name, options: choicesWith(key, v[name] === '' ? '' : v[name]), value: String(v[name] ?? '') });
  const tick = (words, on) => { const input = h('input', { type: 'checkbox', checked: Boolean(on) }); return { el: h('label.ly-tick', [input, h('span', words)]), input }; };
  const f = {
    income: pick('Income before taxes', 'income', 'income'),
    credit: field({ label: 'Lowest credit score (optional)', name: 'credit', inputmode: 'numeric', value: String(v.credit), autocomplete: 'off', placeholder: 'None', maxlength: 3 }),
    months: pick('Rental history', 'months', 'months'),
    evictions: pick('Past eviction judgments', 'evictions', 'years'),
    people: pick('Most people living there', 'people', 'people'),
  };
  const guarantor = tick('Accept a guarantor', v.guarantor);
  const reference = tick('Ask for a past landlord’s reference', v.reference);
  const kinds = c.convictionCategories || [];
  const convictions = kinds.map((k) => ({ key: k.key, ...tick(k.label, v.convictions.includes(k.key)) }));
  const years = select({ label: 'How far back', name: 'convictionYears', options: choicesWith('years', v.convictionYears).filter(([k]) => k), value: String(v.convictionYears) });
  const other = field({ label: 'Anything else (one a line, optional)', name: 'other', type: 'textarea', value: v.other, placeholder: 'No smoking inside' });
  return {
    el: h('div.lp-form', [
      f.income.el, f.credit.el, f.months.el, f.evictions.el, f.people.el, guarantor.el, reference.el,
      kinds.length ? h('details.ly-more', { open: v.convictions.length > 0 }, [h('summary', 'Convictions you consider'), h('p.b-small', 'Tick none to leave criminal history out. Each one is reviewed on its own facts.'), ...convictions.map((x) => x.el), years.el]) : null,
      other.el,
    ]),
    read() {
      const r = requirementsFrom(base, {
        income: f.income.input.value, credit: f.credit.value, months: f.months.input.value, evictions: f.evictions.input.value, people: f.people.input.value,
        guarantor: guarantor.input.checked, reference: reference.input.checked, convictions: convictions.filter((x) => x.input.checked).map((x) => x.key), convictionYears: years.input.value, other: other.value,
      });
      f.credit.setError(r.ok ? '' : r.error);
      if (!r.ok) f.credit.input.focus();
      return r;
    },
  };
}

export function rentersStep(a) {
  const c = a.criteria;
  const err = errLine();
  let method = (c.current && c.current.method) || 'NOHM_RECOMMENDED';
  let notice = null;
  let own = null;
  const body = h('div');
  const noticeBox = h('div');
  const agree = h('input', { type: 'checkbox', id: 'f-notice' });
  const pick = (k, title, line) => [k, h('button.b-choice', { type: 'button', dataset: { key: `method-${k}` } }, [h('span', [h('b', title), h('small', line)])])];
  const choices = h('div.b-choices', { 'aria-label': 'Who can apply' });
  radios(choices, [
    pick('NOHM_RECOMMENDED', 'NOHM Recommended', 'A fair, written set of requirements, ready to use.'),
    pick('CUSTOM', 'My own requirements', 'Start from the same set and change what you need.'),
  ], method, (k) => { method = k; draw(); });

  function draw() {
    if (method === 'CUSTOM') {
      own = own || ownForm(a, c);
      clear(body).append(own.el);
    } else clear(body).append(h('details.ly-more', { open: true }, [h('summary', 'What renters see'), sections(c.recommended.sections)]));
  }
  async function loadNotice() {
    clear(noticeBox);
    if (c.noticeAcknowledged) return;
    try {
      notice = (await a.listings.notice()).notice;
      noticeBox.append(
        h('h2.lp-h2', 'Before renters apply'),
        h('details.ly-more', { dataset: { key: 'notice' } }, [h('summary', notice.title), ...notice.sections.flatMap((s) => [h('h3', s.title), h('p', s.body)])]),
        h('label.b-check', { htmlFor: 'f-notice' }, [agree, h('span', notice.acknowledgment)]),
      );
    } catch (ex) { err.textContent = friendly(ex); }
  }
  draw();
  loadNotice();

  return step(a, 'renters', [
    h('h1.b-h1', 'Who can apply?'),
    h('p.b-sub', 'Renters read this before they apply. Use the same rules for everyone.'),
    choices, body, noticeBox,
  ], { err, fn: async () => {
    const r = method === 'CUSTOM' ? own.read() : { ok: true };
    if (!r.ok) return false;
    if (!c.noticeAcknowledged) {
      if (!notice) await loadNotice();
      if (!notice) return false;
      if (!agree.checked) { err.textContent = 'Read the notice and tick the box to go on.'; agree.focus(); return false; }
      try { await a.listings.acknowledge(notice.version); } catch (ex) {
        if (ex.code === 'NOTICE_CHANGED') { agree.checked = false; await loadNotice(); }
        throw ex;
      }
      c.noticeAcknowledged = true;
    }
    try {
      const next = await a.listings.saveCriteria(a.rental.id, method === 'CUSTOM' ? { method, requirements: r.requirements } : { method });
      a.criteria = { ...c, ...next };
    } catch (ex) {
      const why = ex.body && Array.isArray(ex.body.errors) ? ex.body.errors.map((e) => (typeof e === 'string' ? e : e.message)).filter(Boolean) : [];
      if (why.length) { err.textContent = why.join(' '); return false; }
      throw ex;
    }
    return true;
  } });
}

// ── The preview ────────────────────────────────────────────────────

export function previewStep(a) {
  const l = a.draft.values; // what's saved, never what is only offered
  const err = errLine();
  const agree = h('input', { type: 'checkbox', id: 'f-authority' });
  const left = F.missing(l, { criteria: a.criteria });
  const edit = (k) => inline('Edit', `edit-${k}`, () => a.openStep(k));
  const block = (k, title, content) => h('section.ly-sec', [h('div.ly-sec-head', [h('h2.ly-h2', title), a.steps.some(([s]) => s === k) ? edit(k) : null]), ...content]);
  const { rows, totals } = F.costRows(l);
  const photos = l.photos || [];
  const amenities = a.options ? F.labelsOf(a.options.amenities, l.amenities) : [];
  const utilities = a.options ? F.labelsOf(a.options.utilities, l.utilitiesIncluded) : [];
  const where = [a.rental.city, a.rental.state].filter(Boolean).join(', ');

  const body = [
    h('h1.b-h1', a.live ? 'Your listing.' : 'Look it over.'),
    h('p.b-sub', 'This is what renters see.'),
    left.length ? h('div.ly-left', { dataset: { key: 'missing' } }, [h('b', 'Before you publish'), h('ul', left.map((m) => h('li', [inline(m.text, `fix-${m.step}`, () => a.openStep(m.step))])))]) : null,
    h('article.ly-preview', [
      photos.length ? h('div.ly-strip', photos.map((u, i) => h('div', [photoImg(a, u, `Photo ${i + 1} of ${photos.length}`)]))) : null,
      h('div.ly-pad', [
        h('p.ly-rent', [dollars(l.rentCents), h('small', ' a month')]),
        h('p.ly-addr', [streetOf(a.rental), h('br'), where]),
        block('home', 'The home', [h('p', [F.homeTypeWords(l.homeType), F.factsLine(l)].filter(Boolean).join(' · '))]),
        block('costs', 'Costs', [
          h('dl.ly-costs', rows.flatMap(([k, v]) => [h('dt', k), h('dd', v)])),
          totals.length ? h('dl.ly-costs.ly-totals', totals.flatMap(([k, v]) => [h('dt', k), h('dd', v)])) : null,
          utilities.length ? h('p', `Included: ${utilities.join(', ')}`) : null,
          h('p', [F.availableWords(l.availableOn, todayYmd(a.now())), l.leaseMonths ? F.leaseWords(l.leaseMonths) : null, F.petWords(l.pets) === 'Ask me' ? 'Ask about pets' : F.petWords(l.pets)].filter(Boolean).join(' · ')),
        ].filter(Boolean)),
        block('photos', 'Photos', [h('p', photos.length === 1 ? '1 photo' : `${photos.length} photos`)]),
        a.options ? block('amenities', 'What it has', [h('p', amenities.join(', ') || 'Nothing added')]) : null,
        block('about', 'Description', [h('p.ly-desc', String(l.description || '').trim() || 'Nothing added')]),
        a.criteria ? block('renters', 'Who can apply', [h('details.ly-more', [h('summary', a.criteria.current ? a.criteria.current.methodLabel || 'Your requirements' : 'NOHM Recommended'), sections((a.criteria.current || a.criteria.recommended).sections)])]) : null,
      ]),
    ]),
    a.live ? null : h('label.b-check', { htmlFor: 'f-authority' }, [agree, h('span', ['I own this home or have the owner’s permission to list it, what’s here is true, and I agree to the ', h('a', { href: '/terms/#c-7', target: '_blank', rel: 'noopener' }, 'Terms'), '.'])]),
  ];
  if (a.live) return step(a, 'preview', body, { err, next: 'Done', fn: async () => { a.show('share'); return false; } });
  return step(a, 'preview', body, { err, next: a.draft.listing.status === 'PAUSED' ? 'Publish again' : 'Publish my listing', busy: 'Publishing…', disabled: left.length > 0, fn: async () => {
    if (!agree.checked) { err.textContent = 'Tick the box to say you may list this home and agree to the Terms.'; agree.focus(); return false; }
    await a.publish();
    return false;
  } });
}
