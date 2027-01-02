/**
 * Ce que le restaurant a vendu, pour son propriétaire : par jour, par heure, par article, par personne, par mode de paiement. Rien
 * n'est transmis à Revenu Québec. La période est dans l'adresse, comme dans la liste des transactions. Gérants et administrateurs.
 */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Columns from '../../components/Columns';
import Layout from '../../components/Layout';
import ReportTabs from '../../components/ReportTabs';
import { exportSoldItems, listDevices, getSalesReport, SalesReportQuery } from '../../lib/api';
import { byDate, byHour, changeOf, inFrench, SalesReport } from '../../lib/report';
import { civilToday, money, PAYMENT_LABEL, Period, periodDates, periodDays, PERIODS } from '../../lib/sales';
import { isManager, useUser } from '../../lib/session';
import { saveFile } from '../../lib/share';

const MAX_DAYS = 366;
const TOP = 10;
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500';
const CHOICES = PERIODS.filter(([v]) => v);
const SERVICE: Record<string, string> = { CMP: 'Au comptoir', TBL: 'Aux tables', LVR: "Livraison par l'exploitant", LVT: 'Plateforme numérique' };
const UNIT = { day: ['Par jour', 'Jour'], week: ['Par semaine', 'Semaine'], month: ['Par mois', 'Mois'] } as const;
const whole = (n: number) => n.toLocaleString('fr-CA');
const count = (n: number, one: string, many = `${one}s`) => `${whole(n)} ${n > 1 ? many : one}`;
const day = (d: string) => inFrench(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** `device`: one register only; '' for the whole restaurant. */
interface Chosen { period: Period; from: string; to: string; device: string }
function readUrl(query: Record<string, string | string[] | undefined>): Chosen {
  const period = CHOICES.find(([v]) => v === query.periode)?.[0] ?? 'today';
  const date = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : civilToday());
  return { period, from: date(query.du), to: date(query.au), device: /^[0-9a-f-]{36}$/i.test(String(query.caisse)) ? String(query.caisse) : '' };
}
const datesOf = (c: Chosen) => (c.period === 'custom' ? c : periodDates(c.period, civilToday())) as { from: string; to: string };

const cell = 'py-2 pl-3 text-right tabular-nums whitespace-nowrap print:py-1';
const box = 'card !p-4 break-inside-avoid sm:!p-6 print:!p-3';
/** `columns`: [title, hidden on a phone]. The first one is the name of the row. */
function Table({ title, columns, rows, foot }: { title: string; columns: Array<[string, boolean?]>; rows: React.ReactNode[][]; foot?: React.ReactNode[][] }) {
  const cells = (row: React.ReactNode[], strong: boolean) => row.map((c, i) => (i === 0
    ? <th key={i} scope="row" className={`py-2 pr-2 text-left break-words print:py-1 ${strong ? 'font-semibold' : 'font-normal'}`}>{c}</th>
    : <td key={i} className={`${cell} ${columns[i][1] ? 'hidden sm:table-cell' : ''} ${strong ? 'font-semibold' : ''}`}>{c}</td>));
  return (
    <section className={box}>
      <h3 className="mb-2 font-semibold text-gray-900">{title}</h3>
      <table className="w-full text-sm">
        <thead><tr className="border-b border-gray-200 text-xs text-gray-600">{columns.map(([c, wide], i) => <th key={c} scope="col" className={`font-medium ${i ? cell : 'py-2 text-left'} ${wide ? 'hidden sm:table-cell' : ''}`}>{c}</th>)}</tr></thead>
        <tbody className="divide-y divide-gray-100">{rows.map((r, i) => <tr key={i}>{cells(r, false)}</tr>)}</tbody>
        {foot && <tfoot className="border-t border-gray-300 print:table-row-group">{foot.map((r, i) => <tr key={i}>{cells(r, i === foot.length - 1)}</tr>)}</tfoot>}
      </table>
    </section>
  );
}

