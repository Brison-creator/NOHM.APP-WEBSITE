// Adding the rental, step for step as the app does (the address check, the
// building's shell, its structure confirmed), and safe to run again: a
// reload or a lost answer half way finds what was already made instead of
// making another. No network here: `api` is nohm/api.js.

import { streetOf } from '../../join/lib/landlord.js';

/** Something the landlord has to do elsewhere; said as it is. */
export class CantAdd extends Error {
  constructor(msg) { super(msg); this.plain = true; }
}

const inner = (r) => (r && r.data) || r || {};
export const listOf = (r) => (r && Array.isArray(r.properties) ? r.properties : Array.isArray(r) ? r : []);

/** The server wants a card on file before this rental (from the second one). */
export const needsCard = (ex) => Boolean(ex && ['PAYMENT_METHOD_REQUIRED', 'RENTAL_CARD_REQUIRED'].includes(ex.code));

async function mine(api, id) {
  const p = listOf(await api.properties.list()).find((x) => x.id === id);
  if (!p) throw new CantAdd('Your rental was added, but it isn’t on your list yet. Reload this page in a minute.');
  return p;
}

/** Resolves to the rental as GET /properties lists it. */
export async function addRental(api, place, unitText) {
  const unit = String(unitText || '').trim();
  const d = await api.places.details(place.placeId);
  if (!d || !d.placeId) throw new CantAdd('That address didn’t come through. Pick it again from the list.');
  const where = { googlePlaceId: d.placeId, formattedAddress: d.formattedAddress, latitude: d.latitude, longitude: d.longitude };
  const c = inner(await api.properties.checkType(where));
  if (c.existingProperty) {
    if (c.ownedBySelf && c.ownedAs === 'RENTAL' && c.existingPropertyId) {
      if (unit) throw new CantAdd(`${streetOf({ formattedAddress: d.formattedAddress })} is already one of your rentals, with no unit. Pick it from your rentals, or add this unit in the NOHM app.`);
      return mine(api, c.existingPropertyId);
    }
    if (c.ownedBySelf) throw new CantAdd('This address is your own home on NOHM. To rent it out, open the NOHM app: Rentals, then Add a rental.');
    throw new CantAdd('This address is already on NOHM under another account. If it’s yours, claim it in the NOHM app or call 888-230-NOHM.');
  }
  const shell = inner(await api.properties.shell(where));
  if (!shell.id) throw new Error('That didn’t go through. Try again.');
  if (shell.hin) return mine(api, shell.id);
  try {
    const res = unit
      ? await api.properties.confirm(shell.id, 'MULTI', { unitLabels: [unit], unitCount: 1, buildingType: 'Apartment' })
      : await api.properties.confirm(shell.id, 'SINGLE');
    const made = unit ? ((res && res.properties) || [])[0] : inner(res);
    return await mine(api, (made && made.id) || shell.id);
  } catch (ex) {
    // The unit was made by the try whose answer got lost.
    if (ex && ex.code === 'UNIT_ALREADY_REGISTERED' && ex.body && ex.body.ownedBySelf && ex.body.existingPropertyId) return mine(api, ex.body.existingPropertyId);
    throw ex;
  }
}
