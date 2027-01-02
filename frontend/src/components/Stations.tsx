/** Page Équipe : les tablettes que plusieurs personnes se partagent (backend/src/auth/stations.ts). Gérants et administrateurs. */
import React, { useCallback, useEffect, useState } from 'react';
import { addStation, changeStation, listStations, removeStation, StationRow } from '../lib/api';
import { Lang, MessageKey, useI18n } from '../lib/i18n';
import { errorKey, patchUser } from '../lib/session';
import { saveStation, useStation } from '../lib/station';

const LOCK = [0, 1, 2, 5, 15, 30];
const LOCALE: Record<Lang, string> = { fr: 'fr-CA', en: 'en-CA', es: 'es' };

/** `readOnly`: the account of the business is closed. */
export default function Stations({ readOnly }: { readOnly: boolean }) {
  const { t, lang } = useI18n();
  const here = useStation();
  const [rows, setRows] = useState<StationRow[] | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [said, setSaid] = useState<{ key: MessageKey; name?: string; good?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await listStations();
    setRows(data);
    patchUser({ stations: data.length > 0 });
  }, []);
  useEffect(() => { load().catch((err) => setSaid({ key: errorKey(err) })); }, [load]);

  const run = async (action: () => Promise<{ key: MessageKey; name?: string } | null>) => {
    setBusy(true);
    setSaid(null);
    try {
      const good = await action();
      setSaid(good && { ...good, good: true });
    } catch (err) {
      setSaid({ key: errorKey(err) });
    }
    await load().catch(() => undefined);
    setBusy(false);
  };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { data } = await addStation(name?.trim() || t('stations.example'));
      saveStation({ id: data.id, name: data.name, secret: data.secret, lockMinutes: data.lockMinutes });
      setName(null);
      return { key: 'stations.added', name: data.name };
    });
  };
  const change = (row: StationRow, lockMinutes: number) => run(async () => {
    const { data } = await changeStation(row.id, { lockMinutes });
    if (here?.id === row.id) saveStation({ ...here, lockMinutes: data.lockMinutes });
    return null;
  });
  const remove = (row: StationRow) => run(async () => {
    await removeStation(row.id);
    if (here?.id === row.id) saveStation(null);
    setAsking(null);
    return { key: 'stations.removed', name: row.name };
  });
  const lockText = (n: number) => (n === 0 ? t('stations.lock.never') : n === 1 ? t('stations.lock.one') : t('stations.lock.many', { n: String(n) }));

  const mine = rows?.some((r) => r.id === here?.id);
  return (
    <section className="card mt-8 space-y-4" aria-labelledby="stations-title" data-testid="stations">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex-1 basis-64">
          <h3 id="stations-title" className="font-semibold text-gray-900">{t('stations.title')}</h3>
          <p className="mt-1 text-sm text-gray-500">{t('stations.intro')}</p>
        </div>
        {rows && !mine && !readOnly && name === null && <button type="button" onClick={() => { setName(''); setSaid(null); }} className="btn-secondary">{t('stations.add')}</button>}
      </div>
      {said && <div role={said.good ? 'status' : 'alert'} className={`rounded-lg border p-3 text-sm ${said.good ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700'}`}>{t(said.key, { name: said.name ?? '' })}</div>}
      {name !== null && (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <div className="flex-1 basis-48">
            <label htmlFor="station-name" className="block text-sm font-medium text-gray-700 mb-1">{t('stations.name')}</label>
            <input id="station-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus autoComplete="off" placeholder={t('stations.example')} className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
          <button type="submit" disabled={busy} className="btn-primary disabled:opacity-50">{t('stations.save')}</button>
          <button type="button" onClick={() => setName(null)} className="btn-secondary">{t('team.cancel')}</button>
        </form>
      )}
      {!!rows?.length && (
        <ul className="divide-y divide-gray-100">
          {rows.map((r) => (
            <li key={r.id} className="py-3 first:pt-0 last:pb-0 space-y-2" data-testid="station">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex-1 basis-40">
                  <p className="font-medium text-gray-900 break-words">{r.name} {r.id === here?.id && <span className="badge-blue">{t('stations.here')}</span>}</p>
                  <p className="text-xs text-gray-500">{r.lastUsedAt ? t('stations.last', { date: new Date(r.lastUsedAt).toLocaleString(LOCALE[lang], { dateStyle: 'medium', timeStyle: 'short' }) }) : t('stations.never')}</p>
                </div>
                <label className="text-sm text-gray-600">
                  {t('stations.lock')}{' '}
                  <select value={r.lockMinutes} disabled={busy || readOnly} onChange={(e) => void change(r, Number(e.target.value))} className="rounded-lg border border-gray-300 px-2 py-1.5">
                    {LOCK.map((n) => <option key={n} value={n}>{lockText(n)}</option>)}
                  </select>
                </label>
                {!readOnly && asking !== r.id && <button type="button" disabled={busy} onClick={() => setAsking(r.id)} className="btn-secondary text-sm disabled:opacity-50" aria-label={`${t('stations.remove')} (${r.name})`}>{t('stations.remove')}</button>}
              </div>
              {asking === r.id && (
                <div role="alertdialog" aria-label={t('stations.removeAsk', { name: r.name })} className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <p className="text-sm text-amber-900">{t('stations.removeAsk', { name: r.name })}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} onClick={() => void remove(r)} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">{t('stations.removeYes')}</button>
                    <button type="button" autoFocus disabled={busy} onClick={() => setAsking(null)} className="btn-secondary text-sm">{t('team.cancel')}</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
