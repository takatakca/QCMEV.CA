/** Des colonnes pour une seule mesure : les ventes de chaque jour, de chaque heure. Le détail suit le pointeur, le doigt ou les flèches ; les mêmes chiffres sont dans un tableau, dessous. */
import React, { useState } from 'react';
import { Column, labelled, ticksOf } from '../lib/report';
import { money } from '../lib/sales';

const round = (cents: number) => (cents / 100).toLocaleString('fr-CA', { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 });
const receipts = (n: number) => `${n.toLocaleString('fr-CA')} facture${n > 1 ? 's' : ''}`;

/** `first`: the title of the first column of the table (« Jour », « Heure »). */
export default function Columns({ title, first, columns }: { title: string; first: string; columns: Column[] }) {
  const [at, setAt] = useState<number | null>(null);
  const ticks = ticksOf(columns.map((c) => c.cents));
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const level = (cents: number) => ((cents - low) / (high - low)) * 100;
  const shown = labelled(columns.length);
  const best = columns.reduce((a, c, i) => (c.cents > columns[a].cents ? i : a), 0);
  const one = at === null ? null : columns[at];
  const onKeyDown = (e: React.KeyboardEvent) => {
    const to = { ArrowRight: (at ?? -1) + 1, ArrowLeft: (at ?? columns.length) - 1, Home: 0, End: columns.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(columns.length - 1, to)));
  };

  return (
    <div>
      <div className="flex gap-2 pt-8 print:pt-4">
        <div aria-hidden="true" className="relative w-14 shrink-0 text-right text-xs text-gray-600 tabular-nums">
          {ticks.map((t) => <span key={t} className="absolute right-0 translate-y-1/2 whitespace-nowrap" style={{ bottom: `${level(t)}%` }}>{round(t)}</span>)}
        </div>
        <div role="group" tabIndex={0} aria-label={`${title}. Le plus fort : ${columns[best].label}, ${money(columns[best].cents)}. Les flèches passent d'une colonne à l'autre.`}
             onKeyDown={onKeyDown} onBlur={() => setAt(null)} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setAt(null); /* a finger that lifts: the detail stays, until one touches elsewhere */ }}
             className="relative h-44 flex-1 rounded print:h-32 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-4" data-testid="columns">
          {ticks.map((t) => <div key={t} aria-hidden="true" className={`absolute inset-x-0 border-t ${t === 0 ? 'border-gray-400' : 'border-gray-200'}`} style={{ bottom: `${level(t)}%` }} />)}
          <div aria-hidden="true" className="absolute inset-0 flex">
            {columns.map((c, i) => (
              <div key={c.key} className="relative flex-1" onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} data-testid="column">
                {c.cents !== 0 && (
                  <div className={`absolute left-1/2 w-[calc(100%-2px)] max-w-[24px] -translate-x-1/2 ink print:!bg-gray-700 ${c.cents > 0 ? 'rounded-t' : 'rounded-b'} ${at === i ? 'bg-brand-700' : 'bg-brand-500'}`}
                       style={{ bottom: `${level(Math.min(0, c.cents))}%`, height: `max(2px, ${(Math.abs(c.cents) / (high - low)) * 100}%)` }} />
                )}
              </div>
            ))}
          </div>
          {one && at !== null && (
            <div aria-hidden="true" className="pointer-events-none absolute bottom-full z-10 mb-1 w-max max-w-[14rem] rounded-lg bg-gray-900 px-3 py-1.5 text-xs text-gray-200 shadow-lg print:hidden"
                 style={{ left: `${((at + 0.5) / columns.length) * 100}%`, transform: `translateX(-${((at + 0.5) / columns.length) * 100}%)` }} data-testid="column-detail">
              <span className="block text-sm font-semibold text-white">{money(one.cents)}</span>
              <span className="block first-letter:uppercase">{one.label}</span>
              <span className="block">{receipts(one.receipts)}</span>
            </div>
          )}
          <p role="status" className="sr-only">{one && `${one.label} : ${money(one.cents)}, ${receipts(one.receipts)}`}</p>
        </div>
      </div>
      {/* On a phone, and on paper, « dim. 27 » takes two lines: there is no room beside the others. */}
      <div aria-hidden="true" className="ml-16 mt-1 flex h-8 text-center text-xs text-gray-600 sm:h-4 print:!h-8">
        {columns.map((c, i) => <span key={c.key} className="relative flex-1">{shown(i) && <span className={`absolute w-min sm:w-auto sm:whitespace-nowrap print:!w-min print:!whitespace-normal ${columns.length > 12 ? 'left-0' : 'left-1/2 -translate-x-1/2'}`}>{c.short}</span>}</span>)}
      </div>
      <details className="mt-3 text-sm print:hidden">
        <summary className="cursor-pointer text-brand-700 hover:underline">Voir les chiffres</summary>
        <table className="mt-2 w-full tabular-nums">
          <thead><tr className="border-b border-gray-200 text-left text-xs text-gray-600"><th className="py-1 font-medium">{first}</th><th className="py-1 text-right font-medium">Factures</th><th className="py-1 text-right font-medium">Ventes</th></tr></thead>
          <tbody>{columns.map((c) => <tr key={c.key} className="border-b border-gray-100"><td className="py-1 first-letter:uppercase">{c.label}</td><td className="py-1 text-right">{c.receipts.toLocaleString('fr-CA')}</td><td className="py-1 text-right">{money(c.cents)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}
