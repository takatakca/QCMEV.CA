/** The activity log of the business (GET /api/operators/audit), all of it or one person's, page by page. */
import React, { useEffect, useState } from 'react';
import { readActivity } from '../lib/api';
import { Lang, MessageKey, useI18n } from '../lib/i18n';
import { errorKey } from '../lib/session';

interface Person { id: string; name: string | null }
interface Entry {
  id: string;
  createdAt: string;
  eventType: string;
  severity: 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL';
  /** What was done to an account (backend/src/logging/audit-log.service.ts), null for every other event. */
  action: string | null;
  description: string;
  by: Person | null;
  about: Person | null;
}

const PAGE = 20;
const DOT: Record<string, string> = { WARNING: 'bg-amber-500', ERROR: 'bg-red-500', CRITICAL: 'bg-red-700' };
const LOCALE: Record<Lang, string> = { fr: 'fr-CA', en: 'en-CA', es: 'es' };
/** The technical note (in English) is shown only when it says more than the label. */
const hasDetail = (e: Entry) => (e.action ? ['role', 'mevFailed', 'salesExported', 'printedAgain', 'sentAgain', 'menuChanged', 'registerClosed', 'registerRecounted'].includes(e.action) : !['login', 'failed login'].includes(e.description));

export default function ActivityLog({ userId }: { userId?: string }) {
  const { t, lang } = useI18n();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true; // an answer that comes after the filter changed is dropped
    setError(null);
    setEntries(null);
    readActivity({ userId, take: PAGE })
      .then((r) => { if (current) { setEntries(r.data.entries); setNext(r.data.next); } })
      .catch((e) => { if (current) setError(errorKey(e)); });
    return () => { current = false; };
  }, [userId]);

  const more = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await readActivity({ userId, take: PAGE, before: next ?? undefined });
      setEntries((list) => [...(list ?? []), ...r.data.entries.filter((e: Entry) => !list?.some((x) => x.id === e.id))]);
      setNext(r.data.next);
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (p: Person | null) => (!p ? null : p.name ?? <em className="text-gray-500">{t('activity.erased')}</em>);

  return (
    <section className="card" aria-label={t('activity.title')} data-testid="activity">
      {error && <p role="alert" className="text-sm text-red-700 mb-3">{t(error)}</p>}
      {entries === null && !error && <p className="text-sm text-gray-500">{t('team.loading')}</p>}
      {entries?.length === 0 && <p className="text-sm text-gray-500">{t('activity.empty')}</p>}
      {!!entries?.length && (
        <div className="sm:overflow-x-auto">
          <table className="block sm:table w-full text-sm">
            <thead className="hidden sm:table-header-group">
              <tr className="text-left text-xs uppercase tracking-wide text-gray-500 border-b border-gray-200">
                {(['activity.when', 'activity.what', 'activity.who', 'activity.about'] as const).map((k) => <th key={k} scope="col" className="py-2 pr-4 font-medium">{t(k)}</th>)}
              </tr>
            </thead>
            <tbody className="block sm:table-row-group">
              {entries.map((e) => (
                <tr key={e.id} className="block sm:table-row py-3 sm:py-0 border-b border-gray-100 align-top">
                  <td className="block sm:table-cell sm:py-2 sm:pr-4 whitespace-nowrap text-xs sm:text-sm text-gray-500 tabular-nums">{new Date(e.createdAt).toLocaleString(LOCALE[lang], { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td className="block sm:table-cell sm:py-2 sm:pr-4 text-gray-900">
                    {DOT[e.severity] && <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full mr-2 ${DOT[e.severity]}`} />}
                    {t((e.action ? `action.${e.action}` : `event.${e.eventType}`) as MessageKey)}
                    {hasDetail(e) && <span lang="en" className="block text-xs text-gray-500 break-words">{e.description}</span>}
                  </td>
                  <td className="block sm:table-cell sm:py-2 sm:pr-4 text-gray-700"><span className="sm:hidden text-gray-500">{t('activity.who')} : </span>{nameOf(e.by) ?? <span className="text-gray-500">{t('activity.automatic')}</span>}</td>
                  <td className={`${e.about ? 'block' : 'hidden'} sm:table-cell sm:py-2 text-gray-700`}><span className="sm:hidden text-gray-500">{t('activity.about')} : </span>{nameOf(e.about)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {next && <button type="button" onClick={more} disabled={busy} className="btn-secondary text-sm mt-4 disabled:opacity-50">{t('activity.more')}</button>}
    </section>
  );
}
