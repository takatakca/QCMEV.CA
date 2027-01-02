/**
 * API client for the Takatak MEV backend (JWT in localStorage).
 * The backend works in integer cents and Revenu Québec codes; this file adapts them for the dashboard pages.
 */

import axios from 'axios';
import type { MenuDraft, MenuItem, Tax } from './menu';
import type { MevStatus } from './mev-status';
import type { SalesBook } from './book';
import type { SalesReport } from './report';
import type { Discount, PriceChanges } from './price-changes';
import { patchUser } from './session';
import { forgetRequest, requestKey } from './request-key';
import type { BillSum } from './group';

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

/** Several requests of one page are often refused together: the first one leaves, a second navigation would cancel it. */
let leaving = false;
function leaveFor(path: string) {
  if (leaving) return;
  leaving = true;
  window.setTimeout(() => { leaving = false; }, 5_000); // the navigation did not happen: the next refusal tries again
  window.location.href = path;
}

/** A refusal there is a wrong password, a wrong code or a wrong PIN, not a session that ended. */
const SIGN_IN = ['/auth/login', '/auth/login/code', '/stations/sign-in'];
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (typeof window !== 'undefined') {
      // A session that ended goes back to the sign-in page. Not a wrong password on that page: its message must stay.
      if (error.response?.status === 401 && !SIGN_IN.includes(error.config?.url)) {
        localStorage.removeItem('takatak_token');
        localStorage.removeItem('takatak_user');
        leaveFor('/login');
      }
      // The account was closed since the sign-in: say so on every page (session.ts tells the menu).
      if (error.response?.data?.error === 'operator_closed' && !SIGN_IN.includes(error.config?.url)) patchUser({ operatorClosed: true });
      // Temporary password: nothing else is open until the user has chosen their own.
      if (error.response?.data?.error === 'password_change_required' && window.location.pathname !== '/account') leaveFor('/account');
    }
    return Promise.reject(error);
  },
);

/** The calls that wait for the answer of MEV-WEB. */
const MEV_WAIT = { timeout: 60_000 };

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
/** Answers a session; or `twoSteps` and a ticket, for who has a code to give (backend/src/auth/two-steps.ts). */
export const login = (username: string, password: string, trusted?: string) => api.post('/auth/login', { username, password, trusted });
export const loginCode = (ticket: string, code: string, remember: boolean) => api.post('/auth/login/code', { ticket, code, remember });
export const getTwoSteps = () => api.get<{ since: string | null; recoveryCodesLeft: number }>('/auth/two-steps');
export const startTwoSteps = (currentPassword: string) => api.post<{ ticket: string; secret: string; qr: string }>('/auth/two-steps', { currentPassword });
export const turnOnTwoSteps = (ticket: string, code: string) => api.put<{ recoveryCodes: string[] }>('/auth/two-steps', { ticket, code });
export const turnOffTwoSteps = (currentPassword: string) => api.post('/auth/two-steps/off', { currentPassword });
export const renewRecoveryCodes = (currentPassword: string) => api.post<{ recoveryCodes: string[] }>('/auth/two-steps/codes', { currentPassword });
/** Who is signed in, as the database has it now (an admin may have changed the role). */
export const getAccount = () => api.get('/auth/me');
/** One's own password. Answers a new token: every older session ends. */
export const changePassword = (currentPassword: string, newPassword: string) => api.put('/auth/password', { currentPassword, newPassword });
/** One's own PIN, for the shared tablets. Answers a new token: the sessions opened with the PIN before end. */
export const choosePin = (currentPassword: string, pin: string) => api.put('/auth/pin', { currentPassword, pin });
export const removePin = () => api.delete('/auth/pin');

// Several people on one tablet (backend/src/auth/stations.ts). `secret`: what that browser alone holds (lib/station.ts).
export interface StationRow { id: string; name: string; lockMinutes: number; createdAt: string; lastUsedAt: string | null }
export interface WhoServes { name: string; lockMinutes: number; people: Array<{ id: string; name: string; digits: number; blocked: boolean }> }
const asStation = (secret: string) => ({ headers: { 'X-Qcmev-Station': secret } });
export const whoServes = (secret: string) => api.get<WhoServes>('/stations/here', asStation(secret));
export const pinSignIn = (secret: string, userId: string, pin: string) => api.post('/stations/sign-in', { userId, pin }, asStation(secret));
export const listStations = () => api.get<StationRow[]>('/stations');
/** This browser becomes a shared tablet: its secret is answered once. */
export const addStation = (name: string) => api.post<StationRow & { secret: string }>('/stations', { name });
export const changeStation = (id: string, body: { name?: string; lockMinutes?: number }) => api.put<StationRow>(`/stations/${id}`, body);
export const removeStation = (id: string) => api.delete(`/stations/${id}`);

