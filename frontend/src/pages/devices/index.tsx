/**
 * Devices management page — register and monitor SEV devices
 */
import React, { useEffect, useRef, useState } from 'react';
import AttentionList from '../../components/AttentionList';
import DeviceEstablishment from '../../components/DeviceEstablishment';
import DeviceStateBadge from '../../components/DeviceStateBadge';
import FoodHubLocations from '../../components/FoodHubLocations';
import Layout from '../../components/Layout';
import { listDevices, flushDeviceQueue, registerDevice } from '../../lib/api';
import { useMevStatus } from '../../lib/mev-status';
import { isManager, useUser } from '../../lib/session';

// The file number (noDossFO) and the authorization code are private identity values: they are sent once, encrypted
// by the backend, never returned, and frozen once the device holds its certificate.
const DEVICE_TYPES = [
  { value: 'SERVER',         label: 'Serveur (QCMEV signe pour l’établissement)' },
  { value: 'CASH_REGISTER',  label: 'Caisse enregistreuse' },
  { value: 'TABLET',         label: 'Tablette' },
  { value: 'MOBILE',         label: 'Mobile' },
];

export default function DevicesPage() {
  const user = useUser();
  const manager = isManager(user); // a cashier sees the devices and can send a waiting queue, nothing else
  const { status: mev, reload }     = useMevStatus({ fresh: true }); // whether each one can invoice
  const [devices, setDevices]       = useState<any[]>([]);
  const [loading, setLoading]       = useState(true);
  const [showForm, setShowForm]     = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [flushing, setFlushing]     = useState<string | null>(null);
  const [error, setError]           = useState('');
  // A device that was just added asks for its certificate here, with the gestures of the dashboard; then the answer stays.
  const unfinished = manager ? (mev?.attention ?? []).filter((a) => ['deviceIncomplete', 'certificateMissing', 'certificateExpired', 'certificateExpiring'].includes(a.code)) : [];
  const finishing = useRef(false);
  if (unfinished.length) finishing.current = true;

  // New device form state
  const [name, setName]             = useState('');
  const [serial, setSerial]         = useState('');
  const [deviceType, setDeviceType] = useState('SERVER');
  const [location, setLocation]     = useState('');
  const [fileNumber, setFileNumber] = useState('');
  const [authCode, setAuthCode]     = useState('');

  /** `quiet`: the list stays on the screen meanwhile. */
  const loadDevices = (quiet = false) => {
    if (!quiet) setLoading(true);
    listDevices()
      .then((r) => setDevices(r.data))
      .catch(() => setError('Impossible de charger les appareils'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadDevices(); }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await registerDevice({ name, serialNumber: serial, deviceType, description: location, fileNumber, authorizationCode: authCode });
      setShowForm(false);
      setName(''); setSerial(''); setLocation(''); setFileNumber(''); setAuthCode('');
      loadDevices();
      void reload();
    } catch (err: any) {
      const m = err.response?.data?.message;
      setError(Array.isArray(m) ? m.join(' · ') : m ?? 'Erreur lors de l’enregistrement');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFlush = async (deviceId: string) => {
    setFlushing(deviceId);
    try {
      const res = await flushDeviceQueue(deviceId);
      alert(`File vidée — ${res.data.accepted} transaction(s) soumises`);
      loadDevices();
      void reload();
    } catch (err: any) {
      alert(err.response?.data?.message ?? 'Erreur lors du vidage de la file');
    } finally {
      setFlushing(null);
    }
  };

  return (
    <Layout>
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
          <h2 className="text-2xl font-bold text-gray-900">Appareils SEV</h2>
          {manager && (
            <button onClick={() => setShowForm(!showForm)} className="btn-primary">
              {showForm ? 'Annuler' : '+ Enregistrer un appareil'}
            </button>
          )}
        </div>

        {error && (
          <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700 mb-4">
            {error}
          </div>
        )}

        {/* Registration form */}
        {showForm && (
          <div className="card mb-6">
            <h3 className="font-semibold text-gray-900 mb-4">Nouvel appareil</h3>
            <form onSubmit={handleRegister} className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="device-name" className="block text-sm font-medium text-gray-700 mb-1">Nom de l'appareil</label>
                <input
                  id="device-name"
                  value={name} onChange={(e) => setName(e.target.value)} required
                  placeholder="Caisse principale"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="device-serial" className="block text-sm font-medium text-gray-700 mb-1">N° de série</label>
                <input
                  id="device-serial"
                  value={serial} onChange={(e) => setSerial(e.target.value)} required
                  placeholder="SN-123456"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="device-type" className="block text-sm font-medium text-gray-700 mb-1">Type</label>
                <select
                  id="device-type"
                  value={deviceType} onChange={(e) => setDeviceType(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2"
                >
                  {DEVICE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="device-place" className="block text-sm font-medium text-gray-700 mb-1">Emplacement</label>
                <input
                  id="device-place"
                  value={location} onChange={(e) => setLocation(e.target.value)}
                  placeholder="Salle principale"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="device-file" className="block text-sm font-medium text-gray-700 mb-1">N° de dossier (facturation obligatoire)</label>
                <input
                  id="device-file"
                  value={fileNumber} onChange={(e) => setFileNumber(e.target.value)}
                  placeholder="facultatif maintenant" autoComplete="off"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label htmlFor="device-code" className="block text-sm font-medium text-gray-700 mb-1">Code d’autorisation (XXXX-XXXX)</label>
                <input
                  id="device-code"
                  type="password" value={authCode} onChange={(e) => setAuthCode(e.target.value.toUpperCase())}
                  placeholder="facultatif maintenant" autoComplete="off"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <button type="submit" disabled={submitting} className="btn-primary disabled:opacity-50">
                  {submitting ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        )}

        {mev && finishing.current && <AttentionList part items={unfinished} devices={mev.devices} closed={mev.closed} onChange={async () => { await reload(); loadDevices(true); }} />}

        {/* Devices list */}
        {loading ? (
          <div className="text-center py-12 text-gray-500">Chargement...</div>
        ) : devices.length === 0 ? (
          <div className="card text-center py-12">
            <p className="text-gray-500">Aucun appareil enregistré</p>
          </div>
        ) : (
          <div className="space-y-3">
            {devices.map((device) => (
              <div key={device.id} className="card">
                <div className="flex flex-wrap justify-between items-start gap-3">
                  <div className="flex-1 min-w-0 basis-60">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-1">
                      <h3 className="font-semibold text-gray-900">{device.name ?? device.serialNumber}</h3>
                      <DeviceStateBadge device={mev?.devices.find((d) => d.id === device.id)} />
                      <span className="badge-blue text-xs">{device.deviceType}</span>
                    </div>
                    <dl className="grid sm:grid-cols-3 gap-x-6 gap-y-2 text-sm mt-2 break-words">
                      <div>
                        <dt className="text-gray-500">N° série</dt>
                        <dd className="font-mono">{device.serialNumber}</dd>
                      </div>
                      <div>
                        <dt className="text-gray-500">Emplacement</dt>
                        <dd>{device.description || '–'}</dd>
                      </div>
                      <div>
                        <dt className="text-gray-500">Certificat (IDAPPRL)</dt>
                        <dd className="font-mono">{device.mevDeviceId ?? 'aucun'}</dd>
                      </div>
                    </dl>
                  </div>

                  <div className="flex gap-2">
                    {device.offlineMode && (
                      <button
                        onClick={() => handleFlush(device.id)}
                        disabled={flushing === device.id}
                        className="btn-secondary text-sm disabled:opacity-50"
                      >
                        {flushing === device.id ? 'Envoi...' : '↑ Vider la file'}
                      </button>
                    )}
                  </div>
                </div>

                <DeviceEstablishment device={device} canChange={manager && !user?.operatorClosed} onSaved={() => { loadDevices(true); void reload(); }} />

                {device.lastSyncAt && (
                  <p className="text-xs text-gray-500 mt-2">
                    Dernière synchro: {new Date(device.lastSyncAt).toLocaleString('fr-CA')}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Food Hub kitchens → the device that signs their invoices (no seed CLI needed) */}
        {!loading && manager && <div data-testid="food-hub"><FoodHubLocations devices={devices} /></div>}
      </div>
    </Layout>
  );
}
