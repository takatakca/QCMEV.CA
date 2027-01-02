/**
 * What each line of a sale says, and what changes its price. PROVEN (« Description suffisamment détaillée de chaque repas, bien
 * ou service », restaurants): a line says what is sold, never « divers », and some words are the same for everyone:
 *  - « Rabais », on one item or on the subtotal. The taxes are those of the reduced price (« Réductions de prix »);
 *  - « Frais de service », a tip that the restaurant adds itself. Taxable (« Pourboires et frais de service »);
 *  - « FORFAIT », in capitals, then what it includes: when the items show their price, this line takes it all back, because the
 *    customer pays for the package elsewhere;
 *  - « Annulation », with the reason, on the receipt that closes a bill nobody has to pay (bills.ts);
 *  - « Contrat », with its terms, and what else an item says under it: item-details.ts.
 * Each one is a line like any other: signed, sent, printed, and given back with what it applies to (refunds.ts). The site shows
 * the same amounts before sending (frontend/src/lib/price-changes.ts, compared in test/descriptions.spec.ts). What these pages
 * do not say: SPEC_GAPS #45.
 */
import { LineKind } from '@prisma/client';
import { percentOf } from '../common/money';
import { DETAIL_MAX, ItemDetails } from './item-details';
import { SaleLine, SaleRuleError } from './trans-builder';

/** One or the other. An amount is before taxes, and for all of what it applies to. */
export interface Discount { percent?: string; cents?: number }
/** An item as it was entered. */
export interface EnteredItem extends SaleLine {
  discount?: Discount;
  /** Paid in a package. */
  inPackage?: boolean;
}
/** For the whole sale. */
export interface PriceChanges { discount?: Discount; servicePercent?: string }

const DESCRIPTION_MAX = 100;

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
function assertNotVague(text: string, field: string): void {
  if (/(^|[^a-z])(divers(es?)?|various)(?![a-z])/.test(plain(text))) throw new SaleRuleError(field, 'Revenu Québec does not accept « divers » in a description');
}

/** An item that a person entered. The names that Food Hub sends are in its contract. */
export function assertDescription(text: string, field: string): void {
  assertNotVague(text, field);
  if (/^rabais(?![a-z])/.test(plain(text))) throw new SaleRuleError(field, 'an item adds its price: a discount goes in `discount`');
  if (/^contrats?(?![a-z])/.test(plain(text))) throw new SaleRuleError(field, 'a contract says its terms: they go in `contract`');
}

/** A day that exists, and not a year that was still being typed (« 0027 »). */
function assertDay(day: string, field: string): void {
  const at = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day || Math.abs(at - Date.now()) > 6 * 366 * 86_400_000) throw new SaleRuleError(field, 'must be a day, AAAA-MM-JJ, less than six years away');
}

/** What a person entered under an item. `item`: « items[2]. » */
export function assertDetails({ details, drinks, contract }: ItemDetails, quantity: string, item: string): void {
  if (details) assertNotVague(details, `${item}details`);
  if (details?.split('\n').some((line) => line.length > DETAIL_MAX)) throw new SaleRuleError(`${item}details`, `a line has at most ${DETAIL_MAX} characters`);
  if (drinks && !details) throw new SaleRuleError(`${item}details`, 'each drink that is included must be described');
  if (!contract) return;
  assertNotVague(contract.about, `${item}contract.about`);
  if (Number(quantity) !== 1) throw new SaleRuleError(`${item}quantity`, 'a contract is one item, at the price that was agreed');
  for (const key of ['suppliedOn', 'payableOn'] as const) { const day = contract[key]; if (day) assertDay(day, `${item}contract.${key}`); }
}

/** PROVEN (LTVQ, art. 177, 1°): beer, wine and the like are never zero-rated. A business that does not collect the TPS: P. */
export function assertAlcohol(alcohol: boolean | null | undefined, tax: string, item: string): void {
  if (alcohol && tax !== 'FP' && tax !== 'P') throw new SaleRuleError(`${item}tax`, 'an alcoholic drink is taxable: FP, or P when the business does not collect the TPS');
}

/** The sub-sector of a whole sale: that of what it sells, apart from what the measures do not cover. */
const activityIn = (lines: Array<Pick<SaleLine, 'activity'>>) => lines.find((l) => l.activity !== 'NON')?.activity ?? 'RES';

/** On the receipt that closes a cancelled bill, after everything that the bill said: the explanation is mandatory. */
export function cancellationLine(reason: string, bill: SaleLine[]): SaleLine {
  assertNotVague(reason, 'reason');
  return { description: `Annulation : ${reason}`.slice(0, DESCRIPTION_MAX), quantity: '1', unitPriceCents: 0, totalCents: 0, tax: 'NON', activity: activityIn(bill), kind: LineKind.CANCELLATION };
}

