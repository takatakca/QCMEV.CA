/**
 * Operator settings page — profile, certificates, MEV environment
 */
import React, { useEffect, useState } from 'react';
import BusinessClosure from '../../components/BusinessClosure';
import BusinessProfile from '../../components/BusinessProfile';
import Layout from '../../components/Layout';
import PrinterTest from '../../components/PrinterTest';
import PrivacyRights from '../../components/PrivacyRights';
import { getMe, getActiveCert, requestCertificate, listDevices, updateMe } from '../../lib/api';
import { useMevStatus } from '../../lib/mev-status';
import { isManager, useUser } from '../../lib/session';

export default function SettingsPage() {
  const [operator, setOperator]     = useState<any>(null);
  const [cert, setCert]             = useState<any>(null);
  const [loading, setLoading]       = useState(true);
  const [certLoading, setCertLoading] = useState(false);
  const [error, setError]           = useState('');
  const [certMsg, setCertMsg]       = useState('');
  const user                        = useUser();
  const manager                     = isManager(user); // certificates and business settings; a cashier only reads the card
  const role                        = user?.role;
  const { status: mev }             = useMevStatus(); // the name of each device

  // UTC of the business address, written in the certificate request (L=): -05:00, or -04:00 for
  // Îles-de-la-Madeleine and Basse-Côte-Nord (Revenu Québec, « Configuration du SEV »). Never a daylight-saving offset.
  const saveAddressUtc = async (addressUtc: string) => {
    setError('');
    try {
      const r = await updateMe({ addressUtc });
      setOperator(r.data);
    } catch (err: any) {
      setError(err.response?.data?.message ?? "Erreur lors de l'enregistrement");
    }
  };

  useEffect(() => {
    if (!role) return; // not read yet
    Promise.all([getMe(), manager ? getActiveCert() : null])
      .then(([meRes, certRes]) => {
        setOperator(meRes.data);
        setCert(certRes?.data ?? null);
      })
      .catch(() => setError('Impossible de charger les paramètres'))
      .finally(() => setLoading(false));
  }, [role, manager]);

  const handleRequestCert = async () => {
    setCertLoading(true);
    setCertMsg('');
    setError('');
    // The CRT request is tied to a device (its key pair / CSR): the one of the certificate shown, or the first active one
    // (AJO the first time, REM to replace its current certificate). The dashboard does it for every other device.
    const devices: any[] = await listDevices().then((r) => r.data ?? []).catch(() => []);
    const device = devices.find((d: any) => d.id === cert?.deviceId) ?? devices.find((d: any) => d.isActive) ?? devices[0];
    if (!device) {
      setError("Ajoutez d'abord un appareil (page Appareils) avant de demander un certificat.");
      setCertLoading(false);
      return;
    }
    try {
      await requestCertificate(device.id);
      setCertMsg('✅ Demande de certificat soumise avec succès. Le certificat sera actif dans quelques instants.');
      // Refresh cert
      const r = await getActiveCert();
      setCert(r.data);
    } catch (err: any) {
      const { error, message } = err.response?.data ?? {};
      setError(error === 'waiting_transactions'
        ? "Des ventes signées avec ce certificat n'ont pas encore pu être transmises au MEV-WEB. Il sera renouvelé après leur envoi : réessayez dans quelques minutes."
        : message ?? 'Erreur lors de la demande');
    } finally {
      setCertLoading(false);
    }
  };

  const expired = !!cert?.expiresAt && new Date(cert.expiresAt) < new Date();
  if (loading) return (
    <Layout><div className="flex items-center justify-center h-64 text-gray-500">Chargement...</div></Layout>
  );

  return (
    <Layout>
      <div className="max-w-2xl mx-auto space-y-6">
        <h2 className="text-2xl font-bold text-gray-900">Paramètres</h2>

        {error && (
          <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {operator && <BusinessProfile business={operator} canChange={manager && !user?.operatorClosed} onSaved={setOperator} />}

        {/* Operator profile */}
        <div className="card">
          <h3 className="font-semibold text-gray-900 mb-4">Facturation obligatoire</h3>
          {operator ? (
            <dl className="grid grid-cols-2 gap-y-3 text-sm">
              <dt className="text-gray-500">NEQ, TPS, TVQ, n° de dossier, code d'autorisation</dt>
              <dd className="text-gray-500">enregistrés, jamais affichés</dd>

              <dt className="text-gray-500">Secteur d'activité</dt>
              <dd>{operator.sector === 'RBC' ? 'Restaurant, bar ou café' : operator.sector ?? '–'}</dd>

              <dt id="address-utc" className="text-gray-500">UTC de l'adresse (certificat)</dt>
              <dd>
                <select
                  aria-labelledby="address-utc"
                  value={operator.addressUtc ?? '-05:00'}
                  onChange={(e) => saveAddressUtc(e.target.value)}
                  disabled={!manager}
                  className="max-w-full border border-gray-300 rounded px-2 py-1"
                >
                  <option value="-05:00">-05:00 (Québec)</option>
                  <option value="-04:00">-04:00 (Îles-de-la-Madeleine, Basse-Côte-Nord)</option>
                </select>
                <p className="text-xs text-gray-500 mt-1">Utilisé par la prochaine demande de certificat.</p>
              </dd>

              <dt className="text-gray-500">Environnement MEV</dt>
              <dd>
                <span className="badge-blue">{operator.environment ?? '–'}</span>
              </dd>

              <dt className="text-gray-500">Certifié par Revenu Québec</dt>
              <dd>{operator.certified ? 'Oui' : 'Non (simulateur / essais seulement)'}</dd>
            </dl>
          ) : (
            <p className="text-gray-500 text-sm">Aucun profil chargé</p>
          )}
        </div>

        {/* Certificate */}
        {manager && (
          <div className="card">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-semibold text-gray-900">Certificat MEV</h3>
              <button
                onClick={handleRequestCert}
                disabled={certLoading}
                className="btn-secondary text-sm disabled:opacity-50"
              >
                {certLoading ? 'Demande en cours...' : '🔄 Renouveler le certificat'}
              </button>
            </div>

            {certMsg && (
              <div className="bg-green-50 border border-green-200 rounded p-3 text-sm text-green-700 mb-3">
                {certMsg}
              </div>
            )}

            {cert ? (
              <dl className="grid grid-cols-2 gap-y-3 text-sm">
                <dt className="text-gray-500">Statut</dt>
                <dd>
                  <span className={expired ? 'badge-red' : 'badge-green'}>{expired ? 'Expiré' : 'Actif'}</span>
                </dd>

                <dt className="text-gray-500">Appareil</dt>
                <dd>{mev?.devices.find((d) => d.id === cert.deviceId)?.name ?? '–'}</dd>

                <dt className="text-gray-500">Type</dt>
                <dd>{cert.certificateType}</dd>

                <dt className="text-gray-500">Émis le</dt>
                <dd>{cert.issuedAt ? new Date(cert.issuedAt).toLocaleDateString('fr-CA') : '–'}</dd>

                <dt className="text-gray-500">Expire le</dt>
                <dd>
                  {cert.expiresAt ? (
                    <span className={
                      new Date(cert.expiresAt) < new Date(Date.now() + 30 * 86400000)
                        ? 'text-amber-600 font-medium'
                        : ''
                    }>
                      {new Date(cert.expiresAt).toLocaleDateString('fr-CA')}
                    </span>
                  ) : '–'}
                </dd>

                <dt className="text-gray-500">N° de série</dt>
                <dd className="font-mono text-xs break-all col-span-1">{cert.serialNumber ?? '–'}</dd>
              </dl>
            ) : (
              <div className="text-center py-6">
                <p className="text-gray-500 text-sm">Aucun certificat actif</p>
                <button
                  onClick={handleRequestCert}
                  disabled={certLoading}
                  className="btn-primary mt-3 disabled:opacity-50"
                >
                  Demander un certificat
                </button>
              </div>
            )}
          </div>
        )}

        {/* Loi 25: access, portability, rectification */}
        <PrivacyRights />

        <PrinterTest />

        {/* Test cases link */}
        <div className="card">
          <h3 className="font-semibold text-gray-900 mb-2">Simulateur MEV</h3>
          <p className="text-sm text-gray-500 mb-3">
            Simulateur local (pas Revenu Québec) : les cas SW-77 personnalisés se font dans les environnements DEV / ESSAI de Revenu Québec.
          </p>
          <a
            href="/api/mev-simulator/health"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary text-sm"
          >
            🔬 Vérifier le simulateur
          </a>
        </div>

        <BusinessClosure onCertificateChange={() => { getActiveCert().then((r) => setCert(r.data)).catch(() => undefined); }} />
      </div>
    </Layout>
  );
}
