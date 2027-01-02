/**
 * Mon compte : qui est connecté, et son mot de passe. Avec un mot de passe temporaire, c'est le seul écran ouvert (l'API
 * refuse tout le reste) : une carte simple, sans menu, qui tient sur un téléphone.
 */
import React, { useState } from 'react';
import { useRouter } from 'next/router';
import LanguageSwitcher from '../components/LanguageSwitcher';
import Layout from '../components/Layout';
import PasswordForm from '../components/PasswordForm';
import PinForm from '../components/PinForm';
import TwoSteps from '../components/TwoSteps';
import { useI18n } from '../lib/i18n';
import { fullName, roleLabel, signOut, useUser } from '../lib/session';
import { useStation } from '../lib/station';

export default function AccountPage() {
  const router = useRouter();
  const { t } = useI18n();
  const user = useUser();
  const shared = !!useStation();
  const [done, setDone] = useState(false);

  if (user?.mustChangePassword) {
    return (
      <div className="min-h-screen bg-brand-900 flex flex-col items-center justify-center px-4 pt-8 pb-24">
        <LanguageSwitcher tone="dark" className="mb-4" />
        <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 sm:p-8">
          <p className="text-sm text-gray-500">Takatak MEV · {user.username}</p>
          <h1 className="mt-1 text-2xl font-bold text-brand-900">{t('account.first')}</h1>
          <p className="mt-2 mb-6 text-sm text-gray-600">{t('account.firstNote')}</p>
          <PasswordForm user={user} onDone={() => router.push('/')} />
        </div>
        <button type="button" onClick={() => { signOut(); router.push('/login'); }} className="mt-4 text-sm text-blue-200 hover:text-white hover:underline">{t('nav.logout')}</button>
      </div>
    );
  }

  return (
    <Layout>
      <div className="max-w-xl mx-auto space-y-6">
        <h2 className="text-2xl font-bold text-gray-900">{t('account.title')}</h2>
        {user && (
          <>
            <div className="card">
              <p className="text-lg font-semibold text-gray-900">{fullName(user)}</p>
              <dl className="mt-3 grid grid-cols-[auto,1fr] gap-x-6 gap-y-2 text-sm">
                <dt className="text-gray-500">{t('account.username')}</dt>
                <dd className="font-mono break-all">{user.username}</dd>
                <dt className="text-gray-500">{t('account.role')}</dt>
                <dd>{t(roleLabel(user.role))}</dd>
              </dl>
            </div>
            {(shared || user.stations || user.hasPin) && !user.operatorClosed && <PinForm user={user} first={shared} />}
            <div className="card">
              <h3 className="font-semibold text-gray-900">{t('account.password')}</h3>
              <p className="mt-1 mb-4 text-sm text-gray-500">{t('account.passwordNote')}</p>
              {done && <div role="status" className="mb-4 bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-800">{t('account.done')}</div>}
              <PasswordForm user={user} onDone={() => setDone(true)} />
            </div>
            {!user.operatorClosed && <TwoSteps user={user} />}
          </>
        )}
      </div>
    </Layout>
  );
}
