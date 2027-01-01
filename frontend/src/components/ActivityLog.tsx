/** The activity log of the business (GET /api/operators/audit), all of it or one person's, page by page. */
import React, { useEffect, useState } from 'react';
import { ACCOUNTS_TEXT, AuditAction, dateTime, explain, StaffState } from '../lib/accounts-text';
import { readActivity } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface Person { id: string; name: string | null; state: StaffState }
interface Entry { id: string; createdAt: string; eventType: string; severity: 'DEBUG' | 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL'; action: AuditAction | null; description: string; by: Person | null; about: Person | null }

/** The technical note (in English) is shown only when it says more than the label. */
const hasDetail = (e: Entry) => (e.action ? ['role', 'mevFailed'].includes(e.action) : !['login', 'failed login'].includes(e.description));

const DOT: Record<string, string> = { WARNING: 'bg-amber-500', ERROR: 'bg-red-500', CRITICAL: 'bg-red-700' };

export default function ActivityLog({ userId }: { userId?: string }) {
  const { lang } = useI18n();
  const s = ACCOUNTS_TEXT[lang];
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true; // an answer that comes after the filter changed is dropped
    setFailure(null);
    setEntries(null);
    readActivity({ userId, take: 20 })
      .then((r) => { if (current) { setEntries(r.data.entries); setNext(r.data.next); } })
      .catch((e) => { if (current) setFailure(e); });
    return () => { current = false; };
  }, [userId]);

  const more = async () => {
    setBusy(true);
    try {
      const r = await readActivity({ userId, take: 20, before: next ?? undefined });
      setEntries((list) => [...(list ?? []), ...r.data.entries.filter((e: Entry) => !list?.some((x) => x.id === e.id))]);
      setNext(r.data.next);
    } catch (e) {
      setFailure(e);
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (p: Person | null) => (!p ? null : p.name ?? <em className="text-gray-400">{s.activity.erased}</em>);

  return (
    <section className="card" aria-label={s.activity.title} data-testid="activity">
      {failure !== null && <p role="alert" className="text-sm text-red-700 mb-3">{explain(failure, s)}</p>}
      {entries?.length === 0 && <p className="text-sm text-gray-500">{s.activity.empty}</p>}
      {!!entries?.length && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-gray-500 border-b border-gray-200">
                {[s.activity.when, s.activity.what, s.activity.who, s.activity.about].map((h) => <th key={h} scope="col" className="py-2 pr-4 font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-b border-gray-100 align-top">
                  <td className="py-2 pr-4 whitespace-nowrap text-gray-500 tabular-nums">{dateTime(e.createdAt, lang)}</td>
                  <td className="py-2 pr-4 text-gray-900">
                    {DOT[e.severity] && <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full mr-2 ${DOT[e.severity]}`} />}
                    {(e.action && s.activity.actions[e.action]) || s.activity.events[e.eventType] || e.eventType}
                    {hasDetail(e) && <span lang="en" className="block text-xs text-gray-500 break-words">{e.description}</span>}
                  </td>
                  <td className="py-2 pr-4 text-gray-700">{nameOf(e.by) ?? <span className="text-gray-400">{s.activity.automatic}</span>}</td>
                  <td className="py-2 text-gray-700">{nameOf(e.about)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {next && <button type="button" onClick={more} disabled={busy} className="btn-secondary text-sm mt-4 disabled:opacity-50">{s.activity.more}</button>}
    </section>
  );
}
