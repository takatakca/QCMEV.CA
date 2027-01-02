/**
 * Ce qui change le prix d'une vente : un rabais sur un article ou sur toute la facture, des frais de service, des articles payés
 * dans un forfait. Et ce qu'un article dit de plus : des précisions, un contrat. Revenu Québec veut les mêmes mots pour tous ; le
 * serveur les écrit (backend/src/transactions/descriptions.ts).
 */
import React, { useState } from 'react';
import ItemDetails from './ItemDetails';
import { contractName, Discount, isTyped, PriceChanges as Whole, PricedSale, Problem, SaleLine } from '../lib/price-changes';
import { civilToday } from '../lib/sales';

export const PROBLEM: Record<Problem, string> = {
  more_than_price: 'Un rabais ne peut pas dépasser le prix.',
  several_taxes: "Ces articles n'ont pas tous la même taxe : donnez ce rabais en pourcentage, ou sur un article à la fois.",
};
const ALL = 'ALL';
const NEW: Discount = { value: '', unit: '%' };
const field = 'h-11 sm:h-10 border border-gray-300 rounded-lg px-2 text-base sm:text-sm bg-white';

interface Props {
  items: SaleLine[];
  whole: Whole;
  problem: PricedSale['problem'];
  onItems: (items: SaleLine[]) => void;
  onWhole: (whole: Whole) => void;
}

