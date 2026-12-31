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
  it.each([true, false])('rejects conflicting records for the selected id, reversed=%s', reverse => {
    const rows = [item, { ...item, code: null, sku: 'NEW', price: 999, deleted: true }];
    expect(() => previewCloverItem({ ...input, elements: reverse ? rows.reverse() : rows })).toThrow(/unambiguous/);
  });
  it('detects a padded SKU colliding with another product barcode', () => {
    const other = { ...item, id: 'other', code: null, sku: ' ' + item.code + ' ' };
    expect(() => previewCloverItem({ ...input, elements: [item, other] })).toThrow(/unambiguous/);
  });
  it('detects a padded EAN colliding with an equivalent UPC', () => {
    const other = { ...item, id: 'second', code: ' 0' + item.code + ' ', sku: 'B' };
    expect(() => previewCloverItem({ ...input, elements: [item, other] })).toThrow(/unambiguous/);
  });
  it('normalizes surrounding spaces on both SKU inputs and preserves internal spaces', () => {
    const elements = [{ ...item, sku: ' A B ' }, { ...item, sku: 'AB', id: 'second' }];
    expect(previewCloverItem({ ...input, elements, scan: ' a b ' }).itemId).toBe(item.id);
  });
  it('counts one row matching both identifiers only once', () => {
    expect(previewCloverItem({ ...input, elements: [{ ...item, sku: item.code }] }).itemId).toBe(item.id);
  });
  it('keeps a distinct item selectable despite unrelated repeated ids', () => {
    const other = { ...item, id: 'other', code: null, sku: 'B' };
    expect(previewCloverItem({ ...input, elements: [other, item, other] }).itemId).toBe(item.id);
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
