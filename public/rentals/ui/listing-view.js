// One rental's page on nohm.app (/rentals/?l=<slug>): photos, the price
// and facts, Share and Copy link (the server's short link when it gives
// one), a sticky tab bar (Overview, Highlights, Contact, About, Costs &
// Fees, Amenities, Requirements when the landlord has published them,
// Location: its map loads on a tap), the Contact form (an inquiry to
// the landlord through NOHM, or a request for the application), and on
// phones a bar pinned to the bottom with Request to Apply and Send
// Message. Everything shown is the listing's own public data from the
// server (GET /listings/public/:slug). Elements and textContent only.

import { append, h, clear } from '../../nohm/dom.js';
import { humanCheck } from '../../nohm/human.js';
import { addFormTrap } from '../../nohm/form-traps.js';
import {
  amenityGroups, APPLY_TEXT_NOTE, applyHref, availableLine, CONTACT_FOR_DETAILS, contactBody, contactError, contactOutcome, contactProblems, costGroups,
  defaultMessage, factsLine, featureGroups, fullAddress, highlights, listingHead, mapPoint, needsOptions, placeLine, PRIVACY_NOTE, readOptions, rentLine, requirements,
  shareTarget, streetLine, withFeesLine,
} from '../lib/listing.js';
import { EXAMPLE_NAME, EXAMPLE_NO_ADDRESS, EXAMPLE_NO_CONTACT, EXAMPLE_NOTICE, EXAMPLE_TAG, isExample, LIST_YOURS } from '../lib/examples.js';
import { setHead } from './head.js';
import { carousel, copyButton, icon, ICONS, shareButton } from './parts.js';

const TABS = [
  ['overview', 'Overview'],
  ['highlights', 'Highlights'],
  ['contact', 'Contact'],
  ['about', 'About'],
  ['costs', 'Costs & Fees'],
  ['amenities', 'Amenities'],
  ['requirements', 'Requirements'],
  ['location', 'Location'],
];

/** The link back to the results they came from, at the same place (the plain search when there are none). */
function backLink(memory, cls, children) {
  const from = memory.last();
  return h(`a.${cls}`, { href: from ? from.href : '/rentals/', onClick: () => from && memory.resume(from.key) }, children);
}

/** The options' words, or none when the server has none or is slow: a key then reads as itself. */
function optionsFor(l, api) {
  if (!needsOptions(l)) return Promise.resolve(readOptions(null));
  return Promise.race([api.options().catch(() => null), new Promise((ok) => setTimeout(ok, 2500))]).then(readOptions);
}

function section(id, title, children) {
  return h('section.r-sec', { id, 'aria-labelledby': `${id}-h` }, [h('h2.r-h2', { id: `${id}-h` }, title), ...children]);
}

