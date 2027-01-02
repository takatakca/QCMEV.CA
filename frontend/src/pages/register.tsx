/**
 * Création de compte (public) : l'opérateur (l'entreprise) et son premier gérant, en une seule fois
 * (POST /api/operators/register, refusé quand QCMEV_PUBLIC_REGISTRATION=false). Ensuite : connexion automatique, puis
 * la page Appareils (numéro de dossier et code d'autorisation de Revenu Québec, certificat, cuisine Food Hub).
 *
 * Venue de TAKATAK MEV sur Clover (page d'accueil Food Hub) : ?tenant=…&fh=CLV_… — le code de cuisine Food Hub du
 * marchand est gardé dans ce navigateur pour pré-remplir « Cuisines Food Hub » sur la page Appareils.
 */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { FOODHUB_LINK_KEY, login, registerOperator } from '../lib/api';
import { MessageKey, useI18n } from '../lib/i18n';
import { errorKey, MAX_PASSWORD, passwordProblem, saveSession } from '../lib/session';
import { ASK_FOR_ACCOUNT, useSignupOpen } from '../lib/signup';
import { markRegistered, PRIVACY_CONTACT_EMAIL } from '../lib/site';

const TENANT = /^[a-z0-9][a-z0-9-]{1,39}$/;
const LOCATION = /^[A-Za-z0-9_-]{1,64}$/;

/** What the API checks too (backend/src/operators/dto/register-operator.dto.ts): said here under the field, in the visitor's language. */
const FORM = { neq: /^\d{10}$/, noTPS: /^\d{9}RT\d{4}$/, noTVQ: /^\d{10}TQ\d{4}$/, postalCode: /^([A-Z]\d[A-Z]\d[A-Z]\d)?$/ } as const;
const TAKEN: Record<string, string> = { 'err.neq_taken': 'neq', 'err.username_taken': 'adminUsername' };
const compact = (v: string) => v.replace(/[\s-]/g, '').toUpperCase();

function Field({ name, label, wrong, className = '', ...input }: { name: string; label: string; wrong?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = `reg-${name}`;
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input id={id} name={name} aria-invalid={Boolean(wrong)} aria-describedby={wrong && `${id}-wrong`} {...input}
             className={`w-full border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500 ${wrong ? 'border-red-600' : 'border-gray-300'} ${className}`} />
      {wrong && <p id={`${id}-wrong`} role="alert" className="mt-1 text-sm text-red-700">{wrong}</p>}
    </div>
  );
}

