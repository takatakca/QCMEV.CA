/** What a register took in, and the page that says so: no database here. */
import { DocumentKind, PaymentMode, TransactionStatus } from '@prisma/client';
import { roundCash as onTheSite } from '../../frontend/src/lib/sales';
import { renderClosing } from '../src/closings/closing-renderer';
import { Row, summarize } from '../src/closings/summary';
import { roundCash } from '../src/common/money';

const receipt = (totalCents: number, paymentMode: PaymentMode = 'ARG', extra: Partial<Row> = {}): Row => {
  const subtotalCents = Math.round(totalCents / 1.14975);
  const tpsCents = Math.round(subtotalCents * 0.05);
  return { userId: 'ada', documentKind: 'RECEIPT', paymentMode, subtotalCents, tpsCents, tvqCents: totalCents - subtotalCents - tpsCents, totalCents, tipCents: null, related: null, items: [], ...extra };
};
const note = (of: Row, totalCents = -of.totalCents, paymentMode = of.paymentMode): Row => ({ ...receipt(totalCents, paymentMode), documentKind: 'CREDIT_NOTE', userId: 'boss', related: { userId: of.userId, documentKind: 'RECEIPT', paymentMode: of.paymentMode, tipCents: of.tipCents, status: 'CREDITED' } });

describe('the summary of a shift', () => {
  it('cash is paid to the nearest five cents, both ways', () => {
    expect([1240, 1241, 1242, 1243, 1244, 1245, 1246, 1247, 1248, 1249, 0].map(roundCash)).toEqual([1240, 1240, 1240, 1245, 1245, 1245, 1245, 1245, 1250, 1250, 0]);
    expect([-1242, -1243].map(roundCash)).toEqual([-1240, -1245]);
    for (let cents = -30; cents <= 30; cents++) expect([cents, onTheSite(cents)]).toEqual([cents, roundCash(cents)]);
  });

  it('by payment mode, with the tips; only the cash goes through the drawer', () => {
    const s = summarize([receipt(1242), receipt(1243, 'ARG', { tipCents: 100, userId: 'jean' }), receipt(5000, 'CRE', { tipCents: 750 }), receipt(3000, 'DEB'), receipt(2000, 'MIX')]);
    expect(s).toMatchObject({ receipts: 5, creditNotes: 0, totalCents: 12485, tipCents: 850, refundedCents: 0, cashCents: 1240 + 1345 });
    expect(s.subtotalCents + s.tpsCents + s.tvqCents).toBe(s.totalCents);
    expect(s.modes).toEqual({
      ARG: { receipts: 2, inCents: 2585, creditNotes: 0, backCents: 0 },
      CRE: { receipts: 1, inCents: 5750, creditNotes: 0, backCents: 0 },
      DEB: { receipts: 1, inCents: 3000, creditNotes: 0, backCents: 0 },
      MIX: { receipts: 1, inCents: 2000, creditNotes: 0, backCents: 0 },
    });
    expect(s.people).toEqual([{ userId: 'ada', receipts: 4, cents: 11242, tipCents: 750 }, { userId: 'jean', receipts: 1, cents: 1243, tipCents: 100 }]);
  });

  it('a refund leaves by its own mode, and is taken from the person of the sale', () => {
    const sale = receipt(5000, 'CRE', { userId: 'jean', tipCents: 500 });
    const s = summarize([sale, note(sale, -2003, 'ARG')]);
    expect(s).toMatchObject({ receipts: 1, creditNotes: 1, totalCents: 2997, tipCents: 500, refundedCents: -2003, cashCents: -2005 });
    expect(s.modes).toEqual({ CRE: { receipts: 1, inCents: 5500, creditNotes: 0, backCents: 0 }, ARG: { receipts: 0, inCents: 0, creditNotes: 1, backCents: -2003 } });
    expect(s.people).toEqual([{ userId: 'jean', receipts: 1, cents: 2997, tipCents: 500 }]);
  });

  it('a corrected receipt: only what the customer really paid in the end, its tip once', () => {
    const wrong = receipt(15568, 'ARG', { tipCents: 500, userId: 'jean' });
    const right: Row = { ...receipt(2126, 'ARG', { tipCents: 300, userId: 'boss' }), related: { userId: 'jean', documentKind: 'RECEIPT', paymentMode: 'ARG', tipCents: 500, status: 'CREDITED' } };
    const s = summarize([wrong, note(wrong), right]);
    expect(s).toMatchObject({ totalCents: 2126, tipCents: 300 });
    expect(s.cashCents).toBe(roundCash(16068) - roundCash(15568) - 500 + roundCash(2426)); // 24.25 $ left in the drawer
    expect(s.cashCents).toBe(2425);
    expect(s.people).toEqual([{ userId: 'jean', receipts: 2, cents: 2126, tipCents: 300 }]);
    // An item added after the invoice refers to it too, and gives nothing back.
    const more: Row = { ...receipt(500), related: { ...right.related!, status: TransactionStatus.ISSUED } };
    expect(summarize([wrong, more])).toMatchObject({ totalCents: 16068, tipCents: 500 });
    const closed: Row = { ...receipt(900), related: { userId: 'jean', documentKind: DocumentKind.ADDITION, paymentMode: 'AUC', tipCents: null, status: 'ISSUED' } };
    expect(summarize([closed]).people).toEqual([{ userId: 'ada', receipts: 1, cents: 900, tipCents: 0 }]);
  });

  it('whatever the day, closings in a row add up to the day', () => {
    const modes: PaymentMode[] = ['ARG', 'CRE', 'DEB', 'MIX', 'CHQ'];
    let seed = 7;
    const next = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const day = Array.from({ length: 300 }, () => { const sale = receipt(next(9000) + 1, modes[next(5)], { tipCents: next(3) ? null : next(900), userId: ['ada', 'jean'][next(2)] }); return next(6) ? [sale] : [sale, note(sale)]; }).flat();
    const whole = summarize(day);
    const cuts = [0, 41, 42, 42, 190, day.length];
    const parts = cuts.slice(1).map((end, i) => summarize(day.slice(cuts[i], end)));
    for (const k of ['receipts', 'creditNotes', 'totalCents', 'tpsCents', 'tvqCents', 'tipCents', 'refundedCents', 'cashCents'] as const) expect([k, parts.reduce((t, p) => t + p[k], 0)]).toEqual([k, whole[k]]);
    expect(whole.subtotalCents + whole.tpsCents + whole.tvqCents).toBe(whole.totalCents);
    expect(Object.values(whole.modes).reduce((t, m) => t + m!.inCents + m!.backCents, 0)).toBe(whole.totalCents + whole.tipCents);
    expect(whole.people.reduce((t, p) => t + p.cents, 0)).toBe(whole.totalCents);
  });
});