/**
 * localStorage key: the Food Hub kitchen a merchant coming from TAKATAK MEV on Clover must link ({ tenantId, locationId }),
 * kept by the sign-up page and used to pre-fill « Cuisines Food Hub » on the Devices page.
 */
export const FOODHUB_LINK_KEY = 'takatak_foodhub_link';
/** Public first-time setup: the operator (business) and its first ADMIN (POST /api/operators/register). */
export const registerOperator = (body: Record<string, string | undefined>) => api.post('/operators/register', body);
/** Can an account be created here (QCMEV_PUBLIC_REGISTRATION)? */
export const getSignup = () => api.get<{ open: boolean }>('/operators/register');

// Operator
/** The business, as GET /api/operators/me shows it: never an identity number. */
export interface Business {
  name: string;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  phone: string | null;
  email: string | null;
  sector: string | null;
  addressUtc: string;
  environment: string;
  certified: boolean;
  addressComplete: boolean;
  /** What its invoices say at the top, line by line. */
  invoiceHeader: string[];
}
export const getMe = () => api.get<Business>('/operators/me');
/** Whether each device can invoice, and what needs someone (lib/mev-status.ts). */
export const getMevStatus = () => api.get<MevStatus>('/operators/mev-status');
/** Someone looked in « Mon dossier » for the errors of the batches sent up to `at`. */
export const batchesChecked = (at: string) => api.post('/operators/mev-status/batches-checked', { at });
/** Whitelisted operator settings (e.g. addressUtc: the UTC of the business address written in the next certificate request). */
export const updateMe = (body: Record<string, string>) => api.put<Business>('/operators/me', body);

// Loi 25, self-service: access / portability (structured JSON) and rectification of one's own name
export const exportMyData = () => api.get('/privacy/export');
export const rectifyMyName = (body: { firstName?: string; lastName?: string }) => api.put('/privacy/me', body);

// The menu of the restaurant (backend/src/menu/menu.ts). Every answer is the whole menu, in its order.
export interface Menu { items: MenuItem[] }
export interface MenuAdded extends Menu { added: number; updated: number }
export const getMenu = () => api.get<Menu>('/menu');
/** One item or a whole list. An item that is already there, by its name, is updated. */
export const addToMenu = (items: MenuDraft[]) => api.post<MenuAdded>('/menu', { items });
export const changeMenuItem = (id: string, body: Partial<Omit<MenuItem, 'id' | 'available'>>) => api.put<Menu>(`/menu/${id}`, body);
export const setMenuAvailable = (id: string, available: boolean) => api.put<Menu>(`/menu/${id}/available`, { available });
export const removeMenuItem = (id: string) => api.delete<Menu>(`/menu/${id}`);
export const orderMenu = (ids: string[]) => api.put<Menu>('/menu/order', { ids });
/** What the menu said one day, for managers (backend/src/menu/menu-history.ts). `from`, `until`: the time, when it changed that day. */
export interface KeptItem { id: string; itemId: string; name: string; contents: string | null; drinks: number; category: string | null; unitPriceCents: number; tax: Tax; from: string | null; until: string | null }
export interface MenuOfDay { on: string; since: string | null; items: KeptItem[] }
export const getMenuOfDay = (on: string) => api.get<MenuOfDay>('/menu/history', { params: { on } });
export const exportMenus = (from: string, to: string) => api.get<Blob>('/menu/history/export', { params: { from, to }, responseType: 'blob', timeout: 300_000 });