export default function RegisterPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [f, setF] = useState({
    name: '', neq: '', noTPS: '', noTVQ: '', address: '', city: '', postalCode: '', phone: '', email: '',
    adminFirstName: '', adminLastName: '', adminUsername: '', adminPassword: '', confirm: '',
  });
  const open = useSignupOpen();
  const [error, setError] = useState<MessageKey | null>(null);
  const [wrong, setWrong] = useState<{ name: string; why: MessageKey } | null>(null);
  const [loading, setLoading] = useState(false);
  const [foodhub, setFoodhub] = useState<{ tenantId: string; locationId: string } | null>(null);

  useEffect(() => {
    if (!router.isReady) return;
    const tenantId = String(router.query.tenant ?? '');
    const locationId = String(router.query.fh ?? '');
    if (TENANT.test(tenantId) && LOCATION.test(locationId)) {
      setFoodhub({ tenantId, locationId });
      try { localStorage.setItem(FOODHUB_LINK_KEY, JSON.stringify({ tenantId, locationId })); } catch { /* shown below to copy by hand */ }
    }
  }, [router.isReady, router.query.tenant, router.query.fh]);

  const placed = !!(f.address.trim() || f.city.trim() || f.postalCode.trim()); // the three together, or none (food truck)
  const of = (name: keyof typeof f) => ({
    name, value: f[name], wrong: wrong?.name === name ? t(wrong.why) : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setF({ ...f, [name]: e.target.value }); setWrong(null); },
  });
  const refuse = (name: string, why: MessageKey) => {
    setWrong({ name, why });
    const input = document.getElementById(`reg-${name}`);
    input?.scrollIntoView({ block: 'center' }); // not under the bar at the top
    input?.focus({ preventScroll: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const bad = (Object.keys(FORM) as (keyof typeof FORM)[]).find((k) => !FORM[k].test(compact(f[k])));
    if (bad) return refuse(bad, `reg.bad.${bad}`);
    const problem = passwordProblem(f.adminPassword);
    if (problem) return refuse('adminPassword', problem);
    if (f.adminPassword !== f.confirm) return refuse('confirm', 'reg.mismatch');
    setLoading(true);
    const optional = (v: string) => (v.trim() ? v.trim() : undefined);
    try {
      await registerOperator({
        name: f.name.trim(),
        neq: compact(f.neq),
        noTPS: compact(f.noTPS),
        noTVQ: compact(f.noTVQ),
        address: optional(f.address),
        city: optional(f.city),
        postalCode: optional(f.postalCode.toUpperCase()),
        phone: optional(f.phone),
        email: optional(f.email),
        adminUsername: f.adminUsername.trim(),
        adminPassword: f.adminPassword,
        adminFirstName: optional(f.adminFirstName),
        adminLastName: optional(f.adminLastName),
      });
      const res = await login(f.adminUsername.trim(), f.adminPassword);
      saveSession(res.data);
      markRegistered();
      router.push('/devices?nouveau=1');
    } catch (err) {
      const why = errorKey(err);
      if (TAKEN[why]) refuse(TAKEN[why], why);
      else setError(why);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-900 flex flex-col items-center justify-center px-4 pt-8 pb-24">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl p-8">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-brand-900">{t('reg.title')}</h1>
          <p className="text-sm text-gray-500 mt-1">{t('reg.subtitle')}</p>
        </div>
        <p className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="not-certified">{t('reg.trial')}</p>

        {foodhub && (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-900 mb-6">
            {t('reg.clover', { code: '\u0000', tenant: '\u0001' }).split(/(\u0000|\u0001)/).map((part, i) =>
              part === '\u0000' ? <span key={i} className="font-mono font-semibold">{foodhub.locationId}</span>
                : part === '\u0001' ? <span key={i} className="font-mono">{foodhub.tenantId}</span>
                  : <React.Fragment key={i}>{part}</React.Fragment>)}
          </div>
        )}

        {!open ? <p className="text-gray-700" data-testid="signup-closed">{t('reg.closed')} <a href={ASK_FOR_ACCOUNT} className="font-medium text-brand-700 underline break-all">{PRIVACY_CONTACT_EMAIL}</a></p> : (
          <form onSubmit={handleSubmit} className="space-y-6">
            <fieldset className="space-y-3">
              <legend className="font-semibold text-gray-900 mb-1">{t('reg.company')}</legend>
              <Field {...of('name')} label={t('reg.name')} required maxLength={200} autoComplete="organization" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field {...of('neq')} label={t('reg.neq')} required inputMode="numeric" className="font-mono" />
                <Field {...of('noTPS')} label={t('reg.tps')} required placeholder="123456789RT0001" className="font-mono" />
                <Field {...of('noTVQ')} label={t('reg.tvq')} required placeholder="1234567890TQ0001" className="font-mono" />
              </div>
              <p className="text-xs text-gray-600">{t('reg.taxNote')}</p>
              <div className="grid grid-cols-1 sm:grid-cols-[2fr_1fr] gap-3">
                <Field {...of('address')} label={t('reg.address')} required={placed} maxLength={300} autoComplete="street-address" />
                <Field {...of('postalCode')} label={t('reg.postal')} required={placed} placeholder="H2X 1Y4" autoComplete="postal-code" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field {...of('city')} label={t('reg.city')} required={placed} maxLength={100} autoComplete="address-level2" />
                <Field {...of('phone')} label={t('reg.phone')} type="tel" maxLength={30} autoComplete="tel" />
                <Field {...of('email')} label={t('reg.email')} type="email" maxLength={200} autoComplete="email" />
              </div>
              <p className="text-xs text-gray-600">{t('reg.addressNote')}</p>
            </fieldset>

            <fieldset className="space-y-3">
              <legend className="font-semibold text-gray-900 mb-1">{t('reg.manager')}</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field {...of('adminFirstName')} label={t('reg.first')} maxLength={100} autoComplete="given-name" />
                <Field {...of('adminLastName')} label={t('reg.last')} maxLength={100} autoComplete="family-name" />
              </div>
              <Field {...of('adminUsername')} label={t('reg.username')} required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} pattern="[A-Za-z0-9._@\-]{3,60}" title={t('err.username_form')} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field {...of('adminPassword')} label={t('reg.password')} type="password" required minLength={12} maxLength={MAX_PASSWORD} autoComplete="new-password" />
                <Field {...of('confirm')} label={t('reg.confirm')} type="password" required minLength={12} maxLength={MAX_PASSWORD} autoComplete="new-password" />
              </div>
            </fieldset>

            {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{t(error)}</div>}

            <p className="text-xs text-gray-600" data-testid="privacy-notice">
              {t('reg.notice')}{' '}
              <Link href="/confidentialite" className="text-brand-700 underline">{t('footer.privacy')}</Link>.
            </p>

            <button type="submit" disabled={loading} className="w-full btn-primary disabled:opacity-50">
              {loading ? t('reg.loading') : t('reg.submit')}
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-sm text-gray-500">
          {t('reg.have')} <Link href="/login" className="text-brand-700 font-medium hover:underline">{t('reg.login')}</Link>
        </p>
      </div>
      <Link href="/confidentialite" className="mt-4 text-xs text-blue-200 hover:text-white hover:underline">{t('footer.privacy')}</Link>
    </div>
  );
}
