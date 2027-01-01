/**
 * API client for the Takatak MEV backend (JWT in localStorage).
 * The backend works in integer cents and Revenu Québec codes; this file adapts them for the dashboard pages.
 */

import axios from 'axios';
import { clearSession, patchUser } from './session';

const api = axios.create({
  baseURL: typeof window !== 'undefined' ? '/api' : (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001') + '/api',
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('takatak_token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    // A refused sign-in stays on its page, which says why.
    if (typeof window !== 'undefined' && error.config?.url !== '/auth/login') {
      const { status, data } = error.response ?? {};
      if (status === 401) {
        clearSession();
        window.location.href = '/login';
      }
      if (status === 403 && data?.error === 'password_change_required' && window.location.pathname !== '/password') window.location.href = '/password';
      if (status === 403 && data?.error === 'operator_closed') patchUser({ operatorClosed: true });
    }
    return Promise.reject(error);
  },
);

/** Old dashboard payment names → Revenu Québec modPai codes. */
const PAYMENT: Record<string, string> = { CASH: 'ARG', CREDIT_CARD: 'CRE', DEBIT_CARD: 'DEB', CHEQUE: 'CHQ', GIFT_CARD: 'CPR', MIXED: 'MIX', OTHER: 'AUT' };

/** Adds the dollar fields the pages display (the backend stores cents). */
export function withDollars(tx: any) {
  if (!tx) return tx;
  return {
    ...tx,
    subtotal: tx.subtotalCents / 100,
    tpsAmount: tx.tpsCents / 100,
    tvqAmount: tx.tvqCents / 100,
    totalAmount: tx.totalCents / 100,
    tipsAmount: tx.tipCents ? tx.tipCents / 100 : null,
    mevSubmissionStatus: tx.mevStatus,
  };
}

// Auth
export const login = (username: string, password: string) => api.post('/auth/login', { username, password });
/**
 * localStorage key: the Food Hub kitchen a merchant coming from TAKATAK MEV on Clover must link ({ tenantId, locationId }),
 * kept by the sign-up page and used to pre-fill « Cuisines Food Hub » on the Devices page.
 */
export const FOODHUB_LINK_KEY = 'takatak_foodhub_link';
/** Public first-time setup: the operator (business) and its first ADMIN (POST /api/operators/register). */
export const registerOperator = (body: Record<string, string | undefined>) => api.post('/operators/register', body);

// Operator
export const getMe = () => api.get('/operators/me');
export const getMevStatus = () => api.get('/operators/mev-status');
/** Whitelisted operator settings (e.g. addressUtc: the UTC of the business address written in the next certificate request). */
export const updateMe = (body: Record<string, string>) => api.put('/operators/me', body);

// Transactions
export const listTransactions = async () => {
  const r = await api.get('/transactions');
  return { ...r, data: (r.data ?? []).map(withDollars) };
};
export const createTransaction = (data: any) =>
  api.post('/transactions', {
    deviceId: data.deviceId,
    items: (data.items ?? []).map((i: any) => ({
      description: i.description,
      quantity: String(i.quantity ?? 1),
      unitPriceCents: Math.round(Number(i.unitPrice ?? 0) * 100),
      tax: i.taxCode || 'NON',
    })),
    paymentMode: PAYMENT[data.paymentMode] ?? data.paymentMode,
    documentKind: data.documentKind || undefined,
    serviceType: data.serviceType || (data.tableNumber ? 'TBL' : 'CMP'),
    printFormat: data.printFormat || undefined,
    training: data.training === true ? true : undefined,
    tableNumber: data.tableNumber,
    numberOfCovers: data.numberOfCovers,
    tipCents: data.tipsAmount ? Math.round(Number(data.tipsAmount) * 100) : undefined,
  });
export const cancelTransaction = (id: string, reason?: string) => api.post(`/transactions/${id}/cancel`, { reason });
export const getTransaction = async (id: string) => {
  const r = await api.get(`/transactions/${id}`);
  return { ...r, data: withDollars(r.data) };
};
export const getReceipt = (id: string) => api.get(`/transactions/${id}/receipt`);
export const reprint = (id: string, mode: 'RPR' | 'DUP') => api.post(`/transactions/${id}/reprint`, { mode });
export const getDailySummary = (date?: string) => api.get('/transactions/daily-summary', { params: { date } });

// Devices. The file number and authorization code are write-only: sent once, encrypted, never returned.
export const listDevices = () => api.get('/devices');
export const registerDevice = (data: { name?: string; serialNumber: string; deviceType?: string; description?: string; model?: string; firmwareVersion?: string; fileNumber?: string; authorizationCode?: string }) =>
  api.post('/devices', Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== '')));
