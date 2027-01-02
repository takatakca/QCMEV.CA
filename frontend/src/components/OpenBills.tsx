/** Dashboard: the additions and estimates that wait for their closing receipt, the oldest first. Nothing when there is none. */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { listOpenBills, OpenBill } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { showMoment } from '../lib/mev-status';

/** `refreshed`: changes each time the dashboard is read again. */
export default function OpenBills({ refreshed }: { refreshed: unknown }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState<{ count: number; bills: OpenBill[] } | null>(null);
  useEffect(() => { listOpenBills().then((r) => setOpen(r.data)).catch(() => undefined); }, [refreshed]);
  if (!open?.count) return null;
  const money = (cents: number) => new Intl.NumberFormat(lang === 'en' ? 'en-CA' : lang === 'es' ? 'es' : 'fr-CA', { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol' }).format(cents / 100);
  return (
    <section id="open-bills" className="card mb-6" aria-labelledby="bills-title" data-testid="open-bills">
      <h3 id="bills-title" className="font-semibold text-gray-900">{t('bills.title')}</h3>
      <p className="text-sm text-gray-500 mb-2">{t('bills.intro')}</p>
      <ul className="divide-y divide-gray-100">
        {open.bills.map((b) => (
          <li key={b.id} className="py-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" data-testid="open-bill">
            <div className="flex-1 basis-48">
              <p className="font-medium text-gray-900">{t(`bills.${b.documentKind}`, { n: b.noTrans })}{b.tableNumber && ` · ${t('bills.table', { table: b.tableNumber })}`}</p>
              <p className="text-gray-500">{showMoment(b.createdAt, lang)} · {b.device}</p>
            </div>
            <p className="tabular-nums text-gray-900">{money(b.totalCents)}</p>
            <Link href={`/transactions/${b.id}`} className="btn-secondary text-sm" aria-label={`${t('bills.close')} (${t(`bills.${b.documentKind}`, { n: b.noTrans })})`}>{t('bills.close')}</Link>
          </li>
        ))}
      </ul>
      {open.count > open.bills.length && <p className="text-sm pt-2"><Link href="/transactions?type=OPEN" className="text-brand-700 underline">{t('bills.more', { n: String(open.count) })}</Link></p>}
    </section>
  );
}
