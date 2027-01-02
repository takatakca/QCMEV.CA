/**
 * Deux tables qui se joignent, une personne qui paie pour d'autres, un article sur la mauvaise addition : on choisit l'autre
 * addition, puis on groupe tout, ou on touche ce qui change d'addition. Les totaux sont montrés avant, et rien ne se perd : les
 * additions changent ensemble, ou aucune ne change (règles : backend/src/transactions/group.ts).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { alreadyIssued } from '../../../components/AlreadyIssued';
import BillList from '../../../components/BillList';
import Layout from '../../../components/Layout';
import { getReceipt, getSettlement, getTransaction, groupBills, listOthers, markPrinted, moveItems, OtherBill, PrintedBill, SplitBill } from '../../../lib/api';
import { BillSum, parted, priceOf, sumOf, together } from '../../../lib/group';
import { printNext } from '../../../lib/print';
import { money, saleError } from '../../../lib/sales';
import { lastSalesList } from '../../../lib/session';
import { BillItem, unitPrice, unitsOf } from '../../../lib/split';

interface Bill { id: string; noTrans: string; tableNumber: string | null; totalCents: number; printedAt: string | null; sentAt: string | null; items: BillItem[] }

const tableOf = (b: { tableNumber: string | null }) => (b.tableNumber ? `Table ${b.tableNumber}` : 'Sans table');
const the = (b: { noTrans: string; tableNumber: string | null }) => `l'addition ${b.noTrans}${b.tableNumber ? ` (table ${b.tableNumber})` : ''}`;
const both = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names.at(-1)}` : names[0]);
/** Another screen closed, changed or grouped one of them meanwhile. */
const CHANGED = ['bill_closed', 'bill_replaced', 'bill_grouped'];

export default function MovePage() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const [found, setFound] = useState<{ bill: Bill; others: OtherBill[] } | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async (wanted: string) => {
    const [tx, state, others] = await Promise.all([getTransaction(wanted), getSettlement(wanted), listOthers(wanted)]);
    if (state.data.canClose && tx.data.documentKind === 'ADDITION') setFound({ bill: tx.data, others: others.data.bills });
    else await router.replace(`/transactions/${wanted}`); // closed, replaced or grouped already: its page says so
  }, [router]);
  useEffect(() => {
    if (id) load(id).catch(() => setMissing(true));
  }, [id, load]);

  if (id && found?.bill.id === id) return <MoveForm key={id} {...found} first={typeof router.query.avec === 'string' ? router.query.avec.split(',') : []} reload={() => load(id)} />;
  return <Layout><div className="flex items-center justify-center h-64 text-gray-500">{missing ? 'Transaction introuvable' : 'Chargement...'}</div></Layout>;
}

