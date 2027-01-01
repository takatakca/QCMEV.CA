/**
 * The signed-in account, kept in localStorage next to its token. It only decides what the screen shows: every right is
 * checked by the API on each request.
 */
import { useEffect, useState } from 'react';

export type Role = 'ADMIN' | 'MANAGER' | 'CASHIER';
export interface SessionUser {
  id: string;
  username: string;
  role: Role;
  operatorId: string;
  /** The password was chosen by an admin: the API accepts nothing but choosing one's own. */
  mustChangePassword?: boolean;
  /** The business account is closed: read only. */
  operatorClosed?: boolean;
}

const TOKEN_KEY = 'takatak_token';
const USER_KEY = 'takatak_user';
const CHANGED = 'takatak:session';

export const getToken = () => localStorage.getItem(TOKEN_KEY);

export function getUser(): SessionUser | null {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function store(user: SessionUser): void {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event(CHANGED));
}

/** After a sign-in, or a change of password (which ends the other sessions and answers with a new token). */
export function saveSession(data: { accessToken: string; user: SessionUser }): void {
  localStorage.setItem(TOKEN_KEY, data.accessToken);
  store(data.user);
}

export function patchUser(patch: Partial<SessionUser>): void {
  const user = getUser();
  if (user) store({ ...user, ...patch });
}

export function clearSession(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

/** null on the server render and until the page is hydrated. */
export function useSessionUser(): SessionUser | null {
  const [user, setUser] = useState<SessionUser | null>(null);
  useEffect(() => {
    const read = () => setUser(getUser());
    read();
    window.addEventListener(CHANGED, read);
    window.addEventListener('storage', read); // another tab signed in, out, or closed the account
    return () => {
      window.removeEventListener(CHANGED, read);
      window.removeEventListener('storage', read);
    };
  }, []);
  return user;
}
