/**
 * Le cadre d'un rapport pour le propriétaire : la période et la caisse, gardées dans l'adresse comme dans la liste des transactions,
 * la lecture au serveur, et ce qui entoure les chiffres à l'écran et sur papier. Gérants et administrateurs.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Layout from './Layout';
import ReportTabs from './ReportTabs';
import { listDevices, SalesReportQuery } from '../lib/api';
import { inFrench } from '../lib/report';
import { civilToday, Period, periodDates, periodDays } from '../lib/sales';
import { isManager, useUser } from '../lib/session';

const MAX_DAYS = 366;
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-brand-500';
const day = (d: string) => inFrench(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** `device`: one register only; '' for the whole restaurant. */
interface Chosen { period: Period; from: string; to: string; device: string }
type Periods = ReadonlyArray<readonly [Period, string]>;
/** What every report says of itself. `until`: today is in it, and is not over: the time it was read, « 0905 ». */
interface About { business: string; from: string; to: string; until: string | null }

function readUrl(query: Record<string, string | string[] | undefined>, periods: Periods): Chosen {
  const period = periods.find(([v]) => v === query.periode)?.[0] ?? periods[0][0];
  const date = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : civilToday());
  return { period, from: date(query.du), to: date(query.au), device: /^[0-9a-f-]{36}$/i.test(String(query.caisse)) ? String(query.caisse) : '' };
}
const datesOf = (c: Chosen) => (c.period === 'custom' ? c : periodDates(c.period, civilToday())) as { from: string; to: string };

