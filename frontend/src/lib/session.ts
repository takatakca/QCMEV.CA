/**
 * Who is signed in, in this browser. The API decides what is allowed on every request (the role is read from the
 * database each time); this copy only decides what the dashboard shows, and is refreshed from GET /auth/me.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { flushBeforeLeaving, getAccount } from './api';
import type { MessageKey } from './i18n';

export type Role = 'ADMIN' | 'MANAGER' | 'CASHIER' | 'SYSTEM';

export interface SessionUser {
  id: string;
  username: string;
  firstName?: string;
  lastName?: string;
  role: Role;
  operatorId: string;
  /** Signed in with a temporary password: only « Mon compte » is open. */
  mustChangePassword?: boolean;
  /** The business account is closed: its admins read, and change nothing. */
  operatorClosed?: boolean;
  /** For the shared tablets (lib/station.ts). `stations`: the business has some. `byPin`: this session was opened with a PIN. */
  hasPin?: boolean;
  stations?: boolean;
  byPin?: boolean;
  /** A code is asked after the password. */
  twoSteps?: boolean;
}

const TOKEN = 'takatak_token';
const USER = 'takatak_user';
const CHANGED = 'takatak-user-changed';
const REFRESH_MS = 60_000;
let refreshedAt = 0;

function saveUser(user: SessionUser): void {
  const next = JSON.stringify(user);
  if (localStorage.getItem(USER) === next) return;
  localStorage.setItem(USER, next);
  window.dispatchEvent(new Event(CHANGED));
}

/** Something the API just told us about the signed-in user, without waiting for the next refresh. */
export function patchUser(patch: Partial<SessionUser>): void {
  const user = readUser();
  if (user) saveUser({ ...user, ...patch });
}

export function saveSession(data: { accessToken: string; user: SessionUser }): void {
  refreshedAt = Date.now();
  localStorage.setItem(TOKEN, data.accessToken);
  saveUser(data.user);
}

export function clearSession(): void {
  refreshedAt = 0;
  localStorage.removeItem(TOKEN);
  localStorage.removeItem(USER);
  window.dispatchEvent(new Event(CHANGED));
}

/** PROVEN (« Transmission des renseignements exigés »): closing one's session sends the sales that still wait for MEV-WEB. */
export function signOut(): void {
  flushBeforeLeaving();
  clearSession();
}

export function readUser(): SessionUser | null {
  try {
    return JSON.parse(localStorage.getItem(USER) ?? 'null');
  } catch {
    return null;
  }
}

export function hasSession(): boolean {
  try { return Boolean(localStorage.getItem(TOKEN)); } catch { return false; }
}

function onSession(changed: () => void): () => void {
  window.addEventListener(CHANGED, changed);
  window.addEventListener('storage', changed); // signed in or out in another tab
  return () => {
    window.removeEventListener(CHANGED, changed);
    window.removeEventListener('storage', changed);
  };
}
/** Is someone signed in here? The served page says no (it is the same for everyone); the browser knows right after. */
export const useSignedIn = () => useSyncExternalStore(onSession, hasSession, () => false);

/** The signed-in user; null on the first render (the page is the same for everyone until then) or when signed out. */
export function useUser(): SessionUser | null {
  const [user, setUser] = useState<SessionUser | null>(null);
  useEffect(() => {
    const read = () => setUser(readUser());
    read();
    window.addEventListener(CHANGED, read);
    window.addEventListener('storage', read); // signed in or out in another tab
    if (localStorage.getItem(TOKEN) && Date.now() - refreshedAt > REFRESH_MS) {
      refreshedAt = Date.now();
      // An admin may have changed the role since. A failure changes nothing here (a 401 signs out, see api.ts).
      getAccount().then((r) => saveUser(r.data)).catch(() => undefined);
    }
    return () => {
      window.removeEventListener(CHANGED, read);
      window.removeEventListener('storage', read);
    };
  }, []);
  return user;
}

export const isAdmin = (user: SessionUser | null) => user?.role === 'ADMIN';
/** Admin of a business whose account is open: may change the team and the settings. */
export const canChange = (user: SessionUser | null) => isAdmin(user) && !user?.operatorClosed;
export const isManager = (user: SessionUser | null) => user?.role === 'ADMIN' || user?.role === 'MANAGER';

/** The list of sales someone came from, with its filters: « Retour » on a sale goes back to it. Forgotten on reload. */
let salesList = '/transactions';
export const rememberSalesList = (url: string) => { salesList = url; };
export const lastSalesList = () => salesList;

export const roleLabel = (role: Role): MessageKey => `role.${role}`;
export const fullName = (u: { firstName?: string; lastName?: string; username: string }) => `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.username;

/** « Ne plus le demander sur cet appareil »: what this browser gives instead of a code, for each account that asked for it. */
const TRUSTED = 'takatak_trusted';
const trusts = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(TRUSTED) ?? '{}'); } catch { return {}; } };
export const trustOf = (username: string): string | undefined => trusts()[username.trim()];
export function rememberTrust(username: string, token: string): void {
  try { localStorage.setItem(TRUSTED, JSON.stringify({ ...trusts(), [username.trim()]: token })); } catch { /* asked again next time */ }
}

/** What is wrong with a password being chosen. Same rule as the API: 12 characters, and the 72 bytes bcrypt reads. */
export const MAX_PASSWORD = 72;
export function passwordProblem(password: string): MessageKey | null {
  if (password.length < 12) return 'err.short';
  return new TextEncoder().encode(password).length > MAX_PASSWORD ? 'err.long' : null;
}

/** Easy to read aloud or to copy by hand: no 0/O, no 1/l/i. 16 characters of 31, about 79 bits. */
export function suggestPassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const out: string[] = [];
  while (out.length < 16) {
    for (const byte of Array.from(crypto.getRandomValues(new Uint8Array(32)))) {
      if (byte < 248 && out.length < 16) out.push(alphabet[byte % 31]); // 248 = 8 × 31: every character equally likely
    }
  }
  return out.join('').replace(/(.{4})(?=.)/g, '$1-');
}

const CODES = new Set(['own_account', 'system_account', 'no_access', 'name_taken', 'username_taken', 'neq_taken', 'wrong_password', 'same_password', 'password_changed_meanwhile',
  'operator_closed', 'confirm_mismatch', 'closure_blocked', 'waiting_transactions', 'already_closed', 'not_closed', 'changed_meanwhile', 'identity_erased', 'item_taken', 'menu_changed', 'menu_full', 'closed_meanwhile', 'not_last', 'pin_obvious', 'too_many_stations', 'code_wrong', 'recovery_wrong', 'code_blocked', 'code_expired']);

/** Message for a failed request of the account and team pages, in the visitor's language. */
export function errorKey(err: unknown): MessageKey {
  const response = (err as { response?: { status?: number; data?: { error?: string } } }).response;
  if (!response) return 'login.unavailable';
  if (response.status === 429) return 'login.tooMany';
  const code = response.data?.error ?? '';
  return CODES.has(code) ? (`err.${code}` as MessageKey) : 'err.failed';
}
