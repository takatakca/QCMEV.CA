/**
 * Menu : ce que le restaurant vend, pour le choisir d'un geste à la caisse (components/MenuPicker.tsx). Un gérant ajoute, change,
 * retire ou déplace un article, ou colle toute une liste ; le reste de l'équipe voit le menu et dit ce qui est épuisé. Les règles
 * sont celles de l'API (backend/src/menu/menu.ts) ; une facture déjà émise ne change jamais, et ce que le menu disait avant reste
 * sur la page « Menus gardés » (menu/history.tsx).
 */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Layout from '../components/Layout';
import { addToMenu, changeMenuItem, getMenu, Menu, MenuAdded, orderMenu, removeMenuItem, setMenuAvailable } from '../lib/api';
import { Lang, MessageKey, useI18n } from '../lib/i18n';
import { asAlcohol, categoriesOf, isAlcohol, isGeneric, looksAlcoholic, MenuDraft, MenuItem, movedUp, parseMenu, priceCents, Tax, taxChoice, TaxChoice } from '../lib/menu';
import { descriptionProblem, detailsProblem } from '../lib/price-changes';
import { money } from '../lib/sales';
import { errorKey, isManager, useUser } from '../lib/session';

const TAXES: TaxChoice[] = ['FP', 'FPS', 'F', 'P', 'PS', 'NON'];
const LOCALE: Record<Lang, string> = { fr: 'fr-CA', en: 'en-CA', es: 'es' };
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 bg-white';
const label = 'block text-sm font-medium text-gray-700 mb-1';

interface FormProps { item?: MenuItem; categories: string[]; busy: boolean; onSave: (draft: Required<MenuDraft>) => Promise<boolean>; onCancel: () => void; children?: React.ReactNode }

