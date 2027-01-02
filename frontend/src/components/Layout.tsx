/**
 * Main Layout — navigation, offline banner, content. Used by all authenticated pages.
 * On a large screen the menu stays at the left; on a phone or a tablet it opens over the page, from a bar at the top.
 * On paper there is only the content of the page.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import LanguageSwitcher from './LanguageSwitcher';
import UrgentBanner from './UrgentBanner';
import { MessageKey, useI18n } from '../lib/i18n';
import { isManager, readUser, roleLabel, signOut, useUser } from '../lib/session';
import { keepPlace, useStation } from '../lib/station';

/** These screens are in French only (docs/DECISIONS.md, D-2): a screen reader set to another language is told so. */
const IN_FRENCH = ['/transactions', '/devices', '/reports', '/settings'];

/** `footer`: stays at the bottom of the screen while the page scrolls (it leaves the right corner to the help bubble). */
interface LayoutProps { children: React.ReactNode; footer?: React.ReactNode }

/** `managers`: the API refuses these pages to a cashier, so their menu does not offer them. */
const navItems: { href: string; label: MessageKey; icon: string; managers?: boolean }[] = [
  { href: '/',                    label: 'nav.dashboard',    icon: '📊' },
  { href: '/transactions',        label: 'nav.transactions', icon: '🧾' },
  { href: '/transactions/new',    label: 'nav.newSale',      icon: '➕' },
  { href: '/menu',                label: 'nav.menu',         icon: '🍽️' },
  { href: '/closings',            label: 'nav.closings',     icon: '💵' },
  { href: '/devices',             label: 'nav.devices',      icon: '💻' },
  { href: '/reports/sales',       label: 'nav.reports',      icon: '📋', managers: true },
  { href: '/team',                label: 'nav.team',         icon: '👥', managers: true },
  { href: '/activity',            label: 'nav.activity',     icon: '🕑', managers: true },
  { href: '/settings',            label: 'nav.settings',     icon: '⚙️' },
];

