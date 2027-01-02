/**
 * « Cuisine », sur la page d'une addition ou d'une vente au comptoir : ce que la cuisine n'a pas encore, et le bon à lui donner
 * (backend/src/transactions/kitchen.ts). Le bon ne porte aucun prix : ce n'est pas une facture, et le client ne le reçoit pas.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { giveKitchen, KitchenSlip as Slip, KitchenState, SlipLine } from '../lib/api';
import { printAfter, remember, remembered, takeEntered } from '../lib/print';
import { saleError, SERVICE_LABEL } from '../lib/sales';

const hour = (iso: string) => new Date(iso).toLocaleTimeString('fr-CA', { hour: 'numeric', minute: '2-digit' });
const amount = (quantity: string) => quantity.replace('.', ',');
const said = (l: SlipLine) => `${amount(l.quantity)} ${l.name}${l.details.length ? ` (${l.details.join(', ')})` : ''}`;

interface Props {
  tx: { id: string; noTrans: string; tableNumber: string | null; numberOfCovers: number | null; serviceType: string | null; transactionMode: string; kitchen: KitchenState };
  /** The invoice is on its way to the printer: the slip comes after. */
  hold: boolean;
  /** The document on the page is read again. */
  onGiven: () => void;
}

export default function KitchenSlip({ tx, hold, onGiven }: Props) {
  const [slip, setSlip] = useState<Slip | null>(null); // on the page only while it prints
  const [always, setAlways] = useState(false);
  const [next, setNext] = useState(false); // to give without being asked
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => setAlways(remembered('kitchen') === '1'), []);

  const { add, cancel, last } = tx.kitchen;
  const waiting = add.length + cancel.length > 0;
  const give = useCallback(async (again: boolean) => {
    setBusy(true);
    setError('');
    try {
      setSlip((await giveKitchen(tx.id, again)).data);
    } catch (err: any) {
      setError(saleError(err));
      onGiven(); // given from another screen
    } finally {
      setBusy(false);
    }
  }, [tx.id, onGiven]);

  useEffect(() => {
    if (!slip || !sheet.current) return;
    void printAfter(sheet.current).then(() => { setSlip(null); onGiven(); });
  }, [slip, onGiven]);

  // An order that was just entered, where the slip always comes out.
  useEffect(() => { if (takeEntered(tx.id) && remembered('kitchen') === '1') setNext(true); }, [tx.id]);
  useEffect(() => {
    if (!next || hold) return;
    setNext(false);
    if (waiting) void give(false);
  }, [next, hold, waiting, give]);

  return (
    <>
      <section className="card !p-4 flex flex-wrap items-start gap-3" aria-labelledby="kitchen-title" data-testid="kitchen">
        <div className="min-w-0 flex-1 basis-60 text-sm">
          <h3 id="kitchen-title" className="font-semibold text-gray-900">Cuisine</h3>
          {waiting ? (
            <>
              {add.length > 0 && <p className="mt-1 text-gray-700">{last ? 'À ajouter' : 'À préparer'} : {add.map(said).join(' · ')}</p>}
              {cancel.length > 0 && <p className="mt-1 text-red-700">À ne plus préparer : {cancel.map(said).join(' · ')}</p>}
            </>
          ) : (
            <p className="mt-1 text-gray-600">
              La cuisine a tout{last && `, depuis ${hour(last)}`}.{' '}
              {last && <button type="button" className="text-brand-700 underline disabled:opacity-50" disabled={busy} onClick={() => void give(true)}>Réimprimer le dernier bon</button>}
            </p>
          )}
          {error && <p role="alert" className="mt-1 text-red-700">{error}</p>}
          <label className="mt-2 flex items-start gap-2 text-gray-600">
            <input type="checkbox" className="mt-1" checked={always} onChange={(e) => { setAlways(e.target.checked); remember('kitchen', e.target.checked ? '1' : ''); }} />
            Sur cet appareil, l&apos;imprimer à chaque commande
          </label>
        </div>
        {waiting && <button type="button" className={tx.tableNumber && !last ? 'btn-primary' : 'btn-secondary'} disabled={busy} onClick={() => void give(false)}>Bon de cuisine</button>}
      </section>
      {/* Beside the card, not in it: in a row, a sheet has no width of its own, and its letters none either. */}
      {slip && <div className="hidden print:block"><div ref={sheet} className="receipt-sheet" data-testid="kitchen-slip"><div className="receipt"><Paper tx={tx} slip={slip} /></div></div></div>}
    </>
  );
}

const Dishes = ({ lines, crossed = false }: { lines: SlipLine[]; crossed?: boolean }) => (
  <>
    {lines.map((l, i) => (
      <div key={i}>
        <p className={`slip-dish ${crossed ? 'line-through' : ''}`}>{amount(l.quantity)}&nbsp;&nbsp;{l.name}</p>
        {l.details.map((d) => <p key={d} className="pl-6">{d}</p>)}
      </div>
    ))}
  </>
);

/** What one reads from a distance, first: for whom, then what. */
function Paper({ tx, slip }: { tx: Props['tx']; slip: Slip }) {
  const who = [hour(slip.at), slip.by, tx.numberOfCovers ? `${tx.numberOfCovers} client${tx.numberOfCovers > 1 ? 's' : ''}` : null, tx.tableNumber ? null : SERVICE_LABEL[tx.serviceType ?? '']];
  return (
    <div className="slip">
      <p className="slip-big">{tx.tableNumber ? `Table ${tx.tableNumber}` : `N° ${tx.noTrans}`}{slip.more && ' : ajout'}</p>
      <p>{who.filter(Boolean).join(', ')}</p>
      {tx.transactionMode === 'FOR' && <p className="slip-dish">FORMATION : ne rien préparer</p>}
      <hr />
      <Dishes lines={slip.add} />
      {slip.cancel.length > 0 && <p className="slip-dish mt-2">NE PLUS PRÉPARER</p>}
      <Dishes lines={slip.cancel} crossed />
      <hr />
      <p>Bon de cuisine{tx.tableNumber && `, commande n° ${tx.noTrans}`}</p>
    </div>
  );
}
