/**
 * L'entreprise telle que ses factures la montrent. Revenu Québec y veut le nom commercial et l'adresse complète de
 * l'établissement (« Exemple de facture – restauration ») ; une facture déjà émise garde ce qu'elle disait.
 */
import React, { useState } from 'react';
import Link from 'next/link';
import { Business, updateMe } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { errorKey } from '../lib/session';
import InvoiceHeader from './InvoiceHeader';

const FIELDS = [
  { key: 'name', label: 'Nom commercial', max: 200, wide: true, autoComplete: 'organization' },
  { key: 'address', label: 'Adresse (numéro et rue)', max: 300, wide: true, autoComplete: 'street-address' },
  { key: 'city', label: 'Ville', max: 100, autoComplete: 'address-level2' },
  { key: 'postalCode', label: 'Code postal', max: 7, autoComplete: 'postal-code' },
  { key: 'phone', label: 'Téléphone', max: 30, autoComplete: 'tel' },
  { key: 'email', label: 'Courriel', max: 200, autoComplete: 'email' },
] as const;
type Key = (typeof FIELDS)[number]['key'];
const typed = (b: Business) => Object.fromEntries(FIELDS.map((f) => [f.key, b[f.key] ?? ''])) as Record<Key, string>;
/** The three together, or none. */
const PLACE: Key[] = ['address', 'city', 'postalCode'];

export default function BusinessProfile({ business, canChange, onSaved }: { business: Business; canChange: boolean; onSaved: (b: Business) => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState(() => typed(business));
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const before = typed(business);
  const changed = FIELDS.filter((f) => form[f.key].trim() !== before[f.key]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      const { data } = await updateMe(Object.fromEntries(changed.map((f) => [f.key, form[f.key]])));
      onSaved(data);
      setForm(typed(data));
      setNote({ ok: true, text: 'Enregistré. Les prochaines factures le montreront ; celles déjà émises ne changent pas.' });
    } catch (err) {
      setNote({ ok: false, text: t(errorKey(err)) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" data-testid="business">
      <h3 className="font-semibold text-gray-900 mb-1">Votre entreprise, sur chaque facture</h3>
      <p className="text-sm text-gray-600 mb-4">
        Revenu Québec exige le nom commercial et l&apos;adresse complète de l&apos;établissement, sauf pour un camion de restauration.
        Un appareil dans un autre établissement, ou dans un camion ? Dites-le dans <Link href="/devices" className="text-brand-700 underline">Appareils</Link>.
      </p>
      {!business.addressComplete && <p className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900 mb-4">L&apos;adresse n&apos;est pas complète.</p>}
      <div className="mb-4 max-w-sm"><InvoiceHeader lines={business.invoiceHeader} /></div>

      {canChange && (
        <form onSubmit={save} className="grid sm:grid-cols-2 gap-4">
          {FIELDS.map((f) => (
            <div key={f.key} className={'wide' in f ? 'sm:col-span-2' : ''}>
              <label htmlFor={`business-${f.key}`} className="block text-sm font-medium text-gray-700 mb-1">{f.label}</label>
              <input
                id={`business-${f.key}`}
                type={f.key === 'email' ? 'email' : f.key === 'phone' ? 'tel' : 'text'}
                value={form[f.key]}
                onChange={(e) => { setForm({ ...form, [f.key]: e.target.value }); setNote(null); }}
                maxLength={f.max}
                required={f.key === 'name' || (PLACE.includes(f.key) && PLACE.some((k) => form[k].trim()))}
                {...(f.key === 'postalCode' ? { placeholder: 'H2X 1Y4', pattern: '\\s*[A-Za-z]\\d[A-Za-z]\\s?\\d[A-Za-z]\\d\\s*', title: 'Un code postal canadien, comme H2X 1Y4' } : {})}
                autoComplete={f.autoComplete}
                className="w-full border border-gray-300 rounded-lg px-3 py-2"
              />
            </div>
          ))}
          <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy || !changed.length} className="btn-primary disabled:opacity-50">{busy ? 'Enregistrement...' : 'Enregistrer'}</button>
            {note && <p role={note.ok ? 'status' : 'alert'} className={`text-sm ${note.ok ? 'text-green-700' : 'text-red-700'}`}>{note.text}</p>}
          </div>
        </form>
      )}
    </div>
  );
}
