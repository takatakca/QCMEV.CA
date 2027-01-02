/** Modifier une addition, une estimation ou une soumission encore ouverte : le formulaire de vente, rempli avec elle. */
import React, { useState } from 'react';
import { useRouter } from 'next/router';
import SaleUnread, { useSaleReading } from '../../../components/SaleUnread';
import { getSettlement, getTransaction } from '../../../lib/api';
import SaleForm, { Bill } from '../new';

export default function RevisePage() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const [bill, setBill] = useState<Bill | null>(null);
  const reading = useSaleReading(id, async (wanted) => {
    const [tx, state] = await Promise.all([getTransaction(wanted), getSettlement(wanted)]);
    if (state.data.canClose) setBill(tx.data);
    else void router.replace(`/transactions/${wanted}`); // closed or replaced: its page says so
  });

  if (bill && bill.id === id) return <SaleForm key={id} bill={bill} adding={typeof router.query.ajout === 'string' ? router.query.ajout : undefined} />;
  return <SaleUnread {...reading} />;
}
