/**
 * La dernière vente envoyée est émise, mais sa réponse s'est perdue, et l'écran montre maintenant autre chose : rien ne part
 * sans que la personne dise si c'est une autre vente (lib/request-key.ts).
 */
import React from 'react';
import Link from 'next/link';
import { anotherSale } from '../lib/api';
import { invoiceMoment } from '../lib/sales';

export interface IssuedSale { id: string; noTrans: string; datTrans: string }

/** What the API answers in that case (409), or null. */
export const alreadyIssued = (err: any): IssuedSale | null => (err.response?.data?.error === 'already_issued' ? err.response.data : null);

/** `onSend`: sends again what is on the screen, as another sale. Without it, what is on the screen cannot be another one. */
export default function AlreadyIssued({ sale, busy, onSend }: { sale: IssuedSale; busy: boolean; onSend?: () => void }) {
  return (
    <div role="alert" className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900 space-y-3" data-testid="already-issued">
      <p>La dernière vente envoyée d&apos;ici est bien émise : transaction {sale.noTrans}, {invoiceMoment(sale.datTrans)}. Ce que montre l&apos;écran n&apos;est pas parti.</p>
      <div className="flex flex-wrap gap-2">
        <Link href={`/transactions/${sale.id}`} className="btn-primary">Ouvrir la transaction {sale.noTrans}</Link>
        {onSend && <button type="button" disabled={busy} onClick={() => { anotherSale(); onSend(); }} className="btn-secondary">C&apos;est une autre vente : l&apos;envoyer aussi</button>}
      </div>
    </div>
  );
}
