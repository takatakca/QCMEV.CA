/**
 * La vente d'exemple de la page d'accueil : un casse-croûte fictif, et la facture que la caisse imprimerait, ligne par ligne.
 * Elle doit rester celle du backend (receipts/receipt-renderer.ts) : backend/test/home.spec.ts compare les deux.
 */
import type { MenuItem } from './menu';
import { priceSale, SaleLine } from './price-changes';

const item = (name: string, unitPriceCents: number): MenuItem => ({ id: name, name, contents: null, drinks: 0, category: null, unitPriceCents, tax: 'FP', alcohol: false, notCovered: false, available: true });
export const SAMPLE_MENU = [item('Poutine régulière', 1095), item('Hot-dog vapeur', 375), item('Cheeseburger', 925), item('Frites', 550), item('Café', 275), item('Tarte au sucre', 595)];
export const SAMPLE_START: SaleLine[] = [
  { description: 'Poutine régulière', quantity: 2, unitPrice: 10.95, taxCode: 'FP' },
  { description: 'Hot-dog vapeur', quantity: 1, unitPrice: 3.75, taxCode: 'FP' },
  { description: 'Café', quantity: 1, unitPrice: 2.75, taxCode: 'FP' },
];
export const SAMPLE_BUSINESS = { name: 'Casse-croûte Exemple', address: '1 rue Exemple', city: 'Montréal', postalCode: 'H2X 1Y4', noTPS: '123456789RT0001', noTVQ: '1234567890TQ0001' };

const WIDTH = 42;
const [dashes, rule] = ['-'.repeat(WIDTH), '='.repeat(WIDTH)];
const center = (s: string) => ' '.repeat(Math.floor((WIDTH - s.length) / 2)) + s;
const row = (left: string, cents: number, after = '') => {
  const right = `${(cents / 100).toFixed(2).replace('.', ',')} $${after}`;
  return left.padEnd(WIDTH - right.length) + right;
};

/** Les lignes avant et après le code QR, et le total. */
export function sampleReceipt(lines: SaleLine[]): { before: string[]; after: string[]; totalCents: number } {
  const b = SAMPLE_BUSINESS;
  const t = priceSale(lines);
  return {
    before: [
      ...[b.name, b.address, `${b.city} (Québec) ${b.postalCode}`].map(center), dashes,
      'Date : 2027-01-02 12:15:04 (-05:00)', 'Transaction : 37', dashes,
      ...lines.map((l) => row(`${l.quantity} x ${l.description}`, Math.round(l.unitPrice * 100) * l.quantity, ` ${l.taxCode}`)), dashes,
      row('Sous-total', t.subtotalCents), `No TPS : ${b.noTPS}`, `No TVQ : ${b.noTVQ}`, 'Paiement : Carte de débit', rule,
      row('TPS 5 % :', t.tpsCents), row('TVQ 9,975 % :', t.tvqCents), row('TOTAL :', t.totalCents), center('PAIEMENT REÇU'),
    ],
    after: [...['2027-01-02 12:15:05', 'SIMULATEUR-0037', 'SIMULATEUR-01'].map(center), rule],
    totalCents: t.totalCents,
  };
}