export default function Layout({ children, footer }: LayoutProps) {
  const router = useRouter();
  const { t } = useI18n();
  const [offline, setOffline]   = useState(false);
  const user = useUser();

  useEffect(() => {
    const handleOnline  = () => setOffline(false);
    const handleOffline = () => setOffline(true);
    window.addEventListener('online',  handleOnline);
    window.addEventListener('offline', handleOffline);
    setOffline(!navigator.onLine);
    return () => {
      window.removeEventListener('online',  handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Every page with this menu needs a session, and a password chosen by its user.
  const { replace, pathname } = router;
  const temporary = user?.mustChangePassword === true;
  useEffect(() => {
    if (!localStorage.getItem('takatak_token')) replace('/login');
    else if (temporary && pathname !== '/account') replace('/account');
  }, [temporary, pathname, replace]);

  const { push } = router;
  const logout = useCallback(() => {
    signOut();
    void push('/login');
  }, [push]);

  // A shared tablet: someone else takes it, or nobody has touched it for a while. « Qui sert ? » comes back, and each one finds their page again.
  const station = useStation();
  const change = useCallback(() => {
    const before = readUser();
    if (before) keepPlace(before.id, window.location.pathname + window.location.search);
    logout();
  }, [logout]);
  const lock = station && user ? station.lockMinutes * 60_000 : 0;
  useEffect(() => {
    if (!lock) return;
    let last = Date.now();
    const tooLong = () => { if (Date.now() - last <= lock) return false; change(); return true; };
    // A tablet that slept: its timers did too, and whoever wakes it up with a touch is maybe someone else.
    const touched = () => { if (!tooLong()) last = Date.now(); };
    const signs = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
    signs.forEach((s) => window.addEventListener(s, touched, { passive: true }));
    document.addEventListener('visibilitychange', tooLong);
    const timer = window.setInterval(tooLong, 3_000);
    return () => {
      signs.forEach((s) => window.removeEventListener(s, touched));
      document.removeEventListener('visibilitychange', tooLong);
      window.clearInterval(timer);
    };
  }, [lock, change]);
  const person = station && user && (
    <button type="button" onClick={change} title={t('nav.switch')} aria-label={`${user.firstName || user.username} : ${t('nav.switch')}`} data-testid="change-person"
            className="flex h-10 min-w-0 items-center justify-center gap-2 rounded-lg bg-white px-3 text-sm font-semibold text-brand-900 hover:bg-brand-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
      <span className="truncate">{user.firstName || user.username}</span><span aria-hidden="true">⇄</span>
    </button>
  );

  const lang = IN_FRENCH.some((start) => pathname.startsWith(start)) ? 'fr-CA' : undefined;

  // The menu of a phone: closed by a choice, by Escape or by touching the page. The focus goes in, and back to the button.
  const [menuOpen, setMenuOpen] = useState(false);
  const menu = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    menu.current?.querySelector<HTMLElement>('nav a')?.focus();
    const button = menuButton.current;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); button?.focus(); };
  }, [menuOpen]);

  return (
    <div className="flex flex-col lg:flex-row h-screen h-dvh bg-gray-50 print:block print:h-auto print:bg-white">
      <header className="lg:hidden flex items-center gap-3 bg-brand-900 px-3 py-2 text-white print:hidden" data-testid="mobile-header">
        <button ref={menuButton} type="button" onClick={() => setMenuOpen(true)} aria-expanded={menuOpen} aria-controls="menu" aria-label={t('nav.openMenu')}
                className="h-10 w-10 rounded-lg text-xl leading-none hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">☰</button>
        <h1 className={`font-semibold ${person ? 'sr-only sm:not-sr-only' : ''}`}>Takatak MEV</h1>
        {person}
        <LanguageSwitcher tone="dark" className="ml-auto shrink-0" />
      </header>
      {menuOpen && <div className="fixed inset-0 z-50 bg-black/50 lg:hidden print:hidden" onClick={() => setMenuOpen(false)} data-testid="menu-backdrop" />}

      {/* Menu. Hidden (out of the keyboard's way too) on a phone until it is opened. */}
      <aside id="menu" ref={menu} className={`${menuOpen ? 'fixed inset-y-0 left-0 z-50 flex shadow-2xl' : 'hidden'} lg:static lg:flex lg:shadow-none w-64 shrink-0 overflow-y-auto bg-brand-900 text-white flex-col print:!hidden`}>
        <div className="p-5 border-b border-brand-700 relative">
          <h1 className="text-xl font-bold">Takatak MEV</h1>
          <p className="text-xs text-blue-300 mt-1">{t('app.subtitle')}</p>
          <LanguageSwitcher tone="dark" className="mt-3 hidden lg:inline-flex" />
          {person && <div className="mt-3 hidden lg:block [&>button]:w-full">{person}</div>}
          <button type="button" onClick={() => setMenuOpen(false)} aria-label={t('nav.closeMenu')} className="lg:hidden absolute right-3 top-3 h-10 w-10 rounded-lg text-xl leading-none hover:bg-brand-700">×</button>
        </div>

        <nav className="flex-1 p-4 space-y-1" onClick={() => setMenuOpen(false)}>
          {navItems.filter((item) => !item.managers || isManager(user)).map((item) => {
            const active = pathname === item.href || (item.href === '/reports/sales' && pathname.startsWith('/reports/'));
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-3 px-3 py-2.5 lg:py-2 rounded-lg text-sm transition-colors
                  ${active
                    ? 'bg-brand-500 text-white font-medium'
                    : 'text-blue-200 hover:bg-brand-700 hover:text-white'}`}
              >
                <span aria-hidden="true">{item.icon}</span>
                <span>{t(item.label)}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-brand-700" onClick={() => setMenuOpen(false)}>
          {user && (
            <Link
              href="/account"
              aria-current={pathname === '/account' ? 'page' : undefined}
              className={`block rounded-lg px-3 py-2 mb-1 transition-colors ${pathname === '/account' ? 'bg-brand-500' : 'hover:bg-brand-700'}`}
            >
              <span className="block text-sm text-white break-all">{user.username}</span>
              <span className={`block text-xs ${pathname === '/account' ? 'text-blue-100' : 'text-blue-200'}`}>{t(roleLabel(user.role))} · {t('nav.account')}</span>
            </Link>
          )}
          <button
            onClick={station ? change : logout}
            className="w-full text-left text-xs text-blue-300 hover:text-white px-3 py-2"
          >
            {t(station ? 'nav.switch' : 'nav.logout')}
          </button>
          <Link href="/confidentialite" className="block text-xs text-blue-300 hover:text-white px-3 py-1">
            {t('footer.privacy')}
          </Link>
        </div>
      </aside>

      {/* Main content. On paper: the page itself, without the banners around it. */}
      <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden print:block print:overflow-visible [&>*:not([data-page])]:print:hidden">
        {/* The sales are signed by the server: without a connection to it, nothing can be issued here. */}
        {offline && (
          <div role="status" className="bg-amber-100 text-amber-900 text-center text-sm py-2 px-4 font-medium" data-testid="offline-banner">
            ⚠️ {t('nav.offline')}
          </div>
        )}
        <UrgentBanner />
        {user?.operatorClosed && (
          <div role="status" className="bg-gray-700 text-white text-center text-sm py-2 px-4 font-medium" data-testid="closed-banner">
            {t('nav.closed')}
          </div>
        )}
        {/* pb-24: room for the help bubble (bottom right), so it never covers a button. In the order of the keyboard: a page with
            nothing to press still scrolls, and the first link of every page leads here (_app.tsx). */}
        <div data-page id="page" role="region" aria-label={t('nav.content')} tabIndex={0} lang={lang} className="flex-1 overflow-auto p-4 pb-24 sm:p-6 sm:pb-24 print:overflow-visible print:p-0">
          {children}
        </div>
        {footer && <div lang={lang}>{footer}</div>}
      </main>
    </div>
  );
}
