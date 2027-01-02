/**
 * La table dont l'addition est séparée : ce que chaque client a à payer, et où il en est. Les additions s'impriment toutes d'un
 * coup, chacune sur son papier et une seule fois ; chacune se ferme ensuite sur sa page.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useRouter } from 'next/router';
import Link from 'next/link';
import Layout from '../../../components/Layout';
import ReceiptSheet from '../../../components/ReceiptSheet';
import { getReceipt, getSettlement, getTransaction, markPrinted, SplitBill } from '../../../lib/api';
import { printSheets, takePrintNext } from '../../../lib/print';
import { money, saleError } from '../../../lib/sales';
import { lastSalesList } from '../../../lib/session';

interface Sheet { id: string; text80mm: string[]; qr: { svg: string; content: string } }

function stateOf(b: SplitBill): { text: string; link: { to: string; text: string; main?: boolean } } {
  if (b.refused) return { text: b.refused.id === b.id ? 'Refusée par le MEV-WEB' : "Sa part est refusée par le MEV-WEB : l'addition compte encore en entier", link: { to: b.refused.id, text: 'Refaire' } };
  if (b.closedBy) return { text: b.closedBy.printMode === 'PSP' ? 'Parti sans payer' : 'Payée', link: { to: b.closedBy.id, text: `Reçu ${b.closedBy.noTrans}` } };
  if (b.toSend) return { text: 'À envoyer', link: { to: b.id, text: 'Envoyer', main: true } };
  return { text: b.given ? 'Remise au client' : b.toPrint ? 'À imprimer' : 'Pas encore remise', link: { to: b.id, text: 'Encaisser', main: true } };
}

export default function SplitBillsPage() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const [table, setTable] = useState<{ id: string; number: string | null; bills: SplitBill[] } | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const paper = useRef<HTMLDivElement>(null);

  const load = useCallback(async (wanted: string) => {
    const [tx, state] = await Promise.all([getTransaction(wanted), getSettlement(wanted)]);
    if (state.data.split) setTable({ id: wanted, number: tx.data.tableNumber, bills: state.data.split });
    else await router.replace(`/transactions/${wanted}`);
  }, [router]);
  useEffect(() => {
    if (id) load(id).catch(() => setMissing(true));
  }, [id, load]);

  /** The server notes each print before the printer opens: what it refuses was printed from another screen. */
  const print = useCallback(async (ids: string[], again = false) => {
    setBusy(true);
    setError('');
    try {
      const receipts = await Promise.all(ids.map((b) => getReceipt(b))); // all here before any is noted as printed
      const ready: Sheet[] = [];
      for (let i = 0; i < ids.length; i++) {
        try {
          await markPrinted(ids[i], again);
          ready.push({ id: ids[i], ...receipts[i].data });
        } catch (err) {
          setError(saleError(err as never));
        }
      }
      flushSync(() => setSheets(ready));
      if (ready.length) await printSheets(Array.from(paper.current!.querySelectorAll<HTMLElement>('.receipt-sheet')));
    } catch (err) {
      setError(saleError(err as never));
    } finally {
      setBusy(false);
      if (id) load(id).catch(() => undefined);
    }
  }, [id, load]);

  const shown = table?.id === id ? table : null;
  const toPrint = shown?.bills.filter((b) => b.toPrint).map((b) => b.id) ?? [];
  useEffect(() => {
    if (id && shown && takePrintNext(id) && toPrint.length) void print(toPrint); // just split
  }, [id, shown]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!shown) return <Layout><div className="flex items-center justify-center h-64 text-gray-500">{missing ? 'Transaction introuvable' : 'Chargement...'}</div></Layout>;
  const open = shown.bills.filter((b) => !b.closedBy);
  const left = open.some((b) => b.refused) ? "Refaites d'abord ce que le MEV-WEB a refusé."
    : open.length ? `Reste à payer : ${money(open.reduce((sum, b) => sum + b.totalCents, 0))}, ${open.length} client${open.length > 1 ? 's' : ''}.` : 'Tout est réglé.';
  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-4">
        <Link href={lastSalesList()} className="inline-block text-sm text-brand-700 hover:underline">← Retour aux transactions</Link>
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900">{shown.number ? `Table ${shown.number} : ` : ''}{shown.bills.length} additions</h2>
        <p role="status" className="text-sm text-gray-700" data-testid="still-to-pay">{left}</p>
        {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{error}</div>}
        {(toPrint.length > 0 || sheets.length > 0) && (
          <div className="card !p-4 flex flex-wrap items-center gap-3" data-testid="printing">
            {toPrint.length > 0
              ? <button type="button" className="btn-primary disabled:opacity-50" disabled={busy} onClick={() => void print(toPrint)}>{toPrint.length > 1 ? `Imprimer les ${toPrint.length} additions` : "Imprimer l'addition qui reste"}</button>
              : (
                <p className="text-sm text-gray-600">
                  {sheets.length > 1 ? `${sheets.length} additions imprimées` : 'Addition imprimée'}.{' '}
                  <button type="button" className="text-brand-700 underline disabled:opacity-50" disabled={busy} onClick={() => void print(sheets.map((s) => s.id), true)}>Rien n&apos;est sorti ? Réessayer</button>
                </p>
              )}
          </div>
        )}
        <ol className="card !p-4 divide-y divide-gray-100" aria-label="Les additions de la table">
          {shown.bills.map((b, i) => {
            const { text, link } = stateOf(b);
            return (
              <li key={b.id} className="py-3 first:pt-0 last:pb-0 flex items-center gap-3 text-sm" data-testid="split-bill">
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-gray-900 tabular-nums">Client {i + 1} : {money(b.totalCents)}</p>
                  <p className={b.refused ? 'text-red-700' : 'text-gray-600'}>Addition {b.noTrans} · {text}</p>
                </div>
                <Link href={`/transactions/${link.to}`} className={`${link.main ? 'btn-primary' : 'btn-secondary'} shrink-0`} aria-label={`${link.text} (client ${i + 1})`}>{link.text}</Link>
              </li>
            );
          })}
        </ol>
      </div>
      <div ref={paper} className="hidden print:block">{sheets.map((s) => <ReceiptSheet key={s.id} lines={s.text80mm} qr={s.qr} />)}</div>
    </Layout>
  );
}