const Tile = ({ label, value, children, testId }: { label: string; value: string; children?: React.ReactNode; testId?: string }) => (
  <div className="card !p-4 print:!p-2" data-testid={testId}>
    <p className="text-sm text-gray-600">{label}</p>
    <p className="mt-1 text-2xl font-semibold text-gray-900 print:text-lg">{value}</p>
    {children && <p className="mt-1 text-sm text-gray-600 print:text-xs">{children}</p>}
  </div>
);

export default function SalesReportPage() {
  const router = useRouter();
  const user = useUser();
  const [chosen, setChosen] = useState<Chosen | null>(null); // null: the address is not read yet
  const [report, setReport] = useState<(SalesReport & { asked: SalesReportQuery }) | null>(null);
  const [registers, setRegisters] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [sort, setSort] = useState<'cents' | 'quantity'>('cents');
  const [all, setAll] = useState(false);
  const asked = useRef(0);

  useEffect(() => { if (router.isReady && !chosen) setChosen(readUrl(router.query)); }, [router.isReady, router.query, chosen]);
  useEffect(() => { listDevices().then((r) => setRegisters(r.data.map((d) => ({ id: d.id, name: d.name ?? d.serialNumber })))).catch(() => { /* without the list, the report of the whole restaurant */ }); }, []);
  const dates = chosen && datesOf(chosen);
  const days = dates && periodDays(dates.from, dates.to);
  const wrong = dates && (days === null ? 'La première date doit venir avant la deuxième.' : days > MAX_DAYS ? "Choisissez une période d'un an au plus." : '');
  const place = chosen && JSON.stringify({ periode: chosen.period, ...(chosen.period === 'custom' ? { du: chosen.from, au: chosen.to } : {}), ...(chosen.device ? { caisse: chosen.device } : {}) });
  useEffect(() => {
    if (place) void router.replace({ pathname: '/reports/sales', query: JSON.parse(place) }, undefined, { shallow: true, scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the router object changes at every navigation
  }, [place]);
  const question = dates && !wrong ? JSON.stringify({ from: dates.from, to: dates.to, deviceId: chosen?.device || undefined }) : null;
  useEffect(() => {
    const mine = ++asked.current; // an older, slower answer never replaces a newer one
    if (!question) return;
    const query: SalesReportQuery = JSON.parse(question);
    setLoading(true);
    setFailed('');
    getSalesReport(query)
      .then((r) => { if (mine === asked.current) { setReport({ ...r.data, asked: query }); setAll(false); setLoading(false); } })
      .catch((err) => {
        if (mine !== asked.current) return;
        setReport(null); // never the figures of another period under these dates
        setLoading(false);
        setFailed(err.response?.status === 403 ? 'Seuls les gérants voient ce rapport.' : err.response?.status === 429 ? 'Trop de demandes à la fois. Attendez une minute.' : "Le rapport n'a pas pu être lu. Vérifiez la connexion.");
      });
  }, [question, attempt]);

  const change = (next: Partial<Chosen>) => setChosen((c) => c && { ...c, ...next });
  const download = async () => {
    if (!report) return;
    setFailed('');
    try { saveFile((await exportSoldItems(report.asked)).data, `articles-${report.from}-au-${report.to}.csv`); } catch { setFailed("Le fichier n'a pas pu être préparé. Réessayez."); }
  };

  const t = report?.totals;
  const before = report?.before;
  const change7 = t && before && changeOf(t.netCents, before.netCents);
  const then = before && `${before.from === before.to ? `${inFrench(before.from, { weekday: 'long' })} passé` : 'les mêmes jours, la semaine d’avant'}${before.sameTime ? ', à la même heure' : ''}`;
  const dated = report && byDate(report.byDay, report.from, report.to);
  const hours = report ? byHour(report.byHour) : [];
  const items = report ? [...report.items].sort((a, b) => b[sort] - a[sort]) : [];
  const rest = items.slice(TOP);
  const most = Math.max(1, ...items.map((i) => i[sort]));

  return (
    <Layout>
      <div className="mx-auto max-w-5xl">
        <h2 className="mb-2 text-2xl font-bold text-gray-900 print:hidden">Rapports</h2>
        {report && <h2 className="hidden text-xl font-bold text-gray-900 print:block" data-testid="paper-title">{report.business} : les ventes</h2>}
        <ReportTabs />

        <div className="mb-4 flex flex-wrap items-end gap-3 print:hidden">
          <div className="w-full sm:w-56">
            <label htmlFor="report-period" className="mb-1 block text-xs font-medium text-gray-600">Période</label>
            <select id="report-period" value={chosen?.period ?? 'today'} onChange={(e) => change({ period: e.target.value as Period, ...(e.target.value === 'custom' && dates ? dates : {}) })} className={field}>
              {CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          {chosen?.period === 'custom' && (
            <>
              <div><label htmlFor="report-from" className="mb-1 block text-xs font-medium text-gray-600">Du</label><input id="report-from" type="date" required value={chosen.from} max={chosen.to} onChange={(e) => e.target.value && change({ from: e.target.value })} className={field} /></div>
              <div><label htmlFor="report-to" className="mb-1 block text-xs font-medium text-gray-600">Au (compris)</label><input id="report-to" type="date" required value={chosen.to} min={chosen.from} onChange={(e) => e.target.value && change({ to: e.target.value })} className={field} /></div>
            </>
          )}
          {registers.length > 1 && (
            <div className="w-full sm:w-48">
              <label htmlFor="report-register" className="mb-1 block text-xs font-medium text-gray-600">Caisse</label>
              <select id="report-register" value={chosen?.device ?? ''} onChange={(e) => change({ device: e.target.value })} className={field}>
                <option value="">Toutes les caisses</option>
                {registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          )}
          {!!t?.receipts && (
            <div className="flex gap-2 sm:ml-auto">
              <button type="button" onClick={() => void download()} className="btn-secondary text-sm">Articles (CSV)</button>
              <button type="button" onClick={() => window.print()} className="btn-secondary text-sm">Imprimer</button>
            </div>
          )}
        </div>

        {wrong && <div role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{wrong}</div>}
        {failed && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{failed} {!report && isManager(user) && <button type="button" onClick={() => setAttempt((n) => n + 1)} className="ml-2 font-medium underline">Réessayer</button>}</div>}
        {!report && loading && !failed && !wrong && <p className="py-12 text-center text-gray-500">Chargement...</p>}

        {report && t && dated && !wrong && (
          <div aria-busy={loading} className={`space-y-4 ${loading ? '[&_.ink]:opacity-40' : ''}`} data-testid="sales-report">
            <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
              <p role="status" className="text-gray-700 first-letter:uppercase" data-testid="report-dates">{loading ? 'Lecture…' : <>{report.from === report.to ? day(report.from) : `Du ${day(report.from)} au ${day(report.to)}`}{report.asked.deviceId && `, ${registers.find((r) => r.id === report.asked.deviceId)?.name ?? 'une seule caisse'}`}{report.until && `, jusqu'à ${Number(report.until.slice(0, 2))} h ${report.until.slice(2)}`}</>}</p>
              {report.until && !loading && <button type="button" onClick={() => setAttempt((n) => n + 1)} className="text-brand-700 underline print:hidden">Actualiser</button>}
            </div>
            {!t.receipts && !t.creditNotes ? <p className="card !p-6 text-center text-gray-600">Aucune vente pendant cette période.</p> : (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 print:!grid-cols-4">
                  <Tile label="Ventes avant taxes" value={money(t.netCents)} testId="net">
                    {before && (change7
                      ? <><span className={change7.up === null ? '' : change7.up ? 'font-medium text-green-700' : 'font-medium text-red-700'}>{change7.up === null ? '' : change7.up ? '▲ ' : '▼ '}{change7.words}</span> que {then} ({money(before.netCents)})</>
                      : `${before.receipts ? money(before.netCents) : 'Aucune vente'} ${then}`)}
                  </Tile>
                  <Tile label="Factures" value={whole(t.receipts)}>{t.receipts ? `${money(Math.round(t.salesCents / t.receipts))} en moyenne, avant taxes` : ''}</Tile>
                  <Tile label="Pourboires" value={money(t.tipCents)}>{t.tipCents && t.salesCents ? `${((t.tipCents / t.salesCents) * 100).toLocaleString('fr-CA', { maximumFractionDigits: 1 })} % des ventes` : ''}</Tile>
                  <Tile label="Remboursé" value={money(Math.abs(t.refundsCents))}>{t.creditNotes ? count(t.creditNotes, 'note de crédit', 'notes de crédit') : 'Aucune note de crédit'}</Tile>
                </div>

                <div className={`grid gap-4 ${dated.columns.length > 1 ? 'lg:grid-cols-2 print:!grid-cols-2' : ''}`}>
                  {dated.columns.length > 1 && (
                    <section className={box}><h3 className="font-semibold text-gray-900">{UNIT[dated.unit][0]}</h3><p className="text-xs text-gray-600">Ventes avant taxes, remboursements enlevés</p>
                      <Columns title={UNIT[dated.unit][0]} first={UNIT[dated.unit][1]} columns={dated.columns} /></section>
                  )}
                  {hours.length > 0 && (
                    <section className={box}><h3 className="font-semibold text-gray-900">Par heure</h3><p className="text-xs text-gray-600">Ventes avant taxes, à l&apos;heure de chaque facture</p>
                      <Columns title="Par heure" first="Heure" columns={hours} /></section>
                  )}
                </div>

                <section className="card !p-4 sm:!p-6 print:!p-3" aria-labelledby="sold">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 id="sold" className="font-semibold text-gray-900">Ce qui se vend</h3>
                    <div className="flex gap-1 text-sm print:hidden" role="group" aria-label="Classer">
                      {([['cents', 'Par montant'], ['quantity', 'Par quantité']] as const).map(([v, l]) => <button key={v} type="button" aria-pressed={sort === v} onClick={() => setSort(v)} className={`rounded-lg px-3 py-1.5 ${sort === v ? 'bg-brand-100 font-medium text-brand-900' : 'text-gray-700 hover:bg-gray-100'}`}>{l}</button>)}
                    </div>
                  </div>
                  <table className="w-full text-sm" data-testid="sold-items">
                    <thead><tr className="border-b border-gray-200 text-xs text-gray-600"><th scope="col" className="py-2 text-left font-medium">Article</th><th scope="col" className={`${cell} font-medium`}>Quantité</th><th scope="col" className={`${cell} font-medium`}>Ventes</th></tr></thead>
                    <tbody className="divide-y divide-gray-100">
                      {items.map((i, n) => (
                        <tr key={i.name} className={n >= TOP && !all ? 'hidden print:table-row' : ''}>
                          <th scope="row" className="w-full py-2 pr-2 text-left font-normal print:py-1">
                            <span className="break-words">{i.name}</span>
                            <span aria-hidden="true" className="ink mt-1 block h-1.5 rounded bg-brand-500 print:h-1 print:bg-gray-700" style={{ width: `${Math.max(0, (i[sort] / most) * 100)}%` }} />
                          </th>
                          <td className={`${cell} align-top`}>{whole(i.quantity)}</td>
                          <td className={`${cell} align-top`}>{money(i.cents)}</td>
                        </tr>
                      ))}
                      {rest.length > 0 && !all && <tr className="print:hidden"><th scope="row" className="py-2 text-left font-normal text-gray-600">{count(rest.length, 'autre article', 'autres articles')}</th><td className={cell}>{whole(Math.round(rest.reduce((s, i) => s + i.quantity, 0) * 1000) / 1000)}</td><td className={cell}>{money(rest.reduce((s, i) => s + i.cents, 0))}</td></tr>}
                    </tbody>
                    <tfoot className="border-t border-gray-300 print:table-row-group">
                      {t.discountCents !== 0 && <tr><th scope="row" className="py-2 text-left font-normal">Rabais</th><td /><td className={cell}>{money(t.discountCents)}</td></tr>}
                      {t.serviceCents !== 0 && <tr><th scope="row" className="py-2 text-left font-normal">Frais de service</th><td /><td className={cell}>{money(t.serviceCents)}</td></tr>}
                      <tr><th scope="row" className="py-2 text-left font-semibold">Ventes avant taxes</th><td /><td className={`${cell} font-semibold`}>{money(t.netCents)}</td></tr>
                    </tfoot>
                  </table>
                  {items.length > TOP && <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="mt-3 text-sm font-medium text-brand-700 hover:underline print:hidden">{all ? `Les ${TOP} premiers` : `Voir les ${items.length} articles`}</button>}
                  {t.packageCents > 0 && <p className="mt-3 text-xs text-gray-600">Servi dans un forfait, payé ailleurs : {money(t.packageCents)}. Compté dans les quantités seulement.</p>}
                </section>

                <div className="grid items-start gap-4 lg:grid-cols-2 print:!grid-cols-2">
                  <Table title="Le compte" columns={[['Détail'], ['Montant']]}
                         rows={[...(t.creditNotes ? [[count(t.receipts, 'facture'), money(t.salesCents)], [count(t.creditNotes, 'note de crédit', 'notes de crédit'), money(t.refundsCents)]] : []), ['Ventes avant taxes', money(t.netCents)], ['TPS', money(t.tpsCents)], ['TVQ', money(t.tvqCents)]]}
                         foot={[['Total avec taxes', money(t.totalCents)]]} />
                  <Table title="Par mode de paiement" columns={[['Mode'], ['Factures', true], ['Avec taxes'], ['Pourboires']]}
                         rows={report.byPayment.map((p) => [PAYMENT_LABEL[p.mode] ?? p.mode, whole(p.receipts), money(p.totalCents), money(p.tipCents)])}
                         foot={[['Total', whole(t.receipts), money(t.totalCents), money(t.tipCents)]]} />
                </div>
                <Table title="Par personne" columns={[['Nom'], ['Factures'], ['Ventes'], ['Moyenne', true], ['Pourboires', true], ['Remboursé', true]]}
                       rows={report.byPerson.map((p) => [p.name, whole(p.receipts), money(p.salesCents), p.receipts ? money(Math.round(p.salesCents / p.receipts)) : '', money(p.tipCents), money(p.refundsCents)])} />
                {(report.byService.length > 1 || report.byRegister.length > 1) && (
                  <div className="grid items-start gap-4 lg:grid-cols-2 print:!grid-cols-2">
                    {report.byService.length > 1 && <Table title="Par service" columns={[['Service'], ['Factures'], ['Ventes']]} rows={report.byService.map((s) => [SERVICE[s.type ?? ''] ?? 'Non précisé', whole(s.receipts), money(s.salesCents)])} />}
                    {report.byRegister.length > 1 && <Table title="Par caisse" columns={[['Caisse'], ['Factures'], ['Ventes']]} rows={report.byRegister.map((r) => [r.name, whole(r.receipts), money(r.salesCents)])} />}
                  </div>
                )}
              </>
            )}
            <p className="text-xs text-gray-600">Ces chiffres sont pour vous : rien n&apos;est transmis à Revenu Québec. Une addition y entre quand elle est payée. Une vente corrigée, remboursée ou refaite par quelqu&apos;un d&apos;autre reste à la personne qui l&apos;a faite. <Link href="/transactions" className="text-brand-700 underline">Voir chaque transaction</Link></p>
          </div>
        )}
      </div>
    </Layout>
  );
}
