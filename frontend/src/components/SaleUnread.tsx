/**
 * La vente que la page demande n'est pas encore là : elle arrive, elle n'existe pas, ou elle n'a pas pu être lue (Wi-Fi coupé, trop
 * de demandes). Ce dernier cas n'est pas « introuvable » : elle se relit d'ici, et toute seule quand la connexion revient.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Layout from './Layout';
import { lastSalesList } from '../lib/session';

type Why = 'missing' | 'busy' | 'failed';
export interface SaleReading { why: Why | null; again: () => void }

function whyNot(err: any): Why {
  const status = err.response?.status;
  return status === 404 || status === 400 ? 'missing' : status === 429 ? 'busy' : 'failed';
}

/** `read` gives the page what it asks for. `still()`: the page still asks for that one. */
export function useSaleReading(id: string | null | undefined, read: (id: string, still: () => boolean) => Promise<unknown>): SaleReading {
  const [why, setWhy] = useState<Why | null>(null);
  const [turn, setTurn] = useState(0);
  const latest = useRef(read);
  useEffect(() => { latest.current = read; });
  useEffect(() => {
    if (!id) return;
    let current = true;
    setWhy(null);
    latest.current(id, () => current).catch((err) => { if (current) setWhy(whyNot(err)); });
    return () => { current = false; };
  }, [id, turn]);

  const again = useCallback(() => setTurn((n) => n + 1), []);
  useEffect(() => {
    if (why !== 'failed') return;
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [why, again]);
  return { why, again };
}

const SAID: Record<Why, string> = {
  missing: 'Transaction introuvable',
  busy: 'Trop de demandes à la fois. Attendez quelques secondes, puis réessayez.',
  failed: "Cette transaction n'a pas pu être lue. Vérifiez la connexion, puis réessayez.",
};

export default function SaleUnread({ why, again }: SaleReading) {
  if (!why) return <Layout><div className="flex items-center justify-center h-64 text-gray-500">Chargement...</div></Layout>;
  return (
    <Layout>
      <div className="max-w-2xl mx-auto space-y-4">
        <Link href={lastSalesList()} className="inline-block text-sm text-brand-700 hover:underline">← Retour aux transactions</Link>
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-red-200 bg-red-50 p-6 text-red-700" data-testid="unread">
          <p>{SAID[why]}</p>
          {why !== 'missing' && <button type="button" onClick={again} className="btn-secondary">Réessayer</button>}
        </div>
      </div>
    </Layout>
  );
}
