/**
 * The electronic document as a PDF, to attach to an e-mail or a text message: the 42 columns of the receipt, the QR code and,
 * under it, the link « Consulter la transaction en ligne ». A page as wide as the text, easy to read on a phone, and as long
 * as it takes. Written here rather than by a library: plain text in Courier, which every PDF reader has, so that nothing is
 * embedded, and the same document always gives the same bytes.
 */
import { deflateSync } from 'zlib';
import * as QRCode from 'qrcode';
import { LINK_TEXT, QR_LINE, RECEIPT_WIDTH } from './receipt-renderer';

export interface PdfDocument {
  lines: string[];
  qrContent: string;
  title: string;
  author: string;
  /** When it was issued: AAAAMMJJhhmmss, and the offset in force (-05:00). */
  datTrans: string;
  utc: string;
}

// In points (1/72 inch). Courier is 0.6 em wide.
const FONT = 10;
const LEADING = 12;
const MARGIN = 24;
const QR = 168;
const WIDTH = RECEIPT_WIDTH * FONT * 0.6 + 2 * MARGIN;
/** A page is 14,400 points high at most. */
const LINES_PER_PAGE = 1_000;

/** The characters of Windows-1252 that are not in ISO 8859-1: €, œ, ’, «…» */
const WINDOWS = new Map(Array.from(new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 32 }, (_, i) => 0x80 + i)), (c, i) => [c, 0x80 + i]));
const ALIKE: Record<string, string> = { đ: 'd', Đ: 'D', ł: 'l', Ł: 'L', '‐': '-', '‑': '-', '−': '-' };
const byteOf = (c: string): number | undefined => {
  const n = c.codePointAt(0) as number;
  return (n >= 0x20 && n < 0x7f) || (n >= 0xa0 && n <= 0xff) ? n : WINDOWS.get(c);
};
/** One byte a character, so the columns stay aligned. A letter Courier does not have loses its accent (« Phở » → « Pho »); a sign of another script becomes « ? ». */
export const toCourier = (s: string): Buffer => Buffer.from(Array.from(s.normalize('NFC'), (c) => byteOf(c) ?? byteOf(ALIKE[c] ?? Array.from(c.normalize('NFKD'))[0]) ?? 0x3f));

const hex = (b: Buffer) => `<${b.toString('hex')}>`;
/** A title or a name, in any script (UTF-16, big-endian). */
const text = (s: string) => hex(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(s, 'utf16le').swap16()]));
const n = (x: number) => String(Math.round(x * 1000) / 1000);

/** The dark squares, one unit each, from (0, 0) at the bottom left: a rectangle for each run, slightly high to leave no gap between rows. */
function squares(content: string): { size: number; path: string } {
  const { size, data } = QRCode.create(content, { errorCorrectionLevel: 'M' }).modules;
  const runs: string[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let w = 0;
      while (x + w < size && data[y * size + x + w]) w++;
      if (w) runs.push(`${x} ${size - y - 1} ${w} 1.03 re`);
      x += w;
    }
  }
  return { size, path: `${runs.join('\n')}\nf` };
}

export function receiptPdf(doc: PdfDocument): Buffer {
  const objects: Buffer[] = [];
  const put = (body: string, stream?: Buffer): number => objects.push(stream ? Buffer.concat([Buffer.from(`${body}\nstream\n`), stream, Buffer.from('\nendstream')]) : Buffer.from(body));
  const PAGES = put(''); // written last, when its pages are known
  const font = put('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');
  const pages: number[] = [];

  for (let first = 0; first < doc.lines.length; first += LINES_PER_PAGE) {
    const lines = doc.lines.slice(first, first + LINES_PER_PAGE);
    const height = 2 * MARGIN + lines.length * LEADING + (lines.includes(QR_LINE) ? QR : 0);
    const ops: string[] = [];
    let links = '';
    let top = height - MARGIN;
    for (const line of lines) {
      if (line === QR_LINE) {
        const { size, path } = squares(doc.qrContent);
        ops.push(`q ${n(QR / size)} 0 0 ${n(QR / size)} ${n((WIDTH - QR) / 2)} ${n(top - LEADING / 2 - QR)} cm`, path, 'Q');
        top -= LEADING + QR;
        continue;
      }
      const baseline = top - FONT * 0.8;
      const isLink = line.trim() === LINK_TEXT;
      if (isLink) {
        const x = MARGIN + line.indexOf(LINK_TEXT) * FONT * 0.6;
        const right = x + LINK_TEXT.length * FONT * 0.6;
        ops.push('0.11 0.31 0.85 rg', `${n(x)} ${n(baseline - 1.5)} ${n(right - x)} 0.6 re f`);
        const link = put(`<< /Type /Annot /Subtype /Link /Rect [${[x, baseline - 3, right, top].map(n).join(' ')}] /Border [0 0 0] /Contents ${text(LINK_TEXT)} /A << /S /URI /URI ${hex(Buffer.from(doc.qrContent))} >> >>`);
        links = ` /Annots [${link} 0 R]`;
      }
      if (line.trim()) ops.push(`BT /F1 ${FONT} Tf ${MARGIN} ${n(baseline)} Td ${hex(toCourier(line))} Tj ET`);
      if (isLink) ops.push('0 g');
      top -= LEADING;
    }
    const content = deflateSync(Buffer.from(ops.join('\n')));
    const contents = put(`<< /Length ${content.length} /Filter /FlateDecode >>`, content);
    pages.push(put(`<< /Type /Page /Parent ${PAGES} 0 R /MediaBox [0 0 ${n(WIDTH)} ${n(height)}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${contents} 0 R${links} >>`));
  }
  objects[PAGES - 1] = Buffer.from(`<< /Type /Pages /Kids [${pages.map((p) => `${p} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  const catalog = put(`<< /Type /Catalog /Pages ${PAGES} 0 R /Lang (fr-CA) /ViewerPreferences << /DisplayDocTitle true >> >>`);
  const info = put(`<< /Title ${text(doc.title)} /Author ${text(doc.author)} /CreationDate (D:${doc.datTrans}${doc.utc.replace(':', "'")}') >>`);

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n', 'latin1')];
  const offsets: number[] = [];
  let at = parts[0].length;
  for (const [i, body] of objects.entries()) {
    const object = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]);
    offsets.push(at);
    at += object.length;
    parts.push(object);
  }
  const xref = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${xref}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  return Buffer.concat(parts);
}