export async function listingView(root, api, slug, webConfig, memory) {
  clear(root).append(h('p.r-status', { role: 'status' }, 'Loading…'));
  let l;
  try {
    l = await api.listing(slug);
  } catch (e) {
    // Not live (or not reachable): never indexed as this page.
    setHead(listingHead(slug, 'Rentals | NOHM', false, location.origin));
    clear(root).append(
      h('div.r-empty.r-gone', [
        h('h1.r-h1', e && e.status === 404 ? 'This rental is no longer listed.' : 'Can’t reach NOHM right now.'),
        h('p.r-note', e && e.status === 404 ? 'It may have just been rented.' : 'Check your connection and try again.'),
        backLink(memory, 'r-btn', 'Find a rental'),
      ]),
    );
    return;
  }
  const options = await optionsFor(l, api);
  const street = streetLine(l);
  const place = placeLine(l);
  const name = street || place;
  const link = shareTarget(l, location.origin);
  const applyUrl = applyHref(l);
  // An example home (lib/examples.js): this page says so first, offers
  // nothing to apply for or message, and is never indexed.
  const example = isExample(l);
  const listYours = () => h('a.r-btn', { href: LIST_YOURS.href }, LIST_YOURS.text);
  setHead(example
    ? listingHead(l.slug, `${EXAMPLE_NAME} · ${rentLine(l)} | NOHM Rentals`, false, location.origin)
    : listingHead(l.slug, `${name} · ${rentLine(l)} | NOHM Rentals`, true, location.origin));

  // ── Overview ──────────────────────────────────────────────
  const overview = h('section.r-overview', { id: 'overview', 'aria-label': 'Overview' }, [
    h('div.r-ov-main', [
      h('p.r-rent.r-rent-big', rentLine(l)),
      withFeesLine(l) ? h('p.r-avail', withFeesLine(l)) : null,
      factsLine(l) ? h('p.r-facts', factsLine(l)) : null,
      h('h1.r-addr-h', [street ? h('span.r-street', street) : null, h('span.r-place', place)]),
      availableLine(l) ? h('p.r-avail', availableLine(l)) : null,
    ]),
    h('div.r-ov-actions', example ? [listYours()] : [
      shareButton(link, name),
      copyButton(link),
      applyUrl ? h('a.r-btn', { href: applyUrl }, 'Request to Apply') : null,
      h(applyUrl ? 'a.r-btn.sec' : 'a.r-btn', { href: '#contact' }, 'Send Message'),
    ]),
  ]);

  const asks = example ? null : requirements(l);
  const shown = TABS.filter(([id]) => id !== 'requirements' || asks);

  // ── Tabs ──────────────────────────────────────────────────
  const tabs = h('nav.r-tabs', { 'aria-label': 'On this page' }, [
    h('div.r-tabs-in', shown.map(([id, label]) => h('a', { href: `#${id}`, dataset: { tab: id } }, label))),
  ]);

  // ── Highlights ────────────────────────────────────────────
  const chips = highlights(l);
  const highlightsSec = section('highlights', 'Highlights', [
    chips.length ? h('ul.r-chips', chips.map((c) => h('li', c))) : h('p.r-note', 'Contact for details.'),
  ]);

  // ── Contact ───────────────────────────────────────────────
  const contactSec = section('contact', 'Contact', example
    ? [h('p.r-note', EXAMPLE_NO_CONTACT), h('p.r-note', [h('span', 'Own a rental? '), h('a', { href: LIST_YOURS.href }, LIST_YOURS.text), h('span', ' and renters message you here.')])]
    : [contactForm(l, api, webConfig)]);

  // ── About ─────────────────────────────────────────────────
  const desc = String(l.description || '').trim();
  const aboutText = h('p.r-about', desc || 'The landlord hasn’t written about this rental yet. Contact for details.');
  const aboutKids = [aboutText];
  if (desc.length > 420) {
    aboutText.classList.add('clamped');
    const more = h('button.r-link', { type: 'button', 'aria-expanded': 'false', onClick: () => {
      const open = aboutText.classList.toggle('clamped') === false;
      more.textContent = open ? 'View less' : 'View more';
      more.setAttribute('aria-expanded', String(open));
    } }, 'View more');
    aboutKids.push(more);
  }
  const aboutSec = section('about', 'About', aboutKids);

  // ── Costs & Fees ──────────────────────────────────────────
  const costsSec = section('costs', 'Costs & Fees', [
    h('div.r-costgroups', costGroups(l, options).map((g) => [g.title, g.rows.filter((r) => !example || r.value !== CONTACT_FOR_DETAILS)]).filter(([, rows]) => rows.length).map(([title, rows]) => h('div', [
      h('h3.r-h3', title),
      h('dl.r-costs', rows.flatMap((r) => [h('dt', { class: r.total ? 'total' : '' }, r.label), h('dd', { class: r.total ? 'total' : '' }, [h('span', r.value), r.note ? h('small', r.note) : null])])),
    ]))),
  ]);

  // ── Amenities & Features ──────────────────────────────────
  const groups = [...amenityGroups(l, options), ...featureGroups(l)];
  const amenitiesSec = section('amenities', 'Amenities & Features', [
    groups.length
      ? h('div.r-groups', groups.map((g) => h('div.r-group', [h('h3.r-h3', g.title), h('ul', g.items.map((i) => h('li', i)))])))
      : h('p.r-note', 'Contact for details.'),
  ]);

  // ── Requirements ──────────────────────────────────────────
  // The landlord's own, in the server's words; read before applying, with no account.
  const requirementsSec = asks ? section('requirements', 'What the landlord asks for', [
    asks.method ? h('p.r-note', asks.method) : null,
    h('div.r-groups', asks.sections.map((s) => h('div.r-group', [h('h3.r-h3', s.title), h('ul', s.lines.map((x) => h('li', x)))]))),
    ...asks.footer.map((x) => h('p.r-fine', x)),
  ]) : null;

  // ── Location ──────────────────────────────────────────────
  const point = mapPoint(l);
  const mapHost = h('div.r-mapbox.r-mapbox-one', { hidden: true });
  const mapBtn = h('button.r-btn.sec.r-map-btn', { type: 'button', onClick: openMap }, [icon(ICONS.map, 18), h('span', 'Show map')]);
  const locationSec = section('location', 'Location', [
    example ? h('p.r-note', EXAMPLE_NO_ADDRESS) : h('p.r-loc', [icon(ICONS.pin, 18), h('span', fullAddress(l))]),
    point ? mapBtn : null,
    point ? mapHost : null,
  ]);
  async function openMap() {
    mapBtn.remove();
    mapHost.hidden = false;
    try {
      const { showMap } = await import('./map.js');
      await showMap(mapHost, [{ at: point, label: name }], { zoom: 16 });
    } catch {
      mapHost.replaceChildren(h('p.r-note', 'The map isn’t available right now.'));
    }
  }

  // ── Phone bar ─────────────────────────────────────────────
  const dock = h('div.r-dock', example ? [listYours()] : [
    applyUrl ? h('a.r-btn', { href: applyUrl }, 'Request to Apply') : null,
    h(applyUrl ? 'a.r-btn.sec' : 'a.r-btn', { href: '#contact' }, 'Send Message'),
  ]);

  // dom.js append: the element's own writes a skipped (null) part as "null".
  append(clear(root), [
    backLink(memory, 'r-back', [icon(ICONS.back, 16), h('span', 'Rentals')]),
    example ? h('p.r-example-notice', { role: 'note' }, [h('b', EXAMPLE_TAG), h('span', EXAMPLE_NOTICE)]) : null,
    h('div.r-gallery', [carousel(l.photos, name, { eager: true }), example ? h('span.r-example-tag', EXAMPLE_TAG) : null]),
    overview,
    tabs,
    h('div.r-sections', [highlightsSec, contactSec, aboutSec, costsSec, amenitiesSec, requirementsSec, locationSec]),
    example ? null : h('p.r-eho', 'Equal Housing Opportunity. This rental is offered without regard to race, color, religion, sex, disability, familial status, national origin, or any other status protected by law.'),
    dock,
  ]);
  document.body.classList.add('r-has-dock');

  // The tab for the section in view.
  const links = [...tabs.querySelectorAll('a')];
  const ids = shown.map(([id]) => id);
  const mark = () => {
    let current = ids[0];
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el && el.getBoundingClientRect().top < 140) current = id;
    }
    for (const a of links) {
      if (a.dataset.tab === current) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    }
  };
  window.addEventListener('scroll', () => window.requestAnimationFrame(mark), { passive: true });
  mark();
  if (location.hash && document.getElementById(location.hash.slice(1))) {
    document.getElementById(location.hash.slice(1)).scrollIntoView();
  }
}

