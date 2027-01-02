/** Choisir son NIP pour les tablettes partagées, ou le retirer (PUT et DELETE /api/auth/pin). Le mot de passe est redemandé. */
import React, { useState } from 'react';
import { choosePin, removePin } from '../lib/api';
import { MessageKey, useI18n } from '../lib/i18n';
import { errorKey, patchUser, saveSession, SessionUser } from '../lib/session';

const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500';
const label = 'block text-sm font-medium text-gray-700 mb-1';

/** `first`: on a shared tablet, by someone who has no PIN yet. */
export default function PinForm({ user, first }: { user: SessionUser; first: boolean }) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [said, setSaid] = useState<{ key: MessageKey; good?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  const run = async (action: () => Promise<MessageKey>) => {
    setSaving(true);
    setSaid(null);
    try {
      setSaid({ key: await action(), good: true });
      setPassword(''); setPin(''); setAgain('');
    } catch (err) {
      setSaid({ key: errorKey(err) });
    } finally {
      setSaving(false);
    }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,8}$/.test(pin)) return setSaid({ key: 'err.pin_form' });
    if (pin !== again) return setSaid({ key: 'err.pin_mismatch' });
    return run(async () => {
      saveSession((await choosePin(password, pin)).data); // the sessions opened with an older PIN, maybe this one, have just ended
      return 'pin.done';
    });
  };
  const digits = (id: string, text: MessageKey, value: string, set: (v: string) => void) => (
    <div>
      <label htmlFor={id} className={label}>{t(text)}</label>
      <input id={id} type="password" inputMode="numeric" autoComplete="off" value={value} onChange={(e) => set(e.target.value.replace(/\D/g, ''))} maxLength={8} required className={`${field} font-mono tracking-widest`} />
    </div>
  );

  return (
    <form id="nip" onSubmit={submit} className="card space-y-4" data-testid="pin-form">
      <div>
        <h3 className="font-semibold text-gray-900">{t('pin.title')}</h3>
        {first && !user.hasPin && <p role="status" className="mt-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">{t('pin.now')}</p>}
        <p className="mt-1 text-sm text-gray-500">{t('pin.note')} {user.hasPin && t('pin.has')}</p>
        {(user.role === 'ADMIN' || user.byPin) && <p className="mt-1 text-sm text-gray-500">{t('pin.admin')}</p>}
      </div>
      <input type="text" name="username" autoComplete="username" value={user.username} readOnly hidden />
      <div>
        <label htmlFor="pin-password" className={label}>{t('account.current')}</label>
        <input id="pin-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200} required className={field} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {digits('pin-new', 'pin.new', pin, setPin)}
        {digits('pin-again', 'pin.confirm', again, setAgain)}
      </div>
      {said && <div role={said.good ? 'status' : 'alert'} className={`rounded-lg border p-3 text-sm ${said.good ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700'}`}>{t(said.key)}</div>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className="btn-primary disabled:opacity-50">{t('pin.save')}</button>
        {user.hasPin && <button type="button" disabled={saving} onClick={() => void run(async () => { await removePin(); patchUser({ hasPin: false }); return 'pin.removed'; })} className="btn-secondary disabled:opacity-50">{t('pin.remove')}</button>}
      </div>
    </form>
  );
}