/** Un article, nouveau ou à changer. Un nouvel article enregistré, le formulaire attend le suivant, dans la même catégorie. */
function ItemForm({ item, categories, busy, onSave, onCancel, children }: FormProps) {
  const { t } = useI18n();
  const [name, setName] = useState(item?.name ?? '');
  const [price, setPrice] = useState(item ? (item.unitPriceCents / 100).toFixed(2) : '');
  const [category, setCategory] = useState(item?.category ?? '');
  const [tax, setTax] = useState<TaxChoice>(item ? taxChoice(item) : 'FP');
  const [notCovered, setNotCovered] = useState(item?.notCovered ?? false);
  const [contents, setContents] = useState(item?.contents ?? '');
  const [drinks, setDrinks] = useState(item?.drinks ? String(item.drinks) : '');
  const [more, setMore] = useState(!!item?.contents);
  const [wrong, setWrong] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const id = item?.id ?? 'new';
  const named = descriptionProblem(name); // it becomes the description on the invoices
  const wording = Number(drinks) > 0 ? detailsProblem({ details: contents }) : null; // and this what they say under it
  const told = wording === 'drinks' ? null : wording;
  const alcohol = isAlcohol(tax);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const unitPriceCents = priceCents(price);
    setWrong(unitPriceCents === null);
    if (named || told || unitPriceCents === null || !(await onSave({ name, unitPriceCents, category, tax: tax.replace('S', '') as Tax, alcohol, notCovered, contents, drinks: Number(drinks) })) || item) return;
    setName('');
    setPrice('');
    setNotCovered(false);
    setContents('');
    setDrinks('');
    setMore(false);
    first.current?.focus();
  };

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="menu-form">
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor={`name-${id}`} className={label}>{t('menu.name')}</label>
          <input id={`name-${id}`} ref={first} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} autoComplete="off" autoFocus aria-invalid={!!named} aria-describedby={named ? `name-${id}-wrong` : undefined} className={field} />
          {named && <p id={`name-${id}-wrong`} role="alert" className="mt-1 text-sm text-red-700">{t(`err.name_${named}`)}</p>}
        </div>
        <div>
          <label htmlFor={`price-${id}`} className={label}>{t('menu.price')}</label>
          <input id={`price-${id}`} value={price} onChange={(e) => { setPrice(e.target.value); setWrong(false); }} required inputMode="decimal" autoComplete="off" aria-invalid={wrong} aria-describedby={wrong ? `price-${id}-wrong` : undefined} className={field} />
          {wrong && <p id={`price-${id}-wrong`} role="alert" className="mt-1 text-sm text-red-700">{t('err.price_form')}</p>}
        </div>
        <div>
          <label htmlFor={`category-${id}`} className={label}>{t('menu.category')}</label>
          <input id={`category-${id}`} value={category} onChange={(e) => setCategory(e.target.value)} maxLength={40} list={`categories-${id}`} autoComplete="off" className={field} />
          <datalist id={`categories-${id}`}>{categories.filter(Boolean).map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        <div>
          <label htmlFor={`tax-${id}`} className={label}>{t('menu.tax')}</label>
          <select id={`tax-${id}`} value={tax} onChange={(e) => setTax(e.target.value as TaxChoice)} aria-describedby={alcohol ? `tax-${id}-note` : undefined} className={field}>{TAXES.map((v) => <option key={v} value={v}>{t(`tax.${v}`)}</option>)}</select>
          {alcohol ? <p id={`tax-${id}-note`} className="mt-1 text-sm text-gray-500">{t('menu.alcoholNote')}</p>
            : looksAlcoholic(name, category) && <button type="button" onClick={() => setTax(taxChoice(asAlcohol(tax)))} className="mt-1 text-sm text-amber-800 underline">{t('menu.alcoholYes')}</button>}
        </div>
      </div>
      {more || isGeneric(name) ? (
        <div className="grid sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor={`contents-${id}`} className={label}>{t('menu.contents')}</label>
            <textarea id={`contents-${id}`} value={contents} onChange={(e) => setContents(e.target.value)} rows={3} maxLength={500} required={Number(drinks) > 0} aria-invalid={!!told} aria-describedby={`contents-${id}-note`} className={field} />
            <p id={`contents-${id}-note`} className={`mt-1 text-sm ${told ? 'text-red-700' : 'text-gray-500'}`}>{told ? t(told === 'vague' ? 'err.name_vague' : 'err.details_long') : t(Number(drinks) > 0 ? 'menu.drinksOn' : 'menu.contentsNote')}</p>
          </div>
          <div>
            <label htmlFor={`drinks-${id}`} className={label}>{t('menu.drinks')}</label>
            <input id={`drinks-${id}`} type="number" inputMode="numeric" min="0" max="50" value={drinks} onChange={(e) => setDrinks(e.target.value)} placeholder="0" aria-describedby={`drinks-${id}-note`} className={field} />
            <p id={`drinks-${id}-note`} className="mt-1 text-sm text-gray-500">{t('menu.drinksNote')}</p>
          </div>
        </div>
      ) : <button type="button" onClick={() => setMore(true)} className="text-sm text-brand-700 underline">{t('menu.contentsAdd')}</button>}
      <div>
        <label className="flex items-start gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={notCovered} onChange={(e) => setNotCovered(e.target.checked)} aria-describedby={`covered-${id}-note`} className="mt-1" />
          {t('menu.notCovered')}
        </label>
        {notCovered && <p id={`covered-${id}-note`} className="mt-1 text-sm text-gray-500">{t('menu.notCoveredNote')}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="btn-primary disabled:opacity-50">{t(busy ? 'menu.saving' : 'menu.save')}</button>
        <button type="button" onClick={onCancel} className="btn-secondary">{t('menu.cancel')}</button>
        {children}
      </div>
    </form>
  );
}

