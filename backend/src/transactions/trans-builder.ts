/**
 * Pure builder: domain sale → WEB-SRM transaction (TransCore) + the string covered by its signature.
 * No database, no clock, no key here, so it is fully unit-tested.
 */
import type { LineKind } from '@prisma/client';
import { computeTaxes, mevAmount, roundCash, TaxCode } from '../common/money';
import { transactionSignedString } from '../crypto/ecdsa';
import type { MevItem, TransCore } from '../mev-web/mev-web.types';
import { Establishment, streetOf } from '../receipts/establishment';
import { detailLines, ItemDetails } from './item-details';

export type DocumentKindCode = 'RECEIPT' | 'CREDIT_NOTE' | 'ADDITION' | 'ESTIMATE' | 'QUOTE';
export type TypTrans = TransCore['typTrans'];
export type ModImpr = TransCore['modImpr'];
export type FormImpr = TransCore['formImpr'];
export type ModTrans = TransCore['modTrans'];
export type TypServ = NonNullable<TransCore['sectActi']['typServ']>;
export type PaymentCode = 'ARG' | 'CHQ' | 'CRE' | 'DEB' | 'CPR' | 'MIX' | 'AUT' | 'INC' | 'AUC';
export const PAYMENT_CODES: PaymentCode[] = ['ARG', 'CHQ', 'CRE', 'DEB', 'CPR', 'MIX', 'AUT', 'INC', 'AUC'];

/** An item, with what the invoice says under it. */
export interface SaleLine extends ItemDetails {
  ref?: string;
  description: string;
  /** decimal string */
  quantity: string;
  unitPriceCents: number;
  totalCents: number;
  tax: TaxCode;
  activity: 'RES' | 'BAR' | 'NON';
  isModifier?: boolean;
  /** On a credit note: the item of the sale that this line gives back (refunds.ts). Not transmitted. */
  refundsItemId?: string;
  /** A discount, a service charge, a package (descriptions.ts). Without it: something sold. This one and the three below are not transmitted. */
  kind?: LineKind | null;
  /** Of a discount or a service charge given as a percentage. */
  percent?: string | null;
  /** The place of the item that a discount applies to. Without it: the whole sale. */
  ofLine?: number | null;
  /** Paid in the package. */
  inPackage?: boolean;
}

export interface SaleDraft {
  documentKind: DocumentKindCode;
  typTrans: TypTrans;
  modImpr: ModImpr;
  formImpr: FormImpr;
  modTrans: ModTrans;
  typServ?: TypServ;
  noTabl?: string;
  nbClint?: number;
  ecommerce: boolean;
  modPai: PaymentCode;
  lines: SaleLine[];
  /** Taxes as charged to the customer (e.g. by a platform). When absent they are computed from the lines. */
  taxOverride?: { tpsCents: number; tvqCents: number };
  /** pourb: only when the restaurant keeps the tip. Never part of apresTax. */
  tipCents?: number | null;
  /** What applies after the taxes, signed: see paidInCash. */
  adjustCents?: number | null;
  /** A revised addition, estimate or quote: how many versions it replaces. Printed on it; no published field sends it. */
  replaces?: number;
}

export interface SaleTotals {
  subtotalCents: number;
  tpsCents: number;
  tvqCents: number;
  totalCents: number;
  computedTpsCents: number;
  computedTvqCents: number;
  /** true when the taxes charged differ from the computed ones by more than 1 cent. */
  taxGap: boolean;
}

export function saleTotals(d: Pick<SaleDraft, 'lines' | 'taxOverride'>): SaleTotals {
  const t = computeTaxes(d.lines);
  const tps = d.taxOverride ? d.taxOverride.tpsCents : t.tpsCents;
  const tvq = d.taxOverride ? d.taxOverride.tvqCents : t.tvqCents;
  return {
    subtotalCents: t.subtotalCents,
    tpsCents: tps,
    tvqCents: tvq,
    totalCents: t.subtotalCents + tps + tvq,
    computedTpsCents: t.tpsCents,
    computedTvqCents: t.tvqCents,
    taxGap: Math.abs(tps - t.tpsCents) > 1 || Math.abs(tvq - t.tvqCents) > 1,
  };
}

export interface ChainContext {
  noTrans: string;
  datTrans: string;
  utc: string;
  /** signa.datActu: moment of signing, AAAAMMJJhhmmss */
  datActu: string;
  nomUtil: string;
  preced: string;
  /** The transactions that it changes, closes or copies. */
  refs?: Array<{ noTrans: string; datTrans: string; subtotalCents: number }>;
}

