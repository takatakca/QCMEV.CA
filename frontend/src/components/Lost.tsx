/** Une page qui n'existe pas, ou que le site n'a pas pu montrer : ce qui s'est passé, et par où continuer. */
import React from 'react';
import Link from 'next/link';
import type { MessageKey } from '../lib/i18n';
import { useI18n } from '../lib/i18n';
import { useSignedIn } from '../lib/session';

export default function Lost({ what }: { what: 'missing' | 'broken' }) {
  const { t } = useI18n();
  const signedIn = useSignedIn();
  return (
    <main className="mx-auto flex min-h-[80vh] max-w-xl flex-col items-start justify-center px-5 pb-24">
      <h1 className="text-3xl font-bold text-gray-900">{t(`${what}.title` as MessageKey)}</h1>
      <p className="mt-3 text-gray-600">{t(`${what}.text` as MessageKey)}</p>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
        {what === 'broken' && <button type="button" onClick={() => window.location.reload()} className="btn-primary">{t('broken.again')}</button>}
        <Link href="/" className={what === 'broken' ? 'font-medium text-brand-700 underline underline-offset-4' : 'btn-primary'}>{t(signedIn ? 'missing.dashboard' : 'missing.home')}</Link>
      </div>
    </main>
  );
}