/** Une liste collée, lue au fur et à mesure : ce qui sera ajouté se voit avant de l'être. */
function PasteForm({ busy, onSave, onCancel }: { busy: boolean; onSave: (items: MenuDraft[]) => void; onCancel: () => void }) {
  const { t, lang } = useI18n();
  const [text, setText] = useState('');
  const [confirmed, setConfirmed] = useState(true);
  const { items: read, unread, twice, refused } = parseMenu(text);
  const seems = (i: MenuDraft) => !i.alcohol && !['F', 'NON'].includes(i.tax ?? 'FP') && looksAlcoholic(i.name, i.category);
  const drinks = read.filter(seems);
  const items = confirmed ? read.map((i) => (seems(i) ? { ...i, ...asAlcohol(i.tax) } : i)) : read;
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(items); }} className="space-y-4" data-testid="menu-paste">
      <div>
        <label htmlFor="menu-list" className={label}>{t('menu.list')}</label>
        <p id="menu-list-note" className="text-sm text-gray-500 mb-2">{t('menu.pasteNote')}</p>
        <textarea id="menu-list" value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={t('menu.pasteExample')} aria-describedby="menu-list-note" autoFocus className={`${field} font-mono text-sm`} />
      </div>
      {text.trim() && (
        <div className="rounded-lg bg-gray-50 p-3 text-sm space-y-2" aria-live="polite" data-testid="menu-preview">
          <p className="font-medium text-gray-900">{t('menu.read', { n: String(items.length) })}</p>
          {categoriesOf(items).map((c) => (
            <p key={c} className="text-gray-700 break-words"><span className="font-medium">{c || t('menu.none')}</span> : {items.filter((i) => (i.category ?? '') === c).map((i) => `${i.name} ${money(i.unitPriceCents, LOCALE[lang])}${i.alcohol || (i.tax && i.tax !== 'FP') ? ` (${t(`tax.${taxChoice({ tax: i.tax ?? 'FP', alcohol: i.alcohol })}`)})` : ''}`).join(' · ')}</p>
          ))}
          {!!drinks.length && (
            <label className="flex items-start gap-2 text-gray-900" data-testid="menu-alcohol">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-1" />
              <span className="min-w-0 break-words">{t('menu.alcoholRead')} {drinks.map((i) => i.name).join(' · ')}</span>
            </label>
          )}
          {([['menu.unread', unread], ['menu.refused', refused], ['menu.twice', twice]] as const).map(([why, lines]) => lines.length > 0 && <p key={why} className="text-amber-800 break-words">{t(why)} {lines.join(' · ')}</p>)}
        </div>
      )}
      <p className="text-sm text-gray-500">{t('menu.pasteSame')}</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !items.length} className="btn-primary disabled:opacity-50">{busy ? t('menu.saving') : t('menu.pasteYes', { n: String(items.length) })}</button>
        <button type="button" onClick={onCancel} className="btn-secondary">{t('menu.cancel')}</button>
      </div>
    </form>
  );
}

