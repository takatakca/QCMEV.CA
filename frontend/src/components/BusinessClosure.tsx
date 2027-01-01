/**
 * Closing (or reopening) the account of the business: administrators only, last card of the settings page.
 * Shows what stands in the way first, and asks for the name of the business and the password: a deliberate gesture.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { closeBusiness, getClosure, reopenBusiness, revokeCertificate } from '../lib/api';
import { Lang, MessageKey, useI18n } from '../lib/i18n';
import { errorKey, isAdmin, patchUser, useUser } from '../lib/session';

interface Certificate { certificateId: string; device: string | null }
interface Closure {
  name: string;
  closed: boolean;
  closedAt: string | null;
  canClose: boolean;
  blockers: { waitingTransactions: number; activeCertificates: Certificate[] };
  rejectedTransactions: number;
  kept: { transactions: number };
}

const LOCALE: Record<Lang, string> = { fr: 'fr-CA', en: 'en-CA', es: 'es' };
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500';
const red = 'bg-red-600 hover:bg-red-700 text-white font-medium px-4 py-2 rounded-lg disabled:opacity-50';

export default function BusinessClosure({ onCertificateChange }: { onCertificateChange: () => void }) {
  const { t, lang } = useI18n();
  const me = useUser();
  const admin = isAdmin(me);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<Closure | null>(null);
  const [asking, setAsking] = useState<string | null>(null); // the certificate about to be deactivated
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((c: Closure) => {
    setState(c);
    patchUser({ operatorClosed: c.closed });
  }, []);
  // Read only when it is needed: the card is opened, or the account is already closed.
  const needed = admin && (open || !!me?.operatorClosed);
  useEffect(() => { if (needed) getClosure().then((r) => apply(r.data)).catch((e) => setError(errorKey(e))); }, [needed, apply]);

  if (!admin) return null;

  const run = async (work: () => Promise<Closure>) => {
    setBusy(true);
    setError(null);
    try {
      apply(await work());
      setPassword('');
      setName('');
      setAsking(null);
    } catch (e) {
      setError(errorKey(e));
      await getClosure().then((r) => apply(r.data)).catch(() => undefined); // what stands in the way may have changed
    } finally {
      setBusy(false);
    }
  };
  const close = (e: React.FormEvent) => { e.preventDefault(); void run(async () => { const c = (await closeBusiness(password, name)).data; setOpen(false); return c; }); };
  const reopen = (e: React.FormEvent) => { e.preventDefault(); void run(async () => (await reopenBusiness(password)).data); };
  const deactivate = (id: string) => run(async () => { await revokeCertificate(id); onCertificateChange(); return (await getClosure()).data; });

  const count = (key: 'waiting' | 'rejected', n: number) => t(`closure.${key}.${n === 1 ? 'one' : 'many'}`, { n: String(n) });
  const failure = error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{t(error)}</div>;
  const passwordField = (
    <div>
      <label htmlFor="closure-password" className="block text-sm font-medium text-gray-700 mb-1">{t('closure.password')}</label>
      <input id="closure-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={field} />
    </div>
  );

  if (state?.closed) {
    const sales = state.kept.transactions;
    return (
      <section className="card" aria-labelledby="closure-title" data-testid="business-closure">
        <h3 id="closure-title" className="font-semibold text-gray-900">{t('closure.closedTitle')}</h3>
        <p className="text-sm text-gray-500 mt-1 mb-4">
          {state.closedAt && t('closure.closedSince', { date: new Date(state.closedAt).toLocaleDateString(LOCALE[lang], { dateStyle: 'long' }) })}{' '}
          {t(`closure.kept.${sales === 0 ? 'none' : sales === 1 ? 'one' : 'many'}`, { n: String(sales) })}
        </p>
        <form onSubmit={reopen} className="space-y-4 max-w-sm">
          {passwordField}
          {failure}
          <button type="submit" disabled={busy} className="btn-secondary disabled:opacity-50">{t('closure.reopen')}</button>
        </form>
      </section>
    );
  }

  return (
    <section className="card" aria-labelledby="closure-title" data-testid="business-closure">
      <h3 id="closure-title" className="font-semibold text-gray-900">{t('closure.title')}</h3>
      <p className="text-sm text-gray-500 mt-1 mb-4">{t('closure.intro')}</p>
      {!open && <button type="button" onClick={() => setOpen(true)} className="btn-secondary text-sm">{t('closure.start')}</button>}
      {open && !state && failure}
      {open && state && (
        <div className="space-y-4">
          <ul className="list-disc pl-5 text-sm text-gray-700 space-y-1">
            {(['closure.effectSales', 'closure.effectAccess', 'closure.effectKept', 'closure.effectRetention'] as const).map((k) => <li key={k}>{t(k)}</li>)}
          </ul>
          <p className="text-sm text-gray-700">{t('closure.duties')}</p>
          {state.rejectedTransactions > 0 && <p className="text-sm text-amber-800">{count('rejected', state.rejectedTransactions)}</p>}
          {!state.canClose && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-sm text-amber-900" data-testid="closure-blockers">
              <p className="font-medium mb-2">{t('closure.blocked')}</p>
              <ul className="space-y-3">
                {state.blockers.waitingTransactions > 0 && <li>{count('waiting', state.blockers.waitingTransactions)} <Link href="/devices" className="underline">{t('closure.toDevices')}</Link></li>}
                {state.blockers.activeCertificates.map((c) => {
                  const device = c.device ?? '?';
                  return (
                    <li key={c.certificateId}>
                      {asking === c.certificateId ? (
                        <div role="alertdialog" aria-label={t('closure.deactivateAsk', { device })}>
                          <p>{t('closure.deactivateAsk', { device })}</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button type="button" disabled={busy} onClick={() => void deactivate(c.certificateId)} className={`${red} text-sm`}>{t('closure.deactivateYes')}</button>
                            <button type="button" disabled={busy} onClick={() => setAsking(null)} className="btn-secondary text-sm disabled:opacity-50">{t('closure.cancel')}</button>
                          </div>
                        </div>
                      ) : (
                        <>{t('closure.certificate', { device })}{' '}
                          <button type="button" disabled={busy || state.blockers.waitingTransactions > 0} onClick={() => setAsking(c.certificateId)} className="underline disabled:no-underline disabled:opacity-50">{t('closure.deactivate')}</button></>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {state.canClose && (
            <form onSubmit={close} className="space-y-4 max-w-sm">
              <div>
                <label htmlFor="closure-name" className="block text-sm font-medium text-gray-700 mb-1">{t('closure.confirmName', { name: state.name })}</label>
                <input id="closure-name" required value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className={field} />
              </div>
              {passwordField}
              {failure}
              <button type="submit" disabled={busy} className={red}>{t('closure.submit')}</button>
            </form>
          )}
          {!state.canClose && failure}
          <button type="button" onClick={() => { setOpen(false); setError(null); setAsking(null); }} className="text-sm text-gray-500 hover:underline">{t('closure.cancel')}</button>
        </div>
      )}
    </section>
  );
}