describe('the printed closing', () => {
  const sale = receipt(5000, 'CRE', { tipCents: 750 });
  const input = {
    business: 'Casse-croûte du coin et de la rue principale inc.', register: 'Caisse 1', number: 12, closedAt: '20270102221405', closedBy: 'Hélène Roy', recounted: null, first: { noTrans: '1', datTrans: '20270102110212' }, last: { noTrans: '37', datTrans: '20270102220100' },
    summary: summarize([receipt(1243), sale, note(sale, -1000, 'ARG'), receipt(2000, 'MIX')]), previousLeftCents: 20000, floatCents: 20000, paidOutCents: 750, expectedCents: 19495, countedCents: 19000, leftCents: 15000, note: 'Pourboires remis en argent.', people: new Map([['ada', 'Ada Essai']]),
  };

  it('says what it is, and never passes for an invoice', () => {
    const lines = renderClosing(input);
    const text = lines.join('\n');
    expect(lines.every((l) => l.length <= 42)).toBe(true);
    for (const l of ['DOCUMENT INTERNE', "Ce n'est pas une facture", 'Caisse 1 : fermeture 12', 'Transactions 1 à 37', 'Carte de crédit (1)', 'Paiement mixte (1)', "La part en argent", 'Ada Essai (3)']) expect(text.toLowerCase()).toContain(l.toLowerCase());
    for (const l of [/Argent sorti +-7,50 \$/, /Attendu +194,95 \$/, /Compté +190,00 \$/, /ÉCART +-4,95 \$/, /Fonds laissé +150,00 \$/, /À déposer +40,00 \$/, / rendu \(1\) +-10,00 \$/]) expect(text).toMatch(l);
    for (const l of ['PAIEMENT REÇU', 'FACTURE ORIGINALE', 'CODE QR', 'laissé la fois précédente']) expect(text).not.toContain(l);
  });

  it('a starting float that is not what was left before is shown; a cashier does not see the others', () => {
    const text = renderClosing({ ...input, floatCents: 15000, people: null, note: null, recounted: { at: '20270103090000', firstCountedCents: 18000 } }).join('\n');
    expect(text).toMatch(/laissé la fois précédente +200,00 \$/);
    expect(text).toMatch(/Recomptée le 2027-01-03 09:00:00\n {2}premier compte +180,00 \$/);
    expect(text).not.toContain('PAR PERSONNE');
    expect(renderClosing({ ...input, summary: summarize([]), first: null, last: null }).join('\n')).toContain('Aucune transaction depuis la précédente');
  });
});
