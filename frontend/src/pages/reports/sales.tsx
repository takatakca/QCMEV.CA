/**
 * Ce que le restaurant a vendu, pour son propriétaire : par jour, par heure, par article, par personne, par mode de paiement. Rien
 * n'est transmis à Revenu Québec. La période est dans l'adresse, comme dans la liste des transactions. Gérants et administrateurs.
 */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Columns from '../../components/Columns';
import ReportFrame, { box, cell, Table, Tile, useReport } from '../../components/ReportFrame';
import { exportSoldItems, getSalesReport } from '../../lib/api';
import { byDate, byHour, changeOf, inFrench } from '../../lib/report';
import { money, PAYMENT_LABEL, PERIODS, SERVICE_LABEL } from '../../lib/sales';
import { saveFile } from '../../lib/share';

const TOP = 10;
const CHOICES = PERIODS.filter(([v]) => v);
const UNIT = { day: ['Par jour', 'Jour'], week: ['Par semaine', 'Semaine'], month: ['Par mois', 'Mois'] } as const;
const whole = (n: number) => n.toLocaleString('fr-CA');
const count = (n: number, one: string, many = `${one}s`) => `${whole(n)} ${n > 1 ? many : one}`;

export default function SalesReportPage() {
  const state = useReport('/reports/sales', CHOICES, getSalesReport);
  const { report, setFailed } = state;
  const [sort, setSort] = useState<'cents' | 'quantity'>('cents');
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [report]);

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
    <ReportFrame state={state} paper="les ventes" testId="sales-report" buttons={!!t?.receipts && <button type="button" onClick={() => void download()} className="btn-secondary text-sm">Articles (CSV)</button>}>
      {t && dated && (
        <>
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
                  {report.byService.length > 1 && <Table title="Par service" columns={[['Service'], ['Factures'], ['Ventes']]} rows={report.byService.map((s) => [SERVICE_LABEL[s.type ?? ''] ?? 'Non précisé', whole(s.receipts), money(s.salesCents)])} />}
                  {report.byRegister.length > 1 && <Table title="Par caisse" columns={[['Caisse'], ['Factures'], ['Ventes']]} rows={report.byRegister.map((r) => [r.name, whole(r.receipts), money(r.salesCents)])} />}
                </div>
              )}
            </>
          )}
          <p className="text-xs text-gray-600">Ces chiffres sont pour vous : rien n&apos;est transmis à Revenu Québec. Une addition y entre quand elle est payée. Une vente corrigée, remboursée ou refaite par quelqu&apos;un d&apos;autre reste à la personne qui l&apos;a faite. <Link href="/transactions" className="text-brand-700 underline">Voir chaque transaction</Link></p>
        </>
      )}
    </ReportFrame>
  );
}
