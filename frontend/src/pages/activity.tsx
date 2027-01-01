/** Journal d'activité : qui a fait quoi, et quand. Réservé aux gérants et aux administrateurs (l'API le vérifie aussi). */
import React, { useEffect, useState } from 'react';
import ActivityLog from '../components/ActivityLog';
import Layout from '../components/Layout';
import { listTeam, TeamMember } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { fullName, isManager, useUser } from '../lib/session';

export default function ActivityPage() {
  const { t } = useI18n();
  const me = useUser();
  const manager = isManager(me);
  const [people, setPeople] = useState<TeamMember[]>([]);
  const [userId, setUserId] = useState('');

  // Without the names the log still reads: only the filter is missing.
  useEffect(() => { if (manager) listTeam().then((r) => setPeople(r.data)).catch(() => setPeople([])); }, [manager]);

  return (
    <Layout>
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">{t('activity.title')}</h2>
            {manager && <p className="text-sm text-gray-500 mt-1">{t('activity.intro')}</p>}
          </div>
          {people.length > 1 && (
            <div className="text-sm text-gray-700">
              <label htmlFor="activity-person" className="mr-2">{t('activity.person')}</label>
              <select id="activity-person" value={userId} onChange={(e) => setUserId(e.target.value)} className="border border-gray-300 rounded-lg px-3 py-2 bg-white">
                <option value="">{t('activity.everyone')}</option>
                {people.filter((p) => !p.erasedAt).map((p) => <option key={p.id} value={p.id}>{fullName(p)}</option>)}
              </select>
            </div>
          )}
        </div>
        {me && !manager && <div className="card text-gray-600">{t('activity.forbidden')}</div>}
        {manager && <ActivityLog userId={userId || undefined} />}
      </div>
    </Layout>
  );
}
