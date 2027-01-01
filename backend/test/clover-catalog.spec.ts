import { catalogCommand, packCatalog, previewPinnedCatalog } from '../src/cli/clover-catalog';
import { previewCloverItem } from '../src/cli/clover-preview';

const elements = [125, 350, 975].map((price, i) => ({
  id: String(i), sku: 'TEST-' + i, name: 'Essai ' + i, price, priceType: 'FIXED',
}));
const flat = { currency: 'CAD', scan: 'TEST-2', quantity: '2', elements };
const reference = catalogCommand(['reference'], flat);

describe('offline Clover export and pinned preview', () => {
  it.each([1, 2, 3, 4])('round trips page size %i without changing the source', size => {
    const before = JSON.stringify(flat);
    const packed = JSON.parse(catalogCommand(['pack', String(size)], flat));
    expect(packed.pages.map((p: { offset: number }) => p.offset))
      .toEqual(elements.map((_, i) => i).filter(i => i % size === 0));
    expect(packed.snapshotId).toBe(reference);
    expect(JSON.parse(catalogCommand(['verify', reference], packed))).toEqual(previewCloverItem(flat));
    expect(JSON.stringify(flat)).toBe(before);
  });

  it('rejects a self-consistent replacement with the same number of rows', () => {
    const changed = elements.map(item => ({ ...item, price: 125 }));
    const replacement = packCatalog({ ...flat, elements: changed }, 2);
    expect(previewCloverItem(replacement).subtotalCents).toBe(250);
    expect(() => previewPinnedCatalog(replacement, reference)).toThrow(/original/);
  });

  it('checks the contents even if all reference labels are copied', () => {
    const forged = packCatalog({ ...flat, elements: [...elements].reverse() }, 1);
    forged.snapshotId = reference;
    for (const page of forged.pages) page.snapshotId = reference;
    expect(() => previewPinnedCatalog(forged, reference)).toThrow(/content/);
  });

  it('rejects a shortened export even with a matching declared total', () => {
    const packed = packCatalog(flat, 1);
    packed.pages.shift();
    packed.pages.forEach((page, i) => { page.offset = i; });
    packed.total--;
    expect(() => previewPinnedCatalog(packed, reference)).toThrow(/content/);
  });

  it('allows a different scan or quantity on the same source', () => {
    const packed = packCatalog({ ...flat, scan: 'TEST-0', quantity: '3' }, 2);
    expect(previewPinnedCatalog(packed, reference).subtotalCents).toBe(375);
  });

  it.each(['0', '-1', '1.2', '2e1', '9007199254740992', ''])('refuses size %s', size => {
    expect(() => catalogCommand(['pack', size], flat)).toThrow();
  });

  it.each([{ next: 'more' }, { total: 3 }, { pages: [] }, { snapshotId: reference },
    { elements: [] }, { currency: 'USD' }, { elements: [...elements, elements[0]] }])(
    'refuses ambiguous or invalid sources %p', patch => {
      expect(() => packCatalog({ ...flat, ...patch }, 1)).toThrow();
    });

  it('cannot promote received pages to the original source', () => {
    expect(() => catalogCommand(['reference'], packCatalog(flat, 1))).toThrow();
    expect(() => previewPinnedCatalog(flat, reference)).toThrow();
  });

  it('requires an explicit pin and rejects extra arguments', () => {
    const packed = packCatalog(flat, 2);
    expect(() => catalogCommand(['verify'], packed)).toThrow();
    expect(() => catalogCommand(['verify', reference, 'extra'], packed)).toThrow();
    expect(() => previewPinnedCatalog({ ...packed, snapshotId: '' }, '')).toThrow();
  });
});
