/**
 * Bulle d'aide discrète, coin inférieur droit (directive TAKATAK du 2026-12-06) : petite, jamais par-dessus un bouton.
 * Les pages lui laissent la place en bas (classe `pb-24`), et tools/demo-video/check-site.mjs le vérifie sur mobile.
 */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import SignUpLink from './SignUpLink';
import { useI18n } from '../lib/i18n';
import { PRIVACY_CONTACT_EMAIL } from '../lib/site';

export default function HelpBubble({ signedIn }: { signedIn: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    panel.current?.querySelector<HTMLElement>('a,button')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const item = 'block rounded-lg px-3 py-2 text-sm text-gray-700 hover:bg-brand-50 hover:text-brand-900';
  return (
    <div className="fixed bottom-3 right-3 z-40 flex flex-col items-end gap-2 print:hidden" data-testid="help-bubble">
      {open && (
        <div ref={panel} role="dialog" aria-label={t('help.title')}
             className="w-64 rounded-xl border border-gray-200 bg-white p-2 shadow-xl">
          <p className="px-3 pt-1 pb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">{t('help.title')}</p>
          {!signedIn && <SignUpLink className={item} onClick={() => setOpen(false)}>{t('help.start')}</SignUpLink>}
          {!signedIn && <Link href="/login" className={item} onClick={() => setOpen(false)}>{t('help.login')}</Link>}
          <Link href="/confidentialite" className={item} onClick={() => setOpen(false)}>{t('help.privacy')}</Link>
          <a href={`mailto:${PRIVACY_CONTACT_EMAIL}?subject=${encodeURIComponent('Takatak MEV — aide')}`} className={item}>
            {t('help.contact')} <span className="block text-xs text-gray-400">{PRIVACY_CONTACT_EMAIL}</span>
          </a>
        </div>
      )}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
              aria-label={open ? t('help.close') : t('help.open')} title={open ? t('help.close') : t('help.open')}
              className="h-10 w-10 rounded-full bg-brand-900/90 text-white text-base font-semibold shadow-lg ring-1 ring-white/30 hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
        {open ? '×' : '?'}
      </button>
    </div>
  );
}
