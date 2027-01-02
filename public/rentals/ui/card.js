// One rental in the results: its photos, "$1,550/mo", the facts, the
// address, Share, and Apply (the listing's apply page on the NOHM
// server) beside Message (its page here, at Contact). Elements and
// textContent only.

import { h } from '../../nohm/dom.js';
import { applyHref, availableLine, factsLine, placeLine, rentLine, shareTarget, streetLine, withFeesLine } from '../lib/listing.js';
import { EXAMPLE_NAME, EXAMPLE_TAG } from '../lib/examples.js';
import { listingHref } from '../lib/search.js';
import { carousel, shareButton } from './parts.js';

/** The card for [l], a listing from GET /listings/public. */
export function rentalCard(l, { origin = location.origin } = {}) {
  const page = listingHref(l.slug);
  const street = streetLine(l);
  const place = placeLine(l);
  const name = street || place;
  const apply = applyHref(l);
  // The photos are their own element (their arrows are buttons, never
  // inside a link); the card's link is the address, its title.
  return h('article.r-card', { dataset: { slug: l.slug } }, [
    h('div.r-card-photos', [carousel(l.photos, name)]),
    h('div.r-card-body', [
      h('div.r-card-top', [
        h('p.r-rent', rentLine(l)),
        shareButton(shareTarget(l, origin), name),
      ]),
      withFeesLine(l) ? h('p.r-avail', withFeesLine(l)) : null,
      factsLine(l) ? h('p.r-facts', factsLine(l)) : null,
      h('h2.r-card-title', [
        h('a.r-card-link.r-addr', { href: page }, [street ? h('span.r-street', street) : null, h('span.r-place', place)]),
      ]),
      availableLine(l) ? h('p.r-avail', availableLine(l)) : null,
      h('div.r-card-actions', [
        apply ? h('a.r-btn', { href: apply, 'aria-label': `Apply for ${name}` }, 'Apply') : null,
        h(apply ? 'a.r-btn.sec' : 'a.r-btn', { href: `${page}#contact`, 'aria-label': `Message the landlord of ${name}` }, 'Message'),
      ]),
    ]),
  ]);
}

/** An example home's card: marked on its photo and in its name; nothing to apply for, message or share. */
export function exampleCard(l) {
  const page = listingHref(l.slug);
  return h('article.r-card.r-card--example', { dataset: { example: l.slug } }, [
    h('div.r-card-photos', [carousel(l.photos, EXAMPLE_NAME), h('span.r-example-tag', EXAMPLE_TAG)]),
    h('div.r-card-body', [
      h('p.r-rent', rentLine(l)),
      h('p.r-facts', factsLine(l)),
      h('h3.r-card-title', [h('a.r-card-link.r-addr', { href: page }, [h('span.r-street', EXAMPLE_NAME)])]),
      h('p.r-avail', 'Not a real rental'),
      h('div.r-card-actions.r-card-actions--one', [h('a.r-btn.sec', { href: page }, 'See the example')]),
    ]),
  ]);
}
