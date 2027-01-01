/**
 * Loi 25, en libre-service pour la personne connectée (page Paramètres), en français, en anglais et en espagnol :
 *  - accès et portabilité (art. 27) : télécharge GET /api/privacy/export en fichier JSON, sans passer par un tiers ;
 *  - rectification (art. 28) : corrige son propre prénom et son propre nom (PUT /api/privacy/me).
 * Les autres demandes (suppression, retrait du consentement) restent adressées au responsable : lien vers la politique.
 */
import React, { useState } from 'react';
import Link from 'next/link';
import { exportMyData, rectifyMyName } from '../lib/api';
import { useI18n } from '../lib/i18n';

const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500';

/** The file name the server proposes (Content-Disposition), else a dated default. Never a path. */
export function exportFileName(disposition: unknown, now = new Date()): string {
  const m = typeof disposition === 'string' ? /filename="([A-Za-z0-9._-]{1,80}\.json)"/.exec(disposition) : null;
  return m ? m[1] : `qcmev-mes-renseignements-${now.toISOString().slice(0, 10)}.json`;
}

export default function PrivacyRights() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');

  const download = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await exportMyData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = exportFileName(r.headers?.['content-disposition']);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMessage({ ok: true, text: t('rights.downloaded') });
    } catch {
      setMessage({ ok: false, text: t('rights.failed') });
    } finally {
      setBusy(false);
    }
  };

  const rectify = async (e: React.FormEvent) => {
    e.preventDefault();
    const body: { firstName?: string; lastName?: string } = {};
    if (firstName.trim()) body.firstName = firstName.trim();
    if (lastName.trim()) body.lastName = lastName.trim();
    if (!Object.keys(body).length) return;
    setBusy(true);
    setMessage(null);
    try {
      await rectifyMyName(body);
      setFirstName('');
      setLastName('');
      setMessage({ ok: true, text: t('rights.saved') });
    } catch {
      setMessage({ ok: false, text: t('rights.failed') });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="privacy-rights-title" data-testid="privacy-rights">
      <h3 id="privacy-rights-title" className="font-semibold text-gray-900 mb-2">{t('rights.title')}</h3>
      <p className="text-sm text-gray-500 mb-3">{t('rights.intro')}</p>

      <button type="button" onClick={download} disabled={busy} className="btn-secondary text-sm disabled:opacity-50" data-testid="privacy-export">
        {t('rights.download')}
      </button>

      <form onSubmit={rectify} className="mt-5 border-t border-gray-100 pt-4">
        <h4 className="text-sm font-medium text-gray-900 mb-2">{t('rights.rectifyTitle')}</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="rights-first" className="mb-1 block text-sm text-gray-700">{t('rights.first')}</label>
            <input id="rights-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} maxLength={100} autoComplete="given-name" className={field} />
          </div>
          <div>
            <label htmlFor="rights-last" className="mb-1 block text-sm text-gray-700">{t('rights.last')}</label>
            <input id="rights-last" value={lastName} onChange={(e) => setLastName(e.target.value)} maxLength={100} autoComplete="family-name" className={field} />
          </div>
        </div>
        <button type="submit" disabled={busy || (!firstName.trim() && !lastName.trim())} className="btn-secondary text-sm mt-3 disabled:opacity-50" data-testid="privacy-rectify">
          {t('rights.save')}
        </button>
      </form>

      {message && (
        <p role="status" className={`mt-3 text-sm ${message.ok ? 'text-green-700' : 'text-red-700'}`} data-testid="privacy-rights-status">{message.text}</p>
      )}

      <p className="mt-4 text-xs text-gray-500">
        {t('rights.more')}{' '}
        <Link href="/confidentialite" className="text-brand-700 underline">{t('footer.privacy')}</Link>
      </p>
    </section>
  );
}
