/**
 * Transactions : retrouver une vente (période, numéro, article, montant), voir ce qui attend au MEV-WEB, et pour un
 * gérant les totaux de la sélection et son fichier pour le comptable. Les filtres sont dans l'adresse : revenir d'une
 * facture, recharger ou garder le lien redonne la même liste.
 */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Layout from '../../components/Layout';
import RedoRefused from '../../components/RedoRefused';
import SaleState from '../../components/SaleState';
import { exportSales, listTeam, SaleRow, SalesPage, SalesQuery, searchSales, TeamMember } from '../../lib/api';
import { handOver, useCodeReader } from '../../lib/code-reader';
import { civilToday, documentName, invoiceMoment, itemsSummary, KIND_FILTERS, money, PAYMENT_LABEL, Period, periodDates, periodDays, PERIODS, STATE_FILTERS } from '../../lib/sales';
import { fullName, isManager, rememberSalesList, useUser } from '../../lib/session';
import { saveFile } from '../../lib/share';

const PAGE_SIZE = 50;
const EXPORT_MAX_DAYS = 366;
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500'; // 16 px on a phone: below that, iOS zooms in
const label = 'block text-xs font-medium text-gray-600 mb-1';

interface Filters { period: Period; from: string; to: string; q: string; kind: string; state: string; person: string; page: number }
const NONE: Filters = { period: '', from: '', to: '', q: '', kind: '', state: '', person: '', page: 1 };
/** Nom de chaque filtre dans l'adresse. */
const IN_URL: Record<keyof Filters, string> = { period: 'periode', from: 'du', to: 'au', q: 'recherche', kind: 'type', state: 'etat', person: 'par', page: 'page' };

const known = (options: ReadonlyArray<readonly [string, string]>, value: string) => (options.some(([v]) => v === value) ? value : '');
function readUrl(query: Record<string, string | string[] | undefined>): Filters {
  const get = (k: keyof Filters) => String(query[IN_URL[k]] ?? '');
  const day = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
  return {
    period: known(PERIODS, get('period')) as Period, from: day(get('from')), to: day(get('to')), q: get('q').slice(0, 60), kind: known(KIND_FILTERS, get('kind')), state: known(STATE_FILTERS, get('state')),
    person: /^[0-9a-f-]{36}$/.test(get('person')) ? get('person') : '', page: Math.max(1, Math.min(100_000, Number.parseInt(get('page'), 10) || 1)),
  };
}
function writeUrl(f: Filters): Record<string, string> {
  return Object.fromEntries((Object.keys(IN_URL) as Array<keyof Filters>).filter((k) => f[k] && !(k === 'page' && f.page === 1) && !((k === 'from' || k === 'to') && f.period !== 'custom')).map((k) => [IN_URL[k], String(f[k])]));
}
const dates = (f: Filters) => (f.period === 'custom' ? { from: f.from || undefined, to: f.to || undefined } : periodDates(f.period, civilToday()));
/** What the API is asked. Null while two chosen dates are the wrong way round. */
function toQuery(f: Filters): SalesQuery | null {
  const { from, to } = dates(f);
  if (from && to && from > to) return null;
  return { from, to, q: f.q.trim() || undefined, kind: f.kind || undefined, state: f.state || undefined, userId: f.person || undefined };
}

const nameOf = (t: SaleRow) => documentName(t) + (t.documentKind === 'ADDITION' && t.tableNumber ? ` (table ${t.tableNumber})` : '');

