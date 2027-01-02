/**
 * The establishment at the top of an invoice. PROVEN (« Exemple de facture – restauration »): the trade name and the complete
 * address of the establishment, except for a food truck, which has none. A device serves one establishment: that of the
 * business, or its own (PUT /api/devices/:id). Each document keeps what it says (Transaction.establishment): a move or a new
 * name changes neither the documents already issued nor their copies.
 */
export interface Address {
  address: string | null;
  city: string | null;
  postalCode: string | null;
}
export interface Establishment extends Address {
  name: string;
}
/** What a device says of its establishment. An address of its own is complete (EstablishmentDto). */
export interface DevicePlace extends Address {
  tradeName: string | null;
  foodTruck: boolean;
}

export const isComplete = (a: Address): boolean => !!(a.address && a.city && a.postalCode);

/** « 100-3800 boulevard X » → « 100-3800 » and « boulevard X ». No number: the whole of it is the street. */
export function streetOf(address: string): { number: string | null; street: string } {
  const text = address.trim().replace(/\s+/g, ' ');
  const m = /^(\d[\w-]*)[\s,]+(.+)$/.exec(text);
  return m ? { number: m[1], street: m[2].replace(/^,\s*/, '') } : { number: null, street: text };
}

export function establishmentOf(business: Establishment, device: DevicePlace): Establishment {
  const { address, city, postalCode } = device.foodTruck || device.address ? device : business;
  return { name: device.tradeName ?? business.name, address, city, postalCode };
}
