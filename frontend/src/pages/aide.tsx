/** L'aide, pour tout le monde : les mêmes réponses que la bulle, toutes ensemble, avec une recherche. Une adresse par question : /aide#split. */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import HelpAnswer from '../components/HelpAnswer';
import { findTopics, GROUP_IDS, HELP, TopicId, topicsIn, typeset } from '../lib/help';
import { useI18n } from '../lib/i18n';
import { useSignedIn } from '../lib/session';
import { PRIVACY_CONTACT_EMAIL } from '../lib/site';

export default function HelpPage() {
  const { lang, t } = useI18n();
  const signedIn = useSignedIn();
  const c = HELP[lang];
  const [words, setWords] = useState('');
  const [open, setOpen] = useState<TopicId[]>([]);
  const found = findTopics(lang, words);

  useEffect(() => {
    const show = () => {
      const id = decodeURIComponent(window.location.hash.slice(1)) as TopicId;
      if (!HELP.fr.topics[id]) return;
      setWords('');
      setOpen((was) => (was.includes(id) ? was : [...was, id]));
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
    };
    show();
    window.addEventListener('hashchange', show);
    return () => window.removeEventListener('hashchange', show);
  }, []);

  const searching = !!words.trim();
  const isOpen = (id: TopicId) => open.includes(id) || (searching && found.length <= 2);
  return (
    <div className="min-h-screen bg-gray-50 px-4 pb-24 pt-8">
      <article className="mx-auto max-w-3xl rounded-2xl bg-white p-6 shadow-sm sm:p-10">
        <Link href={signedIn ? '/' : '/login'} className="text-sm text-brand-700 hover:underline">← {t(signedIn ? 'nav.dashboard' : 'privacy.back')}</Link>
        <h1 className="mt-4 text-2xl font-bold text-brand-900">{c.title}</h1>
        <p className="mt-1 text-sm text-gray-600">{c.intro}</p>
        <label htmlFor="help-search" className="mb-1 mt-6 block text-sm font-medium text-gray-700">{c.search}</label>
        <input id="help-search" type="search" value={words} onChange={(e) => setWords(e.target.value)} maxLength={80} autoComplete="off"
               className="w-full rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500" />
        <div role="status" className="mt-3 text-sm text-gray-600">
          {!found.length && <>{c.none} <a href={`mailto:${PRIVACY_CONTACT_EMAIL}?subject=${encodeURIComponent('Takatak MEV — aide')}`} className="text-brand-700 underline">{PRIVACY_CONTACT_EMAIL}</a></>}
        </div>
        {GROUP_IDS.map((g) => {
          const topics = topicsIn(g).filter((id) => found.includes(id));
          return !!topics.length && (
            <section key={g} className="mt-6" aria-labelledby={`group-${g}`}>
              <h2 id={`group-${g}`} className="text-base font-semibold text-gray-900">{c.groups[g]}</h2>
              <ul className="mt-2 divide-y divide-gray-100 border-y border-gray-100">
                {topics.map((id) => (
                  <li key={id} id={id} className="scroll-mt-16">
                    <h3>
                      <button type="button" aria-expanded={isOpen(id)} aria-controls={`${id}-answer`} onClick={() => setOpen(isOpen(id) ? open.filter((x) => x !== id) : [...open, id])}
                              className="flex w-full items-baseline justify-between gap-4 rounded py-3 text-left text-sm font-medium text-gray-900 hover:text-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                        {typeset(c.topics[id].q)}<span aria-hidden="true" className="text-lg leading-none text-gray-500">{isOpen(id) ? '−' : '+'}</span>
                      </button>
                    </h3>
                    <div id={`${id}-answer`} hidden={!isOpen(id)} className="pb-4">{isOpen(id) && <HelpAnswer id={id} />}</div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </article>
    </div>
  );
}
