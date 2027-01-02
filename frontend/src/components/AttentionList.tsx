/**
 * « À régler »: what stops or threatens the invoicing, most urgent first, each with the gesture that settles it. A cashier
 * can send the waiting sales and do the refused ones again; the rest is the manager's.
 */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { batchesChecked, completeDevice, flushDeviceQueue, getDevice, requestCertificate } from '../lib/api';
import { MessageKey, useI18n } from '../lib/i18n';
import { Attention, attentionText, DeviceStatus } from '../lib/mev-status';
import { CONTACT, MY_ACCOUNT } from '../lib/sales';
import { errorKey, isManager, useUser } from '../lib/session';

interface Note { ok: boolean; text: string }
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500';
const act = 'btn-secondary text-sm whitespace-nowrap disabled:opacity-50';
const good = 'bg-green-50 border-green-200 text-green-800';
const answer = (e: unknown) => (e as { response?: { status?: number; data?: { error?: string } } }).response;

/** What was left out when the device was added. Only what is missing is asked. */
function CompleteDevice({ device, onDone, onCancel }: { device: { id: string; name: string }; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [missing, setMissing] = useState<{ file: boolean; code: boolean } | null>(null);
  const [file, setFile] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    getDevice(device.id)
      .then((r) => setMissing({ file: !r.data.hasFileNumber, code: !r.data.hasAuthorizationCode }))
      .catch((e) => setError(errorKey(e)));
  }, [device.id]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await completeDevice(device.id, { ...(missing?.file ? { fileNumber: file.trim() } : {}), ...(missing?.code ? { authorizationCode: code.trim().toUpperCase() } : {}) });
      onDone();
    } catch (err) {
      setError(answer(err)?.status === 400 ? 'todo.badFormat' : errorKey(err));
      setBusy(false);
    }
  };

  const id = (name: string) => `complete-${name}-${device.id}`;
  return (
    <form onSubmit={save} className="mt-3 max-w-sm space-y-3" data-testid="complete-device">
      {missing?.file && (
        <div>
          <label htmlFor={id('file')} className="block text-sm font-medium text-gray-700 mb-1">{t('complete.file')}</label>
          <input id={id('file')} required value={file} onChange={(e) => setFile(e.target.value)} autoComplete="off" className={field} />
        </div>
      )}
      {missing?.code && (
        <div>
          <label htmlFor={id('code')} className="block text-sm font-medium text-gray-700 mb-1">{t('complete.code')}</label>
          <input id={id('code')} type="password" required value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" className={field} />
        </div>
      )}
      <p className="text-xs text-gray-500">{t('complete.note')}</p>
      {error && <p role="alert" className="text-sm text-red-700">{t(error)}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !missing} className="btn-primary text-sm disabled:opacity-50">{t('complete.save')}</button>
        <button type="button" onClick={onCancel} className="btn-secondary text-sm">{t('complete.cancel')}</button>
      </div>
    </form>
  );
}

