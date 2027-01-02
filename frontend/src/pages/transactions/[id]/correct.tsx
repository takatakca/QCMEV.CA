/** Corriger une facture déjà payée : le formulaire de vente, rempli avec elle (règles : backend/src/transactions/corrections.ts). */
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Layout from '../../../components/Layout';
import { getTransaction } from '../../../lib/api';
import SaleForm, { Bill } from '../new';

export default function CorrectPage() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const [sale, setSale] = useState<Bill | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!id) return;
    getTransaction(id)
      .then(({ data: tx }) => {
        if (tx.left && !tx.correctedBy) setSale(tx);
        else void router.replace(`/transactions/${id}`); // no receipt, or already corrected: its page says so
      })
      .catch(() => setMissing(true));
  }, [id, router]);

  if (sale && sale.id === id) return <SaleForm key={id} bill={sale} />;
  return <Layout><div className="flex items-center justify-center h-64 text-gray-500">{missing ? 'Transaction introuvable' : 'Chargement...'}</div></Layout>;
}
