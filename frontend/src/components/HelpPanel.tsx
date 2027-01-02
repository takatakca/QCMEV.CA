/** Ce que la bulle d'aide ouvre : d'abord les questions de la page où l'on est, avec leur réponse sur place ; puis le reste. */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import HelpAnswer from './HelpAnswer';
import SignUpLink from './SignUpLink';
import { HELP, TopicId, topicsFor, typeset } from '../lib/help';
import { useI18n } from '../lib/i18n';
import { PRIVACY_CONTACT_EMAIL } from '../lib/site';

const item = 'block w-full rounded-lg px-3 py-2 text-left text-sm text-gray-700 hover:bg-brand-50 hover:text-brand-900';

export default function HelpPanel({ signedIn, onClose }: { signedIn: boolean; onClose: () => void }) {
  const { t, lang } = useI18n();
  const { pathname } = useRouter();
  const [topic, setTopic] = useState<TopicId | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  // A visitor asks nothing yet, but at the sign-in: a forgotten password, a shared tablet.
  const topics = signedIn || pathname === '/login' ? topicsFor(pathname) : [];
  useEffect(() => { panel.current?.querySelector<HTMLElement>('a,button')?.focus(); panel.current?.scrollTo({ top: 0 }); }, [topic]);

  return (
    <div ref={panel} role="dialog" aria-label={t('help.title')} className="max-h-[70dvh] w-72 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl border border-gray-200 bg-white p-2 shadow-xl sm:w-80" data-testid="help-panel">
      {topic ? (
        <>
          <button type="button" onClick={() => setTopic(null)} className={`${item} text-brand-700`}>← {HELP[lang].back}</button>
          <p className="px-3 pb-2 pt-1 font-semibold text-gray-900">{typeset(HELP[lang].topics[topic].q)}</p>
          <div className="px-3 pb-3"><HelpAnswer id={topic} /></div>
        </>
      ) : (
        <>
          {topics.length > 0 && (
            <>
              <p className="px-3 pb-1 pt-1 text-sm font-semibold text-gray-900">{t('help.howto')}</p>
              <ul>{topics.map((id) => <li key={id}><button type="button" onClick={() => setTopic(id)} className={item}>{typeset(HELP[lang].topics[id].q)}</button></li>)}</ul>
            </>
          )}
          <div className={topics.length ? 'mt-1 border-t border-gray-100 pt-1' : ''}>
            {pathname !== '/aide' && <Link href="/aide" className={item} onClick={onClose}>{t('help.all')}</Link>}
            {!signedIn && <SignUpLink className={item} onClick={onClose}>{t('help.start')}</SignUpLink>}
            {!signedIn && <Link href="/login" className={item} onClick={onClose}>{t('help.login')}</Link>}
            <Link href="/confidentialite" className={item} onClick={onClose}>{t('help.privacy')}</Link>
            <a href={`mailto:${PRIVACY_CONTACT_EMAIL}?subject=${encodeURIComponent('Takatak MEV — aide')}`} className={item}>
              {t('help.contact')} <span className="block text-xs text-gray-500">{PRIVACY_CONTACT_EMAIL}</span>
            </a>
          </div>
        </>
      )}
    </div>
  );
}
