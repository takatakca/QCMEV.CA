/** On every page but the dashboard, which has the whole list: the most urgent thing that stops or threatens the invoicing. */
import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useI18n } from '../lib/i18n';
import { attentionText, useMevStatus } from '../lib/mev-status';

export default function UrgentBanner() {
  const { t, lang } = useI18n();
  const { pathname } = useRouter();
  const { status } = useMevStatus();
  const urgent = status?.attention.filter((a) => a.level === 'critical') ?? [];
  if (pathname === '/' || !urgent.length) return null;
  const more = urgent.length - 1;
  return (
    <div role="alert" className="bg-red-700 text-white text-center text-sm py-2 px-4" data-testid="urgent-banner">
      <span className="font-medium">{attentionText(urgent[0], t, lang)}</span>{' '}
      {more > 0 && <span>{t(more === 1 ? 'todo.more.one' : 'todo.more.many', { n: String(more) })} </span>}
      <Link href="/" className="underline whitespace-nowrap">{t('todo.see')}</Link>
    </div>
  );
}
