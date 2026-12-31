// Offline inventory matching only. No Clover credentials, order submission,
// taxes, fiscal documents or payments. The caller supplies the merchant currency.
import { readFileSync } from 'node:fs';
import { lineTotal } from '../common/money';

type Row = Record<string, unknown>;
function row(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Treat scanner and catalog padding alike, preserving internal SKU spaces.
function identifier(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function retail(value: string): string | undefined {
  if (!/^\d{12,13}$/.test(value)) return;
  const digits = value.padStart(13, '0');
  const sum = [...digits].reduce((n, digit, i) => n + Number(digit) * (i % 2 ? 3 : 1), 0);
  if (sum % 10 === 0) return digits;
}

function sku(value: string): string | undefined {
  if (/^[A-Za-z0-9 -]{1,40}$/.test(value)) return value.toUpperCase();
}

export function previewCloverItem(input: unknown) {
  if (!row(input) || input.currency !== 'CAD' || typeof input.scan !== 'string'
      || !Array.isArray(input.elements) || !input.elements.every(row)) {
    throw new Error('Expected CAD inventory, text scan and Clover elements');
  }
  const scan = identifier(input.scan);
  const code = retail(scan);
  const stock = sku(scan);
  const candidates = input.elements.filter(item =>
    (code !== undefined && retail(identifier(item.code)) === code) ||
    (stock !== undefined && sku(identifier(item.sku)) === stock));
  if (candidates.length !== 1) throw new Error('Expected one unambiguous inventory match');
  const item = candidates[0];
  // A second snapshot of this id can disagree on price or availability
  // even if it no longer has the scanned SKU or barcode.
  if (input.elements.some(other => other !== item && other.id === item.id)) {
    throw new Error('Expected one unambiguous inventory item id');
  }
  const control = (s: string) => [...s].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
  if (typeof item.id !== 'string' || !item.id.trim() || item.id !== item.id.trim() ||
      control(item.id) || typeof item.name !== 'string' ||
      !item.name.trim() || item.name.length > 100 || control(item.name) ||
      (item.deleted !== undefined && item.deleted !== false) ||
      (item.available !== undefined && item.available !== true)) {
    throw new Error('Missing or unavailable inventory item');
  }
  if (item.priceType !== 'FIXED' || typeof item.price !== 'number' ||
      !Number.isSafeInteger(item.price) || item.price < 0) throw new Error('Expected fixed price in cents');
  const quantity = input.quantity === undefined ? '1' : input.quantity;
  if (typeof quantity !== 'string' || !/^[1-9]\d{0,5}$/.test(quantity)) throw new Error('Expected whole units');
  return { previewOnly: true, itemId: item.id, description: item.name, quantity,
    unitPriceCents: item.price, subtotalCents: lineTotal(item.price, quantity) };
}

if (require.main === module) {
  try {
    process.stdout.write(JSON.stringify(previewCloverItem(JSON.parse(readFileSync(0, 'utf8')))) + '\n');
  } catch {
    process.stderr.write('Clover preview refused: check CAD, identifier, item, fixed price and quantity.\n');
    process.exitCode = 1;
  }
}
