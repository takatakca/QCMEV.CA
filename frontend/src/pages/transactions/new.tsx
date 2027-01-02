/**
 * Nouvelle transaction : service, articles, paiement, document et support. Un document sur papier s'imprime dès qu'il est émis
 * (lib/print.ts) ; un document électronique s'affiche. L'appareil, le service et le support choisis sont gardés par ce
 * navigateur. Aux tables, la commande est enregistrée et transmise quand elle est prise, sans imprimer ; l'addition s'imprime
 * à la fin (CloseBill.tsx). Le même formulaire, rempli, sert à ajouter à une addition encore ouverte ([id]/revise.tsx), et à
 * corriger une facture déjà payée ([id]/correct.tsx) : une note de crédit, puis la bonne facture.
 */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import AlreadyIssued, { alreadyIssued, IssuedSale } from '../../components/AlreadyIssued';
import CashDue, { changeOf } from '../../components/CashDue';
import ContractFields from '../../components/ContractFields';
import { THAT } from '../../components/CloseBill';
import EndEntry from '../../components/EndEntry';
import Layout from '../../components/Layout';
import MenuPicker from '../../components/MenuPicker';
import PriceChanges, { PROBLEM } from '../../components/PriceChanges';
import { keepEntry, keptEntry } from '../../lib/entry';
import { asAlcohol, isAlcohol, looksAlcoholic, MenuItem, renamed, withItem } from '../../lib/menu';
import { contractName, enteredSale, freeItems, isTyped, lineProblem, priceSale, PriceChanges as Whole, SaleLine as LineItem, StoredLine } from '../../lib/price-changes';
import { correctSale, createTransaction, getMenu, listDevices, listOpenBills, OpenBill, paymentName, reviseBill } from '../../lib/api';
import { printNext, remember, remembered, usualSupport } from '../../lib/print';
import { DESCRIPTION, money, roundCash, saleError } from '../../lib/sales';
import { isManager, useUser } from '../../lib/session';

/** An addition, an estimate or a quote to revise, or a receipt to correct, as GET /api/transactions/:id returns it. */
export interface Bill {
  id: string; noTrans: string; documentKind: string; deviceId: string; serviceType: string | null; printFormat: string; tableNumber: string | null; numberOfCovers: number | null;
  paymentMode: string; tipCents: number | null;
  /** What the customer has paid and not been given back yet, without the tip. */
  left: { totalCents: number } | null;
  items: StoredLine[];
}
const EMPTY: LineItem = { description: '', quantity: 1, unitPrice: 0, taxCode: 'FP' };

/** `adding` to a bill: what it says, then what was typed as a new sale for the same table (« saisie »), or an empty line. */
function firstSale(bill?: Bill, adding?: string): Whole & { items: LineItem[] } {
  if (!bill) return { items: [EMPTY] };
  const sale = enteredSale(bill.items);
  if (!adding) return sale;
  const typed = adding === 'saisie' ? keptEntry<Whole & { items: LineItem[] }>() : null;
  const more = (typed?.items ?? []).filter(isTyped);
  return { items: [...sale.items, ...(more.length ? more : [EMPTY])], discount: sale.discount ?? typed?.discount, service: sale.service ?? typed?.service };
}

/** S : une boisson alcoolique, dont le prix comprend la taxe spécifique. */
const TAX_CODES = [
  { value: 'FP',  label: 'TPS+TVQ' },
  { value: 'FPS', label: 'Alcool, TPS+TVQ' },
  { value: 'F',   label: 'TPS seule' },
  { value: 'P',   label: 'TVQ seule' },
  { value: 'PS',  label: 'Alcool, TVQ seule' },
  { value: '',    label: 'Sans taxe' },
];

