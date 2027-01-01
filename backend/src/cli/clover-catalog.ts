// Offline QCMEV fixtures only. A reference must come from the original
// flat export, independently of the pages received for verification.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { previewCloverItem } from './clover-preview';

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function packCatalog(input: unknown, size: number) {
  if (!Number.isSafeInteger(size) || size < 1) throw new Error('Invalid page size');
  if (!object(input) || !Array.isArray(input.elements) || !input.elements.length ||
      Object.keys(input).some(k => !['currency', 'scan', 'quantity', 'elements'].includes(k))) {
    throw new Error('Expected one complete flat fixture');
  }
  const { elements, ...request } = input;
  const snapshotId = createHash('sha256').update(JSON.stringify(elements)).digest('hex');
  const pages = [];
  for (let offset = 0; offset < elements.length; offset += size) {
    pages.push({ offset, snapshotId, elements: elements.slice(offset, offset + size) });
  }
  const packed = { ...request, snapshotId, total: elements.length, pages };
  // Validate the actual output with the consumer, including IDs on later pages.
  previewCloverItem(packed);
  return packed;
}

export function previewPinnedCatalog(input: unknown, expected: string) {
  if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/.test(expected) ||
      !object(input) || input.snapshotId !== expected || !Array.isArray(input.pages)) {
    throw new Error('Expected pages from the original catalog');
  }
  // The reader validates offsets, every page label and the complete row digest.
  return previewCloverItem(input);
}

export function catalogCommand(args: string[], input: unknown): string {
  const [command, arg] = args;
  if (command === 'reference' && args.length === 1) {
    return packCatalog(input, Number.MAX_SAFE_INTEGER).snapshotId;
  }
  if (command === 'pack' && args.length === 2 && /^[1-9]\d*$/.test(arg)) {
    return JSON.stringify(packCatalog(input, Number(arg)));
  }
  if (command === 'verify' && args.length === 2) {
    return JSON.stringify(previewPinnedCatalog(input, arg));
  }
  throw new Error('Invalid catalog command');
}

if (require.main === module) {
  try {
    const result = catalogCommand(process.argv.slice(2), JSON.parse(readFileSync(0, 'utf8')));
    process.stdout.write(result + '\n');
  } catch {
    process.stderr.write('Catalog refused. Use reference, pack <size> or verify <original-id> with a valid fixture.\n');
    process.exitCode = 1;
  }
}
