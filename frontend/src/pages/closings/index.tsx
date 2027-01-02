/**
 * Fermer la caisse : ce que la caisse a vendu depuis la dernière fermeture, l'argent compté, puis l'écart. Un caissier compte avant
 * de savoir combien il devrait y avoir ; un gérant le voit tout de suite, et toutes les fermetures précédentes.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import DrawerForm, { LOCALE } from '../../components/DrawerForm';
import Layout from '../../components/Layout';
import { closeRegister, ClosingRow, DrawerCount, getShift, listClosings, listDevices, Shift } from '../../lib/api';
import { MessageKey, useI18n } from '../../lib/i18n';
import { showMoment } from '../../lib/mev-status';
import { remembered } from '../../lib/print';
import { money } from '../../lib/sales';
import { errorKey, isManager, useUser } from '../../lib/session';

export default function ClosingsPage() {
  const router = useRouter();
  const { t, lang } = useI18n();
  const me = useUser();
  const [devices, setDevices] = useState<Array<{ id: string; name: string; serialNumber: string }> | null>(null);
  const [deviceId, setDeviceId] = useState('');
  const [shift, setShift] = useState<Shift | null>(null);
  const [past, setPast] = useState<{ total: number; page: number; items: ClosingRow[] } | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = (cents: number) => money(cents, LOCALE[lang]);

  const readPast = useCallback((page: number) => listClosings(page).then(({ data }) => setPast((p) => ({ total: data.total, page, items: page === 1 ? data.items : [...(p?.items ?? []), ...data.items] }))), []);
  useEffect(() => {
    const failed = (err: unknown) => setError(errorKey(err));
    readPast(1).catch(failed);
    listDevices().then((r) => {
      const active = (r.data ?? []).filter((d: { isActive: boolean }) => d.isActive);
      setDevices(active);
      setDeviceId((active.find((d: { id: string }) => d.id === remembered('device')) ?? active[0])?.id ?? '');
    }).catch(failed);
  }, [readPast]);
  useEffect(() => {
    if (!deviceId) return;
    let current = true; // the answer for a register that is no longer chosen is dropped
    setShift(null);
    getShift(deviceId).then((r) => { if (current) setShift(r.data); }).catch((err) => { if (current) setError(errorKey(err)); });
    return () => { current = false; };
  }, [deviceId]);

  const close = async (count: DrawerCount) => {
    if (!shift) return;
    setBusy(true);
    setError(null);
    try {
      await router.push(`/closings/${(await closeRegister(shift, count)).data.id}`);
    } catch (err) {
      setError(errorKey(err));
      await Promise.all([getShift(deviceId).then((r) => setShift(r.data)), readPast(1)]).catch(() => undefined);
      setBusy(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-2xl mx-auto space-y-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">{t('closings.title')}</h2>
          <p className="mt-1 text-sm text-gray-500">{t('closings.intro')}</p>
        </div>
        {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{t(error)}</div>}

        {!me?.operatorClosed && (devices?.length === 0 ? <div className="card text-gray-600">{t('closings.none')}</div> : (
          <div className="card !p-4 sm:!p-6 space-y-4">
            {devices && devices.length > 1 && (
              <div>
                <label htmlFor="register" className="block text-sm font-medium text-gray-700 mb-1">{t('closings.register')}</label>
                <select id="register" value={deviceId} onChange={(e) => setDeviceId(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white">{devices.map((d) => <option key={d.id} value={d.id}>{d.name ?? d.serialNumber}</option>)}</select>
              </div>
            )}
            {!shift ? !error && <p className="text-sm text-gray-500">{t('closings.loading')}</p> : (
              <>
                <div className="space-y-2 text-sm text-gray-700" data-testid="shift">
                  <p>{shift.since ? t('closings.since', { date: showMoment(shift.since, lang) }) : t('closings.first')} {t('closings.count', { receipts: String(shift.receipts), notes: String(shift.creditNotes) })}</p>
                  {shift.openBills > 0 && <p className="text-amber-800">{t('closings.open', { n: String(shift.openBills) })} <Link href="/transactions?type=OPEN" className="underline">{t('closings.openLink')}</Link></p>}
                  {shift.refused > 0 && <p className="text-amber-800">{t('closings.refused', { n: String(shift.refused) })} <Link href="/transactions?etat=TO_SETTLE" className="underline">{t('closings.openLink')}</Link></p>}
                  {shift.waiting > 0 && <p>{t('closings.waiting', { n: String(shift.waiting) })}</p>}
                  {shift.mixedCents > 0 && <p className="text-amber-800">{t('closings.mixed', { amount: shown(shift.mixedCents) })}</p>}
                </div>
                <DrawerForm key={`${shift.device.id}-${shift.from}-${shift.upTo}`} start={{ floatCents: shift.floatCents }} cashCents={shift.summary?.cashCents} busy={busy} submit="closings.submit" onSubmit={close} />
              </>
            )}
          </div>
        ))}

        <section aria-labelledby="past-title">
          <h3 id="past-title" className="font-semibold text-gray-900 mb-2">{t(isManager(me) ? 'closings.history' : 'closings.historyMine')}</h3>
          {past?.total === 0 && <p className="text-sm text-gray-500">{t('closings.empty')}</p>}
          <ul className="space-y-2">
            {past?.items.map((c) => (
              <li key={c.id}>
                <Link href={`/closings/${c.id}`} className="card !p-4 flex flex-wrap items-center gap-x-4 gap-y-1 hover:border-brand-500" data-testid="closing-row">
                  <span className="flex-1 basis-40 min-w-0">
                    <span className="block font-medium text-gray-900">{t('closings.number', { register: c.register, n: String(c.number) })}</span>
                    <span className="block text-sm text-gray-500">{t('closings.by', { date: showMoment(c.closedAt, lang), name: c.closedBy })}</span>
                  </span>
                  <span className="text-right text-sm tabular-nums">
                    <span className="block text-gray-900">{t('closings.sales')} : {shown(c.salesCents)}</span>
                    <span className={`block ${c.differenceCents ? 'text-amber-800 font-medium' : 'text-gray-500'}`}>{t('closings.difference')} : {shown(c.differenceCents)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {past && past.items.length < past.total && <button type="button" onClick={() => void readPast(past.page + 1).catch((err) => setError(errorKey(err)))} className="btn-secondary mt-3">{t('closings.more')}</button>}
        </section>
      </div>
    </Layout>
  );
}
