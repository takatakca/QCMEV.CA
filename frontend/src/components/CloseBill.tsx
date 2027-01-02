/**
 * Une addition, une estimation ou une soumission acceptée se termine par un reçu de fermeture qui y fait référence : payée,
 * ou le client est parti sans payer, ou l'estimation est refusée, ou un gérant l'annule et dit pourquoi. Avant, elle peut être
 * modifiée : une nouvelle version la remplace ; une addition peut aussi être séparée entre les clients de la table, ou groupée
 * avec une autre. Une commande
 * enregistrée à une table s'imprime ici, à la fin du repas (règles : backend/src/transactions/bills.ts). Sur les autres
 * transactions, le lien vers l'addition fermée, ou rien.
 */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import CashDue, { changeOf } from './CashDue';
import SplitTable from './SplitTable';
import { closeBill, getSettlement, handOver, LinkedSale, Settlement } from '../lib/api';
import { printNext, usualSupport } from '../lib/print';
import { descriptionProblem } from '../lib/price-changes';
import { DESCRIPTION, invoiceMoment, KIND_LABEL, PAYMENT_LABEL, saleError } from '../lib/sales';
import { isManager, useUser } from '../lib/session';

const MODES = ['ARG', 'DEB', 'CRE', 'CHQ', 'CPR', 'MIX', 'AUT'];
const SUPPORTS = [['PAP', 'Papier'], ['ELE', 'Électronique'], ['PEL', 'Papier et électronique']] as const;
const THIS: Record<string, string> = { ADDITION: 'Cette addition', ESTIMATE: 'Cette estimation', QUOTE: 'Cette soumission' };
export const THAT: Record<string, string> = { ADDITION: "l'addition", ESTIMATE: "l'estimation", QUOTE: 'la soumission' };
const ENDING: Record<string, string> = { FAC: 'paiement reçu', PSP: 'client parti sans payer', ANN: 'annulée' };
const CONFIRM = {
  UNPAID: "Le client est parti sans payer, ou refuse de payer ? Tout est transmis au MEV-WEB sans paiement, et aucune facture n'est imprimée. Votre nom est inscrit au journal.",
  REFUSED: "Le client refuse l'estimation ? Elle est fermée au MEV-WEB comme annulée, sans paiement.",
  CANCELLED: "Personne n'a à payer ? Elle est fermée au MEV-WEB comme annulée, avec la raison : Revenu Québec l'exige. Si le client a payé, fermez-la comme payée. Votre nom est inscrit au journal.",
};
const REASONS = ['Erreur de saisie', 'En double', 'Commande annulée avant le service'];
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 bg-white';
const label = 'block text-sm font-medium text-gray-700 mb-1';

const saleLink = (s: LinkedSale) => <Link href={`/transactions/${s.id}`} className="text-brand-700 underline">{s.noTrans} du {invoiceMoment(s.datTrans)}</Link>;

