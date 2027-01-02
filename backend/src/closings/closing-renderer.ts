/**
 * A register closing as it is read and printed: 42 columns, like the other documents of the register, in French. It is for the
 * business, and says so: it must never pass for an invoice.
 */
import { receiptAmount } from '../common/money';
import { displayDatTrans } from '../common/time';
import { center, leftRight, PAYMENT_LABEL, RECEIPT_WIDTH, wrap } from '../receipts/receipt-renderer';
import type { Summary } from './summary';

export interface ClosingInput {
  business: string;
  register: string;
  number: number;
  /** AAAAMMJJhhmmss */
  closedAt: string;
  closedBy: string;
  /** Counted again, and what the first count was. */
  recounted: { at: string; firstCountedCents: number } | null;
  first: { noTrans: string; datTrans: string } | null;
  last: { noTrans: string; datTrans: string } | null;
  summary: Summary;
  /** What the closing before this one left in the drawer; null for the first one. */
  previousLeftCents: number | null;
  floatCents: number;
  paidOutCents: number;
  expectedCents: number;
  countedCents: number;
  leftCents: number;
  note: string | null;
  /** Names by id: managers only. Null: the section is left out. */
  people: Map<string, string> | null;
}

const RULE = '-'.repeat(RECEIPT_WIDTH);
const signed = (cents: number) => `${cents > 0 ? '+' : ''}${receiptAmount(cents)}`;

export function renderClosing(c: ClosingInput): string[] {
  const s = c.summary;
  const line = (label: string, cents: number) => leftRight(label, receiptAmount(cents));
  const modes = Object.entries(s.modes).flatMap(([mode, m]) => [
    line(`${PAYMENT_LABEL[mode] ?? mode} (${m!.receipts})`, m!.inCents),
    ...(m!.backCents ? [line(`  rendu${m!.creditNotes ? ` (${m!.creditNotes})` : ''}`, m!.backCents)] : []),
  ]);
  return [
    ...wrap(c.business).map(center),
    center(`${c.register} : fermeture ${c.number}`),
    center('DOCUMENT INTERNE'),
    center("Ce n'est pas une facture"),
    RULE,
    ...(c.first && c.last
      ? [`Du ${displayDatTrans(c.first.datTrans)}`, `au ${displayDatTrans(c.last.datTrans)}`, `Transactions ${c.first.noTrans} à ${c.last.noTrans}`]
      : ['Aucune transaction depuis la précédente']),
    ...wrap(`Fermée le ${displayDatTrans(c.closedAt)} par ${c.closedBy}`),
    ...(c.recounted ? [`Recomptée le ${displayDatTrans(c.recounted.at)}`, line('  premier compte', c.recounted.firstCountedCents)] : []),
    RULE,
    `VENTES : ${s.receipts}${s.creditNotes ? `, NOTES DE CRÉDIT : ${s.creditNotes}` : ''}`,
    line('Avant taxes', s.subtotalCents),
    ...(s.discountCents ? [line('  rabais déduits', s.discountCents)] : []),
    line('TPS', s.tpsCents),
    line('TVQ', s.tvqCents),
    line('Total', s.totalCents),
    ...(s.refundedCents ? [line('  notes de crédit déduites', s.refundedCents)] : []),
    line('Pourboires', s.tipCents),
    RULE,
    'PAIEMENTS, POURBOIRES COMPRIS',
    ...(modes.length ? modes : ['Aucun']),
    ...(s.modes.MIX ? wrap("Paiement mixte : la part en argent n'est pas connue, et n'est pas comptée ci-dessous.") : []),
    RULE,
    'ARGENT DANS LE TIROIR',
    line('Fonds au début', c.floatCents),
    ...(c.previousLeftCents !== null && c.previousLeftCents !== c.floatCents ? [line('  laissé la fois précédente', c.previousLeftCents)] : []),
    line('Ventes moins remboursements', s.cashCents),
    ...(c.paidOutCents ? [line('Argent sorti', -c.paidOutCents)] : []),
    line('Attendu', c.expectedCents),
    line('Compté', c.countedCents),
    leftRight('ÉCART', signed(c.countedCents - c.expectedCents)),
    line('Fonds laissé', c.leftCents),
    line('À déposer', c.countedCents - c.leftCents),
    ...wrap('Un paiement en argent est compté au 5 cents près, comme il est reçu.'),
    ...(c.people && s.people.length
      ? [RULE, 'PAR PERSONNE', ...s.people.flatMap((p) => [line(`${(c.people!.get(p.userId) ?? 'Inconnu').slice(0, 22)} (${p.receipts})`, p.cents), ...(p.tipCents ? [line('  pourboires', p.tipCents)] : [])])]
      : []),
    ...(c.note ? [RULE, ...wrap(`Note : ${c.note}`)] : []),
    RULE,
  ];
}
