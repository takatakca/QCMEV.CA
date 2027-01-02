/**
 * Séparer une addition entre les clients qui paient à part : on choisit un client, puis on touche ce qu'il prend. Un article
 * touché pour plusieurs clients se partage entre eux. Chaque montant est celui que le serveur émettra (lib/split.ts) ; rien ne
 * part avant que tout soit donné (règles : backend/src/transactions/split.ts).
 */
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { alreadyIssued } from '../../../components/AlreadyIssued';
import Layout from '../../../components/Layout';
import { getSettlement, getTransaction, splitBill } from '../../../lib/api';
import { printNext } from '../../../lib/print';
import { money, saleError } from '../../../lib/sales';
import { BillItem, everyone, MAX_CUSTOMERS, nobody, restTo, splitPreview, touched, unitPrice, unitsOf, without } from '../../../lib/split';

interface Bill { id: string; noTrans: string; tableNumber: string | null; numberOfCovers: number | null; printFormat: string; totalCents: number; items: BillItem[] }

export default function SplitPage() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const [bill, setBill] = useState<Bill | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!id) return;
    Promise.all([getTransaction(id), getSettlement(id)])
      .then(([tx, state]) => {
        if (state.data.canClose && tx.data.documentKind === 'ADDITION') setBill(tx.data);
        else void router.replace(`/transactions/${id}`); // closed, replaced or split already: its page says so
      })
      .catch(() => setMissing(true));
  }, [id, router]);

  if (bill && bill.id === id) return <SplitForm key={id} bill={bill} />;
  return <Layout><div className="flex items-center justify-center h-64 text-gray-500">{missing ? 'Transaction introuvable' : 'Chargement...'}</div></Layout>;
}

const list = (who: number[]) => (who.length > 1 ? `les clients ${who.slice(0, -1).join(', ')} et ${who.at(-1)}` : `le client ${who[0]}`);
const ISSUE: Record<string, (n: number) => string> = {
  PAP: (n) => `Imprimer les ${n} additions`,
  ELE: (n) => `Envoyer les ${n} additions`,
  NON: () => 'Enregistrer sans les remettre',
};

