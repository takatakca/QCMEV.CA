/**
 * « Premiers pas », au tableau de bord d'un restaurant qui n'a encore rien vendu : ce qu'il reste à faire, dans l'ordre, coché d'après
 * ce qui existe vraiment (backend/src/operators/first-steps.ts, et l'état des caisses). La première vraie vente la fait disparaître.
 */
import React from 'react';
import Link from 'next/link';
import type { FirstStepsState } from '../lib/api';
import { MessageKey, useI18n } from '../lib/i18n';
import type { DeviceStatus } from '../lib/mev-status';

export default function FirstSteps({ state, devices }: { state: FirstStepsState; devices: DeviceStatus[] }) {
  const { t } = useI18n();
  const ready = devices.some((d) => d.state === 'ready');
  const steps: Array<{ id: 'address' | 'device' | 'menu' | 'team' | 'training' | 'sale'; done: boolean; href: string; go?: MessageKey; optional?: boolean }> = [
    { id: 'address', done: state.address, href: '/settings' },
    { id: 'device', done: ready, href: '/devices', go: devices.some((d) => d.state !== 'inactive') ? 'start.device.finish' : undefined },
    { id: 'menu', done: state.menu, href: '/menu' },
    { id: 'team', done: state.team, href: '/team', optional: true },
    { id: 'training', done: state.training, href: '/transactions/new?formation=1' },
    { id: 'sale', done: false, href: '/transactions/new' },
  ];
  const counted = steps.filter((s) => !s.optional);
  const next = counted.find((s) => !s.done);
  /** Nothing can be sold before the certificate. */
  const waits = (id: string) => !ready && (id === 'training' || id === 'sale');

  return (
    <section className="card mb-6" aria-labelledby="start-title" data-testid="first-steps">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="start-title" className="font-semibold text-gray-900">{t('start.title')}</h3>
        <p className="text-sm text-gray-600" data-testid="first-steps-progress">{t('start.progress', { n: String(counted.filter((s) => s.done).length), of: String(counted.length) })}</p>
      </div>
      <ol className="divide-y divide-gray-100">
        {steps.map((s, i) => (
          <li key={s.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 py-3" data-testid={`step-${s.id}`} data-done={s.done} aria-current={s === next ? 'step' : undefined}>
            <span aria-hidden="true" className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${s.done ? 'bg-green-100 text-green-800' : s === next ? 'bg-brand-500 text-white' : 'bg-gray-100 text-gray-700'}`}>{s.done ? '✓' : i + 1}</span>
            <div className="min-w-0 flex-1 basis-60">
              <p className={`text-sm font-medium ${s.done ? 'text-gray-600' : 'text-gray-900'}`}>
                {t(`start.${s.id}`)}
                {s.done ? <span className="sr-only"> ({t('start.done')})</span> : s.optional && <span className="ml-2 font-normal text-gray-600">{t('start.optional')}</span>}
              </p>
              {!s.done && !waits(s.id) && (
                <p className="mt-0.5 text-sm text-gray-600">
                  {t(`start.${s.id}.note`)}{s.id === 'device' && <>{' '}<Link href="/aide#code" className="text-brand-700 underline">{t('start.device.code')}</Link></>}
                </p>
              )}
            </div>
            {!s.done && !waits(s.id) && <Link href={s.href} className={`${s === next ? 'btn-primary' : 'btn-secondary'} text-sm`}>{t(s.go ?? (`start.${s.id}.go` as MessageKey))}</Link>}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-gray-600">{t('start.end')}</p>
    </section>
  );
}