const PAYMENT_MODES = [
  { value: 'CASH',         label: 'Comptant' },
  { value: 'CREDIT_CARD',  label: 'Carte de crédit' },
  { value: 'DEBIT_CARD',   label: 'Carte de débit' },
  { value: 'CHEQUE',       label: 'Chèque' },
  { value: 'MIXED',        label: 'Paiement mixte' },
  { value: 'GIFT_CARD',    label: 'Carte-cadeau' },
  { value: 'OTHER',        label: 'Autre' },
];
/** modPai AUC: nothing is paid on an addition, an estimate or a quote, nor on a free receipt. */
const NO_PAYMENT = 'AUC';

const SUPPORTS = [
  { value: 'PAP', label: 'Papier' },
  { value: 'ELE', label: 'Électronique' },
  { value: 'PEL', label: 'Papier et électronique' },
];
/** Before the payment only: whoever pays is always given the invoice, and asking whether they want it is not enough. */
const NOT_YET = { value: 'NON', label: 'Pas encore imprimée' };

const SERVICES = [['CMP', 'Au comptoir'], ['TBL', 'Aux tables'], ['LVR', "Livraison par l'exploitant"], ['LVT', 'Plateforme numérique']] as const;

// 16 px on a phone: below that, iOS zooms into the field.
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 bg-white';
const small = 'w-full h-11 sm:h-auto border border-gray-300 rounded px-2 sm:py-1.5 text-base sm:text-sm bg-white';
const label = 'block text-sm font-medium text-gray-700 mb-1';

