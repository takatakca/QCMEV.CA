/**
 * Impression d'un document de vente (components/ReceiptSheet.tsx). Une facture s'imprime une seule fois (Revenu Québec,
 * « Modes d'impression ») : la page demande d'abord au serveur (POST /transactions/:id/printed), puis appelle printSheet.
 */

/** Opens the browser's print window with only these sheets on the paper, each on its own page. */
export async function printSheets(sheets: HTMLElement[]): Promise<void> {
  await Promise.all(sheets.flatMap((s) => Array.from(s.querySelectorAll('img'))).map((img) => img.decode().catch(() => undefined))); // never without its QR code
  for (const s of sheets) s.dataset.printing = 'true'; // without it, the browser's own print command prints a notice (globals.css)
  const done = () => {
    for (const s of sheets) delete s.dataset.printing;
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
export const printSheet = (sheet: HTMLElement) => printSheets([sheet]);

/** A document that was just issued is handed to the customer at once: the page that opens it prints it, one time. */
let next: string | null = null;
export const printNext = (id: string) => { next = id; };
export function takePrintNext(id: string): boolean {
  const yes = next === id;
  if (yes) next = null;
  return yes;
}

/** What this browser used last: each register keeps its own device, support and service. Without storage, nothing is kept. */
export function remembered(key: 'device' | 'support' | 'service'): string {
  try { return localStorage.getItem(`takatak_${key}`) ?? ''; } catch { return ''; }
}
export function remember(key: 'device' | 'support' | 'service', value: string): void {
  try { localStorage.setItem(`takatak_${key}`, value); } catch { /* private window: chosen again next time */ }
}
/** The support of an invoice, here: paper, until another one is chosen. */
export function usualSupport(): string {
  const support = remembered('support');
  return support === 'ELE' || support === 'PEL' ? support : 'PAP';
}
