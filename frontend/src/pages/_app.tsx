import type { AppProps } from 'next/app';
import React, { useEffect } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import '../styles/globals.css';
import HelpBubble from '../components/HelpBubble';
import LanguageSwitcher from '../components/LanguageSwitcher';
import SignupPopup from '../components/SignupPopup';
import { HOME } from '../lib/home-content';
import { LanguageProvider, MessageKey, useI18n } from '../lib/i18n';
import { hasSession, useSignedIn } from '../lib/session';
import { SITE_URL } from '../lib/site';
import { useStation } from '../lib/station';

/**
 * Pages without the signed-in menu get a slim sticky header with the language switcher: always visible while
 * scrolling, and never on top of a form field (a fixed pill was, on phones).
 */
const PUBLIC_PAGES = new Set(['/login', '/register', '/aide', '/confidentialite', '/404', '/500']);

/** Translated <title> per page; signed-in screens are kept out of search engines. */
const TITLES: Record<string, MessageKey> = {
  '/login': 'title.login',
  '/register': 'title.register',
  '/aide': 'title.help',
  '/confidentialite': 'title.privacy',
  '/404': 'missing.title',
  '/500': 'broken.title',
  '/': 'nav.dashboard',
  '/transactions': 'nav.transactions',
  '/transactions/new': 'nav.newSale',
  '/transactions/scan': 'nav.transactions',
  '/transactions/[id]': 'nav.transactions',
  '/transactions/[id]/revise': 'nav.transactions',
  '/transactions/[id]/correct': 'nav.transactions',
  '/transactions/[id]/split': 'nav.transactions',
  '/transactions/[id]/bills': 'nav.transactions',
  '/transactions/[id]/move': 'nav.transactions',
  '/menu': 'nav.menu',
  '/menu/history': 'kept.title',
  '/closings': 'nav.closings',
  '/closings/[id]': 'nav.closings',
  '/devices': 'nav.devices',
  '/reports/sales': 'nav.reports',
  '/reports/book': 'nav.reports',
  '/reports/user-report': 'nav.reports',
  '/team': 'nav.team',
  '/activity': 'nav.activity',
  '/account': 'nav.account',
  '/settings': 'nav.settings',
};

/** What a search engine may list, and what a shared link shows. Everything else is private, or says that there is nothing. */
const LISTED = new Set(['/', '/login', '/register', '/aide', '/confidentialite']);

function PageHead({ pathname, isPublic }: { pathname: string; isPublic: boolean }) {
  const { t, lang } = useI18n();
  const home = isPublic && pathname === '/';
  const key = TITLES[pathname];
  const title = home ? HOME[lang].title : key ? `${t(key)} · Takatak MEV` : 'Takatak MEV';
  return (
    <Head>
      <title>{title}</title>
      <meta name="description" content={t('meta.description')} />
      {isPublic && LISTED.has(pathname) ? (
        <>
          <link rel="canonical" href={`${SITE_URL}${pathname}`} />
          <meta property="og:type" content="website" />
          <meta property="og:site_name" content="Takatak MEV" />
          <meta property="og:title" content={title} />
          <meta property="og:description" content={t('meta.description')} />
          <meta property="og:url" content={`${SITE_URL}${pathname}`} />
          <meta property="og:image" content={`${SITE_URL}/partage.png`} />
          <meta property="og:image:width" content="1200" />
          <meta property="og:image:height" content="630" />
          <meta name="twitter:card" content="summary_large_image" />
        </>
      ) : <meta name="robots" content="noindex, nofollow" />}
    </Head>
  );
}

const SignIn = () => <>{useI18n().t('login.submit')}</>;

/** The first thing that the keyboard reaches, on every page: past the menu, straight to what the page is about. */
function SkipLink() {
  const { t } = useI18n();
  return <a href="#page" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-medium focus:text-brand-900 focus:shadow-lg print:hidden">{t('nav.skip')}</a>;
}

export default function App({ Component, pageProps }: AppProps) {
  const router = useRouter();
  const signedIn = useSignedIn();
  const shared = !!useStation();
  useEffect(() => { document.documentElement.toggleAttribute('data-session', hasSession()); }, [signedIn]);
  // The page shown when the service cannot be reached; nothing else of the site is kept (public/sw.js).
  useEffect(() => { if (process.env.NODE_ENV === 'production') navigator.serviceWorker?.register('/sw.js').catch(() => undefined); }, []);

  const home = router.pathname === '/' && !signedIn;
  const isPublic = home || PUBLIC_PAGES.has(router.pathname);
  return (
    <LanguageProvider>
      <PageHead pathname={router.pathname} isPublic={isPublic} />
      <SkipLink />
      {isPublic && (
        <header className={`sticky top-0 z-40 py-2 backdrop-blur ${home ? 'bg-takatak-navy/95' : 'bg-brand-900/95 px-4'}`} data-testid="public-header" data-visitor={home || undefined}>
          <div className={`flex items-center gap-4 ${home ? 'mx-auto max-w-6xl px-5 sm:px-8' : ''}`}>
            <Link href="/" className="mr-auto text-sm font-semibold tracking-tight text-white">Takatak MEV</Link>
            {home && <Link href="/login" className="hidden text-sm font-medium text-white underline-offset-4 hover:underline sm:block"><SignIn /></Link>}
            <LanguageSwitcher tone="dark" />
          </div>
        </header>
      )}
      {isPublic ? <main id="page" tabIndex={-1} className="focus:outline-none"><Component {...pageProps} /></main> : <Component {...pageProps} />}
      {(home || router.pathname === '/login') && !shared && <SignupPopup key={router.pathname} wait={home ? 20_000 : undefined} />}
      <HelpBubble signedIn={signedIn} />
    </LanguageProvider>
  );
}
