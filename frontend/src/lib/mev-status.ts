/**
 * Whether each device can invoice, and what needs someone: GET /api/operators/mev-status, whose rules are in
 * backend/src/operators/mev-status.ts. Shared by the dashboard, the Devices page and the banner of every page.
 */
import { useCallback, useEffect, useState } from 'react';
import { getMevStatus } from './api';
import type { Lang, MessageKey } from './i18n';
import { useUser } from './session';

export type DeviceState = 'inactive' | 'incomplete' | 'wrongEnvironment' | 'noCertificate' | 'certificateExpired' | 'ready';
export type AttentionCode =
  | 'wrongEnvironment' | 'salesOverdue' | 'certificateExpired' | 'lastSaleRefused' | 'salesWaiting' | 'certificateExpiring'
  | 'deviceIncomplete' | 'certificateMissing' | 'addressMissing' | 'peopleNotRegistered' | 'billsOpen' | 'salesRefused' | 'batchToCheck' | 'noDevice';

export interface Attention {
  code: AttentionCode;
  level: 'critical' | 'warning';
  device?: { id: string; name: string };
  count?: number;
  at?: string;
  you?: boolean;
}
export interface DeviceStatus {
  id: string;
  name: string;
  serialNumber: string;
  deviceType: string;
  state: DeviceState;
  certificateValidUntil: string | null;
  waiting: number;
  offlineMode: boolean;
}
export interface MevStatus {
  environment: string;
  certified: boolean;
  closed: boolean;
  attention: Attention[];
  waiting: { count: number; deadline: string | null };
  devices: DeviceStatus[];
  /** null: no exchange since the server started. */
  mevReachable: boolean | null;
  lastOkAt: string | null;
}

const LOCALE: Record<Lang, string> = { fr: 'fr-CA', en: 'en-CA', es: 'es' };
/** In Québec time, whatever the device of the reader says. */
const show = (at: string, lang: Lang, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE[lang], { timeZone: 'America/Montreal', ...options }).format(new Date(at));
export const showDay = (at: string, lang: Lang) => show(at, lang, { dateStyle: 'long' });
export const showMoment = (at: string, lang: Lang) => show(at, lang, { dateStyle: 'long', timeStyle: 'short' });

type Translate = (key: MessageKey, vars?: Record<string, string>) => string;
const COUNTED: AttentionCode[] = ['salesOverdue', 'salesWaiting', 'lastSaleRefused', 'salesRefused', 'peopleNotRegistered', 'billsOpen'];
export function attentionText(a: Attention, t: Translate, lang: Lang): string {
  const form = a.you ? '.you' : COUNTED.includes(a.code) ? (a.count === 1 ? '.one' : '.many') : '';
  return t(`todo.${a.code}${form}` as MessageKey, {
    device: a.device?.name ?? '',
    n: String(a.count ?? 0),
    at: a.at ? (a.code.startsWith('certificate') ? showDay : showMoment)(a.at, lang) : '',
  });
}

// One answer for the whole page, kept a minute from page to page, for this session only: someone else may sign in next.
const FRESH_MS = 60_000;
const REFRESH_MS = 5 * 60_000;
let last: { token: string | null; at: number; answer: Promise<MevStatus> } | null = null;

function load(fresh: boolean): Promise<MevStatus> {
  const token = localStorage.getItem('takatak_token');
  if (!fresh && last?.token === token && Date.now() - last.at < FRESH_MS) return last.answer;
  const answer = getMevStatus().then((r) => r.data);
  last = { token, at: Date.now(), answer };
  answer.catch(() => { if (last?.answer === answer) last = null; });
  return answer;
}

const CHANGED = 'takatak-status-changed';
/** Something that the dashboard counts was just settled: whoever shows it, on this page or the next one, asks again. */
export function statusChanged(): void {
  last = null;
  window.dispatchEvent(new Event(CHANGED));
}

/** `fresh`: asks again when the page opens, whatever was kept. */
export function useMevStatus({ fresh = false } = {}) {
  const user = useUser();
  const open = !!user && !user.mustChangePassword; // with a temporary password, the API answers nothing else
  const [status, setStatus] = useState<MevStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const read = useCallback(async (now: boolean) => {
    try {
      setStatus(await load(now));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    void read(fresh);
    const again = () => void read(true);
    const timer = setInterval(again, REFRESH_MS);
    window.addEventListener(CHANGED, again);
    return () => {
      clearInterval(timer);
      window.removeEventListener(CHANGED, again);
    };
  }, [open, fresh, read]);
  const reload = useCallback(() => read(true), [read]);
  return { status, failed, reload };
}
