/** Corriger une facture déjà payée : le formulaire de vente, rempli avec elle (règles : backend/src/transactions/corrections.ts). */
import React, { useState } from 'react';
import { useRouter } from 'next/router';
import SaleUnread, { useSaleReading } from '../../../components/SaleUnread';
import { getTransaction } from '../../../lib/api';
import SaleForm, { Bill } from '../new';

export default function CorrectPage() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const [sale, setSale] = useState<Bill | null>(null);
  const reading = useSaleReading(id, async (wanted) => {
    const { data: tx } = await getTransaction(wanted);
    if (tx.left && !tx.correctedBy) setSale(tx);
    else void router.replace(`/transactions/${wanted}`); // no receipt, or already corrected: its page says so
  });

  if (sale && sale.id === id) return <SaleForm key={id} bill={sale} />;
  return <SaleUnread {...reading} />;
}
