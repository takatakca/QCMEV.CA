/**
 * Une addition, une estimation ou une soumission acceptée se termine par un reçu de fermeture qui y fait référence : payée,
 * ou le client est parti sans payer, ou l'estimation est refusée. Avant, elle peut être modifiée : une nouvelle version la
 * remplace (règles : backend/src/transactions/bills.ts). Sur les autres transactions, le lien vers l'addition fermée, ou rien.
 */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { closeBill, getSettlement, LinkedSale, Settlement } from '../lib/api';
import { printNext } from '../lib/print';
import { invoiceMoment, PAYMENT_LABEL, saleError } from '../lib/sales';

const MODES = ['ARG', 'DEB', 'CRE', 'CHQ', 'CPR', 'MIX', 'AUT'];
const SUPPORTS = [['PAP', 'Papier'], ['ELE', 'Électronique'], ['PEL', 'Papier et électronique'], ['NON', 'Non imprimé']] as const;
const THIS: Record<string, string> = { ADDITION: 'Cette addition', ESTIMATE: 'Cette estimation', QUOTE: 'Cette soumission' };
export const THAT: Record<string, string> = { ADDITION: "l'addition", ESTIMATE: "l'estimation", QUOTE: 'la soumission' };
const ENDING: Record<string, string> = { FAC: 'paiement reçu', PSP: 'client parti sans payer', ANN: 'refusée par le client' };
const CONFIRM = {
  UNPAID: "Le client est parti sans payer, ou refuse de payer ? Tout est transmis au MEV-WEB sans paiement, et aucune facture n'est imprimée. Votre nom est inscrit au journal.",
  REFUSED: "Le client refuse l'estimation ? Elle est fermée au MEV-WEB comme annulée, sans paiement.",
};
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 bg-white';
const label = 'block text-sm font-medium text-gray-700 mb-1';

const saleLink = (s: LinkedSale) => <Link href={`/transactions/${s.id}`} className="text-brand-700 underline">{s.noTrans} du {invoiceMoment(s.datTrans)}</Link>;

export default function CloseBill({ tx }: { tx: { id: string; documentKind: string; printFormat: string } }) {
  const router = useRouter();
  const [state, setState] = useState<Settlement | null>(null);
  const [mode, setMode] = useState('ARG');
  const [tip, setTip] = useState('');
  const [support, setSupport] = useState(tx.printFormat);
  const [asking, setAsking] = useState<keyof typeof CONFIRM | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getSettlement(tx.id).then((r) => setState(r.data)).catch(() => setError("L'état de ce document n'a pas pu être lu. Rechargez la page."));
  }, [tx.id]);

  const close = async (outcome: 'PAID' | keyof typeof CONFIRM) => {
    const open = (id: string) => {
      if (outcome === 'PAID' && (support === 'PAP' || support === 'PEL')) printNext(id);
      return router.push(`/transactions/${id}`);
    };
    setBusy(true);
    setError('');
    try {
      const r = await closeBill(tx.id, outcome === 'PAID' ? { outcome, paymentMode: mode, printFormat: support, ...(Number(tip) > 0 ? { tipCents: Math.round(Number(tip) * 100) } : {}) } : { outcome });
      await open(r.data.id);
    } catch (err: any) {
      const now = await getSettlement(tx.id).then((r) => r.data, () => null);
      const unanswered = !(err.response?.status < 500);
      if (unanswered && now?.closedBy) await open(now.closedBy.id); // the answer was lost, not the receipt
      else {
        if (now) setState(now); // closed or replaced from another screen meanwhile
        setError(saleError(err));
        setAsking(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const failure = error && <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!state) return failure ? <div className="card !p-4">{failure}</div> : null;
  if (state.closes) return <p className="text-sm text-gray-600" data-testid="closes">Ferme {THAT[state.closes.documentKind]} {saleLink(state.closes)}.</p>;
  if (state.replacedBy) return <div className="card !p-4 text-sm space-y-2" data-testid="replaced-by">{failure}<p>{THIS[tx.documentKind]} est remplacée par la transaction {saleLink(state.replacedBy)}. Ne la remettez plus au client.</p></div>;
  if (state.closedBy) return <div className="card !p-4 text-sm space-y-2" data-testid="closed-by">{failure}<p>{THIS[tx.documentKind]} est fermée par la transaction {saleLink(state.closedBy)} ({ENDING[state.closedBy.printMode]}).</p></div>;
  if (!state.canClose) return null;
  const quote = tx.documentKind === 'QUOTE';
  return (
    <form onSubmit={(e) => { e.preventDefault(); void close('PAID'); }} className="card !p-4 space-y-4" data-testid="close-bill">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-gray-900">{THIS[tx.documentKind]} {quote ? 'est acceptée et payée ?' : 'attend son reçu de fermeture'}</h3>
          {state.revises && <p className="text-sm text-gray-600" data-testid="revises">Version révisée. La première est la transaction {saleLink(state.revises)}.</p>}
        </div>
        <Link href={`/transactions/${tx.id}/revise`} className="btn-secondary">Modifier</Link>
      </div>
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
          <select id="close-support" value={support} onChange={(e) => setSupport(e.target.value)} className={field}>{SUPPORTS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
        </div>
      </div>
      {failure}
      {asking ? (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900 space-y-3" data-testid="close-confirm">
          <p>{CONFIRM[asking]}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void close(asking)} className="bg-red-600 hover:bg-red-700 text-white font-medium px-4 py-2 rounded-lg disabled:opacity-50">Confirmer</button>
            <button type="button" autoFocus disabled={busy} onClick={() => setAsking(null)} className="btn-secondary">Revenir</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className="btn-primary disabled:opacity-50">{busy ? 'Envoi en cours...' : 'Paiement reçu : fermer'}</button>
          {!quote && <button type="button" disabled={busy} onClick={() => setAsking('UNPAID')} className="btn-secondary">Client parti sans payer</button>}
          {tx.documentKind === 'ESTIMATE' && <button type="button" disabled={busy} onClick={() => setAsking('REFUSED')} className="btn-secondary">Estimation refusée</button>}
        </div>
      )}
    </form>
  );
}
