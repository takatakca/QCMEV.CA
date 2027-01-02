/**
 * Après une panne, tout peut avoir été refusé : refaire d'un geste ce qui se refait tel quel. Le reste (ce que Revenu Québec a
 * peut-être déjà, ce qui vient de Food Hub, une addition qui a changé depuis) se règle une transaction à la fois. Pour les gérants.
 */
import React, { useState } from 'react';
import Link from 'next/link';
import { redoRefused } from '../lib/api';
import { statusChanged } from '../lib/mev-status';
import { saleError } from '../lib/sales';

const plural = (n: number) => (n > 1 ? 's' : '');

/** `count`: what the list shows, unless it is `loading`. `onDone`: it has changed. */
export default function RedoRefused({ count, loading, onDone }: { count: number; loading: boolean; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<number | null>(null); // while it runs, then for the result
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; id?: string } | null>(null);

  const run = async () => {
    setBusy(true);
    setProblem(null);
    let total = 0;
    setDone(0);
    try {
      let next: string | null | undefined;
      do {
        const { data }: Awaited<ReturnType<typeof redoRefused>> = await redoRefused(next ?? undefined);
        total += data.done;
        setDone(total);
        next = data.next;
        if (data.refusedAgain) setProblem({ text: `Le MEV-WEB refuse encore : voyez l'erreur de la transaction ${data.refusedAgain.noTrans}, réglez la cause, puis recommencez.`, id: data.refusedAgain.id });
        if (data.offline) setProblem({ text: 'Le MEV-WEB ne répond pas. La dernière est signée et partira au retour de la connexion ; recommencez alors pour les autres.' });
      } while (next);
    } catch (err: any) {
      setProblem({ text: err.response ? saleError(err) : "La réponse n'est pas arrivée. Recommencez : ce qui est déjà refait ne le sera pas deux fois." });
    } finally {
      setBusy(false);
      setAsking(false);
      statusChanged();
      onDone();
    }
  };

  if (!count && done === null) return null;
  return (
    <section className="card mb-4 !p-4 text-sm" aria-label="Refaire les transactions refusées" data-testid="redo-refused">
      <div aria-live="polite" className="space-y-1 [&:not(:empty):not(:last-child)]:mb-3">
        {done !== null && <p className="font-medium text-gray-900" data-testid="redo-result">{done} transaction{plural(done)} refaite{plural(done)}{busy ? '...' : `.${count && !problem && !loading ? ` ${count === 1 ? 'Il en reste une à voir' : `Il en reste ${count} à voir une par une`}.` : ''}`}</p>}
        {problem && <p role="alert" className="text-red-700">{problem.text}{problem.id && <> <Link href={`/transactions/${problem.id}`} className="underline">Ouvrir cette transaction</Link></>}</p>}
      </div>
      {count > 1 && !busy && !loading && (asking ? (
        <div className="space-y-3" data-testid="redo-confirm">
          <p><strong>Refaire ces {count} transactions ?</strong> Chacune est refaite telle quelle, avec un nouveau numéro, de la plus ancienne à la plus récente. Celles que Revenu Québec a peut-être déjà restent à voir une par une.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void run()} className="btn-primary">Oui, les refaire</button>
            <button type="button" autoFocus onClick={() => setAsking(false)} className="btn-secondary">Revenir</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-gray-700">Le MEV-WEB a refusé ces {count} transactions, et elles ne repartent pas toutes seules.</p>
          <button type="button" onClick={() => { setAsking(true); setDone(null); setProblem(null); }} className="btn-primary">Les refaire toutes</button>
        </div>
      ))}
    </section>
  );
}