export interface Identity {
  noTPS: string;
  noTVQ: string;
  /** As it is at the top of the document. */
  establishment?: Establishment;
}

function establishmentFields({ name, address, postalCode }: Establishment): Pick<TransCore, 'nomMandt' | 'docAdr'> {
  if (!address || !postalCode) return { nomMandt: name }; // a food truck
  const { number } = streetOf(address);
  return { nomMandt: name, docAdr: { ...(number ? { docNoCiviq: number } : {}), docCp: postalCode.replace(/\s/g, '') } };
}

/** SPEC (#54): « Camion de restauration » is a sub-sector; its code is not published. */
export const TRUCK_ACTI = 'CDR';

export function toMevItems(lines: SaleLine[], truck = false): MevItem[] {
  // SPEC: modifiers and details are sent as their own lines prefixed with "+" until SW-73 confirms the "précisions" structure.
  return lines.flatMap(({ tax, activity, ...l }) => {
    const acti: MevItem['acti'] = truck && activity === 'RES' ? TRUCK_ACTI : activity;
    return [{ qte: l.quantity, descr: (l.isModifier ? `+ ${l.description}` : l.description).slice(0, 100), unitr: mevAmount(l.unitPriceCents), prix: mevAmount(l.totalCents), tax, acti },
    ...detailLines(l, l.quantity).map((detail) => ({ qte: '1', descr: `+ ${detail}`, unitr: mevAmount(0), prix: mevAmount(0), tax, acti }))];
  });
}

/** Builds the transaction without its signature, and the string to sign. */
export function buildTransCore(draft: SaleDraft, chain: ChainContext, identity: Identity): { core: Omit<TransCore, 'signa'>; totals: SaleTotals; signedString: string } {
  const totals = saleTotals(draft);
  const mont: TransCore['mont'] = {
    avantTax: mevAmount(totals.subtotalCents),
    TPS: mevAmount(totals.tpsCents),
    TVQ: mevAmount(totals.tvqCents),
    apresTax: mevAmount(totals.totalCents),
  };
  if (draft.adjustCents) Object.assign(mont, { ajus: mevAmount(draft.adjustCents), mtdu: mevAmount(amountDue(draft, totals.totalCents)) });
  if (draft.tipCents) mont.pourb = mevAmount(draft.tipCents);
  const core: Omit<TransCore, 'signa'> = {
    noTrans: chain.noTrans,
    datTrans: chain.datTrans,
    utc: chain.utc,
    ...(identity.establishment ? establishmentFields(identity.establishment) : {}),
    typTrans: draft.typTrans,
    modTrans: draft.modTrans,
    modImpr: draft.modImpr,
    formImpr: draft.formImpr,
    modPai: draft.modPai,
    sectActi: {
      abrvt: 'RBC',
      ...(draft.typServ ? { typServ: draft.typServ } : {}),
      ...(draft.noTabl ? { noTabl: draft.noTabl } : {}),
      ...(draft.nbClint ? { nbClint: draft.nbClint } : {}),
    },
    commerElectr: draft.ecommerce ? 'O' : 'N',
    nomUtil: chain.nomUtil,
    items: toMevItems(draft.lines, identity.establishment?.truck),
    mont,
    ...(chain.refs?.length ? { refs: chain.refs.map((r) => ({ noTrans: r.noTrans, datTrans: r.datTrans, avantTax: mevAmount(r.subtotalCents) })) } : {}),
  };
  const signedString = transactionSignedString({
    noTrans: core.noTrans,
    datTrans: core.datTrans,
    TPS: mont.TPS,
    TVQ: mont.TVQ,
    apresTax: mont.apresTax,
    noTPS: identity.noTPS,
    noTVQ: identity.noTVQ,
    modImpr: core.modImpr,
    modTrans: core.modTrans,
    preced: chain.preced,
  });
  return { core, totals, signedString };
}

/**
 * PROVEN (« Montants à transmettre »): « Montant ajusté », which applies after the taxes, among others because the penny is gone;
 * « Montant dû », after it. Both « s'il y a lieu »: nothing when the amount is already a multiple of five cents, nor for another
 * payment mode. The invoice keeps its total. A tip left in cash is paid with it, and rounded with it.
 * How a mixed payment was split is not recorded: nothing is adjusted. Nor for Food Hub, which says what was paid (SPEC_GAPS #50).
 */
