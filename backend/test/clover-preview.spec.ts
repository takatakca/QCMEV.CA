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

describe('offline paged inventory snapshots', () => {
  const other = { ...item, id: 'second', code: null, sku: 'B', price: 975 };
  const first = { offset: 0, elements: [item] };
  const last = { offset: 1, elements: [other] };
  const catalog = { currency: 'CAD', scan: 'B', total: 2, pages: [first, last] };

  it('finds a later item and computes its subtotal across unequal pages', () => {
    const third = { ...other, id: 'third', sku: 'C' };
    expect(previewCloverItem({ ...catalog, quantity: '2', total: 3,
      pages: [first, { ...last, elements: [other, third] }] }))
      .toEqual({ previewOnly: true, itemId: 'second', description: 'Essai', quantity: '2',
        unitPriceCents: 975, subtotalCents: 1950 });
  });
  it('agrees with a flat catalog on a unique first-page match', () => {
    expect(previewCloverItem({ ...catalog, scan: item.code })).toEqual(previewCloverItem(input));
  });
  it.each([{ total: 2, offset: 0 }, { pages: [first, last], total: 2 }, { next: 'more' },
    { hasMore: true }])('never silently scans partial or mixed flat input %p', metadata => {
    expect(() => previewCloverItem({ ...input, ...metadata })).toThrow(/catalog/);
  });
  it.each([
    ['missing total', { total: undefined }], ['text total', { total: '2' }],
    ['fractional total', { total: 2.1 }], ['short', { total: 3 }], ['overrun', { total: 1 }],
    ['empty', { pages: [] }], ['missing first', { pages: [last] }],
    ['gap', { pages: [first, { ...last, offset: 2 }] }],
    ['overlap', { pages: [first, { ...last, offset: 0 }] }],
    ['reordered', { pages: [last, first] }],
    ['empty page', { pages: [first, { offset: 1, elements: [] }, last] }],
    ['invalid row', { pages: [first, { ...last, elements: [null] }] }],
    ['repeated page', { pages: [first, { ...first, offset: 1 }] }],
    ['conflicting id', { pages: [first, { ...last, elements: [{ ...other, id: item.id }] }] }],
    ['absent id', { pages: [first, { ...last, elements: [{ ...other, id: null }] }] }],
    ['mixed currency', { pages: [first, { ...last, currency: 'USD' }] }],
    ['continuation', { pages: [first, { ...last, next: 'more' }] }],
  ] as const)('validates all pages even after a match: %s', (_, patch) => {
    expect(() => previewCloverItem({ ...catalog, scan: item.code, ...patch })).toThrow(/catalog/);
  });
  it.each([{ code: '0' + item.code }, { sku: ' ' + item.code }, { sku: ' abc-1 ' }])(
    'rejects cross-page collisions %p', patch => {
      const scan = patch.sku?.trim() === 'abc-1' ? 'ABC-1' : item.code;
      expect(() => previewCloverItem({ ...catalog, scan,
        pages: [first, { ...last, elements: [{ ...other, ...patch }] }] })).toThrow(/unambiguous/);
    });
});
