import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import SignUpLink from '../components/SignUpLink';
import { login } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { errorKey, saveSession } from '../lib/session';
import { markRegistered, PRIVACY_CONTACT_EMAIL } from '../lib/site';

export default function LoginPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);
  const [forgot, setForgot]     = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await login(username.trim(), password); // phone keyboards add a space after a suggestion
      saveSession(res.data);
      markRegistered();
      router.push(res.data.user.mustChangePassword ? '/account' : '/');
    } catch (err: any) {
      setError(t(err.response?.status === 401 ? 'login.invalid' : errorKey(err)));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-900 flex flex-col items-center justify-center px-4 pt-8 pb-24">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-8">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-brand-900">Takatak MEV</h1>
          <p className="text-sm text-gray-500 mt-1">{t('app.subtitle')}</p>
        </div>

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
        <p className="mt-4 text-center text-xs text-amber-900">
          {t('footer.uncertified')}
        </p>
      </div>
      <Link href="/confidentialite" className="mt-4 text-xs text-blue-200 hover:text-white hover:underline">{t('footer.privacy')}</Link>
    </div>
  );
}
