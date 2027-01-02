/**
 * Ce qu'il y a dans le tiroir de la caisse, compté à la fin du service, ou compté de nouveau. Le total s'écrit, ou se fait tout
 * seul à partir des billets et des pièces. `cashCents` : ce que les ventes ont laissé dans le tiroir ; seul un gérant le reçoit
 * avant d'avoir compté (règles : backend/src/closings/closings.ts).
 */
import React, { useState } from 'react';
import type { DrawerCount } from '../lib/api';
import { Lang, MessageKey, useI18n } from '../lib/i18n';
import { priceCents } from '../lib/menu';
import { money } from '../lib/sales';

export const LOCALE: Record<Lang, string> = { fr: 'fr-CA', en: 'en-CA', es: 'es' };
const FACES = [10000, 5000, 2000, 1000, 500, 200, 100, 25, 10, 5];
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 bg-white';
const label = 'block text-sm font-medium text-gray-700 mb-1';
type Amount = 'floatCents' | 'countedCents' | 'paidOutCents' | 'leftCents';

interface Props {
  start: Partial<DrawerCount>;
  cashCents?: number;
  busy: boolean;
  submit: MessageKey;
  onSubmit: (count: DrawerCount) => void;
  children?: React.ReactNode;
}

export default function DrawerForm({ start, cashCents, busy, submit, onSubmit, children }: Props) {
  const { t, lang } = useI18n();
  const text = (cents: number) => (cents / 100).toFixed(2).replace('.', lang === 'en' ? '.' : ',');
  const [amounts, setAmounts] = useState<Record<Amount, string>>({
    floatCents: text(start.floatCents ?? 0), countedCents: start.countedCents === undefined ? '' : text(start.countedCents), paidOutCents: start.paidOutCents ? text(start.paidOutCents) : '', leftCents: text(start.leftCents ?? start.floatCents ?? 0),
  });
  const [same, setSame] = useState(start.leftCents === undefined); // what stays is the starting float, until someone writes otherwise
  const [note, setNote] = useState(start.note ?? '');
  const [pieces, setPieces] = useState<Record<number, string>>({});
  const [wrong, setWrong] = useState<{ at: Amount; why: MessageKey } | null>(null);

  const shown = (cents: number) => money(cents, LOCALE[lang]);
  const face = (v: number) => (v < 100 ? `${v} ¢` : (v / 100).toLocaleString(LOCALE[lang], { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 }));
  const read = (k: Amount) => (k === 'paidOutCents' && !amounts[k].trim() ? 0 : priceCents(amounts[k]));
  const set = (k: Amount, value: string) => {
    if (k === 'leftCents') setSame(false);
    setAmounts((a) => ({ ...a, [k]: value, ...(k === 'floatCents' && same ? { leftCents: value } : {}) }));
    setWrong(null);
  };
  const setPiece = (v: number, many: string) => {
    const now = { ...pieces, [v]: many };
    setPieces(now);
    set('countedCents', text(FACES.reduce((sum, f) => sum + f * (Number(now[f]) || 0), 0)));
  };

  const [float, counted, paidOut, left] = [read('floatCents'), read('countedCents'), read('paidOutCents'), read('leftCents')];
  const expected = cashCents === undefined || float === null || paidOut === null ? null : float + cashCents - paidOut;

  const onForm = (e: React.FormEvent) => {
    e.preventDefault();
    const bad = (['floatCents', 'countedCents', 'paidOutCents', 'leftCents'] as const).find((k) => read(k) === null);
    if (bad) return setWrong({ at: bad, why: 'err.amount_form' });
    if (left! > counted!) return setWrong({ at: 'leftCents', why: 'err.left_over' });
    onSubmit({ floatCents: float!, countedCents: counted!, paidOutCents: paidOut!, leftCents: left!, note });
  };

  const amount = (k: Amount, name: MessageKey, hint?: MessageKey) => (
    <div>
      <label htmlFor={k} className={label}>{t(name)}</label>
      <input id={k} value={amounts[k]} onChange={(e) => set(k, e.target.value)} inputMode="decimal" required={k !== 'paidOutCents'} autoComplete="off" aria-invalid={wrong?.at === k} aria-describedby={wrong?.at === k ? `${k}-wrong` : hint ? `${k}-hint` : undefined} className={`${field} tabular-nums`} />
      {wrong?.at === k ? <p id={`${k}-wrong`} role="alert" className="mt-1 text-sm text-red-700">{t(wrong.why)}</p> : hint && <p id={`${k}-hint`} className="mt-1 text-xs text-gray-500">{t(hint)}</p>}
    </div>
  );

  return (
    <form onSubmit={onForm} className="space-y-4" data-testid="drawer">
      <div className="grid sm:grid-cols-2 gap-4">
        {amount('floatCents', 'closings.float')}
        {amount('countedCents', 'closings.counted')}
        <details className="sm:col-span-2 rounded-lg border border-gray-200 p-3">
          <summary className="cursor-pointer text-sm font-medium text-brand-700">{t('closings.detail')}</summary>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-3">
            {FACES.map((v) => (
              <div key={v}>
                <label htmlFor={`face-${v}`} className="block text-xs text-gray-500 mb-1"><span className="sr-only">{t('closings.howMany', { value: face(v) })}</span><span aria-hidden="true">{face(v)}</span></label>
                <input id={`face-${v}`} type="number" inputMode="numeric" min="0" max="9999" step="1" value={pieces[v] ?? ''} onChange={(e) => setPiece(v, e.target.value)} placeholder="0" className={field} />
              </div>
            ))}
          </div>
        </details>
        {amount('paidOutCents', 'closings.paidOut', 'closings.paidOutNote')}
        {amount('leftCents', 'closings.left')}
        <div className="sm:col-span-2">
          <label htmlFor="drawer-note" className={label}>{t('closings.note')}</label>
          <input id="drawer-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} autoComplete="off" className={field} />
        </div>
      </div>
      <dl className="rounded-lg bg-gray-50 p-3 text-sm space-y-1 tabular-nums" aria-live="polite" data-testid="drawer-result">
        {([['closings.expected', expected], ['closings.difference', expected === null || counted === null ? null : counted - expected], ['closings.deposit', counted === null || left === null ? null : counted - left]] as const).map(([name, cents]) => cents !== null && (
          <div key={name} className="flex justify-between"><dt className="text-gray-600">{t(name)}</dt><dd className={name === 'closings.difference' && cents ? 'font-bold text-amber-800' : 'font-medium text-gray-900'}>{shown(cents)}</dd></div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="btn-primary disabled:opacity-50">{t(busy ? 'closings.saving' : submit)}</button>
        {children}
      </div>
    </form>
  );
}