/** `periods`: the first one is shown when the address says nothing. `load` is one of lib/api.ts. */
export function useReport<R extends About>(pathname: string, periods: Periods, load: (query: SalesReportQuery) => Promise<{ data: R }>) {
  const router = useRouter();
  const [chosen, setChosen] = useState<Chosen | null>(null); // null: the address is not read yet
  const [report, setReport] = useState<(R & { asked: SalesReportQuery }) | null>(null);
  const [registers, setRegisters] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0);
  const asked = useRef(0);

  useEffect(() => { if (router.isReady && !chosen) setChosen(readUrl(router.query, periods)); }, [router.isReady, router.query, chosen, periods]);
  useEffect(() => { listDevices().then((r) => setRegisters(r.data.map((d) => ({ id: d.id, name: d.name ?? d.serialNumber })))).catch(() => { /* without the list, the report of the whole restaurant */ }); }, []);
  const dates = chosen && datesOf(chosen);
  const days = dates && periodDays(dates.from, dates.to);
  const wrong = dates && (days === null ? 'La première date doit venir avant la deuxième.' : days > MAX_DAYS ? "Choisissez une période d'un an au plus." : '');
  const place = chosen && JSON.stringify({ periode: chosen.period, ...(chosen.period === 'custom' ? { du: chosen.from, au: chosen.to } : {}), ...(chosen.device ? { caisse: chosen.device } : {}) });
  useEffect(() => {
    if (place) void router.replace({ pathname, query: JSON.parse(place) }, undefined, { shallow: true, scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the router object changes at every navigation
  }, [place]);
  const question = dates && !wrong ? JSON.stringify({ from: dates.from, to: dates.to, deviceId: chosen?.device || undefined }) : null;
  useEffect(() => {
    const mine = ++asked.current; // an older, slower answer never replaces a newer one
    if (!question) return;
    const query: SalesReportQuery = JSON.parse(question);
    setLoading(true);
    setFailed('');
    load(query)
      .then((r) => { if (mine === asked.current) { setReport({ ...r.data, asked: query }); setLoading(false); } })
      .catch((err) => {
        if (mine !== asked.current) return;
        setReport(null); // never the figures of another period under these dates
        setLoading(false);
        setFailed(err.response?.status === 403 ? 'Seuls les gérants voient ce rapport.' : err.response?.status === 429 ? 'Trop de demandes à la fois. Attendez une minute.' : "Le rapport n'a pas pu être lu. Vérifiez la connexion.");
      });
  }, [question, attempt, load]);

  return {
    report, chosen, periods, registers, dates, wrong, loading, failed, setFailed,
    change: (next: Partial<Chosen>) => setChosen((c) => c && { ...c, ...next }),
    readAgain: () => setAttempt((n) => n + 1),
  };
}

/** `paper`: what the sheet is called, after the name of the restaurant. `buttons`: once there is something to take away. */
export default function ReportFrame({ state, paper, buttons, testId, children }: { state: ReturnType<typeof useReport<About>>; paper: string; buttons?: React.ReactNode; testId: string; children: React.ReactNode }) {
  const user = useUser();
  const { report, chosen, periods, registers, dates, wrong, loading, failed, change, readAgain } = state;
  return (
    <Layout>
      <div className="mx-auto max-w-5xl">
        <h2 className="mb-2 text-2xl font-bold text-gray-900 print:hidden">Rapports</h2>
        {report && <h2 className="hidden text-xl font-bold text-gray-900 print:block" data-testid="paper-title">{report.business} : {paper}</h2>}
        <ReportTabs />

        <div className="mb-4 flex flex-wrap items-end gap-3 print:hidden">
          <div className="w-full sm:w-56">
            <label htmlFor="report-period" className="mb-1 block text-xs font-medium text-gray-600">Période</label>
            <select id="report-period" value={chosen?.period ?? periods[0][0]} onChange={(e) => change({ period: e.target.value as Period, ...(e.target.value === 'custom' && dates ? { from: dates.from, to: dates.to } : {}) })} className={field}>
              {periods.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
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
          {buttons && (
            <div className="flex gap-2 sm:ml-auto">
              {buttons}
              <button type="button" onClick={() => window.print()} className="btn-secondary text-sm">Imprimer</button>
            </div>
          )}
        </div>

        {wrong && <div role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{wrong}</div>}
        {failed && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{failed} {!report && isManager(user) && <button type="button" onClick={readAgain} className="ml-2 font-medium underline">Réessayer</button>}</div>}
        {!report && loading && !failed && !wrong && <p className="py-12 text-center text-gray-500">Chargement...</p>}

        {report && !wrong && (
          <div aria-busy={loading} className={`space-y-4 ${loading ? '[&_.ink]:opacity-40' : ''}`} data-testid={testId}>
            <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
              <p role="status" className="text-gray-700 first-letter:uppercase" data-testid="report-dates">{loading ? 'Lecture…' : <>{report.from === report.to ? day(report.from) : `Du ${day(report.from)} au ${day(report.to)}`}{report.asked.deviceId && `, ${registers.find((r) => r.id === report.asked.deviceId)?.name ?? 'une seule caisse'}`}{report.until && `, jusqu'à ${Number(report.until.slice(0, 2))} h ${report.until.slice(2)}`}</>}</p>
              {report.until && !loading && <button type="button" onClick={readAgain} className="text-brand-700 underline print:hidden">Actualiser</button>}
            </div>
            {children}
          </div>
        )}
      </div>
    </Layout>
  );
}

export const cell = 'py-2 pl-3 text-right tabular-nums whitespace-nowrap print:py-1';
export const box = 'card !p-4 break-inside-avoid sm:!p-6 print:!p-3';
/** `columns`: [title, hidden on a phone]. The first one is the name of the row. */
export function Table({ title, columns, rows, foot }: { title: string; columns: Array<[string, boolean?]>; rows: React.ReactNode[][]; foot?: React.ReactNode[][] }) {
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

export const Tile = ({ label, value, children, testId }: { label: string; value: string; children?: React.ReactNode; testId?: string }) => (
  <div className="card !p-4 print:!p-2" data-testid={testId}>
    <p className="text-sm text-gray-600">{label}</p>
    <p className="mt-1 text-2xl font-semibold text-gray-900 print:text-lg">{value}</p>
    {children && <p className="mt-1 text-sm text-gray-600 print:text-xs">{children}</p>}
  </div>
);