export default function MenuPage() {
  const { t, lang } = useI18n();
  const me = useUser();
  const manager = isManager(me) && !me?.operatorClosed;
  const [items, setItems] = useState<MenuItem[] | null>(null);
  const [open, setOpen] = useState<string | null>(null); // 'add', 'paste', or the item being changed
  const [removing, setRemoving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { getMenu().then((r) => setItems(r.data.items)).catch((err) => setError(errorKey(err))); }, []);

  const show = (what: string | null) => { setOpen(what); setRemoving(false); setNotice(''); setError(null); };
  /** One change at a time. Every answer is the whole menu; after a refusal it is read again: another screen may have changed it. */
  const run = async <M extends Menu>(change: () => Promise<{ data: M }>, done?: (menu: M) => void): Promise<boolean> => {
    setBusy(true);
    setNotice('');
    setError(null);
    try {
      const { data } = await change();
      setItems(data.items);
      done?.(data);
      return true;
    } catch (err) {
      setError(errorKey(err));
      await getMenu().then((r) => setItems(r.data.items)).catch(() => undefined);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const added = (menu: MenuAdded) => setNotice(t('menu.done', { added: String(menu.added), updated: String(menu.updated) }));
  const price = (i: MenuItem) => `${money(i.unitPriceCents, LOCALE[lang])}${taxChoice(i) === 'FP' ? '' : ` · ${t(`tax.${taxChoice(i)}`)}`}${i.notCovered ? ` · ${t('menu.notCoveredTag')}` : ''}`;
  const categories = categoriesOf(items ?? []);
  const up = (name: string, what: { id?: string; category?: string }) => (
    <button type="button" disabled={busy} onClick={() => void run(() => orderMenu(movedUp(items ?? [], what)))} aria-label={t('menu.up', { name })} title={t('menu.up', { name })} className="btn-secondary !px-3 disabled:opacity-50">↑</button>
  );

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <h2 className="text-2xl font-bold text-gray-900">{t('nav.menu')}</h2>
          {manager && open !== 'add' && open !== 'paste' && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => show('paste')} className="btn-secondary">{t('menu.paste')}</button>
              <button type="button" onClick={() => show('add')} className="btn-primary">{t('menu.add')}</button>
            </div>
          )}
        </div>
        {me && <p className="text-sm text-gray-500">{t(manager ? 'menu.intro' : 'menu.introStaff')}{isManager(me) && <>{' '}<Link href="/menu/history" className="text-brand-700 underline">{t('menu.kept')}</Link></>}</p>}
        {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{t(error)}</div>}
        {notice && <div role="status" className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-800">{notice}</div>}
        {open === 'add' && <div className="card !p-4 sm:!p-6"><h3 className="font-semibold text-gray-900 mb-4">{t('menu.new')}</h3><ItemForm categories={categories} busy={busy} onSave={(draft) => run(() => addToMenu([{ ...draft, category: draft.category || undefined }]), added)} onCancel={() => show(null)} /></div>}
        {open === 'paste' && <div className="card !p-4 sm:!p-6"><PasteForm busy={busy} onSave={(list) => void run(() => addToMenu(list), (menu) => { show(null); added(menu); })} onCancel={() => show(null)} /></div>}

        {items === null ? !error && <p className="text-center py-12 text-gray-500">{t('menu.loading')}</p> : !items.length && !open && (
          <div className="card text-center" data-testid="menu-empty">
            <p className="font-medium text-gray-900">{t('menu.empty')}</p>
            {manager && <p className="mt-1 text-sm text-gray-500">{t('menu.emptyNote')}</p>}
          </div>
        )}
        {categories.map((c, n) => (
          <section key={c} className="card !p-4 sm:!p-6" aria-label={c || t('menu.none')} data-testid="menu-category">
            {(categories.length > 1 || c) && (
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-gray-900">{c || t('menu.none')}</h3>
                {manager && n > 0 && up(c || t('menu.none'), { category: c })}
              </div>
            )}
            <ul className="divide-y divide-gray-100">
              {items?.filter((i) => (i.category ?? '') === c).map((i, at) => (
                <li key={i.id} className="py-3 last:pb-0" data-testid="menu-row">
                  {open === i.id ? (
                    <ItemForm item={i} categories={categories} busy={busy} onSave={(draft) => run(() => changeMenuItem(i.id, draft), () => show(null))} onCancel={() => show(null)}>
                      {at > 0 && up(i.name, { id: i.id })}
                      {!removing && <button type="button" onClick={() => setRemoving(true)} className="btn-secondary sm:ml-auto">{t('menu.remove')}</button>}
                      {removing && (
                        <div role="alertdialog" aria-label={t('menu.removeAsk', { name: i.name })} className="basis-full rounded-lg border border-amber-200 bg-amber-50 p-3">
                          <p className="text-sm text-amber-900">{t('menu.removeAsk', { name: i.name })}</p>
                          <div className="mt-3 flex gap-2">
                            <button type="button" disabled={busy} onClick={() => void run(() => removeMenuItem(i.id), () => show(null))} className="bg-red-600 hover:bg-red-700 text-white font-medium px-4 py-2 rounded-lg disabled:opacity-50">{t('menu.remove')}</button>
                            <button type="button" autoFocus onClick={() => setRemoving(false)} className="btn-secondary">{t('menu.cancel')}</button>
                          </div>
                        </div>
                      )}
                    </ItemForm>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <div className="flex-1 basis-32 min-w-0">
                        <p className={`font-medium break-words ${i.available ? 'text-gray-900' : 'text-gray-500'}`}>{i.name}{!i.available && <span className="badge-yellow ml-2">{t('menu.soldOut')}</span>}</p>
                        <p className="text-sm text-gray-500 tabular-nums">{price(i)}</p>
                        {i.contents && <p className="text-sm text-gray-500 break-words" data-testid="contents">{i.drinks > 0 && `${t('menu.drinksCount', { n: String(i.drinks) })}. `}{i.contents.split('\n').join(', ')}</p>}
                        {manager && !i.alcohol && !['F', 'NON'].includes(i.tax) && looksAlcoholic(i.name, i.category) && <button type="button" disabled={busy} onClick={() => void run(() => changeMenuItem(i.id, { alcohol: true }))} aria-label={`${t('menu.alcoholYes')} (${i.name})`} className="block text-sm text-amber-800 underline disabled:opacity-50">{t('menu.alcoholYes')}</button>}
                        {manager && !i.contents && isGeneric(i.name) && <button type="button" onClick={() => show(i.id)} aria-label={`${t('menu.contentsAsk')} (${i.name})`} className="text-sm text-amber-800 underline">{t('menu.contentsAsk')}</button>}
                      </div>
                      {!me?.operatorClosed && (
                        <div className="flex gap-2">
                          <button type="button" disabled={busy} onClick={() => void run(() => setMenuAvailable(i.id, !i.available))} aria-label={`${t(i.available ? 'menu.markSoldOut' : 'menu.markBack')} (${i.name})`} className="btn-secondary text-sm disabled:opacity-50">{t(i.available ? 'menu.markSoldOut' : 'menu.markBack')}</button>
                          {manager && <button type="button" onClick={() => show(i.id)} aria-label={`${t('menu.edit')} (${i.name})`} className="btn-secondary text-sm">{t('menu.edit')}</button>}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Layout>
  );
}
