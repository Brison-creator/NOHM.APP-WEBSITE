// The listing's own routes on the NOHM server, over nohm/http.js (the
// account, address and card routes are nohm/api.js). Paths and bodies match
// backend src/modules/rentals/listings.controller.ts and
// src/modules/rental-apply/landlord/landlord-applications.controller.ts
// (LandlordCriteriaController); list-your-rental.test.mjs checks them there.

const id = encodeURIComponent;

/**
 * The rental's criteria, or null only where the server says free
 * applications are off (rentalApplyV2, GET /config/features). A 404 with the
 * switch on is a fault and is said: without this step the server would
 * publish requirements the landlord never saw.
 */
export async function criteriaOrNone(listings, features, propertyId) {
  try {
    return await listings.criteria(propertyId);
  } catch (ex) {
    if (!ex || ex.status !== 404) throw ex;
    const on = await features().then((f) => Boolean(f && f.rentalApplyV2 === true), (why) => { if (why && why.status === 404) return false; throw why; });
    if (!on) return null;
    throw Object.assign(new Error('We couldn’t load who can apply for this rental. What you saved is kept. Try again in a moment.'), { plain: true, status: 404 });
  }
}

export function createListingApi(http) {
  return {
    /** The amenity and utility keys the server takes (404 on an older one). */
    options: () => http.get('/listings/public/options', { auth: false }),
    /** { listing, lastLeased }. */
    forRental: (propertyId) => http.get(`/rentals/listings/property/${id(propertyId)}`),
    create: (propertyId, body) => http.post(`/rentals/listings/property/${id(propertyId)}`, body),
    update: (listingId, body) => http.patch(`/rentals/listings/${id(listingId)}`, body),
    addPhoto: (listingId, file) => {
      const form = new FormData();
      form.append('file', file, file.name);
      return http.postForm(`/rentals/listings/${id(listingId)}/photos`, form);
    },
    setPhotos: (listingId, photos) => http.put(`/rentals/listings/${id(listingId)}/photos`, { photos }),
    publish: (listingId) => http.post(`/rentals/listings/${id(listingId)}/publish`, { authorityConfirmed: true }),
    pause: (listingId) => http.post(`/rentals/listings/${id(listingId)}/pause`),
    /** The words for a Facebook group: text, or null from a server without them. */
    facebookPost: (listingId) => http.get(`/rentals/listings/${id(listingId)}/facebook-post`).then((r) => (typeof r === 'string' ? r : r && (r.text || r.post)) || null),
    /** The rental's criteria, the choices, and whether the notice is acknowledged (404 while the server's switch is off). */
    criteria: (propertyId) => http.get(`/landlord/criteria/property/${id(propertyId)}`),
    saveCriteria: (propertyId, body) => http.post(`/landlord/criteria/property/${id(propertyId)}`, body),
    notice: () => http.get('/landlord/screening-notice'),
    acknowledge: (version) => http.post('/landlord/screening-notice/acknowledge', { version }),
  };
}
