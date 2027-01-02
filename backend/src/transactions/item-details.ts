/**
 * What an invoice says under an item, one thing per line. PROVEN (« Description suffisamment détaillée de chaque repas, bien ou
 * service », restaurants):
 *  - « Contrat »: the price was set in an agreement. The invoice also says its reference, the actual date of the supply, the
 *    number of people, the day when it becomes payable and, briefly, what it is for. PROVEN (Règlement sur la TVQ, annexe VI,
 *    10° b): the reference is the number of the agreement or, when it is verbal, the customer's name; the day is the one of the
 *    last instalment, and is there only if it is not the day of the agreement;
 *  - an item that gives the right to at least one drink (a door fee, an evening) says how many, and describes each one.
 *  - an alcoholic drink: PROVEN (Règlement, annexe VI, 10° h and 12° h; « Taxes applicables »): its price includes the specific
 *    tax, and the invoice says so, with the letter S of « Exemple de facture » (receipts/receipt-renderer.ts). A price without
 *    that tax is not offered. Nothing of it is sent: annexe V does not ask for it any more (SPEC_GAPS #52).
 * The rest is what a person adds (« sans oignon »). It all follows the item wherever it goes: a credit note, a corrected invoice,
 * a part of an addition. How it is sent is not published (SPEC_GAPS #49): at $0, after a « + », like the modifiers of Food Hub.
 * The site writes the same name before sending (frontend/src/lib/price-changes.ts, compared in test/item-details.spec.ts).
 */

/** An agreement, as it was entered. When it has a number, nobody's name has to be asked for, nor sent. */
export interface Contract {
  /** Its number, or the customer's name when it is `verbal`. */
  reference: string;
  verbal?: boolean;
  about: string;
  /** AAAA-MM-JJ */
  suppliedOn: string;
  people: number;
  payableOn?: string | null;
}
export interface ItemDetails {
  /** One per line. With drinks: what they are. */
  details?: string | null;
  /** How many drinks each unit gives the right to. */
  drinks?: number | null;
  contract?: Contract | null;
  /** An alcoholic drink, or something that includes one. */
  alcohol?: boolean;
}

/** With the « + » in front, it fits in a description. */
export const DETAIL_MAX = 90;

export const contractName = ({ reference, verbal, about }: Contract): string => `Contrat ${verbal ? 'avec ' : ''}${reference} : ${about}`;

export function detailLines({ details, drinks, contract }: ItemDetails, quantity: string): string[] {
  const included = Math.ceil((drinks ?? 0) * Number(quantity));
  return [
    ...(contract ? [`Date de la fourniture : ${contract.suppliedOn}`, `Nombre de personnes : ${contract.people}`, ...(contract.payableOn ? [`Payable le ${contract.payableOn}`] : [])] : []),
    ...(included ? [`Comprend ${included} boisson${included > 1 ? 's' : ''}`] : []),
    ...(details ? details.split('\n') : []),
  ];
}

/** Two units of one thing say the same. */
export const sameDetails = (a: ItemDetails, b: ItemDetails): boolean => !a.alcohol === !b.alcohol && detailLines(a, '1').join('\n') === detailLines(b, '1').join('\n');