/** `first`: already chosen as the page opens. */
function MoveForm({ bill, others, first, reload }: { bill: Bill; others: OtherBill[]; first: string[]; reload: () => Promise<void> }) {
  const router = useRouter();
  const [picked, setPicked] = useState(first);
  const [adding, setAdding] = useState(false);
  const [going, setGoing] = useState<string[]>([]); // « item/unit », for each unit that goes
  const [moved, setMoved] = useState<{ count: number; to: string; key: string; bills: SplitBill[] } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const chosen = others.filter((o) => picked.includes(o.id));
  const to = chosen.length === 1 ? chosen[0] : null;
  const out = chosen.some((o) => o.given) || !!(bill.printedAt ?? bill.sentAt);
  const goes = (item: BillItem) => going.filter((unit) => unit.startsWith(`${item.id}/`)).length;
  const items = bill.items.filter((i) => !i.kind); // un rabais, des frais ou un forfait ne se touchent pas : ils suivent (lib/group.ts)
  const mine = { ...sumOf(bill.items), noTrans: bill.noTrans, tableNumber: bill.tableNumber };
  const everything = going.length === items.reduce((n, i) => n + unitsOf(i), 0);
  /** All of them as one: its total, and whose service charge it has. */
  const asOne = (into: typeof mine, taken: Array<typeof mine>) => {
    const service = (o: BillSum) => (o.servicePercent ? `${o.servicePercent.replace('.', ',')} %` : '');
    const note = taken.every((o) => service(o) === service(into)) ? ''
      : service(into) ? `Les frais de service de ${the(into)}, ${service(into)}, s'appliquent à tout.`
        : `Les frais de service de ${both(taken.filter(service).map(the))} ne suivent pas : ajoutez-les ensuite avec « Modifier », s'il y a lieu.`;
    return { total: money(together([into, ...taken]).totalCents), note: note && <p className="text-sm text-amber-800" data-testid="service">{note}</p> };
  };
  const grouped = asOne(mine, chosen);
  const { moved: gone, left: stays } = parted(bill.items, goes);
  const after = to && { from: priceOf(stays), to: priceOf(to, gone.byTax) };
  const cannot = after?.from.problem ? `Le rabais de l'addition ${bill.noTrans} dépasserait ce qui y reste : modifiez-le d'abord.`
    : after?.to.problem ? `L'addition ${to!.noTrans} a un rabais en dollars, et ces articles n'ont pas la même taxe que les siens : mettez-le d'abord en pourcentage.` : '';

  const send = async <T extends { id: string }>(request: () => Promise<{ data: T }>, then: (answer: T) => unknown) => {
    setBusy(true);
    setError('');
    try {
      await then((await request()).data);
    } catch (err: any) {
      const issued = alreadyIssued(err);
      if (issued) await router.push(`/transactions/${issued.id}`); // the answer of an earlier one was lost: this is what it did
      else {
        setError(CHANGED.includes(err.response?.data?.error) ? 'Une de ces additions vient de changer depuis un autre écran : rien n’est parti. Choisissez de nouveau.' : saleError(err));
        if (err.response?.status === 409) await reload().catch(() => undefined);
      }
    } finally {
      setBusy(false);
    }
  };
  const group = (into: string, taken: string[]) => send(() => groupBills(into, taken), (one) => {
    if (one.printFormat === 'PAP' || one.printFormat === 'PEL') printNext(one.id);
    return router.push(`/transactions/${one.id}`);
  });
  const move = (target: OtherBill) => send(() => moveItems(bill.id, target.id, items.filter(goes).map((i) => ({ id: i.id, units: goes(i) }))), (left) => {
    printNext(left.id);
    setMoved({ count: going.length, to: tableOf(target), key: left.id, bills: left.bills });
  });

  /** What to print of the two, noted one by one: the server refuses a second original. */
  const take = useCallback(async (again?: string[]) => {
    const wanted = (moved?.bills ?? []).filter((b) => (again ? again.includes(b.id) : b.toPrint));
    const sheets = await Promise.all(wanted.map(async ({ id }): Promise<PrintedBill> => ({ id, receipt: (await getReceipt(id)).data })));
    const printed: PrintedBill[] = [];
    for (const sheet of sheets) {
      const noted = await markPrinted(sheet.id, !!again).catch((err) => { if (err.response?.data?.error !== 'already_printed') throw err; }); // from another screen
      if (noted) printed.push(sheet);
    }
    return printed;
  }, [moved]);
  const printed = useCallback((ids: string[]) => setMoved((m) => m && { ...m, bills: m.bills.map((b) => (ids.includes(b.id) ? { ...b, toPrint: false, given: true } : b)) }), []);

  const title = useRef<HTMLHeadingElement>(null);
  const isDone = !!moved;
  useEffect(() => { if (isDone) title.current?.focus(); }, [isDone]); // the button that was pressed is gone

  if (moved) {
    return (
      <Layout>
        <div className="max-w-3xl mx-auto space-y-4">
          <Link href={lastSalesList()} className="inline-block text-sm text-brand-700 hover:underline">← Retour aux transactions</Link>
          <h2 ref={title} tabIndex={-1} className="text-xl sm:text-2xl font-bold text-gray-900 focus:outline-none">Articles déplacés</h2>
          <p role="status" className="text-sm text-gray-700" data-testid="moved">
            {moved.bills.some((b) => b.refused) ? 'Le MEV-WEB en a refusé une partie : refaites-la.' : `${moved.count} article${moved.count > 1 ? 's sont passés' : ' est passé'} : ${tableOf(bill).toLowerCase()} → ${moved.to.toLowerCase()}.`}
          </p>
          <BillList bills={moved.bills} name={tableOf} label="Les deux additions" printKey={moved.key} take={take} onPrinted={printed} />
        </div>
      </Layout>
    );
  }

  const listed = adding || !chosen.length ? others : chosen;
  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-4">
        <Link href={`/transactions/${bill.id}`} className="inline-block text-sm text-brand-700 hover:underline">← Retour à l&apos;addition</Link>
        <h2 className="text-xl sm:text-2xl font-bold text-gray-900">Déplacer ou grouper : addition {bill.noTrans}{bill.tableNumber && ` · table ${bill.tableNumber}`}</h2>

        <section className="card !p-4 space-y-3" aria-labelledby="with">
          <h3 id="with" className="font-semibold text-gray-900">{others.length ? 'Avec quelle addition ?' : "Aucune autre addition n'est ouverte."}</h3>
          {others.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="group" aria-labelledby="with">
              {listed.map((o) => (
                <button key={o.id} type="button" aria-pressed={picked.includes(o.id)} disabled={busy} data-testid="other"
                        onClick={() => { setPicked((p) => (p.includes(o.id) ? p.filter((x) => x !== o.id) : [...p, o.id])); setAdding(false); }}
                        className={`min-h-[3.25rem] rounded-lg border px-3 py-2 text-left ${picked.includes(o.id) ? 'border-brand-500 bg-brand-50' : 'border-gray-300 bg-white hover:border-brand-500'}`}>
                  <span className="block text-sm font-medium text-gray-900">{tableOf(o)}</span>
                  <span className="block text-xs text-gray-600 tabular-nums">Addition {o.noTrans} · {money(o.totalCents)}</span>
                </button>
              ))}
            </div>
          )}
          {listed.length < others.length && <button type="button" className="text-sm text-brand-700 underline" onClick={() => setAdding(true)}>Ajouter une autre addition</button>}
          {chosen.length > 0 && out && <p className="text-sm text-amber-800" data-testid="given">Un client a déjà une de ces additions : reprenez-la, elle sera remplacée.</p>}
        </section>

        {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{error}</div>}

        {chosen.length > 0 && (
          <section className="card !p-4 space-y-3" aria-labelledby="group">
            <h3 id="group" className="font-semibold text-gray-900">Tout sur une seule addition</h3>
            <p className="text-sm text-gray-700" data-testid="together">L&apos;addition {bill.noTrans} prend tout ce qui est sur {both(chosen.map(the))}{bill.tableNumber && `, et reste à la table ${bill.tableNumber}`}. Total : {grouped.total}.</p>
            {grouped.note}
            <button type="button" className={`${going.length && to ? 'btn-secondary' : 'btn-primary'} disabled:opacity-50`} disabled={busy} onClick={() => void group(bill.id, chosen.map((o) => o.id))}>{busy ? 'Envoi en cours...' : `Grouper les ${chosen.length + 1} additions`}</button>
          </section>
        )}

        {to && (
          <section className="card !p-4 space-y-3" aria-labelledby="move">
            <h3 id="move" className="font-semibold text-gray-900">Ou seulement quelques articles</h3>
            <p className="text-sm text-gray-700">
              Touchez ce qui passe à {the(to)}.{' '}
              <Link href={`/transactions/${to.id}/move?avec=${bill.id}`} className="text-brand-700 underline">Dans l&apos;autre sens</Link>
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="group" aria-labelledby="move">
              {items.flatMap((item) => Array.from({ length: unitsOf(item) }, (_, n) => {
                const unit = `${item.id}/${n}`;
                const yes = going.includes(unit);
                return (
                  <button key={unit} type="button" aria-pressed={yes} disabled={busy} data-testid="unit" onClick={() => setGoing((g) => (yes ? g.filter((x) => x !== unit) : [...g, unit]))}
                          className={`min-h-[3.25rem] rounded-lg border px-3 py-2 text-left ${yes ? 'border-brand-500 bg-brand-50' : 'border-gray-300 bg-white hover:border-brand-500'}`}>
                    <span className="block text-sm font-medium leading-snug break-words text-gray-900">{unitsOf(item) === 1 && item.quantity !== '1' && `${item.quantity.replace('.', ',')} x `}{item.description}</span>
                    <span className="block text-xs text-gray-600 tabular-nums">{item.inPackage ? 'Dans le forfait' : money(unitPrice(item))}{yes && ` → ${tableOf(to).toLowerCase()}`}</span>
                  </button>
                );
              }))}
            </div>
            {going.length > 0 && !everything && (cannot ? <p role="alert" className="text-sm text-red-700" data-testid="cannot">{cannot}</p> : (
              <p role="status" className="text-sm text-gray-900" data-testid="after">
                Après : addition {bill.noTrans}, {money(after!.from.totalCents)} ; addition {to.noTrans}, {money(after!.to.totalCents)}.
              </p>
            ))}
            {everything && <p role="status" className="text-sm text-gray-900" data-testid="after">Tout part : il reste une seule addition, {tableOf(to).toLowerCase()}, de {asOne(to, [mine]).total}.</p>}
            {everything && asOne(to, [mine]).note}
            <button type="button" className={`${going.length ? 'btn-primary' : 'btn-secondary'} disabled:opacity-50`} disabled={busy || !going.length || (!everything && !!cannot)} onClick={() => void (everything ? group(to.id, [bill.id]) : move(to))}>
              {everything ? 'Tout déplacer' : going.length > 1 ? `Déplacer ${going.length} articles` : 'Déplacer 1 article'}
            </button>
          </section>
        )}
      </div>
    </Layout>
  );
}
