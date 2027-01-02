/**
 * Une transaction refusée par le MEV-WEB : la refaire d'un geste, ou dire ce qu'elle est devenue. Si la réponse à un premier
 * envoi s'était perdue, Revenu Québec l'a peut-être déjà : un gérant regarde d'abord dans « Mon dossier », pour ne pas la
 * déclarer deux fois. Les règles sont dans backend/src/transactions/refused.ts.
 */
import React, { useState } from 'react';
import Link from 'next/link';
import { HOW_SETTLED, LinkedSale, redoSale, settleSale } from '../lib/api';
import { statusChanged } from '../lib/mev-status';
import { invoiceMoment, money, MY_ACCOUNT, saleError } from '../lib/sales';

export interface RefusedTx {
  id: string; noTrans: string; datTrans: string; documentKind: string; printMode: string; totalCents: number; mevStatus: string;
  settledAt: string | null; maybeReceived: boolean; redoneBy: LinkedSale | null; related: { transactionType: string } | null; paper: string; electronic: string;
}

const REDO: Record<string, string> = { RECEIPT: 'Refaire cette vente', CREDIT_NOTE: 'Refaire cette note de crédit', ADDITION: 'Refaire cette addition', ESTIMATE: 'Refaire cette estimation', QUOTE: 'Refaire cette soumission' };
const CHOICES: Record<(typeof HOW_SETTLED)[number], [string, string]> = {
  REENTERED: ['Ressaisie à la main, dans une autre transaction', "L'autre compte à sa place."],
  NOTHING_TO_SEND: ['Rien à transmettre : un essai, une copie inutile', 'Elle ne compte plus dans les ventes.'],
  RECEIVED: ['Revenu Québec l’a : vue dans Mon dossier, ou confirmée au téléphone', 'Elle compte comme une transaction acceptée.'],
};
/** The bill went on without this document: nothing is done again over something newer. */
const WENT_ON: Record<string, string> = {
  bill_closed: "L'addition est déjà fermée, par une autre transaction. Si rien n'y manque, un gérant peut marquer celle-ci comme réglée.",
  bill_replaced: "L'addition a changé depuis. Modifiez la version en vigueur, s'il y manque quelque chose ; ensuite, un gérant peut marquer celle-ci comme réglée.",
};
const isCopy = (tx: RefusedTx) => tx.printMode === 'RPR' || tx.printMode === 'DUP';
/** The API keeps refunds and corrections for managers, done again or not. */
const managersOnly = (tx: RefusedTx) => !isCopy(tx) && (tx.documentKind === 'CREDIT_NOTE' || (tx.documentKind === 'RECEIPT' && tx.related?.transactionType === 'RFER'));

