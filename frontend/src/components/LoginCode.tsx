/** La deuxième étape d'une connexion : le code de l'application, ou un code de secours (backend/src/auth/two-steps.ts). */
import React, { useRef, useState } from 'react';
import { loginCode } from '../lib/api';
import { MessageKey, useI18n } from '../lib/i18n';
import { errorKey, rememberTrust, SessionUser } from '../lib/session';
import { PRIVACY_CONTACT_EMAIL } from '../lib/site';

/** `shared`: a tablet that several people use asks for the code each time. */
interface Props { username: string; ticket: string; shared: boolean; onDone: (session: { accessToken: string; user: SessionUser }) => void; onRestart: (why?: MessageKey) => void }

export default function LoginCode({ username, ticket, shared, onDone, onRestart }: Props) {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [remember, setRemember] = useState(false);
  /** Without the telephone: a recovery code. The server takes either one in any case. */
  const [lost, setLost] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data } = await loginCode(ticket, code.trim(), remember);
      if (data.trusted) rememberTrust(username, data.trusted);
      onDone(data);
    } catch (err) {
      const key = errorKey(err);
      if (key === 'err.code_expired') return onRestart(key);
      setError(key);
      setCode('');
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="login-code">
      <div>
        <label htmlFor="login-code" className="mb-1 block text-sm font-medium text-gray-700">{t(lost ? 'login.recovery' : 'login.code')}</label>
        <input id="login-code" ref={field} autoFocus autoComplete="one-time-code" inputMode={lost ? 'text' : 'numeric'} autoCapitalize="none" autoCorrect="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} maxLength={30} required
               aria-describedby="login-code-note" className="w-full rounded-lg border border-gray-300 px-3 py-2 font-mono text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-brand-500" />
        <p id="login-code-note" className="mt-1 text-sm text-gray-600">{t(lost ? 'login.recoveryNote' : 'login.codeNote')}</p>
      </div>
      {!shared && <label className="flex items-start gap-2 text-sm text-gray-700"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="mt-1" /> {t('login.remember')}</label>}
      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t(error)}</div>}
      <button type="submit" disabled={busy} className="btn-primary w-full disabled:opacity-50">{t(busy ? 'login.loading' : 'login.submit')}</button>
      <div className="space-y-2 text-center text-sm">
        {lost && <p className="rounded-lg bg-brand-50 p-3 text-left text-gray-700">{t('login.noRecovery')} <a href={`mailto:${PRIVACY_CONTACT_EMAIL}?subject=${encodeURIComponent('Takatak MEV — vérification en deux étapes')}`} className="break-all font-medium text-brand-700 hover:underline">{PRIVACY_CONTACT_EMAIL}</a></p>}
        <p><button type="button" onClick={() => { setLost(!lost); setCode(''); setError(null); field.current?.focus(); }} className="text-brand-700 hover:underline">{t(lost ? 'login.havePhone' : 'login.lostPhone')}</button></p>
        <p><button type="button" onClick={() => onRestart()} className="text-gray-600 hover:underline">{t('login.restart')}</button></p>
      </div>
    </form>
  );
}
