/**
 * « Contrat » : un service de traiteur ou un événement de groupe, dont le prix vient d'une convention. Ce que le Règlement veut sur
 * la facture, rien de plus (docs/REGLEMENT.md, annexe VI, 10° b). Le serveur écrit les lignes (backend/src/transactions/item-details.ts).
 */
import React from 'react';
import { Contract } from '../lib/price-changes';

const field = 'w-full h-11 sm:h-10 border border-gray-300 rounded px-2 text-base sm:text-sm bg-white';
const label = 'block text-xs text-gray-500 mb-1';
const KINDS = ['Service de traiteur', 'Événement de groupe'];

interface Props { at: number; contract: Contract; onChange: (contract: Contract) => void }

export default function ContractFields({ at, contract, onChange }: Props) {
  const id = `contract-${at}`;
  const set = (key: Exclude<keyof Contract, 'verbal'>) => ({ id: `${id}-${key}`, value: contract[key], onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...contract, [key]: e.target.value }) });
  return (
    <fieldset className="grid grid-cols-2 sm:grid-cols-6 gap-2 rounded-lg bg-gray-50 p-3" data-testid="contract">
      <legend className="sr-only">Le contrat</legend>
      <div className="col-span-2 sm:col-span-3">
        <label htmlFor={`${id}-about`} className={label}>Ce que c&apos;est</label>
        <input {...set('about')} required autoFocus={!contract.about} maxLength={45} list={`${id}-kinds`} autoComplete="off" className={field} />
        <datalist id={`${id}-kinds`}>{KINDS.map((k) => <option key={k} value={k} />)}</datalist>
      </div>
      <div className="col-span-2 sm:col-span-3">
        <label htmlFor={`${id}-reference`} className={label}>{contract.verbal ? 'Nom du client' : 'N° de la convention'}</label>
        <input {...set('reference')} required maxLength={39} autoComplete="off" aria-describedby={`${id}-note`} className={field} />
        {/* A number is not a name: it does not stay. */}
        <label className="mt-1 flex items-center gap-2 py-1 text-sm text-gray-700">
          <input type="checkbox" checked={!!contract.verbal} onChange={(e) => onChange({ ...contract, verbal: e.target.checked || undefined, reference: '' })} />
          Entente verbale, rien d&apos;écrit
        </label>
      </div>
      <div className="sm:col-span-2"><label htmlFor={`${id}-suppliedOn`} className={label}>Date de la fourniture</label><input {...set('suppliedOn')} required type="date" min="2020-01-01" max="2099-12-31" className={field} /></div>
      <div className="sm:col-span-2"><label htmlFor={`${id}-payableOn`} className={label}>Dernier versement dû le</label><input {...set('payableOn')} type="date" min="2020-01-01" max="2099-12-31" aria-describedby={`${id}-when`} className={field} /></div>
      <div className="col-span-2"><label htmlFor={`${id}-people`} className={label}>Nombre de personnes</label><input {...set('people')} required type="number" inputMode="numeric" min="1" max="100000" step="1" className={field} /></div>
      <div className="col-span-full space-y-1 text-xs text-gray-500">
        <p id={`${id}-note`}>{contract.verbal
          ? "Rien d'écrit : Revenu Québec demande le nom du client. Il paraît sur la facture, et part avec elle."
          : 'Le prix est celui de la convention, avant taxes. Son numéro suffit : la facture part à Revenu Québec sans le nom du client.'}</p>
        <p id={`${id}-when`}>Laissez « Dernier versement » vide si tout était dû le jour de l&apos;entente.</p>
        <p>À la signature, si tout n&apos;est pas payé : une addition, ou une estimation quand un chiffre peut encore changer. La facture vient au dernier versement ; un acompte n&apos;en demande pas une à lui.</p>
      </div>
    </fieldset>
  );
}