/** `onRedone`: the new document. `onSettled`: nothing new, this one has changed. */
export default function RefusedSale({ tx, manager, onRedone, onSettled }: { tx: RefusedTx; manager: boolean; onRedone: (id: string) => Promise<unknown>; onSettled: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; id?: string } | null>(null);
  const [settling, setSettling] = useState(false);
  const [how, setHow] = useState<(typeof HOW_SETTLED)[number] | ''>('');

  if (tx.settledAt) {
    return (
      <p className="card !p-4 text-sm text-gray-700" data-testid="settled">
        Refusée par le MEV-WEB, puis réglée : elle ne compte plus dans les ventes.
        {tx.redoneBy && <> Refaite par la transaction <Link href={`/transactions/${tx.redoneBy.id}`} className="text-brand-700 underline">{tx.redoneBy.noTrans} du {invoiceMoment(tx.redoneBy.datTrans)}</Link>.</>}
      </p>
    );
  }

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err: any) {
      const { error: code, id } = err.response?.data ?? {};
      if (code === 'already_settled') await onSettled(); // from another screen
      else setError({ text: WENT_ON[code] ?? saleError(err), id });
    } finally {
      setBusy(false);
    }
  };
  const redo = (notReceived: boolean) => run(async () => {
    const { data } = await redoSale(tx.id, notReceived);
    statusChanged();
    await onRedone(data.id);
  });
  const settle = (choice: (typeof HOW_SETTLED)[number]) => run(async () => {
    await settleSale(tx.id, choice);
    statusChanged();
    await onSettled();
  });

  const elsewhere = tx.paper === 'elsewhere' || tx.electronic === 'elsewhere';
  const mayRedo = !elsewhere && (manager || (!tx.maybeReceived && !managersOnly(tx)));
  const redoLabel = isCopy(tx) ? 'Refaire cette copie' : REDO[tx.documentKind];
  return (
    <section className="card !p-4 border border-red-200 space-y-3" aria-labelledby="refused-title" data-testid="refused">
      <h3 id="refused-title" className="font-semibold text-red-800">Le MEV-WEB a refusé cette transaction</h3>
      {elsewhere ? (
        <p className="text-sm text-gray-700">Food Hub l&apos;a émise : refaites-la dans Food Hub, puis marquez celle-ci comme réglée.</p>
      ) : tx.maybeReceived ? (
        <div className="text-sm text-gray-700 space-y-2" data-testid="maybe-received">
          <p><strong>Revenu Québec l&apos;a peut-être déjà.</strong> Elle avait été envoyée une première fois, et la réponse s&apos;est perdue. La refaire pourrait la déclarer deux fois.</p>
          {manager
            ? <p>Cherchez d&apos;abord la transaction <strong>{tx.noTrans}</strong> du <strong>{invoiceMoment(tx.datTrans)}</strong>, de <strong>{money(tx.totalCents)}</strong>, dans <a href={MY_ACCOUNT.fr} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">Mon dossier pour les entreprises</a>, sous « Consulter les transactions ». Les quatre derniers mois y sont.</p>
            : <p>Un gérant doit d&apos;abord la chercher dans Mon dossier pour les entreprises.</p>}
        </div>
      ) : (
        <p className="text-sm text-gray-700">
          Revenu Québec ne l&apos;a pas, et elle ne repart pas toute seule. {mayRedo ? 'Refaites-la : même contenu, nouveau numéro. Le client reçoit le nouveau document.' : 'Un gérant peut la refaire.'}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error.text}{error.id && <> <Link href={`/transactions/${error.id}`} className="underline">Ouvrir cette transaction</Link></>}
        </p>
      )}
      {settling ? (
        <form onSubmit={(e) => { e.preventDefault(); if (how) void settle(how); }} className="space-y-3 border-t border-gray-100 pt-3" data-testid="settle-form">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-gray-900 mb-2">Qu&apos;est-elle devenue ?</legend>
            {HOW_SETTLED.map((choice) => (
              <label key={choice} className="flex items-start gap-2 text-sm">
                <input type="radio" name="how" value={choice} checked={how === choice} onChange={() => setHow(choice)} className="mt-1" />
                <span>{CHOICES[choice][0]}<span className="block text-gray-500">{CHOICES[choice][1]}</span></span>
              </label>
            ))}
          </fieldset>
          <p className="text-xs text-gray-500">Votre nom est inscrit au journal d&apos;activité.</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !how} className="btn-primary disabled:opacity-50">Confirmer</button>
            <button type="button" disabled={busy} onClick={() => { setSettling(false); setError(null); }} className="btn-secondary">Revenir</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {tx.maybeReceived && mayRedo && <button type="button" disabled={busy} onClick={() => void settle('RECEIVED')} className="btn-primary disabled:opacity-50">Elle y est : ne rien refaire</button>}
          {mayRedo && <button type="button" disabled={busy} onClick={() => void redo(tx.maybeReceived)} className={`${tx.maybeReceived ? 'btn-secondary' : 'btn-primary'} disabled:opacity-50`}>{tx.maybeReceived ? "Elle n'y est pas : la refaire" : redoLabel}</button>}
          {manager && <button type="button" disabled={busy} onClick={() => { setSettling(true); setError(null); }} className="btn-secondary">Marquer comme réglée</button>}
        </div>
      )}
    </section>
  );
}
