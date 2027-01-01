import type { AppProps } from 'next/app';
import React, { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import '../styles/globals.css';
import HelpBubble from '../components/HelpBubble';
import LanguageSwitcher from '../components/LanguageSwitcher';
import SignupPopup from '../components/SignupPopup';
import { LanguageProvider, MessageKey, useI18n } from '../lib/i18n';

/**
 * Pages without the signed-in menu get a slim sticky header with the language switcher: always visible while
 * scrolling, and never on top of a form field (a fixed pill was, on phones).
 */
const PUBLIC_PAGES = new Set(['/login', '/register', '/confidentialite']);
/** Signed in, but without the menu: the password must be chosen before the menu can work. */
const BARE_PAGES = new Set(['/password']);

/** Translated <title> per page; signed-in screens are kept out of search engines. */
const TITLES: Record<string, MessageKey> = {
  '/login': 'title.login',
  '/register': 'title.register',
  '/confidentialite': 'title.privacy',
  '/': 'nav.dashboard',
  '/transactions': 'nav.transactions',
  '/transactions/new': 'nav.newSale',
  '/transactions/[id]': 'nav.transactions',
  '/devices': 'nav.devices',
  '/reports/user-report': 'nav.reports',
  '/staff': 'nav.staff',
  '/settings': 'nav.settings',
  '/password': 'nav.password',
};

function PageHead({ pathname, isPublic }: { pathname: string; isPublic: boolean }) {
  const { t } = useI18n();
  const key = TITLES[pathname];
  return (
    <Head>
      <title>{key ? `${t(key)} · Takatak MEV` : 'Takatak MEV'}</title>
      <meta name="description" content={t('meta.description')} />
      {!isPublic && <meta name="robots" content="noindex, nofollow" />}
    </Head>
  );
}

export default function App({ Component, pageProps }: AppProps) {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    try { setSignedIn(Boolean(localStorage.getItem('takatak_token'))); } catch { setSignedIn(false); }
  }, [router.pathname]);

  const isPublic = PUBLIC_PAGES.has(router.pathname);
  return (
    <LanguageProvider>
      <PageHead pathname={router.pathname} isPublic={isPublic} />
      {(isPublic || BARE_PAGES.has(router.pathname)) && (
        <header className="sticky top-0 z-40 flex items-center justify-between bg-brand-900/95 px-4 py-2 backdrop-blur" data-testid="public-header">
          <Link href="/login" className="text-sm font-semibold tracking-tight text-white">Takatak MEV</Link>
          <LanguageSwitcher tone="dark" />
        </header>
      )}
      <Component {...pageProps} />
      {router.pathname === '/login' && <SignupPopup />}
      <HelpBubble signedIn={signedIn} />
    </LanguageProvider>
  );
}
