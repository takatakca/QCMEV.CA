import { previewCloverItem } from '../src/cli/clover-preview';

const item = { id: 'fixture', name: 'Essai', sku: 'ABC-1', priceType: 'FIXED', price: 125, code: '036000291452' };
const input = { currency: 'CAD', scan: item.code, elements: [item] };

describe('Clover offline catalog preview', () => {
  it('preserves UPC/EAN equivalence and computes a pre-tax subtotal in cents', () => {
    expect(previewCloverItem({ ...input, scan: '0' + item.code + '\r\n', quantity: '3' }))
      .toEqual({ previewOnly: true, itemId: 'fixture', description: 'Essai', unitPriceCents: 125, quantity: '3', subtotalCents: 375 });
  });
  it('matches a text SKU independently', () => {
    expect(previewCloverItem({ ...input, scan: 'abc-1' }).subtotalCents).toBe(125);
  });
  it('rejects an ambiguous code and SKU across two items', () => {
    expect(() => previewCloverItem({ ...input, elements: [item, { ...item, id: 'other', code: null, sku: item.code }] })).toThrow(/unambiguous/);
  });
  it('rejects an invalid check digit even if an inventory code agrees', () => {
    const code = '036000291453';
    expect(() => previewCloverItem({ ...input, scan: code, elements: [{ ...item, code }] })).toThrow();
  });
  it.each([{ currency: 'USD' }, { scan: '' }, { scan: 36000291452 }, { quantity: '0' }, { quantity: '0.5' },
    { elements: [null] }, { scan: 'missing' }])('rejects invalid input %p', patch => {
    expect(() => previewCloverItem({ ...input, ...patch })).toThrow();
  });
  it.each([{ priceType: 'PER_UNIT' }, { priceType: 'VARIABLE' }, { price: -1 }, { price: 1.5 },
    { price: Number.MAX_SAFE_INTEGER }, { available: 'false' }, { deleted: 'true' }, { available: null },
    { deleted: 0 }, { name: 'Essai\nSous-total' }, { id: ' ' + item.id }, { available: false }, { deleted: true }])('refuses unsupported item %p', patch => {
    expect(() => previewCloverItem({ ...input, elements: [{ ...item, ...patch }] })).toThrow();
  });
});