export default function TransactionsPage() {
  const router = useRouter();
  const user = useUser();
  const manager = isManager(user);
  const [filters, setFilters] = useState<Filters | null>(null); // null: the address is not read yet
  const [text, setText] = useState('');
  const [result, setResult] = useState<SalesPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [exporting, setExporting] = useState(false);
  const [more, setMore] = useState(false); // on a phone: the other filters, the totals and the file
  const asked = useRef(0);

  useEffect(() => {
    if (!router.isReady || filters) return;
    const f = readUrl(router.query);
    setFilters(f);
    setText(f.q);
  }, [router.isReady, router.query, filters]);

  // The menu's « Transactions », or any link to this page while it is open: the address decides. Our own changes are shallow.
  const { events } = router;
  useEffect(() => {
    const follow = (address: string, { shallow }: { shallow: boolean }) => {
      const url = new URL(address, window.location.origin);
      if (shallow || url.pathname !== '/transactions') return;
      const next = readUrl(Object.fromEntries(url.searchParams));
      setFilters((f) => (f && JSON.stringify(f) !== JSON.stringify(next) ? next : f));
      setText(next.q);
    };
    events.on('routeChangeComplete', follow);
    return () => events.off('routeChangeComplete', follow);
  }, [events]);

  const key = filters && JSON.stringify(filters);
  useEffect(() => {
    if (!filters) return;
    const url = { pathname: '/transactions', query: writeUrl(filters) };
    router.replace(url, undefined, { shallow: true, scroll: false });
    rememberSalesList(`/transactions?${new URLSearchParams(url.query)}`);
    const query = toQuery(filters);
    if (!query) return;
    const mine = ++asked.current; // an older, slower answer never replaces a newer one
    setLoading(true);
    setError('');
    setFailed(false);
    searchSales({ ...query, page: filters.page, pageSize: PAGE_SIZE })
      .then((r) => { if (mine === asked.current) setResult(r.data); })
      .catch((err) => {
        if (mine !== asked.current) return;
        setResult(null); // never the totals of the previous search under these filters
        setFailed(true);
        setError(err.response?.status === 429 ? 'Trop de recherches à la fois. Attendez une minute.' : 'Impossible de charger les transactions.');
      })
      .finally(() => { if (mine === asked.current) setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the content of `filters`; the router object changes at every navigation
  }, [key, attempt]);

  // The search starts when the typing stops.
  useEffect(() => {
    if (!filters || text === filters.q) return;
    const timer = window.setTimeout(() => setFilters({ ...filters, q: text, page: 1 }), 400);
    return () => window.clearTimeout(timer);
  }, [text, filters]);

  // A code reader plugged in the register: the invoice opens from here too. What it typed in the field is not a search.
  useCodeReader((code) => {
    setText(filters?.q ?? '');
    handOver(code);
    void router.push('/transactions/scan');
  });

  useEffect(() => { if (manager) listTeam().then((r) => setTeam(r.data)).catch(() => undefined); }, [manager]);

  const change = (next: Partial<Filters>) => filters && setFilters({ ...filters, page: 1, ...next });
  const clear = () => { setText(''); setFilters(NONE); };
  if (!filters) return <Layout><div className="text-center py-12 text-gray-500">Chargement...</div></Layout>;

  const { from, to } = dates(filters);
  const reversed = Boolean(from && to && from > to);
  const days = periodDays(from, to);
  const filtered = key !== JSON.stringify(NONE);
  const allRefused = key === JSON.stringify({ ...NONE, state: 'TO_SETTLE', page: filters.page }); // and not some of them
  const extra = more || filters.kind || filters.state || filters.person ? '' : 'hidden sm:block';
  const total = result?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const first = (filters.page - 1) * PAGE_SIZE + 1;
  const totals = result?.totals;

  const download = async () => {
    const query = toQuery(filters);
    if (!query) return;
    setExporting(true);
    setError('');
    try {
      const r = await exportSales(query);
      saveFile(r.data, /filename="([A-Za-z0-9._-]{1,80}\.csv)"/.exec(String(r.headers['content-disposition'] ?? ''))?.[1] ?? 'ventes.csv');
    } catch (err: any) {
      setError(err.response?.status === 429 ? "Trop d'exports à la fois. Attendez une minute." : "L'export n'a pas abouti. Réessayez.");
    } finally {
      setExporting(false);
    }
  };

  const badges = (t: SaleRow) => (
    <>
      {t.transactionMode === 'FOR' && <span className="badge-blue">Formation</span>}
      {t.status === 'CREDITED' && <span className="badge-yellow">Remboursée</span>}
      {t.status === 'PARTIALLY_CREDITED' && <span className="badge-yellow">Remboursée en partie</span>}
    </>
  );

  return (
    <Layout>
      <div className="max-w-6xl mx-auto">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
          <h2 className="text-2xl font-bold text-gray-900">Transactions</h2>
          <div className="flex flex-wrap gap-2">
            <Link href="/transactions/scan" prefetch={false} className="btn-secondary">Numériser une facture</Link>
            <Link href="/transactions/new" className="btn-primary">+ Nouvelle transaction</Link>
          </div>
        </div>

        <form role="search" onSubmit={(e) => { e.preventDefault(); change({ q: text }); }} className="card mb-4 !p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="sales-q" className={label}>Chercher</label>
              <input id="sales-q" type="search" value={text} onChange={(e) => setText(e.target.value)} maxLength={60} placeholder="Numéro, article ou montant (14,94)" className={field} />
            </div>
            <div>
              <label htmlFor="sales-period" className={label}>Période</label>
              <select id="sales-period" value={filters.period} onChange={(e) => change({ period: e.target.value as Period, ...(e.target.value === 'custom' ? { from: from ?? civilToday(), to: to ?? civilToday() } : {}) })} className={field}>
                {PERIODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div className={extra}>
              <label htmlFor="sales-kind" className={label}>Document</label>
              <select id="sales-kind" value={filters.kind} onChange={(e) => change({ kind: e.target.value })} className={field}>
                {KIND_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            {filters.period === 'custom' && (
              <>
                <div>
                  <label htmlFor="sales-from" className={label}>Du</label>
                  <input id="sales-from" type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => change({ from: e.target.value })} className={field} />
                </div>
                <div>
                  <label htmlFor="sales-to" className={label}>Au (compris)</label>
                  <input id="sales-to" type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => change({ to: e.target.value })} className={field} />
                </div>
              </>
            )}
            <div className={extra}>
              <label htmlFor="sales-state" className={label}>État au MEV-WEB</label>
              <select id="sales-state" value={filters.state} onChange={(e) => change({ state: e.target.value })} className={field}>
                {STATE_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            {manager && (
              <div className={extra}>
                <label htmlFor="sales-person" className={label}>Vendu par</label>
                <select id="sales-person" value={filters.person} onChange={(e) => change({ person: e.target.value })} className={field}>
                  <option value="">Tout le monde</option>
                  {team.filter((p) => !p.erasedAt).map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
                </select>
              </div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {extra && <button type="button" onClick={() => setMore(true)} className="sm:hidden text-sm text-brand-700 hover:underline">Autres filtres{manager ? ' et totaux' : ''}</button>}
            {filtered && <button type="button" onClick={clear} className="text-sm text-brand-700 hover:underline">Effacer les filtres</button>}
            {manager && (
              <div className={`${extra ? 'hidden sm:flex' : 'flex'} sm:ml-auto flex-wrap items-center gap-3`}>
                {days === null || days > EXPORT_MAX_DAYS ? <span id="sales-export-note" className="text-xs text-gray-500">Pour exporter, choisissez une période d&apos;un an au plus.</span> : null}
                <button type="button" onClick={download} disabled={exporting || days === null || days > EXPORT_MAX_DAYS} aria-describedby="sales-export-note" className="btn-secondary text-sm disabled:opacity-50">{exporting ? 'Préparation...' : 'Exporter (CSV)'}</button>
              </div>
            )}
          </div>
        </form>

        {reversed && <div role="alert" className="mb-4 bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900">La première date doit venir avant la deuxième.</div>}
        {error && (
          <div role="alert" className="mb-4 bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
            {error} {failed && <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-2 font-medium underline">Réessayer</button>}
          </div>
        )}
        {!result && loading && !reversed && <div className="text-center py-12 text-gray-500">Chargement...</div>}

        {manager && allRefused && <RedoRefused count={total} loading={loading} onDone={() => setAttempt((n) => n + 1)} />}

        <div aria-busy={loading} className={loading ? 'opacity-60' : ''}>
        {totals && !reversed && (
          <section aria-label="Totaux de la sélection" data-testid="sales-totals" className={`card mb-4 !p-4 ${extra}`}>
            <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-sm">
              {([
                [`Ventes (${totals.receipts})`, totals.salesCents],
                [`Notes de crédit (${totals.creditNotes})`, totals.creditNotesCents],
                ['TPS', totals.tpsCents],
                ['TVQ', totals.tvqCents],
                ['Total avec taxes', totals.totalCents],
                ['Pourboires', totals.tipCents],
              ] as Array<[string, number]>).map(([name, cents]) => (
                <div key={name}><dt className="text-xs text-gray-500">{name}</dt><dd className="mt-0.5 text-base font-semibold text-gray-900 whitespace-nowrap">{money(cents)}</dd></div>
              ))}
            </dl>
            {totals.discountCents !== 0 && <p className="mt-3 text-sm text-gray-700">Rabais déjà déduits de ces ventes : {money(-totals.discountCents)}.</p>}
            <p className="mt-3 text-xs text-gray-500">Ventes moins notes de crédit, sans les additions, les copies ni la formation. Une transaction refusée, puis refaite, compte une fois. Pour votre gestion : le rapport pour Revenu Québec est dans Rapports.</p>
          </section>
        )}

        {result && !reversed && total === 0 && (
          <div className="card text-center py-12">
            <p className="text-gray-500 text-lg">{filtered ? 'Aucune transaction ne correspond' : 'Aucune transaction'}</p>
            {filtered
              ? <button type="button" onClick={clear} className="btn-secondary mt-4">Effacer les filtres</button>
              : <Link href="/transactions/new" className="btn-primary mt-4 inline-block">Créer une transaction</Link>}
          </div>
        )}

        {result && !reversed && result.items.length > 0 && (
          <>
            {/* A table where there is room for one; cards on a phone or a small tablet. */}
            <div className="card !p-0 overflow-hidden hidden lg:block">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 border-b border-gray-200 text-left text-gray-500">
                  <tr>
                    {['Date et heure', 'Numéro', 'Document', 'Articles', 'Paiement', ...(manager ? ['Vendu par'] : [])].map((h) => <th key={h} scope="col" className="px-4 py-3 font-medium">{h}</th>)}
                    <th scope="col" className="px-4 py-3 font-medium text-right">Total</th>
                    <th scope="col" className="px-4 py-3 font-medium">MEV-WEB</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {result.items.map((t) => (
                    // The whole row opens the sale for a mouse; the link in it is the one stop for the keyboard.
                    <tr key={t.id} data-testid="sale" onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) router.push(`/transactions/${t.id}`); }} className="cursor-pointer hover:bg-gray-50 focus-within:bg-gray-50">
                      <td className="px-4 py-3 whitespace-nowrap text-gray-600">{invoiceMoment(t.datTrans)}</td>
                      <td className="px-4 py-3"><Link href={`/transactions/${t.id}`} className="font-mono text-brand-700 font-medium hover:underline">{t.noTrans}</Link></td>
                      <td className="px-4 py-3"><span className="flex flex-wrap items-center gap-1">{nameOf(t)}{t.relatedNoTrans && <span className="text-gray-500">(no {t.relatedNoTrans})</span>} {badges(t)}</span></td>
                      <td className="px-4 py-3 text-gray-600">{itemsSummary(t.items.map((i) => i.description), t.itemCount)}</td>
                      <td className="px-4 py-3 text-gray-600">{PAYMENT_LABEL[t.paymentMode] ?? t.paymentMode}</td>
                      {manager && <td className="px-4 py-3 text-gray-600">{t.soldBy}</td>}
                      <td className="px-4 py-3 text-right font-medium whitespace-nowrap">{money(t.totalCents)}</td>
                      <td className="px-4 py-3"><SaleState state={t.mevStatus} settledAt={t.settledAt} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-2 lg:hidden">
              {result.items.map((t) => (
                <li key={t.id} className="card !p-4 relative text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <Link href={`/transactions/${t.id}`} className="font-medium text-brand-700 after:absolute after:inset-0">{nameOf(t)} <span className="font-mono">{t.noTrans}</span></Link>
                    <span className="font-semibold text-gray-900 whitespace-nowrap">{money(t.totalCents)}</span>
                  </div>
                  <p className="mt-1 text-gray-600">{itemsSummary(t.items.map((i) => i.description), t.itemCount)}</p>
                  <p className="mt-1 text-xs text-gray-500">{invoiceMoment(t.datTrans)} · {PAYMENT_LABEL[t.paymentMode] ?? t.paymentMode}{manager && t.soldBy ? ` · ${t.soldBy}` : ''}</p>
                  <div className="mt-2 flex flex-wrap gap-1"><SaleState state={t.mevStatus} settledAt={t.settledAt} />{badges(t)}</div>
                </li>
              ))}
            </ul>

            <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-gray-600">
              <span>{first.toLocaleString('fr-CA')} à {(first + result.items.length - 1).toLocaleString('fr-CA')} sur {total.toLocaleString('fr-CA')}</span>
              {pages > 1 && (
                <span className="flex items-center gap-2">
                  <button type="button" disabled={filters.page <= 1} onClick={() => change({ page: filters.page - 1 })} className="btn-secondary text-sm disabled:opacity-50">Précédentes</button>
                  <span>Page {filters.page.toLocaleString('fr-CA')} de {pages.toLocaleString('fr-CA')}</span>
                  <button type="button" disabled={filters.page >= pages} onClick={() => change({ page: filters.page + 1 })} className="btn-secondary text-sm disabled:opacity-50">Suivantes</button>
                </span>
              )}
            </nav>
          </>
        )}
        </div>
      </div>
    </Layout>
  );
}
