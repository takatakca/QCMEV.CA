/**
 * Le document complémentaire d'une facture de 500 $ ou plus. Revenu Québec, « Préparation des factures » (page du 2026-07-20) :
 * pour justifier ses demandes de CTI ou de RTI, un client a besoin de son nom et des modalités de paiement ; un restaurant peut les
 * donner sur un document de plus, qui fait référence à la facture de son SEV. Aucun montant ici : la facture les porte déjà.
 * Le nom n'est gardé nulle part, ni envoyé : du clavier au papier.
 */
import React, { useEffect, useRef, useState } from 'react';
import { printSheet } from '../lib/print';
import { invoiceMoment, PAYMENT_LABEL } from '../lib/sales';

/** Taxes included, as the page says. */
export const COMPANY_FROM_CENTS = 50_000;
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500';
const day = (datTrans: string) => new Date(Number(datTrans.slice(0, 4)), Number(datTrans.slice(4, 6)) - 1, Number(datTrans.slice(6, 8))).toLocaleDateString('fr-CA', { dateStyle: 'long' });

interface Props { tx: { noTrans: string; datTrans: string; transactionType: string; paymentMode: string; establishment: { name: string; address: string | null; city: string | null; postalCode: string | null } | null } }

export default function CompanyDocument({ tx }: Props) {
  const paid = tx.transactionType === 'RFER' && tx.paymentMode !== 'AUC';
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [terms, setTerms] = useState(paid ? `Payée le ${day(tx.datTrans)} : ${(PAYMENT_LABEL[tx.paymentMode] ?? tx.paymentMode).toLowerCase()}` : '');
  const [printing, setPrinting] = useState(0); // on the page only while it prints
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!printing || !sheet.current) return;
    const done = () => setPrinting(0);
    window.addEventListener('afterprint', done);
    void printSheet(sheet.current);
    return () => window.removeEventListener('afterprint', done);
  }, [printing]);

  const place = tx.establishment;
  return (
    <section className="card !p-4 text-sm" aria-labelledby="company-title" data-testid="company">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h3 id="company-title" className="font-semibold text-gray-900">Pour une entreprise</h3>
          <p className="mt-1 text-gray-600">À partir de 500 $, une entreprise qui réclame ses taxes (CTI, RTI) a besoin de son nom et des modalités de paiement par écrit. Ce document s&apos;ajoute à la facture.</p>
        </div>
        {!open && <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>Document complémentaire</button>}
      </div>
      {open && (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); setPrinting((n) => n + 1); }}>
          <div>
            <label htmlFor="company-name" className="mb-1 block font-medium text-gray-700">Nom de l&apos;entreprise</label>
            <input id="company-name" autoFocus required maxLength={100} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} className={field} />
          </div>
          <div>
            <label htmlFor="company-terms" className="mb-1 block font-medium text-gray-700">Modalités de paiement</label>
            <input id="company-terms" required maxLength={120} autoComplete="off" value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="Payable à la réception" className={field} />
          </div>
          <p className="text-gray-600">Takatak MEV ne garde pas ce nom : il va seulement sur le papier.</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-primary">Imprimer le document</button>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Fermer</button>
          </div>
        </form>
      )}
      {printing > 0 && (
        <div className="hidden print:block">
          <div ref={sheet} className="receipt-sheet" data-testid="company-document">
            <div className="receipt"><div className="slip">
              {place && <div className="text-center"><p className="font-bold">{place.name}</p>{place.address && <p>{place.address}</p>}{place.city && <p>{place.city} (Québec) {place.postalCode}</p>}</div>}
              <hr />
              <p className="slip-dish">Document complémentaire</p>
              <p>à la facture n° {tx.noTrans} du <span className="whitespace-nowrap">{invoiceMoment(tx.datTrans)}</span></p>
              <p className="mt-2 font-bold">Client</p>
              <p>{name.trim()}</p>
              <p className="mt-2 font-bold">Modalités de paiement</p>
              <p>{terms.trim()}</p>
              <hr />
              <p>À garder avec la facture, pour une demande de CTI ou de RTI. Ce document n&apos;est pas une facture.</p>
            </div></div>
          </div>
        </div>
      )}
    </section>
  );
}
