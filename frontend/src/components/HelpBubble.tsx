/**
 * Bulle d'aide discrète, coin inférieur droit (directive TAKATAK du 2026-12-06) : petite, jamais par-dessus un bouton.
 * Les pages lui laissent la place en bas (classe `pb-24`), et tools/demo-video/check-site.mjs le vérifie sur mobile.
 * Ce qu'elle ouvre (HelpPanel, et toutes les réponses) arrive après la page, sans l'attendre : la réponse à une panne de
 * connexion doit être là quand la connexion n'y est plus.
 */
import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useI18n } from '../lib/i18n';

const load = () => import('./HelpPanel');
const HelpPanel = dynamic(load, { ssr: false });

export default function HelpBubble({ signedIn }: { signedIn: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  useEffect(() => { const timer = setTimeout(() => void load().catch(() => undefined), 3000); return () => clearTimeout(timer); }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="fixed bottom-3 right-3 z-40 flex flex-col items-end gap-2 print:hidden" data-testid="help-bubble">
      {open && <HelpPanel signedIn={signedIn} onClose={() => setOpen(false)} />}
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
              aria-label={open ? t('help.close') : t('help.open')} title={open ? t('help.close') : t('help.open')}
              className="h-10 w-10 rounded-full bg-brand-900/90 text-white text-base font-semibold shadow-lg ring-1 ring-white/30 hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
        {open ? '×' : '?'}
      </button>
    </div>
  );
}
