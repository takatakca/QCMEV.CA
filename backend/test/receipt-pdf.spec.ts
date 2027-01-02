/** The electronic document as a PDF, read back object by object: what it says, its QR code, its link, and a sound file. */
import { inflateSync } from 'zlib';
import { PdfDocument, receiptPdf, toCourier } from '../src/receipts/receipt-pdf';
import { LINK_TEXT, QR_LINE } from '../src/receipts/receipt-renderer';

const center = (s: string) => ' '.repeat(Math.floor((42 - s.length) / 2)) + s;
const LINK = 'https://exemple.test/qr?f=e1.ABC%2Bdef';
const doc = (o: Partial<PdfDocument> = {}): PdfDocument => ({
  lines: [center('Crêperie « L’Œuf »'), '1 x Café (à emporter) 50 % \\       5,00 $ FP', '', center('PAIEMENT REÇU'), QR_LINE, center(LINK_TEXT), '='.repeat(42)],
  qrContent: LINK, title: 'Facture 12 du 2027-01-01 · Crêperie « L’Œuf »', author: 'Crêperie « L’Œuf »', datTrans: '20270101183000', utc: '-05:00', ...o,
});

/** The objects as the cross-reference table finds them: an offset that is wrong does not start with its object. */
function open(pdf: Buffer): string[] {
  const raw = pdf.toString('latin1');
  const at = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(raw)?.[1]);
  const table = raw.slice(at);
  expect(table.startsWith('xref\n')).toBe(true);
  const offsets = [...table.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  expect(table).toContain(`xref\n0 ${offsets.length + 1}\n`);
  return offsets.map((o, i) => {
    expect(raw.slice(o).startsWith(`${i + 1} 0 obj\n`)).toBe(true);
    return raw.slice(o + `${i + 1} 0 obj\n`.length, raw.indexOf('\nendobj\n', o));
  });
}
const streams = (objects: string[]) => objects.filter((o) => o.includes('/FlateDecode')).map((o) => {
  const body = Buffer.from(o.slice(o.indexOf('\nstream\n') + 8, o.lastIndexOf('\nendstream')), 'latin1');
  expect(Number(/\/Length (\d+)/.exec(o)?.[1])).toBe(body.length);
  return inflateSync(body).toString('latin1');
});
const said = (content: string) => [...content.matchAll(/<([0-9a-f]*)> Tj/g)].map((m) => new TextDecoder('windows-1252').decode(Buffer.from(m[1], 'hex')));

describe('the electronic document as a PDF', () => {
  it('says every line of the receipt, in order, and draws the QR code in the place of its line', () => {
    const d = doc();
    const objects = open(receiptPdf(d));
    const [content] = streams(objects);
    expect(said(content)).toEqual(d.lines.filter((l) => l.trim() && l !== QR_LINE));
    const code = content.indexOf(' cm\n');
    expect(content.slice(0, code)).not.toContain(Buffer.from(LINK_TEXT).toString('hex'));
    expect(content.slice(code).match(/ re$/gm)!.length).toBeGreaterThan(100);
    expect(objects.filter((o) => o.includes('/Type /Page '))).toHaveLength(1);
  });

  it('the link under the code opens the transaction, and the file has a title, an author and a date', () => {
    const objects = open(receiptPdf(doc()));
    const link = objects.find((o) => o.includes('/Subtype /Link')) as string;
    expect(Buffer.from(/\/URI <([0-9a-f]+)>/.exec(link)![1], 'hex').toString()).toBe(LINK);
    const [x1, y1, x2, y2] = /\/Rect \[([^\]]+)\]/.exec(link)![1].split(' ').map(Number);
    const [, , width, height] = /\/MediaBox \[([^\]]+)\]/.exec(objects.find((o) => o.includes('/MediaBox')) as string)![1].split(' ').map(Number);
    expect(x1 >= 0 && y1 >= 0 && x2 > x1 && y2 > y1 && x2 <= width && y2 <= height).toBe(true);
    const info = objects.find((o) => o.includes('/Title')) as string;
    const title = Buffer.from(/\/Title <feff([0-9a-f]+)>/.exec(info)![1], 'hex').swap16().toString('utf16le');
    expect(title).toBe('Facture 12 du 2027-01-01 · Crêperie « L’Œuf »');
    expect(info).toContain("/CreationDate (D:20270101183000-05'00')");
  });

  it('the same document gives the same bytes; a very long one takes several pages', () => {
    expect(receiptPdf(doc()).equals(receiptPdf(doc()))).toBe(true);
    const long = doc({ lines: [...Array.from({ length: 2_300 }, (_, i) => `ligne ${i}`), QR_LINE, center(LINK_TEXT)] });
    const objects = open(receiptPdf(long));
    const heights = objects.filter((o) => o.includes('/MediaBox')).map((o) => Number(/\/MediaBox \[0 0 \S+ (\S+)\]/.exec(o)![1]));
    expect(heights).toHaveLength(3);
    expect(Math.max(...heights)).toBeLessThanOrEqual(14_400);
    expect(streams(objects).flatMap(said)).toHaveLength(2_301);
  });

  it('one byte a character: letters without a place in Courier lose their accent, other scripts are marked', () => {
    const read = (s: string) => new TextDecoder('windows-1252').decode(toCourier(s));
    expect(read('Crème brûlée, 5 €, « œuf » l’été')).toBe('Crème brûlée, 5 €, « œuf » l’été');
    expect(read('Phở bò Huế, bánh đa')).toBe('Pho bò Hue, bánh da');
    expect(read('cafe\u0301')).toBe('café');
    expect(read('寿司')).toBe('??');
    for (const s of ['Phở bò Huế', '寿司', 'œuf']) expect(toCourier(s)).toHaveLength([...s.normalize('NFC')].length);
  });
});