export default function CloseBill({ tx }: { tx: { id: string; documentKind: string; transactionMode: string; printFormat: string; printedAt: string | null; sentAt: string | null; mevStatus: string; totalCents: number } }) {
  const router = useRouter();
  const order = tx.printFormat === 'NON'; // recorded and sent, not yet for the customer
  const [state, setState] = useState<Settlement | null>(null);
  const [mode, setMode] = useState('ARG');
  const [tip, setTip] = useState('');
  const [support, setSupport] = useState(order ? usualSupport() : tx.printFormat);
  const [received, setReceived] = useState('');
  const [asking, setAsking] = useState<keyof typeof CONFIRM | null>(null);
  const [reason, setReason] = useState('');
  const manager = isManager(useUser());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getSettlement(tx.id).then((r) => setState(r.data)).catch(() => setError("L'état de ce document n'a pas pu être lu. Rechargez la page."));
  }, [tx.id]);

  /** The receipt may stay unprinted when the customer has the addition and it only adds the payment mode: a tip is more. */
  const optional = tx.documentKind === 'ADDITION' && !!(tx.printedAt ?? tx.sentAt) && !(Number(tip) > 0);
  const given = support === 'NON' && !optional ? tx.printFormat : support;
  const due = tx.totalCents + Math.round((Number(tip) || 0) * 100);

  /** What comes next for this bill is issued and opened. `done`: where it is when only its answer was lost. */
  const send = async (request: () => Promise<{ data: { id: string } }>, done: (now: Settlement) => LinkedSale | null, onPaper: boolean, change = 0) => {
    const open = (id: string) => {
      if (onPaper) printNext(id);
      return router.push(`/transactions/${id}${change ? `?rendu=${change}` : ''}`);
    };
    setBusy(true);
    setError('');
    try {
      await open((await request()).data.id);
    } catch (err: any) {
      const now = await getSettlement(tx.id).then((r) => r.data, () => null);
      const unanswered = !(err.response?.status < 500);
      const issued = unanswered && now ? done(now) : null;
      if (issued) await open(issued.id);
      else {
        if (now) setState(now); // closed or replaced from another screen meanwhile
        setError(saleError(err));
        setAsking(null);
      }
    } finally {
      setBusy(false);
    }
  };
  const close = (outcome: 'PAID' | keyof typeof CONFIRM) => send(
    () => closeBill(tx.id, outcome === 'PAID' ? { outcome, paymentMode: mode, printFormat: given, ...(Number(tip) > 0 ? { tipCents: Math.round(Number(tip) * 100) } : {}) } : { outcome, reason: outcome === 'CANCELLED' ? reason : undefined }),
    (now) => now.closedBy,
    outcome === 'PAID' && (given === 'PAP' || given === 'PEL'),
    outcome === 'PAID' && mode === 'ARG' ? changeOf(due, received) : 0,
  );
  const hand = (printFormat: 'PAP' | 'ELE') => send(() => handOver(tx.id, printFormat), (now) => now.replacedBy, printFormat === 'PAP');

  const failure = error && <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!state) return failure ? <div className="card !p-4">{failure}</div> : null;
  const table = state.split && <SplitTable bills={state.split} bill={state.closes?.id ?? tx.id} />;
  if (state.closes) return <div className="space-y-3">{table}<p className="text-sm text-gray-600" data-testid="closes">{tx.mevStatus === 'REJECTED' ? 'Devait fermer' : 'Ferme'} {THAT[state.closes.documentKind]} {saleLink(state.closes)}.</p></div>;
  if (state.replacedBy) return <div className="card !p-4 text-sm space-y-2" data-testid="replaced-by">{failure}{table}<p>{THIS[tx.documentKind]} est remplacée par la transaction {saleLink(state.replacedBy)}.{!order && ' Ne la remettez plus au client.'}</p></div>;
  if (state.closedBy) return <div className="card !p-4 text-sm space-y-2" data-testid="closed-by">{failure}{table}<p>{THIS[tx.documentKind]} est fermée par la transaction {saleLink(state.closedBy)} ({ENDING[state.closedBy.printMode]}).</p></div>;
  if (state.groupedInto) return <div className="card !p-4 text-sm space-y-2" data-testid="grouped-into">{failure}{table}<p>{THIS[tx.documentKind]} est groupée avec d&apos;autres : tout est sur la transaction {saleLink(state.groupedInto)}.{!order && ' Ne la remettez plus au client.'}</p></div>;
  if (!state.canClose) return null;
  const quote = tx.documentKind === 'QUOTE';
  const vague = descriptionProblem(reason) === 'vague' ? DESCRIPTION.vague : '';
  return (
    <form onSubmit={(e) => { e.preventDefault(); void close('PAID'); }} className="card !p-4 space-y-4" data-testid="close-bill">
      {table}
      {state.refused && (
        <p role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700" data-testid="last-refused">
          Le MEV-WEB a refusé la dernière modification de {THAT[tx.documentKind]} : voici ce qu&apos;il y avait avant.{' '}
          <Link href={`/transactions/${state.refused.id}`} className="font-medium underline">Refaites-la d&apos;abord</Link>
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-gray-900">{order ? `${KIND_LABEL[tx.documentKind]} pas encore remise au client` : `${THIS[tx.documentKind]} ${quote ? 'est acceptée et payée ?' : 'attend son reçu de fermeture'}`}</h3>
          {state.revises && <p className="text-sm text-gray-600" data-testid="revises">Version révisée. La première est la transaction {saleLink(state.revises)}.</p>}
          {state.groups.length > 0 && <p className="text-sm text-gray-600" data-testid="groups">Elle facture aussi ce qui était sur {state.groups.length > 1 ? 'les transactions' : 'la transaction'} {state.groups.map((g, i) => <React.Fragment key={g.id}>{i > 0 && ', '}{saleLink(g)}</React.Fragment>)}.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {tx.documentKind === 'ADDITION' && <Link href={`/transactions/${tx.id}/split`} className="btn-secondary" title="Une addition pour chaque client qui paie à part">Séparer</Link>}
          {tx.documentKind === 'ADDITION' && tx.transactionMode === 'OPE' && <Link href={`/transactions/${tx.id}/move`} className="btn-secondary" title="Tout mettre sur une seule addition, ou passer un article à une autre">Déplacer ou grouper</Link>}
          <Link href={`/transactions/${tx.id}/revise${order ? '?ajout=ligne' : ''}`} className="btn-secondary">{order ? 'Ajouter ou modifier' : 'Modifier'}</Link>
        </div>
      </div>
      {order && (
        <div className="flex flex-wrap gap-2 border-b border-gray-100 pb-4">
          <button type="button" disabled={busy} onClick={() => void hand('PAP')} className="btn-primary disabled:opacity-50">Imprimer {THAT[tx.documentKind]}</button>
          <button type="button" disabled={busy} onClick={() => void hand('ELE')} className="btn-secondary">Envoyer {THAT[tx.documentKind]}</button>
        </div>
      )}
      <div className="grid sm:grid-cols-3 gap-4">
        <div>
          <label htmlFor="close-mode" className={label}>Mode de paiement</label>
          <select id="close-mode" value={mode} onChange={(e) => setMode(e.target.value)} className={field}>{MODES.map((m) => <option key={m} value={m}>{PAYMENT_LABEL[m]}</option>)}</select>
        </div>
        <div>
          <label htmlFor="close-tip" className={label}>Pourboire ($)</label>
          <input id="close-tip" type="number" inputMode="decimal" min="0" step="0.01" value={tip} onChange={(e) => setTip(e.target.value)} placeholder="0.00" className={field} />
        </div>
        <div>
          <label htmlFor="close-support" className={label}>Support du reçu</label>
          <select id="close-support" value={given} onChange={(e) => setSupport(e.target.value)} className={field}>{SUPPORTS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}{optional && <option value="NON">Non imprimé</option>}</select>
          {optional && <p className="mt-1 text-xs text-gray-500">Facultatif : le client a déjà l&apos;addition. Avec un pourboire, le reçu doit lui être remis.</p>}
        </div>
      </div>
      {mode === 'ARG' && due > 0 && <CashDue totalCents={due} received={received} onReceived={setReceived} />}
      {failure}
      {asking ? (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900 space-y-3" data-testid="close-confirm">
          <p>{CONFIRM[asking]}</p>
          {asking === 'CANCELLED' && (
            <div className="space-y-2">
              <label htmlFor="cancel-reason" className={label}>Raison de l&apos;annulation</label>
              <input id="cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={80} autoComplete="off" autoFocus aria-invalid={!!vague} aria-describedby={vague ? 'cancel-reason-wrong' : undefined} className={`${field} text-gray-900`} />
              {vague && <p id="cancel-reason-wrong" role="alert" className="text-red-700">{vague}</p>}
              <div className="flex flex-wrap gap-2">{REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} className="btn-secondary text-sm">{r}</button>)}</div>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || (asking === 'CANCELLED' && (!reason.trim() || !!vague))} onClick={() => void close(asking)} className="bg-red-600 hover:bg-red-700 text-white font-medium px-4 py-2 rounded-lg disabled:opacity-50">Confirmer</button>
            <button type="button" autoFocus={asking !== 'CANCELLED'} disabled={busy} onClick={() => setAsking(null)} className="btn-secondary">Revenir</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className={`${order ? 'btn-secondary' : 'btn-primary'} disabled:opacity-50`}>{busy ? 'Envoi en cours...' : 'Paiement reçu : fermer'}</button>
          {!quote && <button type="button" disabled={busy} onClick={() => setAsking('UNPAID')} className="btn-secondary">Client parti sans payer</button>}
          {tx.documentKind === 'ESTIMATE' && <button type="button" disabled={busy} onClick={() => setAsking('REFUSED')} className="btn-secondary">Estimation refusée</button>}
          {!quote && manager && <button type="button" disabled={busy} onClick={() => setAsking('CANCELLED')} className="btn-secondary">Annuler {THAT[tx.documentKind]}</button>}
          {!quote && !manager && <p className="basis-full text-xs text-gray-500">Ouverte par erreur ? Un gérant peut l&apos;annuler.</p>}
        </div>
      )}
    </form>
  );
}
