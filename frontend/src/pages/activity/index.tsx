/** Activity log: who did what, and when. Managers and administrators (the API checks it again). */
import React, { useEffect, useState } from 'react';
import ActivityLog from '../../components/ActivityLog';
import Layout from '../../components/Layout';
import { ACCOUNTS_TEXT } from '../../lib/accounts-text';
import { listStaff } from '../../lib/api';
import { useI18n } from '../../lib/i18n';

interface Person { id: string; username: string; firstName: string; lastName: string; erasedAt?: string | null }

export default function ActivityPage() {
  const { lang } = useI18n();
  const s = ACCOUNTS_TEXT[lang].activity;
  const [people, setPeople] = useState<Person[]>([]);
  const [userId, setUserId] = useState('');

  // Without the names the log still reads: only the filter is missing.
  useEffect(() => { listStaff().then((r) => setPeople(r.data)).catch(() => setPeople([])); }, []);

  return (
    <Layout>
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">{s.title}</h2>
            <p className="text-sm text-gray-500 mt-1">{s.intro}</p>
          </div>
          {people.length > 1 && (
            <label className="text-sm text-gray-700">
              {s.person}{' '}
              <select value={userId} onChange={(e) => setUserId(e.target.value)} className="border border-gray-300 rounded-lg px-3 py-2 ml-1 bg-white">
                <option value="">{s.everyone}</option>
                {people.filter((p) => !p.erasedAt).map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`.trim() || p.username}</option>)}
              </select>
            </label>
          )}
        </div>
        <ActivityLog userId={userId || undefined} />
      </div>
    </Layout>
  );
}
