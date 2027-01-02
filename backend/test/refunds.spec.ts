/** Refunds of a part of a sale: each item once, to the cent, and the same amount on the site before it is sent. */
import { isSold, refundPreview } from '../../frontend/src/lib/refund';
import { computeTaxes, lineTotal, TaxCode, thousandths } from '../src/common/money';
import { EnteredItem, PriceChanges, saleLines } from '../src/transactions/descriptions';
import { assertRefundedOnce, GivenBack, leftToRefund, refundOf, Sold, SoldItem } from '../src/transactions/refunds';

const sale = (items: Array<[quantity: string, unitCents: number, tax?: TaxCode]>): Sold => {
  const list: SoldItem[] = items.map(([quantity, unit, tax = 'FP'], i) => ({ id: `item-${i}`, quantity, totalCents: lineTotal(unit, quantity), tax }));
  const { subtotalCents, tpsCents, tvqCents, totalCents } = computeTaxes(list);
  return { items: list, subtotalCents, tpsCents, tvqCents, totalCents };
};
/** With discounts, a service charge or a package (descriptions.ts). */
const priced = (items: Array<Partial<EnteredItem> & { quantity: string; unitPriceCents: number }>, whole: PriceChanges = {}): Sold => {
  const lines = saleLines(items.map((i, at) => ({ description: `Article ${at}`, totalCents: lineTotal(i.unitPriceCents, i.quantity), tax: 'FP', activity: 'RES', ...i })), whole);
  const { subtotalCents, tpsCents, tvqCents, totalCents } = computeTaxes(lines);
  return { items: lines.map(({ quantity, totalCents: cents, tax, kind, ofLine, inPackage }, i) => ({ id: `item-${i}`, quantity, totalCents: cents, tax, kind, ofLine, inPackage })), subtotalCents, tpsCents, tvqCents, totalCents };
};
/** Issues the credit note: what the service stores, and what the site had shown. */
function give(sold: Sold, notes: GivenBack[], chosen: Array<{ id: string; quantity?: string }>): GivenBack {
  const left = leftToRefund(sold, notes)!;
  const r = refundOf(sold, left, chosen);
  const subtotal = r.lines.reduce((s, l) => s + l.totalCents, 0);
  const note = {
    items: r.lines.map((l) => ({ refundsItemId: l.id, quantity: l.quantity, totalCents: -l.totalCents })),
    subtotalCents: -subtotal, tpsCents: -r.tpsCents, tvqCents: -r.tvqCents, totalCents: -(subtotal + r.tpsCents + r.tvqCents),
  };
  const shown = refundPreview(sold, left, Object.fromEntries(chosen.map((c) => [c.id, c.quantity ?? left.items.find((i) => i.id === c.id)!.quantity])))!;
  expect(shown.items).toEqual(Object.fromEntries(r.lines.map((l) => [l.id, l.totalCents])));
  expect({ subtotalCents: -shown.subtotalCents, tpsCents: -shown.tpsCents, tvqCents: -shown.tvqCents, totalCents: -shown.totalCents }).toEqual({ subtotalCents: note.subtotalCents, tpsCents: note.tpsCents, tvqCents: note.tvqCents, totalCents: note.totalCents });
  return note;
}

