/** Une réponse de l'aide : des paragraphes, des étapes numérotées, et la page officielle quand il y en a une. */
import React from 'react';
import { HELP, OFFICIAL, TopicId, typeset } from '../lib/help';
import { useI18n } from '../lib/i18n';
import { CONTACT, MY_ACCOUNT } from '../lib/sales';

export default function HelpAnswer({ id }: { id: TopicId }) {
  const { lang } = useI18n();
  const page = OFFICIAL[id];
  return (
    <div className="space-y-2 text-sm text-gray-700">
      {HELP[lang].topics[id].a.map((block, i) => (Array.isArray(block)
        ? <ol key={i} className="list-decimal space-y-1.5 pl-5 marker:text-gray-600">{block.map((step) => <li key={step}>{typeset(step)}</li>)}</ol>
        : <p key={i}>{typeset(block)}</p>))}
      {page && <p><a href={(page === 'account' ? MY_ACCOUNT : CONTACT)[lang === 'en' ? 'en' : 'fr']} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">{HELP[lang].official[page]}</a></p>}
    </div>
  );
}
