import { createHash } from 'node:crypto';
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

// Stamp pages before mixing them. The reference comes from a single source array.
function snapshot(rows: unknown[]) {
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

describe('offline paged inventory snapshots', () => {
  const other = { ...item, id: 'second', code: null, sku: 'B', price: 975 };
  const snapshotId = snapshot([item, other]);
  const first = { snapshotId, offset: 0, elements: [item] };
  const last = { snapshotId, offset: 1, elements: [other] };
  const catalog = { snapshotId, currency: 'CAD', scan: 'B', total: 2, pages: [first, last] };

  it('finds a later item and computes its subtotal across unequal pages', () => {
    const third = { ...other, id: 'third', sku: 'C' };
    const id = snapshot([item, other, third]);
    expect(previewCloverItem({ ...catalog, snapshotId: id, quantity: '2', total: 3,
      pages: [{ ...first, snapshotId: id }, { ...last, snapshotId: id, elements: [other, third] }] }))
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
    ['empty page', { pages: [first, { snapshotId, offset: 1, elements: [] }, last] }],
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
      const changed = { ...other, ...patch };
      const id = snapshot([item, changed]);
      expect(() => previewCloverItem({ ...catalog, scan, snapshotId: id,
        pages: [{ ...first, snapshotId: id }, { ...last, snapshotId: id, elements: [changed] }] })).toThrow(/unambiguous/);
    });
});

describe('same-size offline catalog versions', () => {
  const oldRows = [item, { ...item, id: 'other', sku: 'B', code: null, price: 975 }];
  const newRows = oldRows.map(r => ({ ...r, price: r.price + 375 }));
  const unbound = { currency: 'CAD', scan: item.code, total: 2, pages: [
    { offset: 0, elements: [oldRows[0]] }, { offset: 1, elements: [newRows[1]] },
  ] };
  it('refuses unversioned pages even with contiguous offsets and unique ids', () => {
    expect(() => previewCloverItem(unbound)).toThrow(/snapshot/);
  });
  it('keeps an isolated legacy page usable', () => {
    expect(previewCloverItem({ ...unbound, pages: [unbound.pages[0]], total: 1 }))
      .toEqual(previewCloverItem(input));
  });

  function fixture(rows: typeof oldRows) {
    const snapshotId = snapshot(rows);
    return { ...unbound, snapshotId, pages: rows.map((r, offset) => ({ offset, snapshotId, elements: [r] })) };
  }
  const a = fixture(oldRows);
  const b = fixture(newRows);

  it('keeps two complete versions independently readable', () => {
    expect(previewCloverItem(a).subtotalCents).toBe(125);
    expect(previewCloverItem(b).subtotalCents).toBe(500);
  });
  it.each([0, 1])('detects a page from another version at offset %i', offset => {
    const pages = a.pages.slice();
    pages[offset] = b.pages[offset];
    expect(() => previewCloverItem({ ...a, pages })).toThrow(/snapshot/);
  });
  it('rejects a stale version label even when the rows on that page are unchanged', () => {
    const pages = [a.pages[0], { ...a.pages[1], snapshotId: b.snapshotId }];
    expect(() => previewCloverItem({ ...a, pages })).toThrow(/snapshot/);
  });
  it.each([0, 1])('checks actual content despite copied labels at offset %i', offset => {
    const pages = a.pages.slice();
    pages[offset] = { ...b.pages[offset], snapshotId: a.snapshotId };
    expect(() => previewCloverItem({ ...a, pages })).toThrow(/content/);
  });
  it.each([undefined, null, 123, '', 'a'.repeat(63), 'Z'.repeat(64), ' ' + a.snapshotId])(
    'rejects an invalid reference %p', snapshotId => {
      const pages = a.pages.map(p => ({ ...p, snapshotId }));
      expect(() => previewCloverItem({ ...a, snapshotId, pages })).toThrow(/snapshot/);
    });
  it('requires every page to declare the reference', () => {
    expect(() => previewCloverItem({ ...a, pages: [a.pages[0], { offset: 1, elements: [oldRows[1]] }] }))
      .toThrow(/snapshot/);
  });
  it('cannot bypass verification by collapsing tagged pages into one', () => {
    expect(() => previewCloverItem({ ...a, pages: [{ ...a.pages[0], elements: newRows }] })).toThrow(/content/);
  });
});
