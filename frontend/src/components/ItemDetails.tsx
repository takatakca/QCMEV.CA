/**
 * Ce qu'une facture dit sous un article, un par ligne : des précisions (« Sans oignon »), et les boissons auxquelles il donne droit.
 * Revenu Québec veut alors savoir combien, et une description de chacune ; un article du menu les apporte avec lui (lib/menu.ts).
 */
import React from 'react';
import { detailsProblem, SaleLine } from '../lib/price-changes';
import { DETAILS } from '../lib/sales';

const field = 'border border-gray-300 rounded-lg px-2 text-base sm:text-sm bg-white';
const label = 'block text-xs text-gray-500 mb-1';

interface Props {
  at: number;
  item: SaleLine;
  /** Where these details can go instead: the items that have none. */
  others: Array<{ i: number; name: string }>;
  name: string;
  onChange: (change: Partial<SaleLine>) => void;
  onMove: (to: number) => void;
}

export default function ItemDetails({ at, item, others, name, onChange, onMove }: Props) {
  const wrong = DETAILS[detailsProblem(item) ?? ''] ?? '';
  const id = `details-${at}`;
  return (
    <div className="flex flex-wrap items-end gap-2" data-testid="details">
      <div className="basis-0 grow min-w-0">
        <label htmlFor={`${id}-on`} className={label}>Précisions sur</label>
        <select id={`${id}-on`} value={at} onChange={(e) => onMove(Number(e.target.value))} className={`${field} h-11 sm:h-10 w-full`}>
          {[{ i: at, name }, ...others].sort((a, b) => a.i - b.i).map((o) => <option key={o.i} value={o.i}>{o.name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-drinks`} className={label}>Boissons par article</label>
        <input id={`${id}-drinks`} type="number" inputMode="numeric" min="0" max="50" value={item.drinks ?? ''} placeholder="0" onChange={(e) => onChange({ drinks: e.target.value === '' ? undefined : Number(e.target.value) })} className={`${field} h-11 sm:h-10 w-28 text-right`} />
      </div>
      <button type="button" onClick={() => onChange({ details: undefined, drinks: undefined })} aria-label="Retirer ces précisions" className="h-10 w-10 sm:h-8 sm:w-8 rounded-lg text-red-600 hover:bg-red-50 text-xl leading-none">×</button>
      <div className="basis-full">
        <label htmlFor={id} className={label}>{item.drinks ? 'Décrivez chaque boisson, une par ligne' : 'Sous l’article, une par ligne'}</label>
        <textarea
          id={id} rows={2} maxLength={500} required autoFocus={!item.details} value={item.details ?? ''} placeholder={item.drinks ? 'Verre de vin maison' : 'Sans oignon'}
          onChange={(e) => onChange({ details: e.target.value })} ref={(input) => input?.setCustomValidity(wrong)}
          aria-invalid={!!wrong} aria-describedby={`${id}-note`} className={`${field} w-full py-2`}
        />
        <p id={`${id}-note`} className={`text-xs ${wrong ? 'text-red-700' : 'text-gray-500'}`}>{wrong || 'Une entrée ou une soirée donne droit à des boissons ? Dites combien par article, et décrivez chacune : Revenu Québec le demande.'}</p>
      </div>
    </div>
  );
}