// Closing a register at the end of a shift (backend/src/closings/closings.ts)
/** What was counted. Every amount in cents. */
export interface DrawerCount { floatCents: number; countedCents: number; paidOutCents: number; leftCents: number; note: string }
export interface Shift {
  device: { id: string; name: string };
  from: number;
  upTo: number;
  since: string | null;
  floatCents: number;
  receipts: number;
  creditNotes: number;
  mixedCents: number;
  openBills: number;
  waiting: number;
  /** Refused by MEV-WEB, and not settled yet: whether their money counts depends on it. */
  refused: number;
  /** Managers only: a cashier counts first. */
  summary?: { cashCents: number };
}
export interface Closing extends DrawerCount {
  id: string;
  number: number;
  device: { id: string; name: string };
  closedAt: string;
  closedBy: string;
  recountedAt: string | null;
  expectedCents: number;
  differenceCents: number;
  depositCents: number;
  canRecount: boolean;
  text80mm: string[];
}
export interface ClosingRow { id: string; number: number; register: string; closedAt: string; closedBy: string; salesCents: number; countedCents: number; differenceCents: number }
export const getShift = (deviceId: string) => api.get<Shift>('/closings/current', { params: { deviceId } });
export const closeRegister = (shift: Shift, count: DrawerCount) => api.post<Closing>('/closings', { deviceId: shift.device.id, from: shift.from, upTo: shift.upTo, ...count });
export const recountRegister = (id: string, count: DrawerCount) => api.put<Closing>(`/closings/${id}`, count);
export const listClosings = (page = 1) => api.get<{ total: number; pageSize: number; items: ClosingRow[] }>('/closings', { params: { page } });
export const getClosing = (id: string) => api.get<Closing>(`/closings/${id}`);

// Transactions
/** Everything that issues one: once for each thing the person does (`what`), however many times it is sent. */
async function issue(what: string, path: string, body: object) {
  const send = () => api.post(path, body, { ...MEV_WAIT, headers: { 'Idempotency-Key': requestKey(what) } });
  const answer = await send().catch(async (err) => {
    if (err.response || err.code === 'ECONNABORTED') throw err; // refused, or already waited long enough
    await new Promise((resolve) => { setTimeout(resolve, 1_500); }); // a short cut: once more, by itself
    return send();
  });
  forgetRequest(what);
  return answer;
}
/** The entry on the screen, issued or given up, is another one than the last one sent (AlreadyIssued.tsx). */
export const anotherSale = () => forgetRequest('sale');
export interface SalesQuery { from?: string; to?: string; q?: string; kind?: string; state?: string; userId?: string; page?: number; pageSize?: number }
export interface SaleRow {
  id: string;
  noTrans: string;
  datTrans: string;
  documentKind: string;
  printMode: string;
  transactionMode: string;
  /** A revised addition, estimate or quote: how many versions it replaces. */
  replaces: number;
  tableNumber: string | null;
  paymentMode: string;
  totalCents: number;
  status: string;
  mevStatus: string;
  /** Refused, then done again or nothing to send: it no longer counts. */
  settledAt: string | null;
  relatedNoTrans: string | null;
  items: Array<{ description: string; quantity: string }>;
  itemCount: number;
  /** Managers only. */
  soldBy?: string;
}
export interface SalesPage {
  page: number;
  pageSize: number;
  total: number;
  items: SaleRow[];
  /** Receipts minus credit notes, for managers; null for a cashier. */
  totals: { receipts: number; creditNotes: number; salesCents: number; creditNotesCents: number; tpsCents: number; tvqCents: number; totalCents: number; tipCents: number; discountCents: number } | null;
}
/** The document whose QR code was read (lib/scan.ts). */
export const findScanned = (content: string) => api.post<{ id: string }>('/transactions/scanned', { content });
/** Newest first, page by page. Dates are the civil days of the invoices (AAAA-MM-JJ), both included. */
export const searchSales = (params: SalesQuery) => api.get<SalesPage>('/transactions/search', { params });
/** The same selection as a CSV file (managers, a year at most). */
export const exportSales = (params: SalesQuery) => api.get<Blob>('/transactions/export', { params, responseType: 'blob', timeout: 300_000 });
const discountOf = (d?: Discount) => (Number(d?.value) > 0 ? (d!.unit === '%' ? { percent: String(Number(d!.value)) } : { cents: Math.round(Number(d!.value) * 100) }) : undefined);
/** What changes the price of the whole sale, as the form has it (lib/price-changes.ts). */
const saleChanges = (data: PriceChanges) => ({ discount: discountOf(data.discount), servicePercent: Number(data.service) > 0 ? String(Number(data.service)) : undefined });
const saleItems = (items: any[] | undefined) => (items ?? []).map((i: any) => ({
  description: i.description,
  quantity: String(i.quantity ?? 1),
  unitPriceCents: Math.round(Number(i.unitPrice ?? 0) * 100),
  tax: i.taxCode || 'NON',
  activity: i.activity, // of a line that is already on a bill
  discount: discountOf(i.discount),
  inPackage: i.inPackage || undefined,
  details: i.details?.trim() || undefined,
  drinks: Number(i.drinks) || undefined,
  contract: i.contract && { ...i.contract, people: Number(i.contract.people) },
}));
export const createTransaction = (data: any) =>
  issue('sale', '/transactions', {
    deviceId: data.deviceId,
    items: saleItems(data.items),
    ...saleChanges(data),
    paymentMode: PAYMENT[data.paymentMode] ?? data.paymentMode,
    documentKind: data.documentKind || undefined,
    serviceType: data.serviceType || (data.tableNumber ? 'TBL' : 'CMP'),
    printFormat: data.printFormat || undefined,
    training: data.training === true ? true : undefined,
    tableNumber: data.tableNumber,
    numberOfCovers: data.numberOfCovers,
    tipCents: data.tipsAmount ? Math.round(Number(data.tipsAmount) * 100) : undefined,
  });