export const getDeviceOfflineStatus = (id: string) => api.get(`/devices/${id}/offline-status`);
export const flushDeviceQueue = (id: string) => api.post(`/devices/${id}/flush-queue`);

// Food Hub locations (kitchens) → SEV device. Linking also creates and registers the FOODHUB-AUTO system user.
export const listFoodHubLocations = () => api.get('/operators/foodhub-locations');
export const linkFoodHubLocation = (body: { tenantId: string; locationId: string; deviceId: string }) => api.put('/operators/foodhub-locations', body);
export const unlinkFoodHubLocation = (id: string) => api.delete(`/operators/foodhub-locations/${id}`);

// Certificates (CRT + UTL per device)
export const listCertificates = () => api.get('/certificates');
export const getActiveCert = async () => {
  const r = await api.get('/certificates');
  const active = (r.data ?? []).find((c: any) => c.type === 'SEV' && c.isActive) ?? null;
  return { ...r, data: active ? { ...active, certificateType: active.type, validTo: active.validUntil, issuedAt: active.validFrom, expiresAt: active.validUntil } : null };
};
export const requestCertificate = async (deviceId?: string) => {
  const id = deviceId ?? (await api.get('/devices')).data?.[0]?.id;
  if (!id) throw new Error('Aucun appareil');
  return api.post(`/devices/${id}/certificate`, {});
};
export const getExpiringCerts = async () => {
  const r = await api.get('/certificates/expiring');
  return { ...r, data: (r.data ?? []).map((c: any) => ({ ...c, certificateType: 'SEV', expiresAt: c.validUntil })) };
};
/** Renews every certified device now (CRT REM), like the nightly job. */
export const renewCertificates = () => api.post('/certificates/renew', {});

// User report (DOC RUT): displayed for the logged-in user, and its sales summary transmitted, every time it is produced
export const listReports = () => api.get('/reports');
export const produceUserReport = (year: number, deviceId?: string) => api.post('/reports/user-report', { year, ...(deviceId ? { deviceId } : {}) });

// Team: the accounts of the business, and their life cycle (docs/COMPTES.md)
export const listStaff = () => api.get('/operators/users');
export const createStaff = (body: { username: string; password: string; firstName: string; lastName?: string; role: string }) => api.post('/operators/users', { ...body, temporaryPassword: true });
export const changeStaff = (id: string, verb: 'deactivate' | 'reactivate' | 'close') => api.post(`/operators/users/${id}/${verb}`, {});
export const resetStaffPassword = (id: string, password: string) => api.put(`/operators/users/${id}/password`, { password });
/** Registers with MEV-WEB who is not yet, and sends the removals still waiting. */
export const syncStaffWithMev = () => api.post('/operators/users/sync-mev', {});
export const readActivity = (params: { userId?: string; before?: string; take?: number }) => api.get('/operators/audit', { params });

// One's own password (every other session ends; the answer carries a new one)
export const changePassword = (currentPassword: string, newPassword: string) => api.put('/auth/password', { currentPassword, newPassword });

// Closure of the business account
export const getClosure = () => api.get('/operators/me/closure');
export const closeBusiness = (password: string, confirm: string) => api.post('/operators/me/close', { password, confirm });
export const reopenBusiness = (password: string) => api.post('/operators/me/reopen', { password });
export const revokeCertificate = (id: string) => api.post(`/certificates/${id}/revoke`, {});

// Local simulator (SIMULATOR / DEV only)
export const getSimulatorHealth = () => api.get('/mev-simulator/health');

export default api;
