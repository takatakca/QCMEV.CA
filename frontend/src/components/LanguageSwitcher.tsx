/** Sélecteur FR / EN / ES toujours visible (directive TAKATAK du 2026-12-06). */
import React from 'react';
import { LANGS, useI18n } from '../lib/i18n';

export default function LanguageSwitcher({ tone = 'light', className = '' }: { tone?: 'light' | 'dark'; className?: string }) {
  const { lang, setLang, t } = useI18n();
  const base = tone === 'dark'
    ? 'border-brand-700 bg-brand-900/60 text-blue-200'
    : 'border-gray-200 bg-white/95 text-gray-600 shadow-sm';
  return (
    <div role="group" aria-label={t('lang.label')} data-testid="language-switcher"
         className={`inline-flex items-center rounded-full border text-xs font-medium ${base} ${className}`}>
      {LANGS.map((l) => {
        const active = l === lang;
        return (
          <button key={l} type="button" lang={l} aria-pressed={active} title={t(`lang.${l}`)} onClick={() => setLang(l)}
                  className={`px-2.5 py-1 rounded-full uppercase transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500
                    ${active ? (tone === 'dark' ? 'bg-brand-500 text-white' : 'bg-brand-900 text-white') : 'hover:text-brand-700'}`}>
            {l}
          </button>
        );
      })}
    </div>
  );
}
