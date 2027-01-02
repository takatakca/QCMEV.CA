/**
 * Pop-up d'inscription (directive TAKATAK du 2026-12-06) : pousse vers la création de compte directe, dans la langue
 * du visiteur, avec l'offre nouveau client seulement si elle figure dans les notes du propriétaire
 * (NEXT_PUBLIC_NEW_CUSTOMER_OFFER ; aucun montant inventé). Jamais pour un navigateur déjà inscrit ou connecté ;
 * « Plus tard » le met en veille 30 jours. Il ne recueille aucun renseignement : il mène à /register.
 * Une personne de l'équipe qui arrive sur un nouvel appareil a déjà un accès : elle le dit (plus jamais de pop-up), ou va
 * droit au formulaire, et rien ne vient l'interrompre pendant qu'elle écrit ou qu'elle lit l'aide.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useI18n } from '../lib/i18n';
import { useSignupOpen } from '../lib/signup';
import { POPUP_SNOOZE_KEY, POPUP_SNOOZE_MS, markRegistered, newCustomerOffer, shouldOfferSignup } from '../lib/site';

/** `wait`: a visitor reads first; on the sign-in page it comes at once. */
export default function SignupPopup({ wait = 700 }: { wait?: number }) {
  const router = useRouter();
  const { lang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const allowed = useSignupOpen();
  const cta = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!shouldOfferSignup(localStorage)) return;
    const timer = window.setTimeout(() => setOpen(true), wait);
    const busy = (e: FocusEvent) => { if (e.target instanceof HTMLInputElement || (e.target instanceof Element && e.target.closest('[data-testid="help-bubble"]'))) window.clearTimeout(timer); };
    document.addEventListener('focusin', busy);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('focusin', busy);
    };
  }, [wait]);

  useEffect(() => {
    if (!open) return;
    cta.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') later(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const later = () => {
    try { localStorage.setItem(POPUP_SNOOZE_KEY, String(Date.now() + POPUP_SNOOZE_MS)); } catch { /* closes anyway */ }
    setOpen(false);
  };

  if (!open || !allowed) return null;
  const offer = newCustomerOffer(lang);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-gray-900/50 p-4 sm:items-center" data-testid="signup-popup">
      <div role="dialog" aria-modal="true" aria-labelledby="signup-popup-title"
           className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <button type="button" onClick={later} aria-label={t('popup.close')}
                className="absolute right-3 top-3 h-8 w-8 rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-700">×</button>
        <h2 id="signup-popup-title" className="pr-8 text-lg font-bold text-brand-900">{t('popup.title')}</h2>
        <p className="mt-2 text-sm text-gray-600">{t('popup.body')}</p>
        {offer && (
          <p className="mt-3 rounded-lg bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-900" data-testid="signup-offer">
            {t('popup.offer', { offer })}
          </p>
        )}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={later} className="btn-secondary">{t('popup.later')}</button>
          <button ref={cta} type="button" className="btn-primary"
                  onClick={() => { setOpen(false); router.push('/register'); }}>{t('popup.cta')}</button>
        </div>
        <button type="button" onClick={() => { markRegistered(); setOpen(false); }} className="mt-4 text-sm text-brand-700 hover:underline">{t('popup.have')}</button>
      </div>
    </div>
  );
}