const shown = (percent: string) => ` ${String(Number(percent)).replace('.', ',')} %`;

/** What is taken off `base`. */
function off({ percent, cents }: Discount, base: number, field: string): number {
  if ((percent === undefined) === (cents === undefined)) throw new SaleRuleError(field, 'a discount is a percentage or an amount');
  const amount = percent === undefined ? cents! : percentOf(base, percent);
  if (amount > base) throw new SaleRuleError(field, 'a discount cannot be more than the price');
  return amount;
}

/** What is taxed the same way, together. */
function byTax(lines: SaleLine[]): Array<{ like: SaleLine; cents: number }> {
  const groups = new Map<string, { like: SaleLine; cents: number }>();
  for (const like of lines) groups.set(`${like.tax} ${like.activity}`, { like, cents: (groups.get(`${like.tax} ${like.activity}`)?.cents ?? 0) + like.totalCents });
  return [...groups.values()];
}

/** The lines of a sale: each item with its discount, the discount on the whole, the service charge, then the package. */
export function saleLines(items: EnteredItem[], { discount, servicePercent }: PriceChanges = {}): SaleLine[] {
  const lines: SaleLine[] = [];
  const change = (kind: LineKind, description: string, cents: number, { tax, activity }: Pick<SaleLine, 'tax' | 'activity'>, more: Partial<SaleLine> = {}) =>
    lines.push({ description: description.slice(0, DESCRIPTION_MAX), quantity: '1', unitPriceCents: cents, totalCents: cents, tax, activity, kind, ...more });

  items.forEach(({ discount: own, inPackage, ...line }, i) => {
    const field = `items[${i}].discount`;
    if (inPackage && own) throw new SaleRuleError(field, 'an item of a package is paid with it: no discount of its own');
    if (inPackage) return;
    const ofLine = lines.push(line) - 1;
    const cents = own ? off(own, line.totalCents, field) : 0;
    if (cents) change(LineKind.DISCOUNT, `Rabais${own!.percent ? shown(own!.percent) : ''} : ${line.description}`, -cents, line, { percent: own!.percent, ofLine });
  });

  if (discount) {
    const sold = byTax(lines).filter((g) => g.cents > 0);
    // Which part of an amount is for which tax: no page says it, so nothing is guessed.
    if (discount.cents !== undefined && sold.length > 1) throw new SaleRuleError('discount', 'these items are not all taxed the same way: give this discount as a percentage, or on one item');
    if (!sold.length) off(discount, 0, 'discount');
    for (const { like, cents } of sold) {
      const less = off(discount, cents, 'discount');
      if (less) change(LineKind.DISCOUNT, `Rabais${discount.percent ? shown(discount.percent) : ''}`, -less, like, { percent: discount.percent });
    }
  }
  if (servicePercent) {
    const cents = percentOf(lines.reduce((s, l) => s + l.totalCents, 0), servicePercent);
    if (cents) change(LineKind.SERVICE, `Frais de service${shown(servicePercent)}`, cents, { tax: 'FP', activity: activityIn(items) }, { percent: servicePercent });
  }
  const included = items.filter((i) => i.inPackage).map(({ discount: _none, ...line }) => line);
  for (const { like, cents } of byTax(included)) change(LineKind.PACKAGE, 'FORFAIT', cents ? -cents : 0, like);
  return [...lines, ...included];
}

/** What the items add up to for each tax, their own discounts taken off: what a discount on the whole applies to. */
export const netByTax = (items: EnteredItem[]): Array<Pick<SaleLine, 'tax' | 'activity'> & { cents: number }> =>
  byTax(saleLines(items.filter((i) => !i.inPackage))).map(({ like: { tax, activity }, cents }) => ({ tax, activity, cents }));

export interface Entered { items: EnteredItem[]; changes: PriceChanges }
/** The other way: what had been entered, from the lines of a document. */
export function enteredOf(lines: SaleLine[]): Entered {
  const discountOf = (of: number | null): Discount | undefined => {
    const found = lines.filter((l) => l.kind === LineKind.DISCOUNT && (l.ofLine ?? null) === of);
    return found.length ? (found[0].percent ? { percent: found[0].percent } : { cents: -found.reduce((s, l) => s + l.totalCents, 0) }) : undefined;
  };
  return {
    items: lines.flatMap((line, i) => (line.kind ? [] : [{ ...line, discount: discountOf(i) }])),
    changes: { discount: discountOf(null), servicePercent: lines.find((l) => l.kind === LineKind.SERVICE)?.percent ?? undefined },
  };
}
