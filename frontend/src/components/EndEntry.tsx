/**
 * Les deux autres fins d'une saisie, sous le formulaire de vente : le client part sans payer, ou la saisie est annulée.
 * Revenu Québec veut les deux (« Modes d'impression ») : ce qui est saisi est transmis, même annulé.
 */
import React, { useState } from 'react';
import { useRouter } from 'next/router';
import AlreadyIssued, { alreadyIssued, IssuedSale } from './AlreadyIssued';
import { endWithoutPayment } from '../lib/api';
import { detailsProblem, isComplete, isTyped, lineProblem, PriceChanges, SaleLine } from '../lib/price-changes';
import { DESCRIPTION, saleError } from '../lib/sales';

const ENDS = {
  UNPAID: { button: 'Client parti sans payer', text: "Le client est parti sans payer, ou refuse de payer ? La vente est transmise au MEV-WEB sans paiement, et aucune facture n'est imprimée. Votre nom est inscrit au journal." },
  ABANDONED: { button: 'Annuler la saisie', text: "Annuler cette saisie ? Les articles déjà saisis sont transmis au MEV-WEB comme une transaction annulée : Revenu Québec l'exige. Votre nom est inscrit au journal." },
};

interface Props {
  /** What is entered so far. Nothing entered: nothing to send, the page is simply left. */
  entry: PriceChanges & { deviceId: string; items: SaleLine[]; serviceType: string; tableNumber?: string; numberOfCovers?: number; training: boolean };
  /** An addition, an estimate or a quote is not paid here: leaving without paying is said when it is closed. */
  receipt: boolean;
  busy: boolean;
  onEnded: () => void;
}

export default function EndEntry({ entry, receipt, busy, onEnded }: Props) {
  const router = useRouter();
  const [asking, setAsking] = useState<keyof typeof ENDS | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [issued, setIssued] = useState<IssuedSale | null>(null);
  const [cannotSend, setCannotSend] = useState(false); // 423: nothing can be signed on this device
  const items = entry.items.filter(isTyped).map((i) => ({
    ...i, quantity: Number(i.quantity) > 0 ? i.quantity : 1,
    // What was not finished goes without its terms.
    ...(i.contract && !isComplete(i.contract) ? { contract: undefined, description: i.contract.about.trim() || 'Article sans nom' } : { description: i.description.trim() || 'Article sans nom' }),
    ...(detailsProblem(i) ? { details: undefined, drinks: undefined } : {}),
  }));

  const end = async (outcome: keyof typeof ENDS) => {
    const wrong = items.map(lineProblem).find(Boolean);
    if (wrong) { setError(DESCRIPTION[wrong]); return; }
    setSending(true);
    setError('');
    setIssued(null);
    try {
      const r = await endWithoutPayment(outcome, { ...entry, items });
      onEnded();
      await router.push(`/transactions/${r.data.id}`);
    } catch (err: any) {
      const sale = alreadyIssued(err);
      setIssued(sale);
      setError(sale ? '' : saleError(err));
      setCannotSend(err.response?.status === 423);
      setSending(false);
    }
  };

  if (asking) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900 space-y-3" data-testid="end-confirm">
        <p>{ENDS[asking].text}</p>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {issued && <AlreadyIssued sale={issued} busy={sending} onSend={() => void end(asking)} />}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={sending} onClick={() => void end(asking)} className="bg-red-600 hover:bg-red-700 text-white font-medium px-4 py-2 rounded-lg disabled:opacity-50">{sending ? 'Envoi en cours...' : 'Confirmer'}</button>
          <button type="button" autoFocus disabled={sending} onClick={() => { setAsking(null); setError(''); setIssued(null); setCannotSend(false); }} className="btn-secondary">Continuer la saisie</button>
          {cannotSend && <button type="button" onClick={() => { onEnded(); router.back(); }} className="btn-secondary">Effacer sans transmettre</button>}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {receipt && items.length > 0 && entry.deviceId && <button type="button" disabled={busy} onClick={() => setAsking('UNPAID')} className="btn-secondary">{ENDS.UNPAID.button}</button>}
      <button type="button" disabled={busy} onClick={() => (items.length && entry.deviceId ? setAsking('ABANDONED') : (onEnded(), router.back()))} className="btn-secondary">{ENDS.ABANDONED.button}</button>
    </div>
  );
}
