/**
 * Le menu du restaurant, au-dessus des articles d'une vente : un article touché s'y ajoute, avec son prix et sa taxe. Par
 * catégorie, ou en écrivant quelques lettres ; la touche Entrée ajoute le premier trouvé. Un menu court se montre en entier.
 */
import React, { useState } from 'react';
import { categoriesOf, countOf, findItems, MenuItem } from '../lib/menu';
import type { SaleLine } from '../lib/price-changes';
import { money } from '../lib/sales';

const SHORT = 12;

export default function MenuPicker({ menu, lines, onPick }: { menu: MenuItem[]; lines: SaleLine[]; onPick: (item: MenuItem) => void }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const categories = categoriesOf(menu);
  const category = chosen !== null && categories.includes(chosen) ? chosen : categories[0];
  const short = menu.length <= SHORT;
  const shown = query.trim() ? findItems(menu, query) : short ? menu : menu.filter((i) => (i.category ?? '') === category);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault(); // the sale itself is not issued from here
    const first = query.trim() ? shown.find((i) => i.available) : undefined;
    if (!first) return;
    onPick(first);
    setQuery('');
  };

  return (
    <section className="card !p-4 sm:!p-6 space-y-3" aria-label="Menu" data-testid="menu-picker">
      {!short && (
        <>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown} aria-label="Chercher un article du menu" placeholder="Chercher un article du menu" autoComplete="off" className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white" />
          {!query.trim() && categories.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Catégories du menu">
              {categories.map((c) => (
                <button key={c} type="button" aria-pressed={c === category} onClick={() => setChosen(c)}
                        className={`min-h-[2.5rem] rounded-full px-4 text-sm font-medium ${c === category ? 'bg-brand-500 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
                  {c || 'Autres'}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {shown.map((i) => {
          const count = countOf(lines, i);
          return (
            <button key={i.id} type="button" disabled={!i.available} onClick={() => onPick(i)} data-testid="menu-item"
                    className={`relative min-h-[3.5rem] rounded-lg border px-3 py-2 text-left disabled:bg-gray-50 disabled:text-gray-400 ${count ? 'border-brand-500 bg-brand-50' : 'border-gray-300 bg-white hover:border-brand-500'}`}>
              <span className={`block text-sm font-medium leading-snug break-words ${count ? 'pr-7' : ''}`}>{i.name}</span>
              <span className={`block text-xs ${i.available ? 'text-gray-600' : ''}`}>{i.available ? money(i.unitPriceCents) : 'Épuisé'}</span>
              {count > 0 && <span className="absolute right-2 top-2 min-w-[1.5rem] rounded-full bg-brand-500 px-1.5 py-0.5 text-center text-xs font-bold text-white"><span className="sr-only">Sur la vente : </span>{count}</span>}
            </button>
          );
        })}
      </div>
      {!shown.length && <p className="text-sm text-gray-500">Aucun article du menu ne porte ce nom. Il peut être écrit à la main, ci-dessous.</p>}
    </section>
  );
}