/** Gives back a sale, or some of its items: a new transaction. */
export const creditNote = (id: string, body: { items: Array<{ id: string; quantity: string }>; paymentMode: string; printFormat: string; customerName: string }) =>
  issue(`refund-${id}`, `/transactions/${id}/credit-note`, body).catch((err) => {
    // An earlier one went through and its answer was lost: the page shows it, and the next one is another refund.
    if (err.response?.data?.error === 'already_issued') forgetRequest(`refund-${id}`);
    throw err;
  });
/** A mistake on a paid receipt: gives it back and issues the right one, which refers to it. */
export const correctSale = (id: string, data: any) =>
  issue(`correct-${id}`, `/transactions/${id}/correct`, {
    items: saleItems(data.items), ...saleChanges(data), paymentMode: PAYMENT[data.paymentMode] ?? data.paymentMode, tipCents: data.tipsAmount ? Math.round(Number(data.tipsAmount) * 100) : 0,
    serviceType: data.serviceType, tableNumber: data.tableNumber ?? '', numberOfCovers: data.numberOfCovers ?? 0, printFormat: data.printFormat, customerName: data.customerName,
  });
/** The name of a Revenu Québec payment code in the sale form. */
export const paymentName = (code: string) => Object.keys(PAYMENT).find((name) => PAYMENT[name] === code);
export const getTransaction = async (id: string) => {
  const r = await api.get(`/transactions/${id}`);
  return { ...r, data: withDollars(r.data) };
};
/**
 * UNPAID: the customer left without paying, or refuses to pay. ABANDONED: the entry is given up; what was entered is sent.
 * The same key as the sale on the screen: it cannot be issued and given up.
 */
export const endWithoutPayment = (outcome: 'UNPAID' | 'ABANDONED', data: any) =>
  issue('sale', '/transactions/without-payment', { outcome, deviceId: data.deviceId, items: saleItems(data.items), ...saleChanges(data), serviceType: data.serviceType, tableNumber: data.tableNumber, numberOfCovers: data.numberOfCovers, training: data.training === true ? true : undefined });

