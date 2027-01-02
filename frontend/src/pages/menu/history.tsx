/**
 * Les menus gardés : ce que le menu disait un jour donné, avec ce que comprenait chaque article et son prix, et un fichier pour une
 * période. Revenu Québec les demande quand une facture dit « menu du jour n° 1 » (backend/src/menu/menu-history.ts). Pour les
 * gérants. `?on=AAAA-MM-JJ` ouvre la page sur ce jour-là.
 */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Layout from '../../components/Layout';
import { exportMenus, getMenuOfDay, KeptItem, MenuOfDay } from '../../lib/api';
import { Lang, MessageKey, useI18n } from '../../lib/i18n';
import { categoriesOf, findItems, taxChoice } from '../../lib/menu';
import { civilToday, money } from '../../lib/sales';
import { errorKey, isManager, useUser } from '../../lib/session';
import { saveFile } from '../../lib/share';

const LOCALE: Record<Lang, string> = { fr: 'fr-CA', en: 'en-CA', es: 'es' };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const field = 'border border-gray-300 rounded-lg px-3 py-2 bg-white';
const label = 'block text-sm font-medium text-gray-700 mb-1';

export default function KeptMenusPage() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const me = useUser();
  const manager = isManager(me);
  const today = civilToday();
  const asked = typeof router.query.on === 'string' && DAY.test(router.query.on) ? router.query.on : today;
  const [menu, setMenu] = useState<MenuOfDay | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);

  useEffect(() => {
    if (!manager || !router.isReady) return;
    let current = true; // the answer for another day never replaces this one
    setError(null);
    getMenuOfDay(asked).then((r) => { if (current) setMenu(r.data); }).catch((err) => { if (current) { setMenu(null); setError(errorKey(err)); } });
    return () => { current = false; };
  }, [asked, manager, router.isReady]);

  const items = menu ? findItems(menu.items, query) : [];
  const long = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString(LOCALE[lang], { dateStyle: 'long', timeZone: 'UTC' });
  const clock = (time: string) => new Date(`2000-01-01T${time}:00Z`).toLocaleTimeString(LOCALE[lang], { timeStyle: 'short', timeZone: 'UTC' });
  const times = ({ from, until }: KeptItem) => (from && until ? t('kept.between', { from: clock(from), until: clock(until) }) : from ? t('kept.from', { time: clock(from) }) : until ? t('kept.until', { time: clock(until) }) : '');

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-4">
        <Link href="/menu" className="inline-block text-sm text-brand-700 hover:underline">← {t('nav.menu')}</Link>
        <h2 className="text-2xl font-bold text-gray-900">{t('kept.title')}</h2>
        {me && !manager && <div className="card text-gray-600">{t('kept.forbidden')}</div>}
        {manager && (
          <>
            <p className="text-sm text-gray-500">{t('kept.intro')}{menu && ` ${menu.since ? t('kept.since', { date: long(menu.since) }) : t('kept.none')}`}</p>
            <div className="card !p-4 flex flex-wrap gap-4">
              <div>
                <label htmlFor="kept-on" className={label}>{t('kept.on')}</label>
                <input id="kept-on" type="date" value={asked} max={today} onChange={(e) => { if (DAY.test(e.target.value) && e.target.value <= today) void router.replace({ query: { on: e.target.value } }, undefined, { shallow: true }); }} className={field} />
              </div>
              <div className="flex-1 basis-48">
                <label htmlFor="kept-search" className={label}>{t('kept.search')}</label>
                <input id="kept-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" className={`${field} w-full`} />
              </div>
            </div>
            {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{t(error)}</div>}
            <div className="space-y-4" aria-live="polite" data-testid="kept-menu" data-day={menu?.on}>
              {menu && !items.length && <div className="card text-gray-600">{t(menu.items.length ? 'kept.notFound' : 'kept.empty')}</div>}
              {categoriesOf(items).map((c) => (
                <section key={c} className="card !p-4 sm:!p-6" aria-label={c || t('menu.none')}>
                  <h3 className="font-semibold text-gray-900">{c || t('menu.none')}</h3>
                  <ul className="divide-y divide-gray-100">
                    {items.filter((i) => (i.category ?? '') === c).map((i) => (
                      <li key={i.id} className="py-3 last:pb-0 flex flex-wrap justify-between gap-x-4 gap-y-1" data-testid="kept-item">
                        <div className="flex-1 basis-48 min-w-0">
                          <p className="font-medium text-gray-900 break-words">{i.name}{times(i) && <> <span className="ml-1 text-sm font-normal text-amber-800">{times(i)}</span></>}</p>
                          {i.drinks > 0 && <p className="text-sm text-gray-600">{t('menu.drinksCount', { n: String(i.drinks) })}</p>}
                          {i.contents && <p className="text-sm text-gray-600 whitespace-pre-line break-words">{i.contents}</p>}
                        </div>
                        <p className="text-sm text-gray-900 tabular-nums">{money(i.unitPriceCents, LOCALE[lang])}{taxChoice(i) !== 'FP' && ` · ${t(`tax.${taxChoice(i)}`)}`}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <KeptExport today={today} />
          </>
        )}
      </div>
    </Layout>
  );
}

function KeptExport({ today }: { today: string }) {
  const { t } = useI18n();
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const download = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      saveFile((await exportMenus(from, to)).data, `menus-${from}-au-${to}.csv`);
    } catch (err) {
      setError(errorKey(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={download} className="card !p-4 space-y-3" data-testid="kept-export">
      <div>
        <h3 className="font-semibold text-gray-900">{t('kept.export')}</h3>
        <p className="text-sm text-gray-500">{t('kept.exportNote')}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div><label htmlFor="kept-from" className={label}>{t('kept.exportFrom')}</label><input id="kept-from" type="date" required value={from} max={to} onChange={(e) => setFrom(e.target.value)} className={field} /></div>
        <div><label htmlFor="kept-to" className={label}>{t('kept.exportTo')}</label><input id="kept-to" type="date" required value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className={field} /></div>
        <button type="submit" disabled={busy} className="btn-secondary disabled:opacity-50">{t(busy ? 'kept.downloading' : 'kept.download')}</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{t(error)}</p>}
    </form>
  );
}