export function paidInCash<D extends Pick<SaleDraft, 'typTrans' | 'modPai' | 'lines' | 'taxOverride' | 'tipCents'>>(draft: D): D & { adjustCents?: number } {
  if (draft.typTrans !== 'RFER' || draft.modPai !== 'ARG') return draft;
  const paid = saleTotals(draft).totalCents + (draft.tipCents ?? 0);
  return { ...draft, adjustCents: roundCash(paid) - paid };
}
/** Without the tip, which is a line of its own. */
export const amountDue = ({ adjustCents }: Pick<SaleDraft, 'adjustCents'>, totalCents: number): number => totalCents + (adjustCents ?? 0);

export class SaleRuleError extends Error {
  constructor(public readonly field: string, message: string) {
    super(message);
  }
}

/**
 * PROVEN (« Remise de la facture ou de la note de crédit – Secteur de la restauration »): the customer is always given the
 * invoice or the credit note, and asking whether they want it is not enough. One exception, `hasIt`: they already have the
 * addition, and its closing receipt only adds the payment mode.
 */
export function assertGiven(formImpr: FormImpr, hasIt = false): void {
  if (formImpr === 'NON' && !hasIt) throw new SaleRuleError('printFormat', 'the customer must be given this document, on paper or electronically (PAP, ELE or PEL)');
}

/** The support of a document that follows another one: the same, on paper when that one was not for the customer. */
export const supportAfter = (original: { printFormat: FormImpr }): FormImpr => (original.printFormat === 'NON' ? 'PAP' : original.printFormat);

/** Rules Revenu Québec states publicly (PROVEN) plus the contract's own rules. Throws SaleRuleError. */
export function assertSaleRules(draft: SaleDraft, totals: SaleTotals): void {
  if (!draft.lines.length) throw new SaleRuleError('lines', 'a transaction needs at least one line');
  if (draft.ecommerce && (draft.modPai === 'ARG' || draft.modPai === 'CHQ')) {
    throw new SaleRuleError('payment.mode', 'cash and cheque are not allowed for an e-commerce sale (commerElectr=O)');
  }
  if (draft.modPai === 'INC' && !draft.lines.some((l) => l.activity === 'BAR')) {
    throw new SaleRuleError('payment.mode', 'payment mode "inconnu" is only allowed for a drink served without food (bar permit)');
  }
  if (draft.typTrans !== 'RFER' && draft.modPai !== 'AUC') {
    throw new SaleRuleError('payment.mode', 'an addition, an estimate or a quote comes before the payment (AUC): the payment is entered with the closing receipt');
  }
  if (draft.modImpr === 'PSP' || draft.modImpr === 'ANN') {
    // « Modes d'impression »: left without paying, or abandoned. Everything is sent, nothing is paid nor printed for the customer.
    if (draft.typTrans !== 'RFER' || draft.documentKind !== 'RECEIPT') throw new SaleRuleError('printMode', `${draft.modImpr} goes with a closing receipt`);
    if (draft.modPai !== 'AUC' || draft.tipCents) throw new SaleRuleError('payment.mode', `${draft.modImpr}: no payment was received (AUC, no tip)`);
    if (draft.formImpr !== 'NON') throw new SaleRuleError('printFormat', `${draft.modImpr}: no document for the customer (NON)`);
  }
  if (draft.documentKind === 'RECEIPT' && totals.totalCents === 0 && draft.modPai !== 'AUC') {
    throw new SaleRuleError('payment.mode', 'a $0 receipt must use payment mode AUC (aucun paiement)');
  }
  if (draft.documentKind === 'CREDIT_NOTE' && totals.totalCents > 0) {
    throw new SaleRuleError('amounts', 'a credit note must have negative amounts');
  }
  if (draft.documentKind === 'RECEIPT' && totals.subtotalCents < 0) {
    throw new SaleRuleError('amounts', 'a receipt cannot have a negative subtotal; use a credit note');
  }
  if (draft.tipCents && draft.typServ === 'LVT') {
    throw new SaleRuleError('amounts.tipCents', 'a platform courier tip is not the restaurant\'s supply and is never transmitted');
  }
  for (const [i, l] of draft.lines.entries()) {
    if (!l.description.trim()) throw new SaleRuleError(`lines[${i}].description`, 'description is required');
  }
}
