/**
 * Le livre des ventes : une ligne par jour pour le comptable, et les trois montants que la déclaration de TPS et de TVQ demande à un
 * restaurant (Revenu Québec, guide FPZ-2034.G, lignes 101, 103 et 203). Rien n'est transmis. Gérants et administrateurs.
 */
import React from 'react';
import Link from 'next/link';
import ReportFrame, { box, cell, Table, Tile, useReport } from '../../components/ReportFrame';
import { exportSalesBook, getSalesBook } from '../../lib/api';
import { BookLine, BookRow, receivedOf, rowsOf, soldOf, sumOf, TAX_LABEL } from '../../lib/book';
import { inFrench } from '../../lib/report';
import { BOOK_PERIODS, money, PAYMENT_LABEL } from '../../lib/sales';
import { saveFile } from '../../lib/share';

type Column = [title: string, of: (l: BookLine) => number | null];
/** In a table of amounts, the dollar sign says nothing more. */
const amount = (cents: number | null) => (cents === null ? '' : (cents / 100).toLocaleString('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** Wider than a phone: it scrolls by itself, and the day stays in sight. */
function Ledger({ title, help, columns, rows, total, name }: { title: string; help: string; columns: Column[]; rows: BookRow[]; total: BookLine; name: (r: BookRow) => React.ReactNode }) {
  const size = columns.length > 8 ? 'print:text-[10px]' : 'print:text-xs';
  const side = 'sticky left-0 bg-white py-2 pr-2 text-left whitespace-nowrap print:static print:py-0.5';
  return (
    <section className={`${box} ${rows.length > 31 ? '!break-inside-auto' : ''}`}>{/* past a month, it does not fit on a sheet: it starts where it can */}
      <h3 className="font-semibold text-gray-900">{title}</h3>
      <p className="mb-2 text-xs text-gray-600">{help}</p>
      <div role="region" aria-label={title} tabIndex={0} className="overflow-x-auto print:overflow-visible">
        <table className={`w-full text-sm ${size}`}>
          <thead><tr className="border-b border-gray-200 text-xs text-gray-600"><th scope="col" className={`${side} align-bottom font-medium`}>{rows.length && rows[0].last !== rows[0].day ? 'Mois' : 'Jour'}</th>{columns.map(([c]) => <th key={c} scope="col" className={`${cell} align-bottom font-medium !whitespace-normal print:!py-0.5`}>{c}</th>)}</tr></thead>
          <tbody className="divide-y divide-gray-100">{rows.map((r) => <tr key={r.day} className="break-inside-avoid"><th scope="row" className={`${side} font-normal`}>{name(r)}</th>{columns.map(([c, of]) => <td key={c} className={`${cell} print:!py-0.5`}>{amount(of(r))}</td>)}</tr>)}</tbody>
          <tfoot className="border-t border-gray-300 print:table-row-group"><tr><th scope="row" className={`${side} font-semibold`}>Total</th>{columns.map(([c, of]) => <td key={c} className={`${cell} font-semibold`}>{amount(of(total))}</td>)}</tr></tfoot>
        </table>
      </div>
    </section>
  );
}

export default function SalesBookPage() {
  const state = useReport('/reports/book', BOOK_PERIODS, getSalesBook);
  const { report, change, setFailed } = state;
  const download = async () => {
    if (!report) return;
    setFailed('');
    try { saveFile((await exportSalesBook(report.asked)).data, `livre-des-ventes-${report.from}-au-${report.to}.csv`); } catch { setFailed("Le fichier n'a pas pu être préparé. Réessayez."); }
  };

  const { unit, rows } = report ? rowsOf(report) : { unit: 'day' as const, rows: [] };
  const total = sumOf(rows);
  const modes = Object.keys(PAYMENT_LABEL).filter((m) => rows.some((r) => r.payments[m]));
  const taxes = Object.keys(TAX_LABEL).filter((c) => rows.some((r) => r.byTax[c]));
  /** A column only when it holds something. */
  const some = (title: string, of: (l: BookLine) => number): Column[] => (rows.some((r) => of(r)) ? [[title, of]] : []);
  const sold: Column[] = [
    ['Ventes', (l) => l.salesCents],
    ...some('Notes de crédit', (l) => l.refundsCents),
    ['TPS', (l) => l.tpsCents],
    ['TVQ', (l) => l.tvqCents],
    ...some('Pourboires', (l) => l.tipCents),
    ...some('Arrondi', (l) => l.roundingCents),
    ['Total', soldOf],
  ];
  const received: Column[] = [
    ...modes.map((m): Column => [PAYMENT_LABEL[m], (l) => l.payments[m] ?? 0]),
    ['Total', receivedOf],
    ...(rows.some((r) => r.depositCents !== null) ? ([['Dépôt', (l) => l.depositCents], ['Écart de caisse', (l) => l.differenceCents]] satisfies Column[]) : []),
  ];
  const name = (r: BookRow) => {
    if (unit === 'month') return <button type="button" onClick={() => change({ period: 'custom', from: r.day, to: r.last })} className="text-brand-700 underline print:text-gray-900 print:no-underline">{inFrench(r.day, { month: 'long', year: 'numeric' })}</button>;
    const day = inFrench(r.day, { weekday: 'short', day: 'numeric', month: 'short' });
    return report?.asked.deviceId ? day : <Link href={`/transactions?periode=custom&du=${r.day}&au=${r.day}`} className="text-brand-700 underline print:text-gray-900 print:no-underline">{day}</Link>;
  };

  return (
    <ReportFrame state={state} paper="livre des ventes" testId="sales-book" buttons={rows.length > 0 && <button type="button" onClick={() => void download()} className="btn-secondary text-sm">Livre (CSV)</button>}>
      {!rows.length ? <p className="card !p-6 text-center text-gray-600">Aucune vente pendant cette période.</p> : (
        <>
          <section aria-labelledby="return">
            <h3 id="return" className="mb-2 font-semibold text-gray-900">Pour la déclaration de TPS et de TVQ</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 print:!grid-cols-3">
              <Tile label="Ventes sans les taxes" value={money(total.netCents)} testId="line-101">Ligne 101</Tile>
              <Tile label="TPS perçue" value={money(total.tpsCents)} testId="line-103">Ligne 103</Tile>
              <Tile label="TVQ perçue" value={money(total.tvqCents)} testId="line-203">Ligne 203</Tile>
            </div>
            <p className="mt-2 text-sm text-gray-600 print:text-xs">Notes de crédit déjà enlevées, pourboires non compris. Ces montants viennent seulement des factures faites ici : vos autres revenus s&apos;y ajoutent, et la méthode rapide se calcule autrement. Votre comptable les confirme.</p>
          </section>

          <Ledger title="Ventes et taxes" help={`En dollars. ${rows.some((r) => r.refundsCents) ? 'Une note de crédit est enlevée le jour où elle est faite.' : 'Ventes avant taxes.'}`} columns={sold} rows={rows} total={total} name={name} />
          <Ledger title="Ce qui est entré" help={`En dollars, pourboires compris, moins ce qui a été rendu. Chaque total est celui du tableau précédent.${modes.includes('MIX') ? " Un paiement mixte ne dit pas comment il a été partagé." : ''}`} columns={received} rows={rows} total={total} name={name} />
          {taxes.length > 1 && (
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <Table title="Selon la taxe" columns={[['Ventes'], ['Avant taxes']]} rows={taxes.map((c) => [TAX_LABEL[c], money(total.byTax[c])])} foot={[['Total', money(total.netCents)]]} />
            </div>
          )}
          <p className="text-xs text-gray-600">Rien n&apos;est transmis à Revenu Québec. Un jour sans vente ni fermeture de caisse n&apos;a pas de ligne.</p>
        </>
      )}
    </ReportFrame>
  );
}