/** `part`: only some of what there is to settle; with nothing left of it, the page does not say that all is well. */
export default function AttentionList({ items, devices, closed, part, onChange }: { items: Attention[]; devices: DeviceStatus[]; closed: boolean; part?: boolean; onChange: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const manager = isManager(useUser());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [completing, setCompleting] = useState<string | null>(null);

  const run = async (work: () => Promise<Note>) => {
    setBusy(true);
    setNote(null);
    const result = await work().catch((e): Note => {
      const r = answer(e);
      return { ok: false, text: t(r?.data?.error === 'waiting_transactions' ? 'todo.salesFirst' : r?.status === 422 ? 'todo.refused' : errorKey(e)) };
    });
    await onChange();
    setNote(result);
    setBusy(false);
  };
  const send = (d: { id: string; name: string }) => run(async () => {
    const left = (await flushDeviceQueue(d.id)).data.pendingCount > 0;
    return { ok: !left, text: left ? t('todo.notSent') : t('todo.sent', { device: d.name }) };
  });
  const certify = (d: { id: string; name: string }) => run(async () => {
    await requestCertificate(d.id);
    return { ok: true, text: t('todo.certified', { device: d.name }) };
  });

  const action = (a: Attention) => {
    const d = a.device;
    const button = (label: MessageKey, onClick: () => void) => <button type="button" onClick={onClick} disabled={busy} aria-label={d && `${t(label)} (${d.name})`} className={act}>{t(label)}</button>;
    const link = (label: MessageKey, href: string) => <Link href={href} className={act}>{t(label)}</Link>;
    const official = (label: MessageKey, page: typeof CONTACT) => <a href={page[lang === 'en' ? 'en' : 'fr']} target="_blank" rel="noopener noreferrer" className={act}>{t(label)}</a>;
    switch (a.code) {
      case 'salesOverdue':
      case 'salesWaiting':
        return (
          <>
            {/* Without a valid certificate nothing can be sent: the certificate comes first, and has its own line. */}
            {d && ['ready', 'inactive'].includes(devices.find((x) => x.id === d.id)?.state ?? '') && button('todo.send', () => void send(d))}
            {a.code === 'salesOverdue' && official('todo.contact', CONTACT)}
          </>
        );
      case 'lastSaleRefused':
      case 'salesRefused':
        return link('todo.sales', '/transactions?etat=TO_SETTLE');
      case 'billsOpen':
        return <a href="#open-bills" className={act}>{t('todo.bills')}</a>;
      case 'wrongEnvironment':
        return null;
      default:
    }
    if (!manager) return <span className="text-sm text-gray-600">{t('todo.askManager')}</span>;
    switch (a.code) {
      case 'certificateExpired':
      case 'certificateExpiring':
        return d && button('todo.renew', () => void certify(d));
      case 'certificateMissing':
        return d && button('todo.request', () => void certify(d));
      case 'deviceIncomplete':
        return d && completing !== d.id && button('todo.complete', () => { setNote(null); setCompleting(d.id); });
      case 'addressMissing':
        return link('todo.complete', '/settings');
      case 'peopleNotRegistered':
        return link('todo.team', '/team');
      case 'batchToCheck':
        return (
          <>
            {official('todo.myAccount', MY_ACCOUNT)}
            {button('todo.batchChecked', () => void run(async () => { await batchesChecked(a.at ?? ''); return { ok: true, text: t('todo.batchDone') }; }))}
          </>
        );
      default:
        return link('todo.addDevice', '/devices');
    }
  };

  const message = (
    <div aria-live="polite">
      {busy && <p className="text-sm text-gray-500 py-2">{t('todo.working')}</p>}
      {note && <p className={`text-sm rounded-lg p-3 my-2 border ${note.ok ? good : 'bg-amber-50 border-amber-200 text-amber-900'}`} data-testid="attention-note">{note.text}</p>}
    </div>
  );
  if (!items.length) {
    return (
      <div className={part && !note && !busy ? undefined : 'mb-6'}>
        {message}
        {!closed && !part && <p className={`border rounded-lg p-3 text-sm ${good}`} data-testid="all-good">{t('todo.none')}</p>}
      </div>
    );
  }
  return (
    <section className="card mb-6" aria-labelledby="todo-title" data-testid="attention">
      <h3 id="todo-title" className="font-semibold text-gray-900 mb-2">{t('todo.title')}</h3>
      {message}
      <ul className="divide-y divide-gray-100">
        {items.map((a) => (
          <li key={`${a.code}-${a.device?.id ?? ''}`} className="py-3" data-testid={`attention-${a.code}`} data-level={a.level}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${a.level === 'critical' ? 'bg-red-600' : 'bg-amber-500'}`} />
              <p className={`flex-1 basis-60 text-sm ${a.level === 'critical' ? 'font-medium text-red-800' : 'text-gray-800'}`}>{attentionText(a, t, lang)}</p>
              {action(a)}
            </div>
            {a.code === 'deviceIncomplete' && a.device && completing === a.device.id && (
              <CompleteDevice
                device={a.device}
                onCancel={() => setCompleting(null)}
                onDone={() => { setCompleting(null); void run(async () => ({ ok: true, text: t('todo.saved', { device: a.device?.name ?? '' }) })); }}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
