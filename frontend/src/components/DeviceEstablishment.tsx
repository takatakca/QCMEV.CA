/**
 * L'établissement d'un appareil : ce que ses factures disent en haut, et le sous-secteur de ce qu'il vend (Restaurant, Bar, Camion de
 * restauration), que Revenu Québec reçoit avec chaque vente. Par défaut, le nom et l'adresse de l'entreprise, un restaurant.
 */
import React, { useState } from 'react';
import { DevicePlace, setEstablishment } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { errorKey } from '../lib/session';
import InvoiceHeader from './InvoiceHeader';

const PLACES = [
  ['BUSINESS', "à l'adresse de l'entreprise"],
  ['OWN', 'à une autre adresse'],
  ['TRUCK', "dans un camion de restauration : pas d'adresse sur ses factures"],
] as const;
const SECTOR = { TRUCK: 'Camion de restauration', BAR: 'Bar', RES: 'Restaurant' };
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2';
const label = 'block text-sm font-medium text-gray-700 mb-1';

export default function DeviceEstablishment({ device, canChange, onSaved }: { device: { id: string; establishment: DevicePlace }; canChange: boolean; onSaved: () => void }) {
  const { t } = useI18n();
  const now = device.establishment;
  const [form, setForm] = useState<{ place: DevicePlace['place']; barPermit: boolean; name: string; address: string; city: string; postalCode: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = (name: string) => `place-${name}-${device.id}`;
  const open = () => { setError(''); setForm({ place: now.place, barPermit: now.barPermit, name: now.name ?? '', address: now.address ?? '', city: now.city ?? '', postalCode: now.postalCode ?? '' }); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setError('');
    try {
      const { place, name, address, city, postalCode } = form;
      await setEstablishment(device.id, { place, barPermit: form.barPermit && place !== 'TRUCK', name, ...(place === 'OWN' ? { address, city, postalCode } : {}) });
      setForm(null);
      onSaved();
    } catch (err) {
      setError(t(errorKey(err)));
    } finally {
      setBusy(false);
    }
  };
  /** One field of an address. */
  const input = (key: 'name' | 'address' | 'city' | 'postalCode', text: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => form && (
    <div>
      <label htmlFor={id(key)} className={label}>{text}</label>
      <input id={id(key)} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={field} {...more} />
    </div>
  );

  return (
    <div className="mt-4 border-t border-gray-100 pt-3" data-testid="establishment">
      <p className="text-sm text-gray-500 mb-2">En haut de ses factures</p>
      <div className="max-w-sm"><InvoiceHeader lines={now.invoiceHeader} /></div>
      <p className="text-sm text-gray-500 mt-2">Sous-secteur transmis avec ses ventes : <span className="text-gray-900">{SECTOR[now.place === 'TRUCK' ? 'TRUCK' : now.barPermit ? 'BAR' : 'RES']}</span></p>
      {!now.addressComplete && <p className="text-sm text-amber-700 mt-2">L&apos;adresse n&apos;est pas complète : complétez celle de l&apos;entreprise dans Paramètres, ou donnez la sienne à cet appareil.</p>}
      {canChange && !form && <button type="button" onClick={open} className="btn-secondary text-sm mt-3">Modifier l&apos;établissement</button>}
      {form && (
        <form onSubmit={save} className="mt-3 max-w-md space-y-3">
          <fieldset className="space-y-2">
            <legend className={label}>Cet appareil sert :</legend>
            {PLACES.map(([value, text]) => (
              <label key={value} className="flex items-start gap-2 text-sm">
                <input type="radio" name={id('place')} value={value} checked={form.place === value} onChange={() => setForm({ ...form, place: value })} className="mt-1" />
                {text}
              </label>
            ))}
          </fieldset>
          {form.place === 'OWN' && (
            <>
              {input('address', 'Adresse (numéro et rue)', { required: true, maxLength: 300 })}
              <div className="grid grid-cols-2 gap-3">
                {input('city', 'Ville', { required: true, maxLength: 100 })}
                {input('postalCode', 'Code postal', { required: true, maxLength: 7, placeholder: 'H2X 1Y4', pattern: '\\s*[A-Za-z]\\d[A-Za-z]\\s?\\d[A-Za-z]\\d\\s*', title: 'Un code postal canadien, comme H2X 1Y4' })}
              </div>
            </>
          )}
          {input('name', "Nom commercial, s'il est différent", { maxLength: 200 })}
          {form.place !== 'TRUCK' && (
            <div>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={form.barPermit} onChange={(e) => setForm({ ...form, barPermit: e.target.checked })} aria-describedby={id('bar')} className="mt-1" />
                On y vend de l&apos;alcool à boire sur place avec un permis de bar
              </label>
              <p id={id('bar')} className="mt-1 text-xs text-gray-500">Tout ce que vend cet appareil part alors dans le sous-secteur « Bar », les repas aussi. Un permis de restaurant n&apos;est pas un permis de bar.</p>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="btn-primary text-sm disabled:opacity-50">{busy ? 'Enregistrement...' : 'Enregistrer'}</button>
            <button type="button" disabled={busy} onClick={() => setForm(null)} className="btn-secondary text-sm">Annuler</button>
          </div>
        </form>
      )}
    </div>
  );
}
