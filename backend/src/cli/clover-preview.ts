// Offline inventory matching only. No Clover credentials, order submission,
// taxes, fiscal documents or payments. The caller supplies the merchant currency.
import { createHash } from 'node:crypto';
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

const control = (s: string) => [...s].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);

function validId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id === id.trim() && !control(id);
}

// This envelope describes one offline fixture, not a Clover API response.
// Reject unknown metadata rather than silently ignoring a continuation.
function catalogRows(input: Row): Row[] {
  const common = ['currency', 'scan', 'quantity'];
  if ('elements' in input) {
    if (Object.keys(input).some(k => ![...common, 'elements'].includes(k)) ||
        !Array.isArray(input.elements) || !input.elements.every(row)) {
      throw new Error('Expected a flat catalog without pagination metadata');
    }
    return input.elements;
  }

  const { pages, total, snapshotId } = input;
  if (Object.keys(input).some(k => ![...common, 'pages', 'total', 'snapshotId'].includes(k)) ||
      !Array.isArray(pages) || typeof total !== 'number' || !Number.isSafeInteger(total) || total < 1) {
    throw new Error('Expected catalog pages and a positive item count');
  }
  // A single untagged page cannot mix pages. Never infer a missing
  // reference for multiple pages from the potentially mixed input itself.
  const versioned = pages.length > 1 || 'snapshotId' in input;
  if (versioned && (typeof snapshotId !== 'string' || !/^[a-f0-9]{64}$/.test(snapshotId))) {
    throw new Error('Expected a catalog snapshot id');
  }
  const ids = new Set<string>();
  const rows: Row[] = [];
  for (const page of pages) {
    if (!row(page) || Object.keys(page).some(k => k !== 'offset' && k !== 'elements' && k !== 'snapshotId') ||
        page.offset !== rows.length || !Array.isArray(page.elements) || !page.elements.length ||
        page.elements.length > total - rows.length) {
      throw new Error('Invalid catalog page or offset');
    }
    if (page.snapshotId !== snapshotId) throw new Error('Mismatched catalog snapshot id');
    for (const item of page.elements) {
      if (!row(item) || !validId(item.id) || ids.has(item.id)) {
        throw new Error('Invalid or duplicate catalog id');
      }
      ids.add(item.id);
      rows.push(item);
    }
  }
  if (rows.length !== total) throw new Error('Incomplete catalog');
  // Verify all rows, including those after a match. This checks fixture
  // consistency only, not the authenticity of the supplied reference.
  if (versioned && createHash('sha256').update(JSON.stringify(rows)).digest('hex') !== snapshotId) {
    throw new Error('Catalog snapshot content mismatch');
  }
  return rows;
}

export function previewCloverItem(input: unknown) {
  if (!row(input) || input.currency !== 'CAD' || typeof input.scan !== 'string') {
    throw new Error('Expected CAD inventory and text scan');
  }
  const elements = catalogRows(input);
  const scan = identifier(input.scan);
  const code = retail(scan);
  const stock = sku(scan);
  const candidates = elements.filter(item =>
    (code !== undefined && retail(identifier(item.code)) === code) ||
    (stock !== undefined && sku(identifier(item.sku)) === stock));
  if (candidates.length !== 1) throw new Error('Expected one unambiguous inventory match');
  const item = candidates[0];
  // A second snapshot of this id can disagree on price or availability
  // even if it no longer has the scanned SKU or barcode.
  if (elements.some(other => other !== item && other.id === item.id)) {
    throw new Error('Expected one unambiguous inventory item id');
  }
  if (!validId(item.id) || typeof item.name !== 'string' ||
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
    process.stderr.write('Clover preview refused: check CAD, catalog snapshot, identifier, item, fixed price and quantity.\n');
    process.exitCode = 1;
  }
}
