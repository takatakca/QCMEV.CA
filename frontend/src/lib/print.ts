/**
 * Impression d'un document de vente (components/ReceiptSheet.tsx). Une facture s'imprime une seule fois (Revenu Québec,
 * « Modes d'impression ») : la page demande d'abord au serveur (POST /transactions/:id/printed), puis appelle printSheet.
 */

/** The print window that is open, until the browser says that it is over. */
let printing: Promise<void> = Promise.resolve();

/** Opens the browser's print window with only these sheets on the paper, each on its own page. */
export async function printSheets(sheets: HTMLElement[]): Promise<void> {
  await Promise.all(sheets.flatMap((s) => Array.from(s.querySelectorAll('img'))).map((img) => img.decode().catch(() => undefined))); // never without its QR code
  for (const s of sheets) s.dataset.printing = 'true'; // without it, the browser's own print command prints a notice (globals.css)
  printing = new Promise((over) => {
    const done = () => {
      for (const s of sheets) delete s.dataset.printing;
      window.removeEventListener('afterprint', done);
      over();
    };
    window.addEventListener('afterprint', done);
    window.setTimeout(over, 20_000); // a browser that never says it
  });
  window.print();
}
export const printSheet = (sheet: HTMLElement) => printSheets([sheet]);
/** After the one that is open, if any: an invoice, then the slip of the kitchen, which may go to another printer. Answers once it is over. */
export async function printAfter(sheet: HTMLElement): Promise<void> {
  await printing;
  await printSheet(sheet);
  await printing;
}

/** A document that was just issued is handed to the customer at once: the page that opens it prints it, one time. */
let next: string | null = null;
export const printNext = (id: string) => { next = id; };
export function takePrintNext(id: string): boolean {
  const yes = next === id;
  if (yes) next = null;
  return yes;
}

/** A sale or an order that was just entered: its page gives the kitchen its slip at once, where this browser always does (components/KitchenSlip.tsx). */
let entered: string | null = null;
export const justEntered = (id: string) => { entered = id; };
export function takeEntered(id: string): boolean {
  const yes = entered === id;
  if (yes) entered = null;
  return yes;
}

/** What this browser used last: each register keeps its own device, support and service; `kitchen`: it always prints the slip. Without storage, nothing is kept. */
type Kept = 'device' | 'support' | 'service' | 'kitchen';
export function remembered(key: Kept): string {
  try { return localStorage.getItem(`takatak_${key}`) ?? ''; } catch { return ''; }
}
export function remember(key: Kept, value: string): void {
  try { localStorage.setItem(`takatak_${key}`, value); } catch { /* private window: chosen again next time */ }
}
/** The support of an invoice, here: paper, until another one is chosen. */
export function usualSupport(): string {
  const support = remembered('support');
  return support === 'ELE' || support === 'PEL' ? support : 'PAP';
}
