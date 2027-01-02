/**
 * The public home page (frontend/src/components/PublicHome.tsx): its sample invoice is the one the register would print, its words
 * exist in the three languages and promise nothing that is not true, and the files for search engines name the same site.
 */
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { CERTIFIED_LIST, HOME } from '../../frontend/src/lib/home-content';
import { withItem } from '../../frontend/src/lib/menu';
import type { SaleLine } from '../../frontend/src/lib/price-changes';
import { SAMPLE_BUSINESS, SAMPLE_MENU, SAMPLE_START, sampleReceipt } from '../../frontend/src/lib/sample-sale';
import { computeTaxes, lineTotal } from '../src/common/money';
import { QR_LINE, renderReceipt } from '../src/receipts/receipt-renderer';

const SITE_URL = /SITE_URL = '(.*)'/.exec(readFileSync(join(__dirname, '../../frontend/src/lib/site.ts'), 'utf8'))![1];
const site = (name: string) => join(__dirname, '../../frontend/public', name);
const read = (name: string) => readFileSync(site(name), 'utf8');

describe('the sample invoice', () => {
  const printed = async (lines: SaleLine[]) => {
    const items = lines.map((l) => {
      const unitPriceCents = Math.round(l.unitPrice * 100);
      return { description: l.description, quantity: String(l.quantity), unitPriceCents, totalCents: lineTotal(unitPriceCents, String(l.quantity)), tax: l.taxCode as 'FP', isModifier: false };
    });
    const t = computeTaxes(items);
    const { text80mm } = await renderReceipt({
      merchant: { ...SAMPLE_BUSINESS }, documentKind: 'RECEIPT', typTrans: 'RFER', modImpr: 'FAC', formImpr: 'PAP', modTrans: 'OPE', modPai: 'DEB', noTrans: '37', datTrans: '20270102121504', utc: '-05:00', deviceId: 'SIMULATEUR-01',
      lines: items, ...t, mevStatus: 'ACCEPTED', mevProcessedAt: '20270102121505', mevTransactionNumber: 'SIMULATEUR-0037', qrContent: 'x',
    });
    return text80mm;
  };

  it('is the one the register prints, whatever is tapped', async () => {
    let lines = SAMPLE_START;
    for (const item of [null, ...SAMPLE_MENU, ...SAMPLE_MENU, SAMPLE_MENU[2]]) {
      if (item) lines = withItem(lines, item);
      const { before, after } = sampleReceipt(lines);
      expect([...before, QR_LINE, ...after]).toEqual(await printed(lines));
    }
    expect(lines.map((l) => l.quantity)).toEqual([4, 3, 3, 3, 2, 2]);
  });
});

describe('the words of the home page', () => {
  /** The text itself left out; the pictures and the steps that are done stay. */
  const shape = (v: unknown): unknown => (Array.isArray(v) ? v.map(shape) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'picture' ? x : shape(x)])) : typeof v === 'string' ? 'text' : v);
  const texts = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(texts) : []);

  it('say the same things in the three languages, in the same order', () => {
    expect(shape(HOME.en)).toEqual(shape(HOME.fr));
    expect(shape(HOME.es)).toEqual(shape(HOME.fr));
    expect(Object.values(HOME).flatMap(texts).every((t) => t.trim() === t && t.length > 0)).toBe(true);
  });

  it('say first that the software is not certified, and promise neither a price nor a date', () => {
    expect([HOME.fr.status, HOME.en.status, HOME.es.status]).toEqual([expect.stringMatching(/^Pas encore certifiée par Revenu Québec/), expect.stringMatching(/^Not yet certified by Revenu Québec/), expect.stringMatching(/^Todavía no certificada por Revenu Québec/)]);
    for (const h of Object.values(HOME)) {
      expect(h.certification.steps.map((s) => s.done)).toEqual([true, false, false]);
      expect(texts({ ...h, day: null }).join(' ')).not.toMatch(/\d\s?\$|\$\s?\d|gratuit|free\b|gratis|garanti|guarantee|bientôt|soon|pronto/i);
    }
    expect(new URL(CERTIFIED_LIST).host).toBe('www.revenuquebec.ca');
  });

  it('never leave a sign alone at the start of a line', () => {
    expect(texts(HOME.fr).filter((t) => / [?:;!$]/.test(t))).toEqual([]);
    expect(HOME.fr.day.rows[0].time).toBe('10\u00a0h\u00a030');
  });
});

describe('the files of the site', () => {
  it('robots.txt and sitemap.xml name the site of the shared links', () => {
    expect(read('robots.txt')).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
    expect([...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])).toEqual(['/', '/register', '/login', '/aide', '/confidentialite'].map((p) => `${SITE_URL}${p}`));
  });

  it('every picture of the page and every icon of the manifest is there', () => {
    const { icons } = JSON.parse(read('manifest.webmanifest')) as { icons: { src: string }[] };
    for (const f of [...icons.map((i) => i.src), ...HOME.fr.day.rows.map((r) => `/accueil/${r.picture}.webp`), '/favicon.ico', '/icon.svg', '/apple-touch-icon.png', '/partage.png']) expect([f, existsSync(site(f))]).toEqual([f, true]);
  });
});
