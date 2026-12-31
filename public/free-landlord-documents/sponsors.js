// The ad space on nohm.app/free-landlord-documents.
//
// THE SWITCH. false: no billboard anywhere on the documents pages, sold or
// empty, and the Advertise page says ad space opens soon. true: every board is
// back as built. After changing it: node tools/seo/build.mjs, then commit the
// pages it writes. Off at launch (owner, 2026-12-31).
export const AD_SLOTS_ON = false;

// NOHM's own ad, in the banner's place on the hub and a small one on each
// document's page, and the slim bar under the header of those four pages. Separate from AD_SLOTS_ON, and only while that is off: a
// sponsor's board takes the same place. Labelled "From NOHM", never
// "Sponsored". Change it, run node tools/seo/build.mjs, commit.
export const HOUSE_AD_ON = true;

// To sell a spot, add one
// block to SPONSORS below; to end it early, delete the block. Nothing else.
//
//   {
//     slot: 'banner',              // 'banner' (under the document list),
//                                  // 'card' (inside the list, after the 4th document),
//                                  // 'page' (on each single document's page)
//     name: 'Business name',
//     image: '/free-landlord-documents/sponsors/business-name.png',
//                                  // put the picture in that folder: PNG, JPG or WebP
//                                  // banner 1800 x 600, card 720 x 480, page 960 x 384 pixels
//     link: 'https://www.example.com/',
//     alt: 'What the picture says, in words',
//     start: '2027-01-01',         // first day it shows
//     end: '2027-01-31',           // last day it shows (both Central time)
//   },
//
// One sponsor a slot at a time: the first one whose dates include today.
// With none, the slot is an empty billboard that links to the Advertise page.
// A block with a mistake in it is not shown (lib/slots.js, sponsorProblems).
//
// Rules, also on the Advertise page:
//  - No sponsor is presented as checked, recommended or endorsed by NOHM.
//  - Housing ad rules: nothing in an ad about choosing tenants.
//  - The picture is a file in this site. No ad network, script or tracker.
//  - Every sponsor is labelled "Sponsored" (the page does that by itself).
export const SPONSORS = [];