/** The Contact form: to the landlord through NOHM (POST /listings/public/:slug/inquire). */
function contactForm(l, api, webConfig) {
  const f = {};
  const err = {};
  const field = (name, label, attrs = {}, tag = 'input') => {
    const input = h(tag, { id: `c-${name}`, name, ...attrs });
    err[name] = h('span.r-err', { id: `c-${name}-err`, role: 'alert' });
    input.setAttribute('aria-describedby', `c-${name}-err`);
    f[name] = input;
    return h('label.r-field', { htmlFor: `c-${name}` }, [h('span.r-label', label), input, err[name]]);
  };
  const today = new Date();
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const yes = h('input', { type: 'radio', name: 'requestApplication', value: 'yes' });
  const no = h('input', { type: 'radio', name: 'requestApplication', value: 'no', checked: true });
  const textNote = h('p.r-fine.r-consent', { hidden: true }, APPLY_TEXT_NOTE);
  const human = humanCheck(webConfig);
  const formErr = h('p.r-err.r-form-err', { role: 'alert' });
  const send = h('button.r-btn', { type: 'submit' }, 'Send Message');
  const done = h('div.r-done', { hidden: true, role: 'status' });

  const choice = h('fieldset.r-choice', [
    h('legend.r-label', 'Request an application'),
    h('label', [yes, h('span', 'Yes')]),
    h('label', [no, h('span', 'Not now')]),
  ]);
  const applyElsewhere = h('p.r-fine', { hidden: true }, 'To apply, tap Request to Apply.');
  // Applying from this form needs the "I'm human" check; a server without
  // it takes questions only, so the choice isn't offered.
  webConfig().then((cfg) => {
    if (cfg.turnstileSiteKey) return;
    no.checked = true;
    choice.hidden = true;
    applyElsewhere.hidden = false;
    onChoice();
  });
  const onChoice = () => {
    textNote.hidden = !yes.checked;
    send.textContent = yes.checked ? 'Send and Apply' : 'Send Message';
  };
  yes.addEventListener('change', onChoice);
  no.addEventListener('change', onChoice);

  const form = h('form.r-contact', { noValidate: true, onSubmit: submit }, [
    h('div.r-row', [
      field('firstName', 'First name', { autocomplete: 'given-name', maxLength: 60, required: true }),
      field('lastName', 'Last name', { autocomplete: 'family-name', maxLength: 60, required: true }),
    ]),
    h('div.r-row', [
      field('email', 'Email', { type: 'email', autocomplete: 'email', maxLength: 200 }),
      field('phone', 'Phone', { type: 'tel', autocomplete: 'tel', inputMode: 'tel', maxLength: 20 }),
    ]),
    field('moveIn', 'Move-in date', { type: 'date', min: ymd(today) }),
    field('message', 'Message', { rows: 4, maxLength: 2000, value: defaultMessage(l) }, 'textarea'),
    choice,
    applyElsewhere,
    textNote,
    human.el,
    formErr,
    send,
    h('p.r-fine', PRIVACY_NOTE),
  ]);
  // The spam checks' decoy, timed from when the page shows the form.
  const trap = addFormTrap(form);

  async function submit(e) {
    e.preventDefault();
    const values = {
      firstName: f.firstName.value,
      lastName: f.lastName.value,
      email: f.email.value,
      phone: f.phone.value,
      moveIn: f.moveIn.value,
      message: f.message.value,
      requestApplication: yes.checked,
    };
    const problems = contactProblems(values);
    for (const [k, el] of Object.entries(err)) {
      el.textContent = problems[k] || '';
      f[k].toggleAttribute('aria-invalid', Boolean(problems[k]));
    }
    formErr.textContent = '';
    const first = Object.keys(problems)[0];
    if (first) return f[first].focus();
    if (!human.ready(formErr)) return;
    send.disabled = true;
    send.textContent = 'Sending…';
    try {
      const res = await api.inquire(l.slug, contactBody(values, human.token(), trap.fields()));
      const out = contactOutcome(res, l.url, api.root);
      form.hidden = true;
      append(clear(done), [
        h('p.r-done-title', out.title),
        h('p.r-note', out.text),
        out.href ? h('a.r-btn', { href: out.href }, 'Continue your application') : null,
      ]);
      done.hidden = false;
      done.focus?.();
    } catch (x) {
      // A throwaway email (the spam checks) is said under the email field.
      if (x && x.code === 'BAD_EMAIL' && values.email.trim()) {
        err.email.textContent = x.message;
        f.email.toggleAttribute('aria-invalid', true);
        f.email.focus();
      } else formErr.textContent = contactError(x);
      onChoice();
      send.disabled = false;
    } finally {
      human.reset();
    }
  }

  return h('div.r-contact-wrap', [form, done]);
}
