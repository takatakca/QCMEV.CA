/** Changer son propre mot de passe : l'actuel est redemandé, le nouveau a 12 caractères ou plus (PUT /api/auth/password). */
import React, { useState } from 'react';
import { changePassword } from '../lib/api';
import { MessageKey, useI18n } from '../lib/i18n';
import { errorKey, MAX_PASSWORD, passwordProblem, saveSession, SessionUser } from '../lib/session';

const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500';

export default function PasswordForm({ user, onDone }: { user: SessionUser; onDone: () => void }) {
  const { t } = useI18n();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const problem = passwordProblem(next);
    if (problem) return setError(problem);
    if (next !== confirm) return setError('reg.mismatch');
    setSaving(true);
    try {
      const r = await changePassword(current, next);
      setCurrent(''); setNext(''); setConfirm('');
      onDone();
      saveSession(r.data); // the older sessions, this one included, have just ended
    } catch (err) {
      setError(errorKey(err));
    } finally {
      setSaving(false);
    }
  };

  const input = (id: string, label: MessageKey, value: string, set: (v: string) => void, autoComplete: 'current-password' | 'new-password') => (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">{t(label)}</label>
      <input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => set(e.target.value)} autoComplete={autoComplete} autoCapitalize="none" spellCheck={false} maxLength={autoComplete === 'new-password' ? MAX_PASSWORD : 200} required className={field} />
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-4">
      {/* Password managers need to know whose password this is. */}
      <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
      {input('pw-current', user.mustChangePassword ? 'account.currentTemporary' : 'account.current', current, setCurrent, 'current-password')}
      {input('pw-new', 'account.new', next, setNext, 'new-password')}
      {input('pw-confirm', 'account.confirm', confirm, setConfirm, 'new-password')}
      <label className="flex items-center gap-2 text-sm text-gray-600">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> {t('account.show')}
      </label>
      {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{t(error)}</div>}
      <button type="submit" disabled={saving} className="w-full sm:w-auto btn-primary disabled:opacity-50">{saving ? t('account.saving') : t('account.save')}</button>
    </form>
  );
}