function SplitForm({ bill }: { bill: Bill }) {
  const router = useRouter();
  const [customers, setCustomers] = useState(Math.min(Math.max(bill.numberOfCovers ?? 2, 2), MAX_CUSTOMERS));
  const [takers, setTakers] = useState(() => nobody(bill.items));
  const [active, setActive] = useState(1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const items = bill.items.filter((i) => !i.kind);
  const changed = items.length < bill.items.length; // un rabais, des frais de service ou un forfait : ils suivent les articles
  const { parts, left } = splitPreview(bill.items, takers, customers);
  const total = parts.reduce((sum, p) => sum + p.totalCents, 0);
  const idle = parts.findIndex((p) => p.empty) + 1;
  const given = Object.values(takers).some((units) => units.some((who) => who.length));
  const supports = bill.printFormat === 'NON' ? ['PAP', 'ELE', 'NON'] : bill.printFormat === 'ELE' ? ['ELE', 'PAP'] : ['PAP', 'ELE'];

  const change = (n: number) => {
    setCustomers(n);
    setTakers((t) => without(t, n));
    setActive((c) => Math.min(c, n));
  };

  const issue = async (printFormat: string) => {
    const open = (first: string) => {
      if (printFormat === 'PAP') printNext(first);
      return router.push(`/transactions/${first}/bills`);
    };
    setBusy(true);
    setError('');
    try {
      await open((await splitBill(bill.id, { customers, items: items.map((i) => ({ id: i.id, to: takers[i.id] })), printFormat })).data.id);
    } catch (err: any) {
      const issued = alreadyIssued(err);
      if (issued) await router.push(`/transactions/${issued.id}/bills`); // the answer was lost: this addition is already split
      else setError(saleError(err));
    } finally {
      setBusy(false);
    }
  };

  const step = 'h-11 w-11 rounded-lg border border-gray-300 bg-white text-xl font-bold text-gray-700 disabled:text-gray-300';
  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-4">
        <Link href={`/transactions/${bill.id}`} className="inline-block text-sm text-brand-700 hover:underline">← Retour à l&apos;addition</Link>
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900">Séparer l&apos;addition {bill.noTrans}{bill.tableNumber && ` · table ${bill.tableNumber}`}</h2>

        <div className="card !p-4 flex flex-wrap items-center gap-3">
          <p id="how-many" className="text-sm font-medium text-gray-700 flex-1 basis-48">Combien de clients paient à part ?</p>
          <div className="flex items-center gap-3" role="group" aria-labelledby="how-many">
            <button type="button" className={step} disabled={customers <= 2} onClick={() => change(customers - 1)} aria-label="Un client de moins">−</button>
            <output className="w-8 text-center text-xl font-bold tabular-nums" aria-live="polite" data-testid="customers">{customers}</output>
            <button type="button" className={step} disabled={customers >= MAX_CUSTOMERS} onClick={() => change(customers + 1)} aria-label="Un client de plus">+</button>
          </div>
        </div>

        <div className={`-mx-1 bg-gray-50 px-1 py-2 ${customers > 9 ? '' : 'sticky top-0 z-10'}`}>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2" role="group" aria-label="Le client qui choisit">
            {parts.map((p, i) => (
              <button key={i} type="button" aria-pressed={active === i + 1} onClick={() => setActive(i + 1)} data-testid="customer"
                      className={`min-h-[3.25rem] rounded-lg border px-2 py-1.5 text-center ${active === i + 1 ? 'border-brand-500 bg-brand-500 text-white' : 'border-gray-300 bg-white text-gray-900 hover:border-brand-500'}`}>
                <span className="block text-sm font-medium">Client {i + 1}</span>
                <span className="block text-sm tabular-nums">{money(p.totalCents)}</span>
              </button>
            ))}
          </div>
        </div>

        <section className="space-y-3" aria-labelledby="takes">
          <p className="text-sm text-gray-700">
            <span id="takes">Touchez ce que prend le client {active}.</span> Un article touché pour plusieurs clients se partage entre eux.{' '}
            {changed && 'Les rabais, les frais de service et le forfait suivent ce que chacun prend. '}
            {given && <button type="button" disabled={busy} onClick={() => setTakers(nobody(bill.items))} className="text-brand-700 underline">Recommencer</button>}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {items.flatMap((item) => takers[item.id].map((who, unit) => {
              const mine = who.includes(active);
              return (
                <button key={`${item.id}-${unit}`} type="button" aria-pressed={mine} onClick={() => setTakers((t) => touched(t, item.id, unit, active))} data-testid="unit"
                        className={`min-h-[4.5rem] rounded-lg border px-3 py-2 text-left ${mine ? 'border-brand-500 bg-brand-50' : who.length ? 'border-gray-200 bg-gray-100' : 'border-gray-300 bg-white hover:border-brand-500'}`}>
                  <span className="block text-sm font-medium leading-snug break-words text-gray-900">{unitsOf(item) === 1 && item.quantity !== '1' && `${item.quantity.replace('.', ',')} x `}{item.description}</span>
                  <span className="block text-xs text-gray-600">{item.inPackage ? 'Dans le forfait' : money(unitPrice(item))}{who.length > 1 && `, en ${who.length} parts`}</span>
                  {who.length > 0 && (
                    <span className="mt-1 flex flex-wrap gap-1">
                      <span className="sr-only">Pris par {list(who)}</span>
                      {who.map((c) => <span key={c} aria-hidden="true" className={`min-w-[1.5rem] rounded-full px-1.5 py-0.5 text-center text-xs font-bold ${c === active ? 'bg-brand-500 text-white' : 'bg-gray-300 text-gray-800'}`}>{c}</span>)}
                    </span>
                  )}
                </button>
              );
            }))}
          </div>
        </section>

        <div className="card !p-4 space-y-3">
          {left.units > 0 ? (
            <div className="space-y-2" data-testid="left">
              <p className="text-sm text-gray-900" role="status">Reste à donner : {left.units} article{left.units > 1 && 's'}, {money(left.cents)} avant {changed ? 'rabais, frais et taxes' : 'taxes'}.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" onClick={() => setTakers((t) => restTo(t, [active]))}>Le reste au client {active}</button>
                <button type="button" className="btn-secondary" onClick={() => setTakers((t) => restTo(t, everyone(customers)))}>{given ? 'Partager le reste entre tous' : 'Tout partager en parts égales'}</button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-gray-900" role="status" data-testid="total">
              Les {customers} additions font {money(total)}.{total !== bill.totalCents && ` L'addition était de ${money(bill.totalCents)} : les ${changed ? 'pourcentages et les taxes' : 'taxes'} s'arrondissent sur chacune.`}
            </p>
          )}
          {!left.units && idle > 0 && <p className="text-sm text-red-700" role="alert">Le client {idle} ne prend rien : donnez-lui un article, ou retirez un client.</p>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap gap-2">
            {supports.map((s, i) => <button key={s} type="button" disabled={busy || left.units > 0 || idle > 0} onClick={() => void issue(s)} className={`${i ? 'btn-secondary' : 'btn-primary'} disabled:opacity-50`}>{busy && !i ? 'Envoi en cours...' : ISSUE[s](customers)}</button>)}
          </div>
          <p className="text-xs text-gray-500">Une erreur ? Les additions se recollent, et un article passe de l&apos;une à l&apos;autre, tant qu&apos;elles ne sont pas payées.</p>
        </div>
      </div>
    </Layout>
  );
}