// Additions and estimates wait for a closing receipt (backend/src/transactions/bills.ts)
/** given: printed, or sent to the customer. */
export interface OpenBill { id: string; noTrans: string; documentKind: 'ADDITION' | 'ESTIMATE'; createdAt: string; tableNumber: string | null; numberOfCovers: number | null; totalCents: number; given: boolean; device: string }
export interface LinkedSale { id: string; noTrans: string; datTrans: string; documentKind: string; printMode: string; mevStatus: string }
/** One of several additions that go together. refused: MEV-WEB refused the last thing done to it, which is to do again first. */
export interface SplitBill extends LinkedSale { tableNumber: string | null; totalCents: number; toPrint: boolean; toSend: boolean; given: boolean; closedBy: LinkedSale | null; groupedInto: LinkedSale | null; refused: LinkedSale | null }
/** canClose: it can also be revised. revises: the first version. closes: the bill that a receipt closes. split: all the additions of its table, in the order of the customers. groupedInto: the addition that took this one in. groups: those that this one took in. refused: MEV-WEB refused the last thing done to this bill. */
export interface Settlement { canClose: boolean; closedBy: LinkedSale | null; replacedBy: LinkedSale | null; revises: LinkedSale | null; closes: LinkedSale | null; split: SplitBill[] | null; groupedInto: LinkedSale | null; groups: LinkedSale[]; refused: LinkedSale | null }
export const listOpenBills = (table?: string) => api.get<{ count: number; bills: OpenBill[] }>('/transactions/open', { params: { table } });
export const getSettlement = (id: string) => api.get<Settlement>(`/transactions/${id}/settlement`);
export const closeBill = (id: string, body: { outcome: 'PAID' | 'UNPAID' | 'REFUSED' | 'CANCELLED'; reason?: string; paymentMode?: string; tipCents?: number; printFormat?: string }) => issue(`close-${id}`, `/transactions/${id}/close`, body);
/** The whole bill as it is now: a new version, which replaces this one. */
export const reviseBill = (id: string, data: any) =>
  issue(`revise-${id}`, `/transactions/${id}/revise`, { items: saleItems(data.items), ...saleChanges(data), serviceType: data.serviceType, tableNumber: data.tableNumber ?? '', numberOfCovers: data.numberOfCovers ?? 0, printFormat: data.printFormat });
/** What the kitchen does not have yet of a bill or a sale, and must not make any more; when the last slip was given (backend/src/transactions/kitchen.ts). */
export interface SlipLine { quantity: string; name: string; details: string[] }
export interface KitchenState { add: SlipLine[]; cancel: SlipLine[]; last: string | null }
/** `more`: the kitchen already had something of this bill. `by`: the first name of who gave it. */
export interface KitchenSlip { at: string; by: string | null; more: boolean; add: SlipLine[]; cancel: SlipLine[] }
/** The next slip, noted as given; `again`: the last one, when nothing came out of the printer. */
export const giveKitchen = (id: string, again: boolean) => api.post<KitchenSlip>(`/transactions/${id}/kitchen`, { again });
/** An order as it is, this time for the customer: the last version, printed or sent. */
export const handOver = (id: string, printFormat: 'PAP' | 'ELE') => issue(`revise-${id}`, `/transactions/${id}/revise`, { printFormat });
export interface PrintedBill { id: string; receipt: { text80mm: string[]; qr: { svg: string; content: string } } }
/** To call before printing the additions of a table together: what to print, each one noted. `again`: nothing had come out of the printer for these. */
export const printBills = (id: string, again?: string[]) => api.post<{ printed: PrintedBill[] }>(`/transactions/${id}/split/printed`, { again });
/** One addition for each customer who pays apart: all of them, or none. Answers the first one. `to`: who takes each unit of the item, from 1. */
export const splitBill = (id: string, body: { customers: number; items: Array<{ id: string; to: number[][] }>; printFormat: string }) => issue(`split-${id}`, `/transactions/${id}/split`, body);
/** An addition that this one can be grouped with, or exchange items with. BillSum: for the totals shown before. */
export interface OtherBill extends BillSum { id: string; noTrans: string; tableNumber: string | null; totalCents: number; given: boolean }
export const listOthers = (id: string) => api.get<{ bills: OtherBill[] }>(`/transactions/${id}/others`);
/** One addition for all: this one, with everything that was on the others. */
export const groupBills = (id: string, others: string[]) => issue(`group-${id}`, `/transactions/${id}/group`, { with: others });
/** Some items go to another addition: both are revised, or none. Answers this one, and `bills`: the two of them. */
export const moveItems = (id: string, to: string, items: Array<{ id: string; units: number }>) => issue(`move-${id}`, `/transactions/${id}/move`, { to, items });
export const getReceipt = (id: string) => api.get(`/transactions/${id}/receipt`);
/** The electronic document, as the PDF that the customer receives. */
export const electronicDocument = async (id: string): Promise<File> => {
  const r = await api.get<Blob>(`/transactions/${id}/receipt.pdf`, { responseType: 'blob' });
  return new File([r.data], /filename="([a-z0-9-]{1,80}\.pdf)"/.exec(String(r.headers['content-disposition'] ?? ''))?.[1] ?? 'facture.pdf', { type: 'application/pdf' });
};
/** To call once it has left for the customer: 409 when it had already. `again`: it had not reached them. */
export const markSent = (id: string, to: string, again: boolean) => api.post(`/transactions/${id}/sent`, { to, again });
/** A copy is a new transaction; `printFormat` is the support of the copy itself (PAP: on paper). */
export const reprint = (id: string, mode: 'RPR' | 'DUP', printFormat: 'PAP' | 'ELE') => issue(`${mode}-${printFormat}-${id}`, `/transactions/${id}/reprint`, { mode, printFormat });
/** To call before printing a document: 409 when it was already printed. `again`: nothing had come out of the printer. */
export const markPrinted = (id: string, again = false) => api.post<{ printedAt: string }>(`/transactions/${id}/printed`, { again });
/** Refused by MEV-WEB, done again as it was. `notReceived`: a manager looked, and Revenu Québec does not have it either. */
export const redoSale = (id: string, notReceived: boolean) => issue(`redo-${id}`, `/transactions/${id}/redo`, notReceived ? { notReceived } : {});
/** A few of them, the oldest first: to call again with `next`, until it is null. */
export const redoRefused = (after?: string) => api.post<{ done: number; next: string | null; refusedAgain: { id: string; noTrans: string } | null; offline: boolean }>('/transactions/redo-refused', { after }, MEV_WAIT);
export const HOW_SETTLED = ['REENTERED', 'NOTHING_TO_SEND', 'RECEIVED'] as const;
export const settleSale = (id: string, how: (typeof HOW_SETTLED)[number]) => api.post(`/transactions/${id}/settle`, { how });
export const getDailySummary = (date?: string) => api.get('/transactions/daily-summary', { params: { date } });