export default function PriceChanges({ items, whole, problem, onItems, onWhole }: Props) {
  const [packaging, setPackaging] = useState(false);
  const named = items.map((item, i) => ({ item, i, name: item.description.trim() || `Article ${i + 1}` })).filter(({ item }) => isTyped(item));
  const free = named.filter(({ item }) => !item.discount && !item.inPackage);
  const plain = named.filter(({ item }) => item.details === undefined);
  const packaged = packaging || items.some((i) => i.inPackage);
  const discounts = [...(whole.discount ? [{ on: ALL, discount: whole.discount }] : []), ...named.filter(({ item }) => item.discount).map(({ item, i }) => ({ on: String(i), discount: item.discount! }))];

  /** Each item has one discount at most, and so has the whole sale. */
  const put = (on: string, discount?: Discount, from?: string) => {
    if (on === ALL || from === ALL) onWhole({ ...whole, discount: on === ALL ? discount : undefined });
    if (on !== ALL || (from && from !== ALL)) onItems(items.map((item, i) => (String(i) === on ? { ...item, discount } : String(i) === from ? { ...item, discount: undefined } : item)));
  };
  const change = (at: number, more: Partial<SaleLine>) => onItems(items.map((item, i) => (i === at ? { ...item, ...more } : item)));
  /** The contract is an item, at the price that was agreed: its fields are on its line (new.tsx). */
  const addContract = () => {
    const contract = { reference: '', about: '', suppliedOn: civilToday(), people: '', payableOn: civilToday() };
    onItems([...items.filter((i) => named.some((n) => n.item === i)), { description: contractName(contract), quantity: 1, unitPrice: 0, taxCode: 'FP', contract }]);
  };
  const close = (onClick: () => void, name: string) => <button type="button" onClick={onClick} aria-label={name} className="ml-auto h-10 w-10 sm:h-8 sm:w-8 rounded-lg text-red-600 hover:bg-red-50 text-xl leading-none">×</button>;

  return (
    <div className="card !p-4 sm:!p-6 space-y-4" data-testid="price-changes">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!named.length || (!!whole.discount && !free.length)} onClick={() => put(whole.discount ? String(free[0].i) : ALL, NEW)} className="btn-secondary text-sm disabled:opacity-50">+ Rabais</button>
        {whole.service === undefined && <button type="button" disabled={!named.length} onClick={() => onWhole({ ...whole, service: '' })} className="btn-secondary text-sm disabled:opacity-50">+ Frais de service</button>}
        {!packaged && <button type="button" disabled={!named.length} onClick={() => setPackaging(true)} className="btn-secondary text-sm disabled:opacity-50">+ Forfait</button>}
        <button type="button" disabled={!plain.length} onClick={() => change(plain[plain.length - 1].i, { details: '' })} className="btn-secondary text-sm disabled:opacity-50">+ Précisions</button>
        <button type="button" onClick={addContract} className="btn-secondary text-sm">+ Contrat</button>
      </div>

      {named.filter(({ item }) => item.details !== undefined).map(({ item, i, name }) => (
        <ItemDetails
          key={`details-${i}`} at={i} item={item} name={name} others={plain} onChange={(more) => change(i, more)}
          onMove={(to) => onItems(items.map((x, k) => (k === to ? { ...x, details: item.details, drinks: item.drinks } : k === i ? { ...x, details: undefined, drinks: undefined } : x)))}
        />
      ))}

      {discounts.map(({ on, discount }) => (
        <div key={on} className="flex flex-wrap items-end gap-2" data-testid="discount">
          <div className="basis-full sm:basis-auto sm:flex-1 min-w-0">
            <label htmlFor={`discount-${on}`} className="block text-xs text-gray-500 mb-1">Rabais sur</label>
            <select id={`discount-${on}`} value={on} onChange={(e) => put(e.target.value, discount, on)} className={`${field} w-full`}>
              {(on === ALL || !whole.discount) && <option value={ALL}>Toute la facture</option>}
              {named.filter(({ i }) => String(i) === on || free.some((f) => f.i === i)).map(({ i, name }) => <option key={i} value={i}>{name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`discount-${on}-value`} className="block text-xs text-gray-500 mb-1">Montant du rabais</label>
            <input
              id={`discount-${on}-value`} type="number" inputMode="decimal" required min="0.01" step="0.01" max={discount.unit === '%' ? 100 : undefined}
              value={discount.value} onChange={(e) => put(on, { ...discount, value: e.target.value })} className={`${field} w-28 text-right`}
            />
          </div>
          <select aria-label="En pourcentage ou en dollars" value={discount.unit} onChange={(e) => put(on, { ...discount, unit: e.target.value as Discount['unit'] })} className={`${field} w-16`}>
            <option>%</option>
            <option>$</option>
          </select>
          {close(() => put(on), 'Retirer ce rabais')}
        </div>
      ))}
      {problem && <p role="alert" className="text-sm text-red-700">{PROBLEM[problem]}</p>}

      {whole.service !== undefined && (
        <div className="flex flex-wrap items-end gap-2" data-testid="service-charge">
          <div>
            <label htmlFor="service-charge" className="block text-xs text-gray-500 mb-1">Frais de service (%)</label>
            <input id="service-charge" type="number" inputMode="decimal" required min="0.01" step="0.01" max="100" value={whole.service} onChange={(e) => onWhole({ ...whole, service: e.target.value })} className={`${field} w-28 text-right`} />
          </div>
          <p className="order-last basis-full sm:order-none sm:basis-0 sm:flex-1 text-xs text-gray-500">Un pourboire ajouté d&apos;office par le restaurant. Il est taxable, et se calcule après les rabais.</p>
          {close(() => onWhole({ ...whole, service: undefined }), 'Retirer les frais de service')}
        </div>
      )}

      {packaged && (
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1" data-testid="package">
          <legend className="text-xs text-gray-500 mb-1">Articles inclus dans un forfait déjà payé ailleurs</legend>
          {named.map(({ item, i, name }) => (
            <label key={i} className="flex items-center gap-2 py-1 text-sm text-gray-900">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={!!item.inPackage} onChange={(e) => onItems(items.map((x, k) => (k === i ? { ...x, inPackage: e.target.checked || undefined, discount: undefined } : x)))} />
              {name}
            </label>
          ))}
          {close(() => { setPackaging(false); onItems(items.map((x) => ({ ...x, inPackage: undefined }))); }, 'Retirer le forfait')}
          <p className="basis-full text-xs text-gray-500">Ils paraissent sur la facture, et la ligne « FORFAIT » en retire le prix : le client n&apos;a rien à payer pour eux.</p>
        </fieldset>
      )}
    </div>
  );
}
