/**
 * Une transaction : le document tel que le backend l'a rendu, son état au MEV-WEB, ce qui lui est lié, et ce qu'on peut en faire.
 * L'original s'imprime une seule fois ; ensuite, chaque copie (RPR pour le client, DUP pour le commerce) et chaque note de
 * crédit est une nouvelle transaction, transmise, qui s'imprime aussitôt.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { alreadyIssued } from '../../components/AlreadyIssued';
import CloseBill from '../../components/CloseBill';
import CompanyDocument, { COMPANY_FROM_CENTS } from '../../components/CompanyDocument';
import KitchenSlip from '../../components/KitchenSlip';
import Layout from '../../components/Layout';
import LinkedSales from '../../components/LinkedSales';
import ReceiptSheet from '../../components/ReceiptSheet';
import RefundSale from '../../components/RefundSale';
import RefusedSale from '../../components/RefusedSale';
import SaleState from '../../components/SaleState';
import SaleUnread, { useSaleReading } from '../../components/SaleUnread';
import SendDocument from '../../components/SendDocument';
import { getReceipt, getTransaction, markPrinted, reprint } from '../../lib/api';
import { isGeneric } from '../../lib/menu';
import { printNext, printSheet, takePrintNext } from '../../lib/print';
import { documentName, invoiceMoment, money, PAYMENT_LABEL, saleError, STATE_LABEL } from '../../lib/sales';
import { isManager, lastSalesList, useUser } from '../../lib/session';

const shownAt = (iso: string) => new Date(iso).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' });
/** Why this document does not go to the printer from here. */
const NO_PAPER: Record<string, string> = {
  ELE: "Document électronique : il ne s'imprime pas. Pour un client qui veut du papier, faites une reproduction.",
  NON: 'Émis sans facture imprimée. Si le client en veut une, faites une reproduction.',
  order: 'Commande enregistrée et transmise, sans document pour le client.',
  elsewhere: 'Food Hub imprime cette facture. Pour une autre copie, faites une reproduction.',
  PSP: "Client parti sans payer : aucune facture ne s'imprime pour lui.",
  ANN: "Transaction annulée : il n'y a pas de facture.",
  refused: 'Ne remettez pas ce document au client : le MEV-WEB l’a refusé.',
};

