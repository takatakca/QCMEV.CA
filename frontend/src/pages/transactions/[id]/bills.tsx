/**
 * La table dont l'addition est séparée : ce que chaque client a à payer, et où il en est. Les additions s'impriment toutes d'un
 * coup ; chacune se ferme ensuite sur sa page. Tant qu'il en reste deux à payer, elles se recollent.
 */
import React, { useCallback, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import BillList from '../../../components/BillList';
import Layout from '../../../components/Layout';
import SaleUnread, { useSaleReading } from '../../../components/SaleUnread';
import { getSettlement, getTransaction, printBills, SplitBill } from '../../../lib/api';
import { money } from '../../../lib/sales';
import { lastSalesList } from '../../../lib/session';

export default function SplitBillsPage() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const [table, setTable] = useState<{ id: string; number: string | null; bills: SplitBill[] } | null>(null);

  const load = useCallback(async (wanted: string) => {
    const [tx, state] = await Promise.all([getTransaction(wanted), getSettlement(wanted)]);
    if (state.data.split) setTable({ id: wanted, number: tx.data.tableNumber, bills: state.data.split });
    else await router.replace(`/transactions/${wanted}`);
  }, [router]);
  const reading = useSaleReading(id, load);
  const take = useCallback(async (again?: string[]) => (await printBills(id as string, again)).data.printed, [id]);
  const again = useCallback(() => { load(id as string).catch(() => undefined); }, [id, load]);

  const shown = table?.id === id ? table : null;
  if (!id || !shown) return <SaleUnread {...reading} />;
  const open = shown.bills.filter((b) => !b.closedBy && !b.groupedInto);
  const left = open.some((b) => b.refused) ? "Refaites d'abord ce que le MEV-WEB a refusé."
    : open.length ? `Reste à payer : ${money(open.reduce((sum, b) => sum + b.totalCents, 0))}, ${open.length} client${open.length > 1 ? 's' : ''}.` : 'Tout est réglé.';
  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-4">
        <Link href={lastSalesList()} className="inline-block text-sm text-brand-700 hover:underline">← Retour aux transactions</Link>
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900">{shown.number ? `Table ${shown.number} : ` : ''}{shown.bills.length} additions</h2>
        <p role="status" className="text-sm text-gray-700" data-testid="still-to-pay">{left}</p>
        <BillList key={id} bills={shown.bills} name={(_, i) => `Client ${i + 1}`} label="Les additions de la table" paying printKey={id} take={take} onPrinted={again} />
        {open.length > 1 && !open.some((b) => b.refused) && (
          <Link href={`/transactions/${open[0].id}/move?avec=${open.slice(1).map((b) => b.id).join()}`} className="inline-block text-sm text-brand-700 underline">
            {open.length < shown.bills.length ? 'Recoller celles qui restent' : "Recoller l'addition"}
          </Link>
        )}
      </div>
    </Layout>
  );
}
