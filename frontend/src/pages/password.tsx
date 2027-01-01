/**
 * One's own password. Reached from the menu, and right after the sign-in when an administrator chose the current one: the
 * API then refuses everything else, so this page has no menu.
 */
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { ACCOUNTS_TEXT, explain } from '../lib/accounts-text';
import { changePassword } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { clearSession, getToken, saveSession, useSessionUser } from '../lib/session';

const MIN = 12;
const MAX_BYTES = 72; // what bcrypt reads: the API refuses more, rather than ignore the end

export default function PasswordPage() {
  const router = useRouter();
  const { lang } = useI18n();
  const s = ACCOUNTS_TEXT[lang];
  const user = useSessionUser();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (!getToken()) router.replace('/login'); }, [router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < MIN) return setError(s.password.tooShort);
    if (new TextEncoder().encode(next).length > MAX_BYTES) return setError(s.password.tooLong);
    if (next !== again) return setError(s.password.different);
    if (next === current) return setError(s.password.same);
    setBusy(true);
    setError('');
    try {
      saveSession((await changePassword(current, next)).data);
      setDone(true);
    } catch (err) {
      setError(explain(err, s));
    } finally {
      setBusy(false);
    }
  };

  const input = (id: string, label: string, value: string, set: (v: string) => void, autoComplete: string, describedBy?: string) => (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input id={id} type="password" required value={value} onChange={(e) => set(e.target.value)} autoComplete={autoComplete} aria-describedby={describedBy}
             className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500" />
    </div>
  );

  return (
    <div className="min-h-screen bg-brand-900 flex flex-col items-center justify-center px-4 pt-8 pb-24">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-8">
        <h1 className="text-xl font-bold text-brand-900">{s.password.title}</h1>
        {user && <p className="text-sm text-gray-500 mt-1 break-words">{user.username}</p>}
        {done ? (
          <div className="mt-6 space-y-4">
            <p role="status" className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-800">{s.password.done}</p>
            <button type="button" onClick={() => router.push('/')} className="w-full btn-primary">{s.password.continue}</button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-4">
            {user?.mustChangePassword && <p className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900" data-testid="must-change">{s.password.forced}</p>}
            {/* For the password manager: which account this password belongs to. */}
            <input type="text" name="username" value={user?.username ?? ''} autoComplete="username" readOnly hidden />
            {input('pw-current', s.password.current, current, setCurrent, 'current-password')}
            {input('pw-next', s.password.next, next, setNext, 'new-password', 'pw-hint')}
            <p id="pw-hint" className="text-xs text-gray-500">{s.password.hint}</p>
            {input('pw-again', s.password.again, again, setAgain, 'new-password')}
            {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{error}</div>}
            <button type="submit" disabled={busy} className="w-full btn-primary disabled:opacity-50">{busy ? s.password.busy : s.password.submit}</button>
            {user?.mustChangePassword
              ? <button type="button" onClick={() => { clearSession(); router.push('/login'); }} className="w-full text-sm text-gray-500 hover:underline">{s.password.signOut}</button>
              : <button type="button" onClick={() => router.push('/')} className="w-full text-sm text-gray-500 hover:underline">{s.team.cancel}</button>}
          </form>
        )}
      </div>
    </div>
  );
}
