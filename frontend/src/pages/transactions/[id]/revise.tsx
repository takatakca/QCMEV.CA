/** Modifier une addition, une estimation ou une soumission encore ouverte : le formulaire de vente, rempli avec elle. */
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Layout from '../../../components/Layout';
import { getSettlement, getTransaction } from '../../../lib/api';
import SaleForm, { Bill } from '../new';

export default function RevisePage() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const [bill, setBill] = useState<Bill | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!id) return;
    Promise.all([getTransaction(id), getSettlement(id)])
      .then(([tx, state]) => {
        if (state.data.canClose) setBill(tx.data);
        else void router.replace(`/transactions/${id}`); // closed or replaced: its page says so
      })
      .catch(() => setMissing(true));
  }, [id, router]);

  if (bill && bill.id === id) return <SaleForm key={id} bill={bill} adding={typeof router.query.ajout === 'string' ? router.query.ajout : undefined} />;
  return <Layout><div className="flex items-center justify-center h-64 text-gray-500">{missing ? 'Transaction introuvable' : 'Chargement...'}</div></Layout>;
}
