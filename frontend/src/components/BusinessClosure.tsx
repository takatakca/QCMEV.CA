/**
 * Closing (or reopening) the account of the business: administrators only, last card of the settings page.
 * Shows what stands in the way first, and asks for the name of the business and the password: a deliberate gesture.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ACCOUNTS_TEXT, dateOnly, explain } from '../lib/accounts-text';
import { closeBusiness, getClosure, reopenBusiness, revokeCertificate } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { patchUser, useSessionUser } from '../lib/session';

interface Closure {
  name: string;
  closed: boolean;
  closedAt: string | null;
  canClose: boolean;
  blockers: { waitingTransactions: number; activeCertificates: Array<{ certificateId: string; device: string | null }> };
  rejectedTransactions: number;
  kept: { transactions: number };
}

const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500';
const danger = 'bg-red-600 hover:bg-red-700 text-white font-medium px-4 py-2 rounded-lg disabled:opacity-50';

export default function BusinessClosure({ onCertificateChange }: { onCertificateChange: () => void }) {
  const { lang } = useI18n();
  const s = ACCOUNTS_TEXT[lang];
  const user = useSessionUser();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<Closure | null>(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isAdmin = user?.role === 'ADMIN';

  const apply = useCallback((c: Closure) => {
    setState(c);
    patchUser({ operatorClosed: c.closed });
  }, []);
  // Read only when it is needed: the card is opened, or the account is already closed.
  const needed = isAdmin && (open || !!user?.operatorClosed);
  useEffect(() => {
    if (needed) getClosure().then((r) => apply(r.data)).catch((e) => setError(explain(e, s)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `s` only changes the language of an error
  }, [needed, apply]);

  if (!isAdmin) return null;

  const run = async (work: () => Promise<Closure>) => {
    setBusy(true);
    setError('');
    try {
      apply(await work());
      setPassword('');
      setName('');
    } catch (e: any) {
      setError(explain(e, s));
      if (e?.response?.data?.blockers) getClosure().then((r) => apply(r.data)).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };
  const close = (e: React.FormEvent) => { e.preventDefault(); void run(async () => { const c = (await closeBusiness(password, name)).data; setOpen(false); return c; }); };
  const reopen = (e: React.FormEvent) => { e.preventDefault(); void run(async () => (await reopenBusiness(password)).data); };
  const deactivate = (id: string, device: string) => {
    if (window.confirm(s.closure.deactivateAsk(device))) void run(async () => { await revokeCertificate(id); onCertificateChange(); return (await getClosure()).data; });
  };
  const passwordField = (
    <div>
      <label htmlFor="closure-password" className="block text-sm font-medium text-gray-700 mb-1">{s.closure.password}</label>
      <input id="closure-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={field} />
    </div>
  );
  const failure = error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{error}</div>;

  if (state?.closed) {
    return (
      <section className="card" aria-labelledby="closure-title" data-testid="business-closure">
        <h3 id="closure-title" className="font-semibold text-gray-900">{s.closure.closedTitle}</h3>
        <p className="text-sm text-gray-500 mt-1 mb-4">{state.closedAt && s.closure.closedSince(dateOnly(state.closedAt, lang))} {s.closure.kept(state.kept.transactions)}</p>
        <form onSubmit={reopen} className="space-y-4 max-w-sm">
          {passwordField}
          {failure}
          <button type="submit" disabled={busy} className="btn-secondary disabled:opacity-50">{s.closure.reopen}</button>
        </form>
      </section>
    );
  }

  return (
    <section className="card" aria-labelledby="closure-title" data-testid="business-closure">
      <h3 id="closure-title" className="font-semibold text-gray-900">{s.closure.title}</h3>
      <p className="text-sm text-gray-500 mt-1 mb-4">{s.closure.intro}</p>
      {!open && <button type="button" onClick={() => setOpen(true)} className="btn-secondary text-sm">{s.closure.start}</button>}
      {open && !state && failure}
      {open && state && (
        <div className="space-y-4">
          <ul className="list-disc pl-5 text-sm text-gray-700 space-y-1">{s.closure.effects.map((e) => <li key={e}>{e}</li>)}</ul>
          <p className="text-sm text-gray-700">{s.closure.duties}</p>
          {state.rejectedTransactions > 0 && <p className="text-sm text-amber-800">{s.closure.rejected(state.rejectedTransactions)}</p>}
          {!state.canClose && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-sm text-amber-900" data-testid="closure-blockers">
              <p className="font-medium mb-2">{s.closure.blocked}</p>
              <ul className="space-y-2">
                {state.blockers.waitingTransactions > 0 && <li>{s.closure.waiting(state.blockers.waitingTransactions)} <Link href="/devices" className="underline">{s.closure.toDevices}</Link></li>}
                {state.blockers.activeCertificates.map((c) => (
                  <li key={c.certificateId}>
                    {s.closure.certificate(c.device ?? '?')}{' '}
                    <button type="button" disabled={busy || state.blockers.waitingTransactions > 0} onClick={() => deactivate(c.certificateId, c.device ?? '?')} className="underline disabled:no-underline disabled:opacity-50">{s.closure.deactivate}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {state.canClose && (
            <form onSubmit={close} className="space-y-4 max-w-sm">
              <div>
                <label htmlFor="closure-name" className="block text-sm font-medium text-gray-700 mb-1">{s.closure.confirmName(state.name)}</label>
                <input id="closure-name" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className={field} />
              </div>
              {passwordField}
              {failure}
              <button type="submit" disabled={busy} className={danger}>{s.closure.submit}</button>
            </form>
          )}
          {!state.canClose && failure}
          <button type="button" onClick={() => { setOpen(false); setError(''); }} className="text-sm text-gray-500 hover:underline">{s.closure.cancel}</button>
        </div>
      )}
    </section>
  );
}
