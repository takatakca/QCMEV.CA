/**
 * « Contrat » : un service de traiteur ou un événement de groupe, dont le prix vient d'une convention. Ce que Revenu Québec veut sur
 * la facture, rien de plus. Le serveur écrit les lignes (backend/src/transactions/item-details.ts).
 */
import React from 'react';
import { Contract } from '../lib/price-changes';

const field = 'w-full h-11 sm:h-10 border border-gray-300 rounded px-2 text-base sm:text-sm bg-white';
const label = 'block text-xs text-gray-500 mb-1';
const KINDS = ['Service de traiteur', 'Événement de groupe'];

export default function ContractFields({ at, contract, onChange }: { at: number; contract: Contract; onChange: (contract: Contract) => void }) {
  const id = `contract-${at}`;
  const set = (key: keyof Contract) => ({ id: `${id}-${key}`, value: contract[key], required: true, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...contract, [key]: e.target.value }) });
  return (
    <fieldset className="grid grid-cols-2 sm:grid-cols-6 gap-2 rounded-lg bg-gray-50 p-3" data-testid="contract">
      <legend className="sr-only">Le contrat</legend>
      <div className="col-span-2 sm:col-span-3">
        <label htmlFor={`${id}-about`} className={label}>Ce que c&apos;est</label>
        <input {...set('about')} autoFocus={!contract.about} maxLength={45} list={`${id}-kinds`} autoComplete="off" className={field} />
        <datalist id={`${id}-kinds`}>{KINDS.map((k) => <option key={k} value={k} />)}</datalist>
      </div>
      <div className="col-span-2 sm:col-span-3">
        <label htmlFor={`${id}-reference`} className={label}>N° de la convention</label>
        <input {...set('reference')} maxLength={40} autoComplete="off" aria-describedby={`${id}-note`} className={field} />
      </div>
      <div className="sm:col-span-2"><label htmlFor={`${id}-suppliedOn`} className={label}>Date de la fourniture</label><input {...set('suppliedOn')} type="date" min="2020-01-01" max="2099-12-31" className={field} /></div>
      <div className="sm:col-span-2"><label htmlFor={`${id}-payableOn`} className={label}>Payable le</label><input {...set('payableOn')} type="date" min="2020-01-01" max="2099-12-31" className={field} /></div>
      <div className="col-span-2"><label htmlFor={`${id}-people`} className={label}>Nombre de personnes</label><input {...set('people')} type="number" inputMode="numeric" min="1" max="100000" step="1" className={field} /></div>
      <p id={`${id}-note`} className="col-span-full text-xs text-gray-500">Le prix est celui de la convention, avant taxes. Son numéro suffit : la facture part à Revenu Québec sans le nom du client.</p>
    </fieldset>
  );
}
