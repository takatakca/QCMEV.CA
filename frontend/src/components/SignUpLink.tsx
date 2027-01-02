/** Le lien « Créer un compte », ou une demande par courriel quand les inscriptions sont fermées (lib/signup.ts). */
import React from 'react';
import Link from 'next/link';
import { useI18n } from '../lib/i18n';
import { ASK_FOR_ACCOUNT, useSignupOpen } from '../lib/signup';

export default function SignUpLink({ className, onClick, children }: { className?: string; onClick?: () => void; children: React.ReactNode }) {
  const { t } = useI18n();
  return useSignupOpen()
    ? <Link href="/register" className={className} onClick={onClick}>{children}</Link>
    : <a href={ASK_FOR_ACCOUNT} className={className} onClick={onClick}>{t('reg.ask')}</a>;
}
