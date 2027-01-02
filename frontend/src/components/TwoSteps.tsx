/** « Mon compte » : activer la vérification en deux étapes, garder ses codes de secours, la retirer (backend/src/auth/two-steps.ts). */
import React, { useCallback, useEffect, useState } from 'react';
import { getTwoSteps, renewRecoveryCodes, startTwoSteps, turnOffTwoSteps, turnOnTwoSteps } from '../lib/api';
import { MessageKey, useI18n } from '../lib/i18n';
import { errorKey, patchUser, SessionUser } from '../lib/session';
import { saveFile } from '../lib/share';

const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500';
const label = 'block text-sm font-medium text-gray-700 mb-1';
const LOCALE = { fr: 'fr-CA', en: 'en-CA', es: 'es' } as const;
const FEW = 3;

/** What the password is asked for; then what it opened. */
type Asking = 'start' | 'renew' | 'off';
interface Scan { ticket: string; secret: string; qr: string }

export default function TwoSteps({ user }: { user: SessionUser }) {
  const { t, lang } = useI18n();
  const [state, setState] = useState<{ since: string | null; recoveryCodesLeft: number } | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [password, setPassword] = useState('');
  const [scan, setScan] = useState<Scan | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const read = useCallback(() => getTwoSteps().then((r) => setState(r.data)).catch(() => undefined), []);
  useEffect(() => { void read(); }, [read]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await work(); } catch (err) {
      const key = errorKey(err);
      if (key === 'err.code_expired') { setScan(null); setAsking('start'); } // a quarter of an hour on the same page: the password again
      setError(key);
    } finally { setBusy(false); }
  };
  const done = () => { setAsking(null); setPassword(''); setScan(null); setCode(''); };
  const keep = async (given: string[]) => { done(); setCodes(given); setCopied(false); await read(); };
  const ask = (what: Asking | null) => { done(); setError(null); setAsking(what); };
  const submitPassword = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (asking === 'start') { const { data } = await startTwoSteps(password); setPassword(''); setAsking(null); setScan(data); }
      if (asking === 'renew') await keep((await renewRecoveryCodes(password)).data.recoveryCodes);
      if (asking === 'off') { await turnOffTwoSteps(password); patchUser({ twoSteps: false }); done(); await read(); }
    });
  };
  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => { const { data } = await turnOnTwoSteps(scan!.ticket, code); patchUser({ twoSteps: true }); await keep(data.recoveryCodes); });
  };
  const text = codes && [`Takatak MEV, ${user.username}`, ...codes].join('\n');

  if (!state) return null;
  const said = error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t(error)}</div>;
  return (
    <section id="deux-etapes" className="card space-y-4" aria-labelledby="two-title" data-testid="two-steps">
      <div>
        <h3 id="two-title" className="font-semibold text-gray-900">{t('two.title')}</h3>
        {state.since
          ? <p className="mt-1 text-sm text-gray-600"><span className="badge-green mr-2">✓</span>{t('two.on', { date: new Date(state.since).toLocaleDateString(LOCALE[lang], { dateStyle: 'long' }) })} {t('two.left', { n: String(state.recoveryCodesLeft) })} {state.recoveryCodesLeft <= FEW && <strong className="font-medium text-amber-800">{t('two.few')}</strong>}</p>
          : <p className="mt-1 text-sm text-gray-600">{t('two.intro')} {user.role === 'ADMIN' && t('two.admin')}</p>}
      </div>

      {codes ? (
        <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4" data-testid="recovery-codes">
          <p className="font-medium text-amber-950">{t('two.codes')}</p>
          <p className="text-sm text-amber-950">{t('two.codesNote')}</p>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-sm text-gray-900 sm:max-w-xs">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void navigator.clipboard?.writeText(text!).then(() => setCopied(true)).catch(() => undefined)} className="btn-secondary text-sm">{t(copied ? 'two.copied' : 'two.copy')}</button>
            <button type="button" onClick={() => saveFile(new Blob([`${text}\n`], { type: 'text/plain' }), 'takatak-mev-codes.txt')} className="btn-secondary text-sm">{t('two.download')}</button>
            <button type="button" onClick={() => setCodes(null)} className="btn-primary text-sm">{t('two.kept')}</button>
          </div>
        </div>
      ) : scan ? (
        <form onSubmit={submitCode} className="space-y-4">
          <p className="text-sm text-gray-700">{t('two.scan')}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- made for this person, a moment ago: nothing to optimize */}
          <img src={scan.qr} alt={t('two.qr')} width={200} height={200} className="rounded-lg border border-gray-200" />
          <p className="text-sm text-gray-600">{t('two.key')} <span className="mt-1 block break-words font-mono text-gray-900" data-testid="two-key">{scan.secret}</span></p>
          <div>
            <label htmlFor="two-code" className={label}>{t('two.code')}</label>
            <input id="two-code" inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} maxLength={7} pattern="\s*\d{3}\s?\d{3}\s*" required className={`${field} max-w-[12rem] font-mono text-lg tracking-widest`} />
          </div>
          {said}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="btn-primary disabled:opacity-50">{t('two.start')}</button>
            <button type="button" onClick={() => ask(null)} className="btn-secondary">{t('two.cancel')}</button>
          </div>
        </form>
      ) : asking ? (
        <form onSubmit={submitPassword} className="space-y-4">
          <p className="text-sm text-gray-700">{t(asking === 'start' ? 'two.app' : asking === 'renew' ? 'two.renewNote' : 'two.offNote')}</p>
          <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
          <div>
            <label htmlFor="two-password" className={label}>{t('account.current')}</label>
            <input id="two-password" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200} required className={field} />
          </div>
          {said}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className={`${asking === 'off' ? 'rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700' : 'btn-primary'} disabled:opacity-50`}>{t(asking === 'start' ? 'two.next' : asking === 'renew' ? 'two.renew' : 'two.off')}</button>
            <button type="button" onClick={() => ask(null)} className="btn-secondary">{t('two.cancel')}</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {state.since
            ? <><button type="button" onClick={() => ask('renew')} className="btn-secondary text-sm">{t('two.renew')}</button><button type="button" onClick={() => ask('off')} className="btn-secondary text-sm">{t('two.off')}</button></>
            : <button type="button" onClick={() => ask('start')} className="btn-primary">{t('two.start')}</button>}
        </div>
      )}
    </section>
  );
}
