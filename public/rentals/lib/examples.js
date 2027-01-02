// Example homes: what a rental's page looks like on NOHM, at the links
// they have had since 2026-11 (/rentals/?l=example-ranch). A ZIP with no
// rental says so, then shows them under their own heading (owner,
// 2027-01-02), until a real one is listed there.
//
// They are not rentals, and the page never lets one pass for a rental:
//   - every card and page says "Example", in words;
//   - none has an address, a ZIP, a date it is available or a map point;
//   - none can be applied for or messaged (no Apply, no Contact form, and
//     the server is never asked about one);
//   - none is indexed.
// The photos are stock (public/img/rental-examples/CREDITS.txt), not homes
// on NOHM. Pure rules: no DOM, no network.

/** Every example's slug starts with this; the server never makes one that does. */
export const EXAMPLE_PREFIX = 'example-';

/** Said on every example's photo. */
export const EXAMPLE_TAG = 'Example';
export const EXAMPLE_NAME = 'Example home';
/** On an example's own page. */
export const EXAMPLE_NOTICE = 'This is an example home, not a real rental. It shows how a rental looks on NOHM.';
export const EXAMPLE_NO_CONTACT = 'An example home has no landlord to message and can’t be applied for.';
export const EXAMPLE_NO_ADDRESS = 'An example home has no address.';
/** Over the examples in a ZIP with no rental. */
export const EXAMPLES_TITLE = 'What a rental looks like on NOHM';
export const EXAMPLES_NOTE = 'These are examples, not real rentals. You can’t apply for one.';
/** Where a landlord goes from an example. */
export const LIST_YOURS = { href: '/list-your-rental', text: 'List your rental on NOHM' };

const photos = (name, origin) => [1, 2, 3].map((i) => `${origin}/img/rental-examples/${name}-${i}.jpg`);

// The server's public listing shape (lib/listing.js reads it), with
// `example: true`, no place and no date.
const HOMES = [
  { key: 'brick-house', rentCents: 165000, beds: 3, baths: 2, sqft: 1620, homeType: 'HOUSE', pets: 'CATS_AND_DOGS', leaseMonths: 12,
    description: 'Example: a three-bedroom brick house with a fenced back yard, an open kitchen and a two-car garage. A landlord writes this part in their own words.' },
  { key: 'garage-house', rentCents: 215000, beds: 4, baths: 3, sqft: 2340, homeType: 'HOUSE', pets: 'DOGS', leaseMonths: 12,
    description: 'Example: a four-bedroom house with a big living room, the main bedroom downstairs and a two-car garage. A landlord writes this part in their own words.' },
  { key: 'ranch', rentCents: 149500, beds: 3, baths: 2, sqft: 1480, homeType: 'HOUSE', pets: 'ASK', leaseMonths: 12,
    description: 'Example: a one-story three-bedroom home on a quiet street, with a covered patio and lawn care included. A landlord writes this part in their own words.' },
  { key: 'bungalow', rentCents: 115000, beds: 2, baths: 1, sqft: 960, homeType: 'HOUSE', pets: 'CATS', leaseMonths: 12,
    description: 'Example: a two-bedroom bungalow with a front porch, wood floors and a washer and dryer. A landlord writes this part in their own words.' },
  { key: 'cottage', rentCents: 105000, beds: 2, baths: 1, sqft: 880, homeType: 'HOUSE', pets: 'NONE', leaseMonths: 6,
    description: 'Example: a small two-bedroom cottage with a fenced front yard and lots of light. A landlord writes this part in their own words.' },
  { key: 'apartment', rentCents: 89500, beds: 1, baths: 1, sqft: 720, homeType: 'CONDO', pets: 'CATS', leaseMonths: 12,
    description: 'Example: a one-bedroom apartment with an open kitchen, tall windows and parking. A landlord writes this part in their own words.' },
];

/** The example homes, their photos on [origin] (this site). */
export function examples(origin = 'https://nohm.app') {
  return HOMES.map((e) => ({
    slug: `${EXAMPLE_PREFIX}${e.key}`,
    example: true,
    url: null,
    street: EXAMPLE_NAME,
    unit: null,
    city: null,
    state: null,
    zipCode: null,
    latitude: null,
    longitude: null,
    availableOn: null,
    rentCents: e.rentCents,
    depositCents: e.rentCents,
    beds: e.beds,
    baths: e.baths,
    sqft: e.sqft,
    homeType: e.homeType,
    pets: e.pets,
    leaseMonths: e.leaseMonths,
    description: e.description,
    photos: photos(e.key, origin),
  }));
}

/** Whether a slug, or a listing, is an example home. */
export function isExample(x) {
  if (x && typeof x === 'object') return x.example === true;
  return typeof x === 'string' && x.startsWith(EXAMPLE_PREFIX);
}

/** The example home at [slug], or null. */
export function exampleFor(slug, origin) {
  return isExample(slug) ? examples(origin).find((e) => e.slug === slug) || null : null;
}

/** The examples for a ZIP: all of them, starting at a different one from ZIP to ZIP. */
export function examplesIn(zip, origin) {
  const all = examples(origin);
  const at = (Number(String(zip || '').slice(0, 5)) || 0) % all.length;
  return [...all.slice(at), ...all.slice(0, at)];
}
