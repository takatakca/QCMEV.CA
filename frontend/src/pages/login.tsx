import React, { useCallback, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import LoginCode from '../components/LoginCode';
import SignUpLink from '../components/SignUpLink';
import WhoServes from '../components/WhoServes';
import { login } from '../lib/api';
import { MessageKey, useI18n } from '../lib/i18n';
import { errorKey, saveSession, SessionUser, trustOf } from '../lib/session';
import { markRegistered, PRIVACY_CONTACT_EMAIL } from '../lib/site';
import { takePlace, useStation } from '../lib/station';

export default function LoginPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);
  const [forgot, setForgot]     = useState(false);
  /** The password was right; a code is asked (components/LoginCode.tsx). */
  const [ticket, setTicket]     = useState('');
  const station = useStation();
  /** On a shared tablet: the usual form, asked for, or needed; then why. */
  const [withPassword, setWithPassword] = useState<{ why?: MessageKey } | null>(null);
  const toPassword = useCallback((why?: MessageKey) => setWithPassword({ why }), []);

  const enter = (session: { accessToken: string; user: SessionUser }) => {
    saveSession(session);
    const { user } = session;
    // On a shared tablet, one who has no PIN yet is offered one.
    router.push(user.mustChangePassword || (station && !user.hasPin) ? '/account' : station ? takePlace(user.id) : '/');
  };
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const { data } = await login(username.trim(), password, trustOf(username)); // phone keyboards add a space after a suggestion
      markRegistered(); // even before the code: who knows the password has an account
      if (data.twoSteps) setTicket(data.ticket);
      else enter(data);
    } catch (err: any) {
      setError(t(err.response?.status === 401 ? 'login.invalid' : errorKey(err)));
    } finally {
      setLoading(false);
    }
  };

  if (station && !withPassword) {
    return (
      <div className="min-h-screen bg-brand-900 flex flex-col items-center justify-center px-4 pt-8 pb-24">
        <div className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl sm:p-8"><WhoServes station={station} onPassword={toPassword} /></div>
      </div>
    );
  }
  return (
    <div data-not-shared={withPassword ? undefined : true} className="min-h-screen bg-brand-900 flex flex-col items-center justify-center px-4 pt-8 pb-24">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-8">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-brand-900">Takatak MEV</h1>
          <p className="text-sm text-gray-500 mt-1">{t('app.subtitle')}</p>
        </div>

        {withPassword?.why && <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="why-password">{t(withPassword.why)}</p>}
        {ticket ? (
          <LoginCode username={username} ticket={ticket} shared={!!station} onDone={enter} onRestart={(why) => { setTicket(''); setPassword(''); setError(why ? t(why) : ''); }} />
        ) : (
          <>
            {station && <p className="mb-4 text-center"><button type="button" onClick={() => setWithPassword(null)} className="text-sm font-medium text-brand-700 hover:underline">{t('who.back')}</button></p>}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-username" className="block text-sm font-medium text-gray-700 mb-1">
                  {t('login.username')}
                </label>
                <input
                  id="login-username"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-sm font-medium text-gray-700 mb-1">
                  {t('login.password')}
                </label>
                <input
                  id="login-password"
                  autoComplete="current-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                />
              </div>

              {error && (
                <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full btn-primary disabled:opacity-50"
              >
                {loading ? t('login.loading') : t('login.submit')}
              </button>
            </form>

            <div className="mt-4 text-center text-sm">
              <button type="button" onClick={() => setForgot(!forgot)} aria-expanded={forgot} className="text-brand-700 hover:underline">{t('login.forgot')}</button>
              {forgot && (
                <div className="mt-2 space-y-2 rounded-lg bg-brand-50 p-3 text-left text-gray-700">
                  <p>{t('login.forgotTeam')}</p>
                  <p>{t('login.forgotAlone')} <a href={`mailto:${PRIVACY_CONTACT_EMAIL}?subject=${encodeURIComponent('Takatak MEV — mot de passe')}`} className="text-brand-700 font-medium hover:underline break-all">{PRIVACY_CONTACT_EMAIL}</a></p>
                </div>
              )}
            </div>

            <p className="mt-6 text-center text-sm text-gray-500">
              {t('login.new')} <SignUpLink className="text-brand-700 font-medium hover:underline">{t('login.create')}</SignUpLink>
            </p>
          </>
        )}
        <p className="mt-4 text-center text-xs text-amber-900">
          {t('footer.uncertified')}
        </p>
      </div>
      <Link href="/confidentialite" className="mt-4 text-xs text-blue-200 hover:text-white hover:underline">{t('footer.privacy')}</Link>
    </div>
  );
}
