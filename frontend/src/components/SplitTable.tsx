/** Sur la page d'une addition d'une table séparée, ou de son reçu : lequel des clients c'est, et celui qui reste à encaisser. */
import React from 'react';
import Link from 'next/link';
import type { SplitBill } from '../lib/api';
import { money } from '../lib/sales';

/** `bill`: the addition itself, also on the page of its receipt. */
export default function SplitTable({ bills, bill }: { bills: SplitBill[]; bill: string }) {
  const at = bills.findIndex((b) => b.id === bill);
  const turn = [...bills.slice(at + 1), ...bills.slice(0, Math.max(at, 0))]; // the ones after this one first
  const next = at >= 0 && bills[at].closedBy ? turn.find((b) => !b.closedBy && !b.groupedInto && !b.refused) : undefined;
  return (
    <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 flex flex-wrap items-center gap-3 text-sm text-blue-900" data-testid="split-table">
      <p className="flex-1 basis-48">
        {at >= 0 ? `Client ${at + 1} de ${bills.length}.` : `Addition séparée en ${bills.length}.`}{' '}
        <Link href={`/transactions/${bill}/bills`} className="underline">Voir les {bills.length} additions</Link>
      </p>
      {next && <Link href={`/transactions/${next.id}`} className="btn-primary">Encaisser le client {bills.indexOf(next) + 1} : {money(next.totalCents)}</Link>}
    </div>
  );
}
