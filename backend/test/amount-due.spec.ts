/** A cash payment to the nearest five cents: « Montant ajusté » and « Montant dû », sent and printed, and nothing else changes. */
import { lineTotal } from '../src/common/money';
import { ReceiptInput, renderReceipt } from '../src/receipts/receipt-renderer';
import { buildTransCore, paidInCash, SaleDraft, saleTotals } from '../src/transactions/trans-builder';

const sale = (cents: number, more: Partial<SaleDraft> = {}): SaleDraft => ({
  documentKind: 'RECEIPT', typTrans: 'RFER', modImpr: 'FAC', formImpr: 'PAP', modTrans: 'OPE', ecommerce: false, modPai: 'ARG',
  lines: [{ description: 'Poutine', quantity: '1', unitPriceCents: cents, totalCents: lineTotal(cents, '1'), tax: 'NON', activity: 'RES' }], ...more,
});
const sent = (draft: SaleDraft) => buildTransCore(draft, { noTrans: '1', datTrans: '20270102120000', utc: '-05:00', datActu: '20270102120000', nomUtil: 'ADA', preced: '=' }, { noTPS: '1', noTVQ: '2' });
const due = (draft: SaleDraft) => { const { mont } = sent(paidInCash(draft)).core; return [mont.apresTax, mont.ajus, mont.mtdu, mont.pourb]; };

describe('what a customer owes in cash', () => {
  it('to the nearest five cents, up or down; nothing to say when there is nothing to round', () => {
    expect([4021, 4022, 4023, 4024, 4025, 4026].map((c) => due(sale(c)))).toEqual([
      ['40.21', '-0.01', '40.20', undefined], ['40.22', '-0.02', '40.20', undefined], ['40.23', '0.02', '40.25', undefined],
      ['40.24', '0.01', '40.25', undefined], ['40.25', undefined, undefined, undefined], ['40.26', '-0.01', '40.25', undefined],
    ]);
  });

  it('money given back in cash, the same way', () => {
    const note = (cents: number) => sale(cents, { documentKind: 'CREDIT_NOTE', lines: [{ ...sale(cents).lines[0], unitPriceCents: -cents, totalCents: -cents }] });
    expect([due(note(4024)), due(note(4022)), due(note(4020))]).toEqual([['-40.24', '-0.01', '-40.25', undefined], ['-40.22', '0.02', '-40.20', undefined], ['-40.20', undefined, undefined, undefined]]);
  });

  it('a tip left in cash is paid, and rounded, with the rest: the amount due and the tip make what was handed over', () => {
    for (const [total, tip] of [[4024, 603], [4024, 500], [4021, 4], [1999, 1]]) {
      const [, , owed, pourb] = due(sale(total, { tipCents: tip }));
      const handed = Math.round(Number(owed ?? total / 100) * 100) + Math.round(Number(pourb) * 100);
      expect(handed % 5).toBe(0);
      expect(Math.abs(handed - total - tip)).toBeLessThanOrEqual(2);
    }
  });

  it('nothing on a card, on a mixed payment, before the payment, or on a free sale', () => {
    for (const modPai of ['CRE', 'DEB', 'MIX', 'CHQ', 'AUT', 'AUC'] as const) expect(due(sale(4024, { modPai }))).toEqual(['40.24', undefined, undefined, undefined]);
    for (const typTrans of ['ADDI', 'ESTM', 'SOUM'] as const) expect(due(sale(4024, { typTrans }))).toEqual(['40.24', undefined, undefined, undefined]);
    expect(due(sale(0))).toEqual(['0.00', undefined, undefined, undefined]);
  });

  it('on the taxes that were charged, and the total that is signed does not move', () => {
    const draft = sale(3500, { lines: [{ ...sale(3500).lines[0], tax: 'FP' }], taxOverride: { tpsCents: 175, tvqCents: 350 } }); // 40,25 $ instead of 40,24 $
    expect(due(draft)).toEqual(['40.25', undefined, undefined, undefined]);
    const taxed = { ...draft, taxOverride: undefined };
    expect(due(taxed)).toEqual(['40.24', '0.01', '40.25', undefined]);
    expect(sent(paidInCash(taxed)).signedString).toBe(sent(taxed).signedString);
    expect(saleTotals(paidInCash(taxed)).totalCents).toBe(4024);
  });

  it('on the invoice, in the order of Revenu Québec: the total, the adjusted amount, the amount due, the tip', async () => {
    const input: ReceiptInput = {
      merchant: { name: 'Resto', noTPS: '1', noTVQ: '2' }, documentKind: 'RECEIPT', typTrans: 'RFER', modImpr: 'FAC', formImpr: 'PAP', modTrans: 'OPE', modPai: 'ARG', noTrans: '1', datTrans: '20270102120000', utc: '-05:00', deviceId: 'D',
      lines: [], subtotalCents: 3500, tpsCents: 175, tvqCents: 349, totalCents: 4024, adjustCents: 1, amountDueCents: 4025, tipCents: 500, mevStatus: 'ACCEPTED', qrContent: 'x',
    };
    const block = async (more: Partial<ReceiptInput>) => { const { text80mm } = await renderReceipt({ ...input, ...more }); const at = text80mm.findIndex((l) => l.startsWith('TOTAL :')); return text80mm.slice(at, at + 5).map((l) => l.trim().replace(/\s+/g, ' ')); };
    expect(await block({})).toEqual(['TOTAL : 40,24 $', 'Montant ajusté : 0,01 $', 'Montant dû : 40,25 $', 'Pourboire : 5,00 $', 'PAIEMENT REÇU']);
    expect(await block({ totalCents: 4022, adjustCents: -2, amountDueCents: 4020, tipCents: null })).toEqual(['TOTAL : 40,22 $', 'Montant ajusté : -0,02 $', 'Montant dû : 40,20 $', 'PAIEMENT REÇU', '[CODE QR]']);
    expect((await block({ adjustCents: null, amountDueCents: null })).slice(0, 2)).toEqual(['TOTAL : 40,24 $', 'Pourboire : 5,00 $']);
  });
});