export default function TransactionDetailPage() {
  const router = useRouter();
  // next: the other document to hand to the customer (a correction has two). rendu: the change of a cash payment, in cents (CashDue.tsx).
  const { id, next, rendu } = router.query as { id?: string; next?: string; rendu?: string };
  const manager = isManager(useUser()); // credit notes: managers only
  const [doc, setDoc] = useState<{ tx: any; receipt: any } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);

  const load = useCallback(async (wanted: string) => {
    const [t, r] = await Promise.all([getTransaction(wanted), getReceipt(wanted)]);
    return { tx: t.data, receipt: r.data };
  }, []);

  const reading = useSaleReading(id, async (wanted, still) => {
    setDoc(null);
    setError('');
    setRefunding(false);
    const found = await load(wanted);
    if (still()) setDoc(found); // the answer for the previous document never replaces this one
  });

  /** The server notes the print first: two screens cannot both print the original. */
  const print = useCallback(async (wanted: string, again = false) => {
    if (!sheet.current) return;
    setBusy(true);
    setError('');
    try {
      const r = await markPrinted(wanted, again);
      setDoc((d) => d && { ...d, tx: { ...d.tx, paper: 'printed', printedAt: r.data.printedAt } });
      await printSheet(sheet.current);
    } catch (err: any) {
      setError(saleError(err));
      if (err.response?.status === 409) load(wanted).then(setDoc).catch(() => undefined); // printed from another screen
    } finally {
      setBusy(false);
    }
  }, [load]);

  const shown = doc?.tx.id === id ? doc : null;
  const refused = shown?.tx.mevStatus === 'REJECTED';
  const ready = shown?.tx.paper === 'ready' && !refused; // the customer gets the one that does it again
  useEffect(() => {
    if (id && shown && takePrintNext(id) && ready) void print(id);
  }, [id, shown, ready, print]);

  /** A copy or a credit note: a new transaction, opened and printed at once. */
  const issue = async (fn: () => Promise<any>) => {
    setBusy(true);
    setError('');
    try {
      const r = await fn();
      printNext(r.data.id);
      await router.push(`/transactions/${r.data.id}`);
    } catch (err: any) {
      const issued = alreadyIssued(err);
      setError(issued ? `La transaction ${issued.noTrans} était déjà émise : sa réponse s'était perdue. Voici ce qui reste.` : saleError(err));
      if (err.response?.status === 409) load(id as string).then(setDoc).catch(() => undefined); // done meanwhile, here or on another screen
    } finally {
      setBusy(false);
    }
  };

  const reread = useCallback(() => { if (id) load(id).then(setDoc).catch(() => undefined); }, [id, load]);

  const back = <Link href={lastSalesList()} className="inline-block text-sm text-brand-700 hover:underline">← Retour aux transactions</Link>;
  if (!id || !shown) return <SaleUnread {...reading} />;

  const { tx, receipt } = shown;
  const original = tx.printMode === 'FAC';
  const refundable = manager && tx.left?.totalCents > 0;
  const refundOpen = refundable && refunding; // closes by itself when nothing is left
  const order = original && tx.transactionType !== 'RFER' && tx.printFormat === 'NON'; // its first paper is the addition, not a copy
  const closing = <CloseBill key={id} tx={tx} />;
  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-4 sm:space-y-6">
        {back}
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900">{documentName(tx)} {tx.noTrans}{tx.tableNumber && ` · table ${tx.tableNumber}`} · {invoiceMoment(tx.datTrans)}</h2>
        <LinkedSales tx={tx} />
        {next && (
          <div role="status" className="bg-blue-50 border border-blue-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 text-sm text-blue-900" data-testid="next">
            <span>Remettez cette note de crédit au client, puis la facture corrigée.</span>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => { printNext(next); void router.push(`/transactions/${next}`); }}>Continuer : la facture corrigée</button>
          </div>
        )}
        {refused && <RefusedSale key={`refused-${id}`} tx={tx} manager={manager} onRedone={(again) => { if (!tx.printedAt && !tx.sentAt) printNext(again); return router.push(`/transactions/${again}${rendu ? `?rendu=${rendu}` : ''}`); }} onSettled={() => load(id).then(setDoc)} />}
        {/^\d{1,7}$/.test(rendu ?? '') && <div role="status" className="bg-green-50 border border-green-200 rounded-lg p-3 text-lg font-bold text-green-900 tabular-nums" data-testid="change">Monnaie à rendre : {money(Number(rendu))}</div>}
        {error && !refundOpen && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{error}</div>}

        {order && closing}
        <div className="card !p-4 flex flex-wrap items-center gap-3" data-testid="printing">
          {ready && <button type="button" className="btn-primary" disabled={busy} onClick={() => print(id)}>Imprimer</button>}
          {refused && tx.paper === 'ready' && (
            <p className="text-sm text-gray-600">{NO_PAPER.refused}{' '}<button type="button" className="text-brand-700 underline disabled:opacity-50" disabled={busy} onClick={() => print(id)}>L&apos;imprimer quand même</button></p>
          )}
          {tx.paper === 'printed' && (
            <p className="text-sm text-gray-600">
              Document imprimé le {shownAt(tx.printedAt)}.{' '}
              <button type="button" className="text-brand-700 underline disabled:opacity-50" disabled={busy} onClick={() => print(id, true)}>Rien n&apos;est sorti ? Réessayer</button>
            </p>
          )}
          {tx.paper !== 'ready' && tx.paper !== 'printed' && <p className="text-sm text-gray-600 basis-full">{NO_PAPER[tx.paper === 'elsewhere' ? 'elsewhere' : order ? 'order' : tx.printMode] ?? NO_PAPER[tx.printFormat]}</p>}
          {!refused && ((original && !order) || tx.printMode === 'PSP') && (
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              {original && tx.paper !== 'ready' && <button type="button" className="btn-secondary" disabled={busy} title="Une copie pour le client" onClick={() => issue(() => reprint(id, 'RPR', 'PAP'))}>Reproduction</button>}
              {original && tx.electronic !== 'ready' && <button type="button" className="btn-secondary" disabled={busy} title="Une reproduction électronique, pour le client" onClick={() => issue(() => reprint(id, 'RPR', 'ELE'))}>Envoyer une copie</button>}
              <button type="button" className="btn-secondary" disabled={busy} title="À garder : ne pas remettre au client" onClick={() => issue(() => reprint(id, 'DUP', 'PAP'))}>Copie du commerçant</button>
              {manager && original && tx.left && !tx.correctedBy && <Link href={`/transactions/${id}/correct`} className="btn-secondary" title="Une erreur sur cette facture : une note de crédit, puis la bonne facture">Corriger</Link>}
              {refundable && <button type="button" className="btn-secondary" disabled={busy} aria-expanded={refundOpen} onClick={() => { setError(''); setRefunding(!refunding); }}>Note de crédit</button>}
            </div>
          )}
        </div>

        {tx.kitchen && <KitchenSlip key={`kitchen-${id}`} tx={tx} hold={busy} onGiven={reread} />}

        {refundOpen && <RefundSale key={tx.left.totalCents} tx={tx} left={tx.left} busy={busy} error={error} onRefund={issue} onClose={() => setRefunding(false)} />}

        {!refused && (tx.electronic === 'ready' || tx.electronic === 'sent') && <SendDocument key={`send-${id}`} tx={tx} onSent={() => { load(id).then(setDoc).catch(() => undefined); }} />}

        {!order && closing}

        {original && !refused && ['RECEIPT', 'ADDITION'].includes(tx.documentKind) && tx.transactionMode === 'OPE' && tx.totalCents >= COMPANY_FROM_CENTS && <CompanyDocument key={`company-${id}`} tx={tx} />}

        <div className="card !p-4 text-sm grid sm:grid-cols-2 gap-2">
          <div>MEV-WEB : <SaleState state={tx.mevStatus} settledAt={tx.settledAt} /></div>
          <div>Numéro MEV-WEB : {tx.mevTransactionNumber ?? '–'}</div>
          {tx.mevStatus !== 'ACCEPTED' && !refused && <div className="sm:col-span-2 text-gray-600">{STATE_LABEL[tx.mevStatus]?.help}</div>}
          <div>Paiement : {PAYMENT_LABEL[tx.paymentMode] ?? tx.paymentMode}</div>
          <div className="text-gray-500">Codes : {[tx.transactionType, tx.printMode, tx.transactionMode, tx.serviceType].filter(Boolean).join(' / ')}</div>
          <div className="sm:col-span-2 break-all text-xs text-gray-500">Signature : {tx.signature}</div>
          {manager && tx.items.some((i: { description: string; kind: string | null }) => !i.kind && isGeneric(i.description)) && (
            <Link href={`/menu/history?on=${tx.datTrans.slice(0, 4)}-${tx.datTrans.slice(4, 6)}-${tx.datTrans.slice(6, 8)}`} className="sm:col-span-2 text-brand-700 underline" data-testid="menu-of-day">Ce que comprenaient ces articles : le menu de ce jour-là</Link>
          )}
          {tx.mevStatus !== 'ACCEPTED' && Array.isArray(tx.mevErrors) && tx.mevErrors.length > 0 && (
            <div className="sm:col-span-2 text-red-700">Erreurs MEV : {tx.mevErrors.map((e: any) => `${e.codRetour} ${e.mess}`).join(' · ')}</div>
          )}
        </div>

        <div className="card !p-4">
          <ReceiptSheet ref={sheet} lines={receipt.text80mm} qr={receipt.qr} />
        </div>
      </div>
    </Layout>
  );
}
