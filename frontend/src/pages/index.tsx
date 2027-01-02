/**
 * The address of the site: the public home page for a visitor, the dashboard for who is signed in.
 * Dashboard: can we invoice, and what needs someone. The rules are in backend/src/operators/mev-status.ts.
 */
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import AttentionList from '../components/AttentionList';
import DeviceStateBadge from '../components/DeviceStateBadge';
import FirstSteps from '../components/FirstSteps';
import Layout from '../components/Layout';
import OpenBills from '../components/OpenBills';
import PublicHome from '../components/PublicHome';
import { FirstStepsState, getFirstSteps, getMe } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { showDay, showMoment, useMevStatus } from '../lib/mev-status';
import { isManager, useSignedIn, useUser } from '../lib/session';
import { useStation } from '../lib/station';

function Tile({ title, value, tone = 'text-gray-900', children }: { title: string; value: React.ReactNode; tone?: string; children?: React.ReactNode }) {
  return (
    <div className="card">
      <p className="text-xs text-gray-500 uppercase tracking-wide">{title}</p>
      <p className={`text-2xl font-bold mt-1 ${tone}`}>{value}</p>
      {children && <div className="text-xs text-gray-500 mt-1 space-y-1">{children}</div>}
    </div>
  );
}

export default function HomePage() {
  const signedIn = useSignedIn();
  const shared = !!useStation() && !signedIn; // a shared tablet is no visitor: « Qui sert ? »
  const { replace } = useRouter();
  useEffect(() => { if (shared) void replace('/login'); }, [shared, replace]);
  if (signedIn) return <Dashboard />;
  return shared ? null : <PublicHome />;
}

function Dashboard() {
  const { t, lang } = useI18n();
  const { status, failed, reload } = useMevStatus({ fresh: true });
  const [operator, setOperator] = useState<{ name: string; sector: string | null; city: string | null } | null>(null);
  useEffect(() => { getMe().then((r) => setOperator(r.data)).catch(() => undefined); }, []);
  const manager = isManager(useUser());
  const [steps, setSteps] = useState<FirstStepsState | null>(null);
  useEffect(() => { if (manager) getFirstSteps().then((r) => setSteps(r.data)).catch(() => undefined); }, [manager, status]);
  const starting = !!steps && !steps.done;

  const inUse = status?.devices.filter((d) => d.state !== 'inactive') ?? [];
  const ready = inUse.filter((d) => d.state === 'ready');
  return (
    <Layout>
      <div className="max-w-5xl mx-auto">
        <h2 className="text-2xl font-bold text-gray-900 mb-6">{t('nav.dashboard')}</h2>

        {failed && (
          <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700 mb-6 flex flex-wrap items-center gap-3">
            {t('dash.failed')} <button type="button" onClick={() => void reload()} className="btn-secondary text-sm">{t('dash.retry')}</button>
          </div>
        )}
        {!status && !failed && <p className="text-center py-24 text-gray-500">{t('dash.loading')}</p>}

        {status && (
          <>
            {starting && <FirstSteps state={steps} devices={status.devices} />}
            {/* A new restaurant reads it once: its steps already say to add a register, and that not everything is done. */}
            <AttentionList part={starting} items={starting ? status.attention.filter((a) => a.code !== 'noDevice') : status.attention} devices={status.devices} closed={status.closed} onChange={reload} />
            <OpenBills refreshed={status} />

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
              <Tile
                title={t('dash.ready')}
                value={inUse.length ? t('dash.readyCount', { n: String(ready.length), total: String(inUse.length) }) : '0'}
                tone={!inUse.length ? undefined : ready.length === inUse.length ? 'text-green-700' : ready.length ? 'text-amber-700' : 'text-red-700'}
              />
              <Tile title={t('dash.waiting')} value={status.waiting.count} tone={status.waiting.count ? 'text-amber-700' : undefined}>
                <p>{status.waiting.deadline ? t('dash.waitingLimit', { at: showMoment(status.waiting.deadline, lang) }) : t('dash.waitingNone')}</p>
              </Tile>
              <Tile
                title={t('dash.mev')}
                value={t(status.mevReachable === null ? 'dash.mevUnknown' : status.mevReachable ? 'dash.mevUp' : 'dash.mevDown')}
                tone={status.mevReachable === null ? 'text-gray-500' : status.mevReachable ? 'text-green-700' : 'text-amber-700'}
              >
                {status.mevReachable === false && ready.length > 0 && <p>{t('dash.mevDownNote')}</p>}
                {status.lastOkAt && <p>{t('dash.mevLast', { at: showMoment(status.lastOkAt, lang) })}</p>}
              </Tile>
              <Tile title={t('dash.environment')} value={status.environment} tone="text-brand-600">
                <p>{t(status.certified ? 'dash.certified' : 'dash.uncertified')}</p>
              </Tile>
            </div>

            <section className="card" aria-labelledby="devices-title">
              <h3 id="devices-title" className="font-semibold text-gray-900 mb-2">{t('dash.devices')}</h3>
              {!status.devices.length && <p className="text-gray-500 text-sm">{t('dash.noDevices')}</p>}
              <ul className="divide-y divide-gray-100">
                {status.devices.map((d) => (
                  <li key={d.id} className="py-3 grid gap-x-4 gap-y-1 items-center text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)]" data-testid="device" data-state={d.state}>
                    <div>
                      <p className="font-medium text-gray-900 break-words">{d.name}</p>
                      {d.name !== d.serialNumber && <p className="text-xs text-gray-500 break-all">{t('dash.serial', { serial: d.serialNumber })}</p>}
                    </div>
                    <div><DeviceStateBadge device={d} /></div>
                    <div className="text-gray-600">
                      {d.state === 'ready' && d.certificateValidUntil && <p>{t('dash.certificate')} {showDay(d.certificateValidUntil, lang)}</p>}
                      {d.waiting > 0 && <p>{t(d.waiting === 1 ? 'dash.deviceWaiting.one' : 'dash.deviceWaiting.many', { n: String(d.waiting) })}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}

        {/* GET /operators/me: no identity number, no authorization code */}
        {operator && (
          <section className="card mt-4" aria-labelledby="business-title">
            <h3 id="business-title" className="font-semibold text-gray-900 mb-2">{t('dash.business')}</h3>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-gray-500">{t('dash.name')}</dt>
              <dd className="text-gray-900 break-words">{operator.name}</dd>
              <dt className="text-gray-500">{t('dash.sector')}</dt>
              <dd className="text-gray-900">{operator.sector ?? '–'}</dd>
              <dt className="text-gray-500">{t('dash.city')}</dt>
              <dd className="text-gray-900 break-words">{operator.city ?? '–'}</dd>
            </dl>
          </section>
        )}
      </div>
    </Layout>
  );
}
