import type { AppProps } from 'next/app';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import '../styles/globals.css';
import HelpBubble from '../components/HelpBubble';
import LanguageSwitcher from '../components/LanguageSwitcher';
import SignupPopup from '../components/SignupPopup';
import { LanguageProvider } from '../lib/i18n';

/**
 * Pages without the signed-in menu get a slim sticky header with the language switcher: always visible while
 * scrolling, and never on top of a form field (a fixed pill was, on phones).
 */
const PUBLIC_PAGES = new Set(['/login', '/register', '/confidentialite']);

export default function App({ Component, pageProps }: AppProps) {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    try { setSignedIn(Boolean(localStorage.getItem('takatak_token'))); } catch { setSignedIn(false); }
  }, [router.pathname]);

  const isPublic = PUBLIC_PAGES.has(router.pathname);
  return (
    <LanguageProvider>
      {isPublic && (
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