export default function NewTransactionPage({ bill, adding }: { bill?: Bill; adding?: string }) {
  const router  = useRouter();
  const [devices, setDevices] = useState<any[]>([]);
  const [deviceId, setDeviceId] = useState(bill?.deviceId ?? '');
  const [first] = useState(() => firstSale(bill, adding));
  const [items, setItems] = useState<LineItem[]>(first.items);
  const [whole, setWhole] = useState<Whole>({ discount: first.discount, service: first.service });
  const [paymentMode, setPaymentMode] = useState((bill && paymentName(bill.paymentMode)) ?? 'CASH');
  const [documentKind, setDocumentKind] = useState(bill?.documentKind ?? 'RECEIPT');
  const [serviceType, setServiceType] = useState(bill?.serviceType ?? 'CMP');
  const [printFormat, setPrintFormat] = useState(bill?.documentKind === 'RECEIPT' && bill.printFormat === 'NON' ? usualSupport() : bill?.printFormat ?? 'PAP');
  const [training, setTraining] = useState(false);
  const [tableNumber, setTableNumber] = useState(bill?.tableNumber ?? '');
  const [covers, setCovers] = useState(bill?.numberOfCovers ? String(bill.numberOfCovers) : '');
  const [tips, setTips]     = useState(bill?.tipCents ? String(bill.tipCents / 100) : '');
  const [customerName, setCustomerName] = useState('');
  const [received, setReceived] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');
  const [issued, setIssued] = useState<IssuedSale | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const problem = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error || issued) problem.current?.scrollIntoView({ block: 'center' }); }, [error, issued]); // the button may be far from it on a phone

  const atTable = serviceType === 'TBL';
  const issueAs = (kind: string) => {
    setDocumentKind(kind);
    if (kind === 'RECEIPT' && printFormat === 'NON') setPrintFormat(usualSupport());
  };
  /** At a table, the order is recorded first and paid at the end. Elsewhere, the customer pays at once. */
  const serve = (service: string) => {
    setServiceType(service);
    if (bill) return;
    if (service === 'TBL' && documentKind === 'RECEIPT') {
      setDocumentKind('ADDITION');
      setPrintFormat('NON');
    } else if (service !== 'TBL' && documentKind === 'ADDITION' && printFormat === 'NON') issueAs('RECEIPT');
  };

  useEffect(() => {
    if (bill) return; // its device, its service and its support
    setPrintFormat(usualSupport());
    if (SERVICES.some(([s]) => s === remembered('service'))) serve(remembered('service'));
    listDevices().then((r) => {
      const active = (r.data ?? []).filter((d: { isActive: boolean }) => d.isActive);
      setDevices(active);
      const mine = active.find((d: { id: string }) => d.id === remembered('device')) ?? active[0];
      if (mine) setDeviceId(mine.id);
    }).catch(() => setError('Impossible de charger les appareils'));
  }, [bill]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the page opens

  /** The additions already open at this table: the order is added to one of them, not billed apart. */
  const [already, setAlready] = useState<OpenBill[]>([]);
  useEffect(() => {
    const table = tableNumber.trim();
    setAlready([]);
    if (bill || !atTable || !table) return;
    let current = true;
    const typing = setTimeout(() => { listOpenBills(table).then((r) => { if (current) setAlready(r.data.bills.filter((b) => b.documentKind === 'ADDITION')); }).catch(() => undefined); }, 300);
    return () => { current = false; clearTimeout(typing); };
  }, [bill, atTable, tableNumber]);

  // An entry left aside comes back with the page (lib/entry.ts). Not a bill being changed: until the new version is issued, it stands.
  const entered = useRef(false);
  const [resumed, setResumed] = useState(false);
  useEffect(() => {
    const kept = bill ? null : keptEntry<Whole & { items: LineItem[]; documentKind: string; serviceType: string; tableNumber: string; covers: string; tips: string; training: boolean; printFormat?: string }>();
    if (kept) {
      setItems(kept.items);
      setWhole({ discount: kept.discount, service: kept.service });
      setDocumentKind(kept.documentKind);
      setServiceType(kept.serviceType);
      setTableNumber(kept.tableNumber);
      setCovers(kept.covers);
      setTips(kept.tips);
      setTraining(kept.training);
      if (kept.printFormat) setPrintFormat(kept.printFormat);
      setResumed(true);
    }
  }, [bill]);
  useEffect(() => {
    if (bill) return;
    if (items.some(isTyped)) {
      entered.current = true;
      keepEntry({ items, ...whole, documentKind, serviceType, tableNumber, covers, tips, training, printFormat });
    } else if (entered.current) keepEntry(null); // emptied by hand; an empty page that has just opened erases nothing
  }, [bill, items, whole, documentKind, serviceType, tableNumber, covers, tips, training, printFormat]);

  // The menu, when the restaurant has one: its items are chosen above the lines. Without it, a waiter who adds to an order types at once.
  const user = useUser();
  const [menu, setMenu] = useState<MenuItem[] | null>(null);
  useEffect(() => { getMenu().then((r) => setMenu(r.data.items), () => setMenu([])); }, []);
  const toType = useRef<HTMLInputElement | null>(null);
  useEffect(() => { if (adding && menu && !menu.length) toType.current?.focus(); }, [adding, menu]);

  const wording = (item: LineItem) => DESCRIPTION[lineProblem(item) ?? ''] ?? '';
  const addItem = () => setItems([...items, EMPTY]);
  const removeItem = (idx: number) => setItems(items.filter((_, i) => i !== idx));
  const changeItem = (idx: number, change: Partial<LineItem>) => setItems(items.map((item, i) => i === idx ? { ...item, ...change } : item));
  const updateItem = (idx: number, key: keyof LineItem, value: any) => changeItem(idx, { [key]: value });

  const preview = priceSale(items, whole, Number(tips || 0));
  useEffect(() => { if (!preview.problem) setError((said) => (Object.values(PROBLEM).includes(said) ? '' : said)); }, [preview.problem]); // put right since
  const unpaid = documentKind !== 'RECEIPT';
  const wrong = bill && !unpaid ? bill : null; // a receipt to correct
  const shownTotal = unpaid ? preview.subtotalCents + preview.tpsCents + preview.tvqCents : preview.totalCents; // no tip before the payment
  const free = !unpaid && preview.subtotalCents === 0 && items.some((i) => i.description.trim());
  const onPaper = printFormat === 'PAP' || printFormat === 'PEL';
  const cash = !unpaid && !wrong && paymentMode === 'CASH' && shownTotal > 0;
  const gratis = freeItems(items);
  const paid = (cents: number, inCash: boolean) => (inCash ? roundCash(cents) : cents);
  const owed = wrong ? paid(shownTotal, paymentMode === 'CASH') - paid(wrong.left?.totalCents ?? 0, wrong.paymentMode === 'ARG') - paid(wrong.tipCents ?? 0, wrong.paymentMode === 'ARG') : 0;
  const order = documentKind === 'ADDITION' && printFormat === 'NON'; // recorded and sent, not yet for the customer

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!deviceId) { setError('Veuillez sélectionner un appareil'); return; }
    if (preview.problem) { setError(PROBLEM[preview.problem]); return; }
    setLoading(true);
    setError('');
    setIssued(null);
    try {
      const sale = {
        deviceId,
        items: items.filter(isTyped).map((i) => ({
          ...i,
          quantity:  Number(i.quantity),
          unitPrice: Number(i.unitPrice),
        })),
        ...whole,
        paymentMode: unpaid || free ? NO_PAYMENT : paymentMode,
        documentKind,
        serviceType,
        printFormat,
        training,
        tableNumber:    (atTable && tableNumber.trim()) || undefined,
        numberOfCovers: atTable && covers ? Number(covers) : undefined,
        tipsAmount:     tips && !unpaid ? Number(tips) : undefined,
      };
      const res = await (wrong ? correctSale(wrong.id, { ...sale, customerName }) : bill ? reviseBill(bill.id, sale) : createTransaction(sale));
      if (!bill) {
        remember('device', deviceId);
        remember('service', serviceType);
      }
      if (!bill || adding === 'saisie') keepEntry(null);
      if (printFormat !== 'NON') remember('support', printFormat);
      const first = (wrong && res.data.creditNote?.id) ?? res.data.id; // the credit note, then the right receipt
      if (onPaper) printNext(first);
      const change = cash ? changeOf(shownTotal, received) : 0;
      await router.push(`/transactions/${first}${first !== res.data.id ? `?next=${res.data.id}` : change ? `?rendu=${change}` : ''}`);
    } catch (err: any) {
      const sale = alreadyIssued(err);
      if (sale) setIssued(sale);
      else setError(saleError(err));
    } finally {
      setLoading(false);
    }
  };

  /** One label per field: read aloud on every line, shown on every line on a phone and once above the columns elsewhere. */
  const itemLabel = (idx: number, name: string, text: string) => <label htmlFor={`item-${idx}-${name}`} className={`block text-xs text-gray-500 mb-1 ${idx > 0 ? 'sm:sr-only' : ''}`}>{text}</label>;

  const issue = (
    <button type="submit" form="new-sale" disabled={loading} className="btn-primary flex-1 disabled:opacity-50">
      {loading ? 'Envoi en cours...' : order ? '✅ Enregistrer la commande' : onPaper ? '✅ Émettre et imprimer' : '✅ Émettre la transaction'}
    </button>
  );
  /** On a phone: the total and the button, always in sight. */
  const bar = (
    <div className="sm:hidden flex items-center gap-3 border-t border-gray-200 bg-white px-4 py-3 pr-16" data-testid="issue-bar">
      <span className="font-bold whitespace-nowrap">{money(shownTotal)}</span>
      {issue}
    </div>
  );

  return (
    <Layout footer={bar}>
      <div className="max-w-2xl mx-auto">
        <h2 className="text-2xl font-bold text-gray-900 mb-4 sm:mb-6">{wrong ? `Corriger la facture ${wrong.noTrans}` : bill ? `Modifier ${THAT[bill.documentKind]} ${bill.noTrans}` : 'Nouvelle transaction'}</h2>
        {bill && (
          <p className="text-sm text-gray-600 mb-4">
            {wrong ? `Écrivez la facture comme elle aurait dû être. La facture ${wrong.noTrans} sera remboursée par une note de crédit, puis remplacée par celle-ci : les deux se remettent au client.`
              : order ? "La commande au complet sera enregistrée de nouveau. L'addition s'imprime à la fin."
                : 'Une nouvelle version sera émise, à remettre au client à la place de celle-ci.'}
          </p>
        )}
        {resumed && <p role="status" className="bg-brand-50 border border-brand-100 rounded-lg p-3 text-sm text-brand-900 mb-4">Saisie reprise là où elle avait été laissée. Terminez-la, ou annulez-la au bas de la page.</p>}

        <form id="new-sale" ref={form} onSubmit={handleSubmit} className="space-y-4 sm:space-y-6">
          {/* Device, service, table */}
          <div className="card !p-4 sm:!p-6 grid sm:grid-cols-2 gap-4">
            {!bill && (
              <div>
                <label htmlFor="device" className={label}>Appareil</label>
                <select id="device" value={deviceId} onChange={(e) => setDeviceId(e.target.value)} className={field}>
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.serialNumber})</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label htmlFor="serviceType" className={label}>Service</label>
              <select id="serviceType" value={serviceType} onChange={(e) => serve(e.target.value)} className={field}>
                {SERVICES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </div>
            {atTable && (
              <div className="sm:col-span-2 grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="table" className={label}>N° de table</label>
                  <input id="table" value={tableNumber} onChange={(e) => setTableNumber(e.target.value)} maxLength={10} className={field} />
                </div>
                <div>
                  <label htmlFor="covers" className={label}>Nbre de couverts</label>
                  <input id="covers" type="number" inputMode="numeric" min="0" max="1000" value={covers} onChange={(e) => setCovers(e.target.value)} className={field} />
                </div>
              </div>
            )}
            {already.map((b) => (
              <div key={b.id} role="status" className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 bg-brand-50 border border-brand-100 rounded-lg p-3 text-sm text-brand-900" data-testid="already-open">
                <p>La table {b.tableNumber} a déjà l&apos;addition {b.noTrans}, de {money(b.totalCents)}.</p>
                <Link href={`/transactions/${b.id}/revise?ajout=saisie`} className="btn-secondary">Ajouter à cette addition</Link>
              </div>
            ))}
          </div>

          {!!menu?.length && <MenuPicker menu={menu} lines={items} onPick={(item) => setItems((lines) => withItem(lines, item))} />}
          {menu?.length === 0 && isManager(user) && !user?.operatorClosed && (
            <p className="text-sm text-gray-600" data-testid="no-menu">Choisissez vos articles d&apos;un geste au lieu de les écrire : <Link href="/menu" className="text-brand-700 underline">créez votre menu</Link>.</p>
          )}

          {/* Items */}
          <div className="card !p-4 sm:!p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-semibold text-gray-900">Articles</h3>
              <button type="button" onClick={addItem} className="btn-secondary text-sm">
                + Ajouter
              </button>
            </div>

            <div className="space-y-4 sm:space-y-3">
              {items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-end border-b border-gray-100 pb-4 last:border-0 last:pb-0 sm:border-0 sm:pb-0" data-testid="item">
                  <div className={items.length > 1 ? 'col-span-10 sm:col-span-4' : 'col-span-12 sm:col-span-4'}>
                    {itemLabel(idx, 'description', 'Description')}
                    <input
                      id={`item-${idx}-description`}
                      value={item.description}
                      onChange={(e) => changeItem(idx, renamed(menu ?? [], item, e.target.value))}
                      readOnly={!!item.contract}
                      placeholder="Article"
                      maxLength={100}
                      className={small}
                      required={isTyped(item) || !items.some(isTyped)}
                      aria-invalid={!!wording(item)}
                      aria-describedby={wording(item) ? `item-${idx}-wording` : undefined}
                      ref={(input) => { input?.setCustomValidity(wording(item)); if (!isTyped(item)) toType.current = input; }}
                    />
                    {wording(item) && <p id={`item-${idx}-wording`} role="alert" className="mt-1 text-xs text-red-700">{wording(item)}</p>}
                  </div>
                  <div className="order-2 sm:order-none col-span-3 sm:col-span-2">
                    {itemLabel(idx, 'quantity', 'Qté')}
                    <input
                      id={`item-${idx}-quantity`}
                      type="number" inputMode="decimal" min="0.001" step="0.001"
                      value={item.quantity}
                      onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                      readOnly={!!item.contract}
                      className={small}
                    />
                  </div>
                  <div className="order-2 sm:order-none col-span-4 sm:col-span-2">
                    {itemLabel(idx, 'price', 'Prix unit.')}
                    <input
                      id={`item-${idx}-price`}
                      type="number" inputMode="decimal" min="0" step="0.01"
                      value={item.unitPrice}
                      onChange={(e) => updateItem(idx, 'unitPrice', e.target.value)}
                      onFocus={(e) => e.target.select()}
                      className={small}
                    />
                  </div>
                  <div className="order-2 sm:order-none col-span-5 sm:col-span-3">
                    {itemLabel(idx, 'tax', 'Taxe')}
                    <select
                      id={`item-${idx}-tax`}
                      value={`${item.taxCode}${item.alcohol ? 'S' : ''}`}
                      onChange={(e) => changeItem(idx, { taxCode: e.target.value.replace('S', ''), alcohol: isAlcohol(e.target.value) || undefined })}
                      className={small}
                    >
                      {TAX_CODES.map((t) => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </select>
                  </div>
                  {items.length > 1 && (
                    <div className="order-1 sm:order-none col-span-2 sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        aria-label={`Retirer l'article ${idx + 1}`}
                        className="h-10 w-10 sm:h-8 sm:w-8 rounded-lg text-red-600 hover:bg-red-50 text-xl leading-none"
                      >×</button>
                    </div>
                  )}
                  {!item.alcohol && !item.contract && looksAlcoholic(item.description) && (
                    <button type="button" onClick={() => { const { tax: taxCode, alcohol } = asAlcohol(item.taxCode); changeItem(idx, { taxCode, alcohol }); }} aria-label={`C'est une boisson alcoolique (${item.description})`} className="order-3 sm:order-none col-span-12 justify-self-start text-sm text-amber-800 underline">C&apos;est une boisson alcoolique</button>
                  )}
                  {item.contract && (
                    <div className="order-3 sm:order-none col-span-12">
                      <ContractFields at={idx} contract={item.contract} onChange={(contract) => changeItem(idx, { contract, description: contractName(contract) })} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <PriceChanges items={items} whole={whole} problem={preview.problem} onItems={setItems} onWhole={setWhole} />

          {/* Payment + extras */}
          <div className="card !p-4 sm:!p-6 grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="payment" className={label}>Mode de paiement</label>
              {unpaid ? (
                <select id="payment" disabled className={`${field} bg-gray-50 text-gray-500`}><option>Aucun paiement encore</option></select>
              ) : (
                <select id="payment" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)} className={field}>
                  {PAYMENT_MODES.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </select>
              )}
              {free && <p className="mt-1 text-xs text-gray-500">Total de 0 $ : transmis comme « Aucun paiement ».</p>}
            </div>
            {!unpaid && (
              <div>
                <label htmlFor="tip" className={label}>Pourboire ($)</label>
                <input
                  id="tip"
                  type="number" inputMode="decimal" min="0" step="0.01"
                  value={tips}
                  onChange={(e) => setTips(e.target.value)}
                  placeholder="0.00"
                  className={field}
                />
              </div>
            )}
            {wrong && (
              <div>
                <label htmlFor="customer" className={label}>Nom du client, pour la note de crédit</label>
                <input id="customer" value={customerName} onChange={(e) => setCustomerName(e.target.value)} required={printFormat === 'ELE'} maxLength={100} autoComplete="off" className={field} />
              </div>
            )}
          </div>

          {/* Document (SW-76: type of transaction, print medium, training mode) */}
          <div className="card !p-4 sm:!p-6 grid sm:grid-cols-2 gap-4">
            {!bill && (
              <div>
                <label htmlFor="documentKind" className={label}>Document</label>
                <select id="documentKind" value={documentKind} onChange={(e) => issueAs(e.target.value)} className={field}>
                  <option value="RECEIPT">Reçu de fermeture (paiement reçu)</option>
                  <option value="ADDITION">Addition (avant paiement)</option>
                  <option value="ESTIMATE">Estimation</option>
                  <option value="QUOTE">Soumission</option>
                </select>
              </div>
            )}
            <div>
              <label htmlFor="printFormat" className={label}>Support de la facture</label>
              <select id="printFormat" value={printFormat} onChange={(e) => setPrintFormat(e.target.value)} className={field}>
                {(unpaid ? [NOT_YET, ...SUPPORTS] : SUPPORTS).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              {order && <p className="mt-1 text-xs text-gray-500">La commande est transmise maintenant ; l&apos;addition s&apos;imprime à la fin du repas.</p>}
            </div>
            {!bill && (
              <div className="flex items-end">
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700 py-2">
                  <input id="training" type="checkbox" checked={training} onChange={(e) => setTraining(e.target.checked)} />
                  Mode formation (document sans valeur)
                </label>
              </div>
            )}
          </div>

          {/* Totals */}
          <div className="card !p-4 sm:!p-6">
            <dl className="space-y-1 text-sm" data-testid="preview">
              {preview.changes.map((c, i) => (
                <div key={i} className="flex justify-between gap-4">
                  <dt className="text-gray-700 min-w-0 break-words">{c.description}</dt>
                  <dd className="whitespace-nowrap">{money(c.cents)}</dd>
                </div>
              ))}
              {([['Sous-total', preview.subtotalCents], ['TPS (5 %)', preview.tpsCents], ['TVQ (9,975 %)', preview.tvqCents]] as const).map(([name, cents]) => (
                <div key={name} className="flex justify-between">
                  <dt className="text-gray-500">{name}</dt>
                  <dd>{money(cents)}</dd>
                </div>
              ))}
              {Number(tips) > 0 && !unpaid && (
                <div className="flex justify-between">
                  <dt className="text-gray-500">Pourboire</dt>
                  <dd>{money(Math.round(Number(tips) * 100))}</dd>
                </div>
              )}
              <div className="flex justify-between font-bold text-base border-t border-gray-200 pt-2 mt-2">
                <dt>Total</dt>
                <dd>{money(shownTotal)}</dd>
              </div>
              {wrong && owed !== 0 && (
                <div className="flex justify-between font-medium text-amber-800" data-testid="owed">
                  <dt>{owed < 0 ? 'À rendre au client' : 'À recevoir du client'}</dt>
                  <dd>{money(Math.abs(owed))}</dd>
                </div>
              )}
            </dl>
            {!!gratis.length && <p className="mt-3 text-sm text-gray-600" data-testid="free">À 0 $, donc « Gratuit » sur la facture : {gratis.join(', ')}.</p>}
            {cash && <div className="mt-4"><CashDue totalCents={shownTotal} received={received} onReceived={setReceived} /></div>}
          </div>

          {error && (
            <div ref={problem} role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
              {error}
            </div>
          )}
          {issued && <div ref={problem}><AlreadyIssued sale={issued} busy={loading} onSend={bill ? undefined : () => form.current?.requestSubmit()} /></div>}

          <div className="hidden sm:flex">{issue}</div>
          {bill ? <Link href={`/transactions/${bill.id}`} className="btn-secondary inline-block">Ne rien changer</Link> : (
            <EndEntry
              entry={{ deviceId, ...(preview.problem ? { items: items.map((i) => ({ ...i, discount: undefined })) } : { items, ...whole }), serviceType, tableNumber: (atTable && tableNumber.trim()) || undefined, numberOfCovers: atTable && covers ? Number(covers) : undefined, training }}
              receipt={!unpaid}
              busy={loading}
              onEnded={() => keepEntry(null)}
            />
          )}
        </form>
      </div>
    </Layout>
  );
}
