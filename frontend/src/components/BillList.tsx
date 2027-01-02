/**
 * Plusieurs additions à la fois (une table séparée, deux additions qui viennent d'échanger des articles) : où en est chacune, et
 * leur impression d'un coup, chacune sur son papier et une seule fois.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import ReceiptSheet from './ReceiptSheet';
import type { PrintedBill, SplitBill } from '../lib/api';
import { printSheets, takePrintNext } from '../lib/print';
import { money, saleError } from '../lib/sales';

function stateOf(b: SplitBill, paying: boolean): { text: string; link: { to: string; text: string; main?: boolean } } {
  if (b.refused) return { text: b.refused.id === b.id ? 'Refusée par le MEV-WEB' : paying ? "Sa part est refusée par le MEV-WEB : l'addition compte encore en entier" : 'Son changement est refusé par le MEV-WEB : elle compte encore comme avant', link: { to: b.refused.id, text: 'Refaire' } };
  if (b.groupedInto) return { text: `Groupée avec l'addition ${b.groupedInto.noTrans}`, link: { to: b.groupedInto.id, text: 'Ouvrir' } };
  if (b.closedBy) return { text: b.closedBy.printMode === 'PSP' ? 'Parti sans payer' : 'Payée', link: { to: b.closedBy.id, text: `Reçu ${b.closedBy.noTrans}` } };
  if (b.toSend) return { text: 'À envoyer', link: { to: b.id, text: 'Envoyer', main: true } };
  return { text: b.given ? 'Remise au client' : b.toPrint ? 'À imprimer' : 'Pas encore remise', link: paying ? { to: b.id, text: 'Encaisser', main: true } : { to: b.id, text: 'Ouvrir' } };
}

interface Props {
  bills: SplitBill[];
  /** What each one is for the person who reads: « Client 2 », « Table 6 ». */
  name: (b: SplitBill, i: number) => string;
  label: string;
  /** They are there to be paid, one after the other. */
  paying?: boolean;
  /** Printed as soon as they show, if printNext was called with it (lib/print.ts). */
  printKey: string;
  /** Asks the server what to print, each one noted. `again`: nothing had come out of the printer for these. */
  take: (again?: string[]) => Promise<PrintedBill[]>;
  onPrinted: (ids: string[]) => void;
}

export default function BillList({ bills, name, label, paying = false, printKey, take, onPrinted }: Props) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sheets, setSheets] = useState<PrintedBill[]>([]);
  const paper = useRef<HTMLDivElement>(null);

  /** The server notes each print before the printer opens, and gives what is left to print: another screen may have been faster. */
  const print = useCallback(async (again?: string[]) => {
    setBusy(true);
    setError('');
    let printed: PrintedBill[] = [];
    try {
      printed = await take(again);
      if (printed.length) {
        flushSync(() => setSheets(printed));
        await printSheets(Array.from(paper.current!.querySelectorAll<HTMLElement>('.receipt-sheet')));
      }
    } catch (err) {
      setError(saleError(err as never));
    } finally {
      setBusy(false);
      onPrinted(printed.map((p) => p.id));
    }
  }, [take, onPrinted]);

  const waiting = bills.filter((b) => b.toPrint);
  useEffect(() => {
    if (waiting.length && takePrintNext(printKey)) void print();
  }, [waiting.length, printKey, print]);

  return (
    <>
      {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{error}</div>}
      {(waiting.length > 0 || sheets.length > 0) && (
        <div className="card !p-4 flex flex-wrap items-center gap-3" data-testid="printing">
          {waiting.length > 0
            ? <button type="button" className="btn-primary disabled:opacity-50" disabled={busy} onClick={() => void print()}>{waiting.length > 1 ? `Imprimer les ${waiting.length} additions` : `Imprimer l'addition ${waiting[0].noTrans}`}</button>
            : (
              <p className="text-sm text-gray-600">
                {sheets.length > 1 ? `${sheets.length} additions imprimées` : 'Addition imprimée'}.{' '}
                <button type="button" className="text-brand-700 underline disabled:opacity-50" disabled={busy} onClick={() => void print(sheets.map((s) => s.id))}>Rien n&apos;est sorti ? Réessayer</button>
              </p>
            )}
        </div>
      )}
      <ol className="card !p-4 divide-y divide-gray-100" aria-label={label}>
        {bills.map((b, i) => {
          const { text, link } = stateOf(b, paying);
          return (
            <li key={b.id} className="py-3 first:pt-0 last:pb-0 flex items-center gap-3 text-sm" data-testid="split-bill">
              <div className="flex-1 min-w-0">
                <p className="font-medium text-gray-900 tabular-nums">{name(b, i)} : {money(b.totalCents)}</p>
                <p className={b.refused ? 'text-red-700' : 'text-gray-600'}>Addition {b.noTrans} · {text}</p>
              </div>
              <Link href={`/transactions/${link.to}`} className={`${link.main ? 'btn-primary' : 'btn-secondary'} shrink-0`} aria-label={`${link.text} (${name(b, i).toLowerCase()})`}>{link.text}</Link>
            </li>
          );
        })}
      </ol>
      <div ref={paper} className="hidden print:block">{sheets.map(({ id, receipt }) => <ReceiptSheet key={id} lines={receipt.text80mm} qr={receipt.qr} />)}</div>
    </>
  );
}