// Devices. The file number and authorization code are write-only: sent once, encrypted, never returned.
export const listDevices = () => api.get('/devices');
export const registerDevice = (data: { name?: string; serialNumber: string; deviceType?: string; description?: string; model?: string; firmwareVersion?: string; fileNumber?: string; authorizationCode?: string }) =>
  api.post('/devices', Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined && v !== '')));
/** What was left out when the device was added; refused once it holds its certificate. */
export const completeDevice = (id: string, data: { fileNumber?: string; authorizationCode?: string }) => api.put(`/devices/${id}`, data);
/** The establishment of a device, on its invoices: that of the business, another one, or a food truck without an address. */
export interface DevicePlace {
  place: 'BUSINESS' | 'OWN' | 'TRUCK';
  name: string | null;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  addressComplete: boolean;
  invoiceHeader: string[];
}
export const setEstablishment = (id: string, establishment: { place: DevicePlace['place']; name: string; address?: string; city?: string; postalCode?: string }) => api.put(`/devices/${id}`, { establishment });
/** `hasFileNumber`, `hasAuthorizationCode`: never the values. */
export const getDevice = (id: string) => api.get<{ hasFileNumber: boolean; hasAuthorizationCode: boolean }>(`/devices/${id}`);
export const getDeviceOfflineStatus = (id: string) => api.get(`/devices/${id}/offline-status`);
export const flushDeviceQueue = (id: string) => api.post(`/devices/${id}/flush-queue`, {}, MEV_WAIT);
/** Every sale that waits, for the session that is ending: the request outlives the page and its token (session.ts, signOut). */
export function flushBeforeLeaving(): void {
  const token = localStorage.getItem('takatak_token');
  if (token) fetch('/api/devices/flush-queue', { method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined);
}

// Food Hub locations (kitchens) → SEV device. Linking also creates and registers the FOODHUB-AUTO system user.
export const listFoodHubLocations = () => api.get('/operators/foodhub-locations');
export const linkFoodHubLocation = (body: { tenantId: string; locationId: string; deviceId: string }) => api.put('/operators/foodhub-locations', body);
export const unlinkFoodHubLocation = (id: string) => api.delete(`/operators/foodhub-locations/${id}`);

// Team: who can sign in, and with which role.
export interface TeamMember {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  role: 'ADMIN' | 'MANAGER' | 'CASHIER' | 'SYSTEM';
  isActive: boolean;
  mustChangePassword: boolean;
  /** A code is asked after their password. */
  twoSteps: boolean;
  mevUserName: string | null;
  mevRegisteredAt: string | null;
  /** Access removed, but MEV-WEB has not been told yet on every device. */
  mevRemovalDue: boolean;
  lastLoginAt: string | null;
  /** The person left: the retention period of their information runs from here. */
  closedAt: string | null;
  /** Identity erased at the end of that period. */
  erasedAt: string | null;
}
export const listTeam = () => api.get<TeamMember[]>('/operators/users');
export const addTeamMember = (body: { firstName: string; lastName?: string; username: string; role: string; password: string; mevUserName?: string }) => api.post('/operators/users', body, MEV_WAIT);
export const setTeamRole = (id: string, role: string) => api.put(`/operators/users/${id}/role`, { role });
export const giveTemporaryPassword = (id: string, password: string) => api.put(`/operators/users/${id}/password`, { password });
export const removeAccess = (id: string) => api.post(`/operators/users/${id}/remove-access`, {}, MEV_WAIT);
export const giveAccessBack = (id: string) => api.post(`/operators/users/${id}/give-access`, {}, MEV_WAIT);
/** Undone by giving the access back. */
export const closeStaffAccount = (id: string) => api.post(`/operators/users/${id}/close`, {}, MEV_WAIT);
/** UTL for everyone still to be registered with MEV-WEB, or to be removed from it. */
export const syncTeamWithMev = () => api.post('/operators/users/sync-mev', {}, MEV_WAIT);

// Activity log of the business: everything, or one person's
export const readActivity = (params: { userId?: string; before?: string; take?: number }) => api.get('/operators/audit', { params });

// Closing the business account (docs/FERMETURE-ET-CONSERVATION.md)
export const getClosure = () => api.get('/operators/me/closure');
export const closeBusiness = (password: string, confirm: string) => api.post('/operators/me/close', { password, confirm });
export const reopenBusiness = (password: string) => api.post('/operators/me/reopen', { password });

// Certificates (CRT + UTL per device)
export const revokeCertificate = (id: string) => api.post(`/certificates/${id}/revoke`, {});
export const listCertificates = () => api.get('/certificates');
export const getActiveCert = async () => {
  const r = await api.get('/certificates');
  const active = (r.data ?? []).find((c: any) => c.type === 'SEV' && c.isActive) ?? null;
  return { ...r, data: active ? { ...active, certificateType: active.type, validTo: active.validUntil, issuedAt: active.validFrom, expiresAt: active.validUntil } : null };
};
export const requestCertificate = async (deviceId?: string) => {
  const id = deviceId ?? (await api.get('/devices')).data?.[0]?.id;
  if (!id) throw new Error('Aucun appareil');
  return api.post(`/devices/${id}/certificate`, {}, MEV_WAIT);
};
/** Renews every certified device now (CRT REM), like the nightly job. */
export const renewCertificates = () => api.post('/certificates/renew', {});

// User report (DOC RUT): displayed for the logged-in user, and its sales summary transmitted, every time it is produced
export const listReports = () => api.get('/reports');
/** How far a new restaurant has come (backend/src/operators/first-steps.ts). Managers. */
export interface FirstStepsState { done: boolean; address: boolean; menu: boolean; team: boolean; training: boolean }
export const getFirstSteps = () => api.get<FirstStepsState>('/operators/first-steps');
/** What the restaurant sold (backend/src/reports/sales-report.ts). Managers. */
export interface SalesReportQuery { from: string; to: string; deviceId?: string }
export const getSalesReport = (params: SalesReportQuery) => api.get<SalesReport>('/reports/sales', { params, timeout: 30_000 });
export const exportSoldItems = (params: SalesReportQuery) => api.get<Blob>('/reports/sales/items', { params, responseType: 'blob', timeout: 30_000 });
export const getSalesBook = (params: SalesReportQuery) => api.get<SalesBook>('/reports/book', { params, timeout: 30_000 });
export const exportSalesBook = (params: SalesReportQuery) => api.get<Blob>('/reports/book/csv', { params, responseType: 'blob', timeout: 30_000 });
export const produceUserReport = (year: number, deviceId?: string) => api.post('/reports/user-report', { year, ...(deviceId ? { deviceId } : {}) });

// Local simulator (SIMULATOR / DEV only)
export const getSimulatorHealth = () => api.get('/mev-simulator/health');

export default api;