describe('refunding a part of a sale', () => {
  it('one item, with its own taxes; then the rest', () => {
    const sold = sale([['3', 700], ['1', 1299], ['1', 250, 'NON']]);
    const beer = give(sold, [], [{ id: 'item-0', quantity: '1' }]);
    expect(beer).toMatchObject({ subtotalCents: -700, tpsCents: -35, tvqCents: -70, totalCents: -805, items: [{ refundsItemId: 'item-0', quantity: '1' }] });
    expect(leftToRefund(sold, [beer])!.items.map((i) => [i.quantity, i.totalCents])).toEqual([['2', 1400], ['1', 1299], ['1', 250]]);
    const rest = give(sold, [beer], [{ id: 'item-0' }, { id: 'item-1' }, { id: 'item-2' }]);
    expect(leftToRefund(sold, [beer, rest])).toMatchObject({ subtotalCents: 0, tpsCents: 0, tvqCents: 0, totalCents: 0, items: [{ quantity: '0' }, { quantity: '0' }, { quantity: '0' }] });
  });

  it('three items of 0.30 $, one at a time: the last one is not refused for a cent of tax', () => {
    const sold = sale([['1', 30], ['1', 30], ['1', 30]]);
    const notes: GivenBack[] = [];
    for (const { id } of sold.items) notes.push(give(sold, notes, [{ id }]));
    expect(notes.map((n) => n.totalCents)).toEqual([-35, -34, -35]);
    expect(notes.reduce((s, n) => s + n.totalCents, 0)).toBe(-sold.totalCents);
  });

  it('what is already given back is refused: an item, or more of it than is left', () => {
    const sold = sale([['2', 500], ['1', 900]]);
    const notes = [give(sold, [], [{ id: 'item-0', quantity: '1' }, { id: 'item-1' }])];
    const left = leftToRefund(sold, notes)!;
    for (const choice of [{ id: 'item-1' }, { id: 'item-0', quantity: '2' }, { id: 'item-0', quantity: '1.001' }]) {
      expect(() => refundOf(sold, left, [choice])).toThrow(expect.objectContaining({ status: 409 }));
      expect(refundPreview(sold, left, { [choice.id]: choice.quantity ?? '1' })).toBeNull();
    }
    for (const typed of ['', '0', '-1', 'abc']) expect(refundPreview(sold, left, { 'item-0': typed })).toBeNull();
    // Two credit notes of the same instant: the second one sees it once the sale is locked.
    expect(() => assertRefundedOnce(sold, notes)).not.toThrow();
    expect(() => assertRefundedOnce(sold, [...notes, { ...notes[0] }])).toThrow(expect.objectContaining({ status: 409 }));
  });

  it('an amount that is no item of the sale: nobody can say which item is left', () => {
    const sold = sale([['1', 500]]);
    expect(leftToRefund(sold, [{ items: [{ refundsItemId: null, quantity: '1', totalCents: -200 }], subtotalCents: -200, tpsCents: -10, tvqCents: -20, totalCents: -230 }])).toBeNull();
  });

  it('the customer gets back what they had paid: the discount and the service charge follow the item, nobody has to choose them', () => {
    const sold = priced([{ quantity: '2', unitPriceCents: 1000, discount: { percent: '10' } }, { quantity: '1', unitPriceCents: 2000 }], { discount: { cents: 380 }, servicePercent: '15' });
    // 2 × 10,00 - 10 %, 20,00; then - 3,80 on 38,00, and 15 % of 34,20
    expect(sold.items.map((i) => i.totalCents)).toEqual([2000, -200, 2000, -380, 513]);
    const one = give(sold, [], [{ id: 'item-0', quantity: '1' }]);
    expect(one.items.map((i) => [i.refundsItemId, i.quantity, i.totalCents])).toEqual([['item-0', '1', -1000], ['item-1', '1', 100], ['item-3', '1', 90], ['item-4', '1', -121]]); // 9,00 - 10 % + 15 %
    expect(one).toMatchObject({ subtotalCents: -931 });
    const left = leftToRefund(sold, [one])!;
    expect(left.items.map((i) => [i.quantity, i.totalCents])).toEqual([['1', 1000], ['1', -100], ['1', 2000], ['1', -290], ['1', 392]]);
    for (const id of ['item-1', 'item-3', 'item-4']) expect(refundOf(sold, left, [{ id }])).toEqual({ lines: [], tpsCents: 0, tvqCents: 0 }); // alone, they are nothing
    const rest = give(sold, [one], [{ id: 'item-0' }, { id: 'item-2' }]);
    expect(leftToRefund(sold, [one, rest])).toMatchObject({ subtotalCents: 0, tpsCents: 0, tvqCents: 0, totalCents: 0, items: sold.items.map(() => ({ quantity: '0', totalCents: 0 })) });
  });

  it('what was paid in a package is not given back here', () => {
    const sold = priced([{ quantity: '1', unitPriceCents: 900 }, { quantity: '2', unitPriceCents: 3500, inPackage: true }]);
    const note = give(sold, [], sold.items.map(({ id }) => ({ id })));
    expect(note).toMatchObject({ items: [{ refundsItemId: 'item-0', totalCents: -900 }], totalCents: -sold.totalCents });
    expect(leftToRefund(sold, [note])).toMatchObject({ subtotalCents: 0, totalCents: 0, items: [{ quantity: '0' }, { quantity: '1' }, { quantity: '2' }] });
  });

  it('any sale, refunded piece by piece in any order: never a negative amount, each tax within a cent, and in the end what was paid', () => {
    let seed = 20270101;
    const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
    const off = () => ({ percent: ['5', '10', '12.5', '33.33', '100'][random(5)] });
    for (let round = 0; round < 800; round++) {
      const changed = round % 2 === 1; // every other sale has discounts, a service charge or a package
      const entered = Array.from({ length: 1 + random(6) }, () => ({ quantity: random(4) ? String(1 + random(5)) : String((1 + random(4000)) / 1000), unitPriceCents: random(3000), tax: (['FP', 'FP', 'F', 'P', 'NON'] as const)[random(5)] }));
      const sold = changed
        ? priced(entered.map((i) => ({ ...i, ...(random(6) ? random(2) ? { discount: off() } : {} : { inPackage: true }) })), { ...(random(2) ? { discount: off() } : {}), ...(random(2) ? { servicePercent: '15' } : {}) })
        : sale(entered.map((i) => [i.quantity, i.unitPriceCents, i.tax]));
      if (round % 10 === 0) sold.items.forEach((i) => { i.totalCents = random(40); }); // a line charged as a whole, not as price × quantity
      if (round % 10 === 0) Object.assign(sold, (({ subtotalCents, tpsCents, tvqCents, totalCents }) => ({ subtotalCents, tpsCents, tvqCents, totalCents }))(computeTaxes(sold.items)));
      const notes: GivenBack[] = [];
      const openOf = (left: NonNullable<ReturnType<typeof leftToRefund>>) => left.items.filter((i, at) => isSold(sold.items[at]) && Number(i.quantity) > 0);
      for (let left = leftToRefund(sold, notes)!; openOf(left).length; left = leftToRefund(sold, notes)!) {
        const open = openOf(left);
        const some = open.filter(() => random(2));
        const chosen = (some.length ? some : [open[random(open.length)]]).map((i) => {
          const available = thousandths(i.quantity);
          return random(2) ? { id: i.id } : { id: i.id, quantity: String((available % 1000 ? 1 + random(available) : 1000 * (1 + random(available / 1000))) / 1000) };
        });
        const note = give(sold, notes, chosen);
        const alone = computeTaxes(note.items.map((l) => ({ totalCents: l.totalCents, tax: sold.items.find((i) => i.id === l.refundsItemId)!.tax })));
        for (const amount of [note.subtotalCents, note.tpsCents, note.tvqCents]) expect(amount).toBeLessThanOrEqual(0);
        for (const l of note.items) expect(l.totalCents * (sold.items.find((i) => i.id === l.refundsItemId)!.totalCents < 0 ? -1 : 1)).toBeLessThanOrEqual(0);
        expect(Math.abs(note.tpsCents - alone.tpsCents)).toBeLessThanOrEqual(1);
        expect(Math.abs(note.tvqCents - alone.tvqCents)).toBeLessThanOrEqual(1);
        notes.push(note);
      }
      expect(leftToRefund(sold, notes)).toMatchObject({ subtotalCents: 0, tpsCents: 0, tvqCents: 0, totalCents: 0 });
    }
  });
});
