/**
 * Un paiement comptant : ce que le client doit, au 5 cents près, et la monnaie à lui rendre. L'arrondi est transmis et paraît sur la
 * facture (« Montant ajusté », « Montant dû » : paidInCash, backend/src/transactions/trans-builder.ts). L'argent reçu et la monnaie
 * ne sont pas enregistrés ; la page qui suit montre encore ce qu'il faut rendre (`?rendu=`, en cents).
 */
import React from 'react';
import { priceCents } from '../lib/menu';
import { money, roundCash } from '../lib/sales';

/** La monnaie à rendre, en cents ; 0 s'il n'y en a pas, ou si rien n'est écrit. */
export function changeOf(totalCents: number, received: string): number {
  return Math.max(0, (priceCents(received) ?? 0) - roundCash(totalCents));
}

export default function CashDue({ totalCents, received, onReceived }: { totalCents: number; received: string; onReceived: (text: string) => void }) {
  const due = roundCash(totalCents);
  const given = priceCents(received);
  return (
    <div className="rounded-lg bg-gray-50 p-3 flex flex-wrap items-end gap-x-6 gap-y-3" data-testid="cash">
      <div>
        <p className="text-sm text-gray-600">À payer comptant</p>
        <p className="text-lg font-bold text-gray-900 tabular-nums">{money(due)}</p>
      </div>
      <div>
        <label htmlFor="received" className="block text-sm text-gray-600 mb-1">Argent reçu (facultatif)</label>
        <input id="received" value={received} onChange={(e) => onReceived(e.target.value)} inputMode="decimal" autoComplete="off" placeholder="0,00" className="w-32 border border-gray-300 rounded-lg px-3 py-2 bg-white tabular-nums" />
      </div>
      {given !== null && (
        <div aria-live="polite">
          <p className="text-sm text-gray-600">{given < due ? 'Il manque' : 'À rendre'}</p>
          <p className={`text-lg font-bold tabular-nums ${given < due ? 'text-amber-800' : 'text-green-800'}`}>{money(Math.abs(given - due))}</p>
        </div>
      )}
      {due !== totalCents && <p className="basis-full text-xs text-gray-500">Arrondi aux 5 cents : {due > totalCents && '+'}{money(due - totalCents)}. La facture le dit.</p>}
    </div>
  );
}