/** Un code QR de 29 modules. Il dit : « Exemple Takatak MEV : vente fictive ». */
export const SAMPLE_QR = { size: 29, path: 'M0 0h7v1h-7zM8 0h1v1h-1zM10 0h1v1h-1zM13 0h2v1h-2zM16 0h1v1h-1zM22 0h7v1h-7zM0 1h1v1h-1zM6 1h1v1h-1zM10 1h2v1h-2zM13 1h3v1h-3zM17 1h1v1h-1zM19 1h2v1h-2zM22 1h1v1h-1zM28 1h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3zM6 2h1v1h-1zM9 2h1v1h-1zM14 2h1v1h-1zM17 2h1v1h-1zM22 2h1v1h-1zM24 2h3v1h-3zM28 2h1v1h-1zM0 3h1v1h-1zM2 3h3v1h-3zM6 3h1v1h-1zM8 3h2v1h-2zM11 3h1v1h-1zM16 3h1v1h-1zM18 3h1v1h-1zM22 3h1v1h-1zM24 3h3v1h-3zM28 3h1v1h-1zM0 4h1v1h-1zM2 4h3v1h-3zM6 4h1v1h-1zM8 4h1v1h-1zM10 4h1v1h-1zM12 4h1v1h-1zM18 4h1v1h-1zM20 4h1v1h-1zM22 4h1v1h-1zM24 4h3v1h-3zM28 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM8 5h2v1h-2zM16 5h1v1h-1zM19 5h2v1h-2zM22 5h1v1h-1zM28 5h1v1h-1zM0 6h7v1h-7zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM14 6h1v1h-1zM16 6h1v1h-1zM18 6h1v1h-1zM20 6h1v1h-1zM22 6h7v1h-7zM8 7h3v1h-3zM12 7h2v1h-2zM15 7h1v1h-1zM17 7h3v1h-3zM0 8h1v1h-1zM4 8h1v1h-1zM6 8h3v1h-3zM11 8h1v1h-1zM13 8h1v1h-1zM17 8h1v1h-1zM21 8h5v1h-5zM28 8h1v1h-1zM0 9h1v1h-1zM2 9h1v1h-1zM7 9h1v1h-1zM9 9h1v1h-1zM11 9h8v1h-8zM20 9h5v1h-5zM28 9h1v1h-1zM0 10h2v1h-2zM6 10h2v1h-2zM9 10h1v1h-1zM15 10h2v1h-2zM18 10h1v1h-1zM22 10h1v1h-1zM25 10h1v1h-1zM28 10h1v1h-1zM1 11h1v1h-1zM3 11h3v1h-3zM9 11h1v1h-1zM12 11h1v1h-1zM14 11h1v1h-1zM17 11h1v1h-1zM21 11h3v1h-3zM25 11h1v1h-1zM28 11h1v1h-1zM1 12h2v1h-2zM4 12h5v1h-5zM10 12h1v1h-1zM13 12h2v1h-2zM16 12h2v1h-2zM19 12h3v1h-3zM27 12h1v1h-1zM0 13h1v1h-1zM2 13h2v1h-2zM5 13h1v1h-1zM7 13h3v1h-3zM11 13h2v1h-2zM15 13h2v1h-2zM20 13h1v1h-1zM22 13h5v1h-5zM28 13h1v1h-1zM0 14h3v1h-3zM5 14h2v1h-2zM10 14h6v1h-6zM17 14h2v1h-2zM21 14h2v1h-2zM24 14h1v1h-1zM28 14h1v1h-1zM1 15h2v1h-2zM5 15h1v1h-1zM8 15h1v1h-1zM11 15h1v1h-1zM13 15h1v1h-1zM15 15h3v1h-3zM19 15h2v1h-2zM22 15h4v1h-4zM27 15h2v1h-2zM0 16h3v1h-3zM5 16h2v1h-2zM8 16h4v1h-4zM13 16h1v1h-1zM15 16h1v1h-1zM17 16h1v1h-1zM19 16h1v1h-1zM21 16h1v1h-1zM25 16h1v1h-1zM28 16h1v1h-1zM0 17h1v1h-1zM2 17h1v1h-1zM4 17h1v1h-1zM8 17h1v1h-1zM11 17h1v1h-1zM13 17h4v1h-4zM18 17h2v1h-2zM22 17h3v1h-3zM27 17h2v1h-2zM3 18h1v1h-1zM5 18h3v1h-3zM11 18h1v1h-1zM15 18h4v1h-4zM20 18h2v1h-2zM28 18h1v1h-1zM2 19h1v1h-1zM4 19h1v1h-1zM9 19h2v1h-2zM12 19h1v1h-1zM14 19h2v1h-2zM17 19h2v1h-2zM20 19h1v1h-1zM23 19h1v1h-1zM25 19h1v1h-1zM28 19h1v1h-1zM0 20h5v1h-5zM6 20h1v1h-1zM9 20h2v1h-2zM12 20h3v1h-3zM16 20h10v1h-10zM27 20h1v1h-1zM8 21h2v1h-2zM11 21h1v1h-1zM15 21h2v1h-2zM18 21h3v1h-3zM24 21h1v1h-1zM26 21h1v1h-1zM0 22h7v1h-7zM8 22h1v1h-1zM10 22h2v1h-2zM13 22h3v1h-3zM17 22h1v1h-1zM20 22h1v1h-1zM22 22h1v1h-1zM24 22h2v1h-2zM28 22h1v1h-1zM0 23h1v1h-1zM6 23h1v1h-1zM10 23h1v1h-1zM13 23h1v1h-1zM16 23h2v1h-2zM19 23h2v1h-2zM24 23h1v1h-1zM0 24h1v1h-1zM2 24h3v1h-3zM6 24h1v1h-1zM8 24h2v1h-2zM13 24h1v1h-1zM17 24h1v1h-1zM19 24h7v1h-7zM0 25h1v1h-1zM2 25h3v1h-3zM6 25h1v1h-1zM11 25h1v1h-1zM13 25h4v1h-4zM18 25h1v1h-1zM20 25h1v1h-1zM25 25h2v1h-2zM28 25h1v1h-1zM0 26h1v1h-1zM2 26h3v1h-3zM6 26h1v1h-1zM9 26h7v1h-7zM18 26h4v1h-4zM27 26h2v1h-2zM0 27h1v1h-1zM6 27h1v1h-1zM9 27h2v1h-2zM12 27h1v1h-1zM14 27h4v1h-4zM21 27h3v1h-3zM25 27h1v1h-1zM27 27h2v1h-2zM0 28h7v1h-7zM8 28h2v1h-2zM13 28h1v1h-1zM15 28h1v1h-1zM17 28h1v1h-1zM20 28h1v1h-1zM23 28h2v1h-2zM26 28h2v1h-2z' };
