/**
 * Rembourser une vente, en entier ou en partie : une note de crédit pour les articles cochés, chacun rendu une seule fois
 * (règles : backend/src/transactions/refunds.ts). Un rabais ou des frais de service suivent ces articles : rien à cocher. Le
 * montant affiché est celui de la note de crédit (lib/refund.ts) ; comptant, au 5 cents près, comme elle le dit.
 */
import React, { useState } from 'react';
import { creditNote } from '../lib/api';
import { isSold, Left, refundPreview, Sale } from '../lib/refund';
import { money, PAYMENT_LABEL, roundCash } from '../lib/sales';

const MODES = ['ARG', 'DEB', 'CRE', 'CHQ', 'CPR', 'MIX', 'AUT'];
const SUPPORTS = [['PAP', 'Papier'], ['ELE', 'Électronique'], ['PEL', 'Papier et électronique']] as const;
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 bg-white';
const label = 'block text-sm font-medium text-gray-700 mb-1';

interface Props {
  tx: Omit<Sale, 'items'> & { id: string; paymentMode: string; printFormat: string; ecommerce: boolean; items: Array<Sale['items'][number] & { description: string; isModifier: boolean }> };
  left: Left;
  busy: boolean;
  error: string;
  /** Sends it, then opens the credit note. */
  onRefund: (send: () => ReturnType<typeof creditNote>) => void;
  onClose: () => void;
}

export default function RefundSale({ tx, left, busy, error, onRefund, onClose }: Props) {
  const open = left.items.filter((i, at) => isSold(tx.items[at]) && Number(i.quantity) > 0);
  const all = Object.fromEntries(open.map((i) => [i.id, i.quantity]));
  const [chosen, setChosen] = useState<Record<string, string>>(all);
  const modes = MODES.filter((m) => !(tx.ecommerce && (m === 'ARG' || m === 'CHQ')));
  const [mode, setMode] = useState(modes.includes(tx.paymentMode) ? tx.paymentMode : modes[0]);
  const [support, setSupport] = useState(tx.printFormat === 'NON' ? 'PAP' : tx.printFormat);
  const [name, setName] = useState('');

  const count = Object.keys(chosen).length;
  const amount = refundPreview(tx, left, chosen);
  const problem = !count ? '' : !amount ? 'Une quantité est vide, ou dépasse ce qui reste.'
    : amount.totalCents <= 0 ? "Il n'y a rien à rendre pour ces articles."
      : amount.subtotalCents > left.subtotalCents ? "C'est plus que ce que le client a payé. Cochez aussi le rabais de cette vente." : '';
  const possible = count > 0 && !problem;
  const tick = (id: string, on: boolean) => setChosen(({ [id]: _, ...rest }) => (on ? { ...rest, [id]: all[id] } : rest));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const items = Object.entries(chosen).map(([id, quantity]) => ({ id, quantity: String(Number(quantity)) }));
    if (possible) onRefund(() => creditNote(tx.id, { items, paymentMode: mode, printFormat: support, customerName: name }));
  };

  return (
    <form onSubmit={submit} className="card !p-4 space-y-4" data-testid="refund">
      <h3 className="font-semibold text-gray-900">Note de crédit : que rendre au client ?</h3>
      <fieldset className="border border-gray-200 rounded-lg divide-y divide-gray-100">
        <legend className="sr-only">Articles à rembourser</legend>
        <label className="flex items-center gap-3 px-3 py-2 text-sm text-gray-600">
          <input type="checkbox" className="h-5 w-5 shrink-0" checked={count === open.length} ref={(box) => { if (box) box.indeterminate = count > 0 && count < open.length; }} onChange={(e) => setChosen(e.target.checked ? all : {})} />
          Tout ce qui reste
        </label>
        {tx.items.map((item, i) => {
          const rest = left.items[i];
          if (!isSold(item)) {
            const share = item.inPackage || item.kind === 'PACKAGE' ? undefined : amount?.items[item.id];
            return share === undefined ? null : (
              <div key={item.id} className="flex items-center gap-3 px-3 py-2 pl-11 text-sm text-gray-600" data-testid="follows">
                <span className="min-w-0 break-words">{item.description}</span>
                <span className="ml-auto whitespace-nowrap">{money(share)}</span>
              </div>
            );
          }
          const gone = !(item.id in all);
          const on = item.id in chosen;
          return (
            <div key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <label className={`flex items-center gap-3 flex-1 min-w-0 basis-44 ${gone ? 'text-gray-500' : 'text-gray-900'}`}>
                <input type="checkbox" className="h-5 w-5 shrink-0" checked={on} disabled={gone} onChange={(e) => tick(item.id, e.target.checked)} />
                <span className="min-w-0 break-words">{item.isModifier && '+ '}{item.description}</span>
              </label>
              {on && rest.quantity !== '1' && (
                <span className="flex items-center gap-2 whitespace-nowrap">
                  <input
                    type="number" inputMode="decimal" required aria-label={`Quantité à rembourser : ${item.description}`} value={chosen[item.id]} onChange={(e) => setChosen((c) => ({ ...c, [item.id]: e.target.value }))}
                    min={Number.isInteger(Number(rest.quantity)) ? 1 : 0.001} step={Number.isInteger(Number(rest.quantity)) ? 1 : 0.001} max={rest.quantity} className="w-20 border border-gray-300 rounded-lg px-2 py-1 text-right"
                  />
                  <span className="text-gray-500">sur {rest.quantity.replace('.', ',')}</span>
                </span>
              )}
              <span className={`ml-auto whitespace-nowrap ${gone ? 'text-gray-500' : 'text-gray-700'}`}>{gone ? 'Remboursé' : money(amount?.items[item.id] ?? rest.totalCents)}</span>
            </div>
          );
        })}
      </fieldset>
      <div className="grid sm:grid-cols-3 gap-4">
        <div>
          <label htmlFor="refund-mode" className={label}>Remboursé par</label>
          <select id="refund-mode" value={mode} onChange={(e) => setMode(e.target.value)} className={field}>{modes.map((m) => <option key={m} value={m}>{PAYMENT_LABEL[m]}</option>)}</select>
        </div>
        <div>
          <label htmlFor="refund-support" className={label}>Support</label>
          <select id="refund-support" value={support} onChange={(e) => setSupport(e.target.value)} className={field}>{SUPPORTS.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select>
        </div>
        <div>
          <label htmlFor="refund-name" className={label}>Nom du client</label>
          <input id="refund-name" value={name} onChange={(e) => setName(e.target.value)} required={support === 'ELE'} maxLength={100} autoComplete="off" className={field} />
        </div>
      </div>
      <p className="text-xs text-gray-500">Revenu Québec demande le nom du client sur une note de crédit.{support !== 'ELE' && ' Laissé vide, il s’écrit à la main sur le papier.'}</p>
      {(error || problem) && <p role="alert" className="text-sm text-red-700">{problem || error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !possible} className="btn-primary disabled:opacity-50">{busy ? 'Envoi en cours...' : possible && amount ? `Rembourser ${money(mode === 'ARG' ? roundCash(amount.totalCents) : amount.totalCents)}` : 'Rembourser'}</button>
        <button type="button" disabled={busy} onClick={onClose} className="btn-secondary">Revenir</button>
      </div>
    </form>
  );
}
