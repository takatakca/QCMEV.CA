/**
 * Team — who has access, and the life of each account: temporary password, cut, restored, closed (docs/COMPTES.md).
 * Managers read; only administrators change something, and never their own account (the API checks both again).
 */
import React, { useCallback, useEffect, useState } from 'react';
import ActivityLog from '../../components/ActivityLog';
import Layout from '../../components/Layout';
import { ACCOUNTS_TEXT, dateOnly, dateTime, explain, StaffState } from '../../lib/accounts-text';
import { changeStaff, createStaff, listStaff, resetStaffPassword, syncStaffWithMev } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Role, useSessionUser } from '../../lib/session';
import { temporaryPassword } from '../../lib/temporary-password';

interface Staff {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  role: Role | 'SYSTEM';
  state: StaffState;
  isActive: boolean;
  mevRegisteredAt: string | null;
  mevRemovalPendingAt: string | null;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  deactivatedAt: string | null;
  closedAt: string | null;
  erasedAt: string | null;
}
type Question = 'password' | 'deactivate' | 'close';

const STATE_BADGE: Record<StaffState, string> = { active: 'badge-green', inactive: 'badge-yellow', closed: 'badge-red', erased: 'badge-red' };
const ROLES: Role[] = ['CASHIER', 'MANAGER', 'ADMIN'];
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500';
const small = 'text-sm px-3 py-1.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50';

export default function StaffPage() {
  const { lang } = useI18n();
  const s = ACCOUNTS_TEXT[lang];
  const me = useSessionUser();
  const canChange = me?.role === 'ADMIN' && !me.operatorClosed;

  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [former, setFormer] = useState(false);
  const [adding, setAdding] = useState(false);
  const [question, setQuestion] = useState<{ id: string; what: Question } | null>(null);
  const [secret, setSecret] = useState<{ username: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    const r = await listStaff();
    setStaff(r.data);
    setVersion((v) => v + 1);
  }, []);
  useEffect(() => { load().catch(() => setStaff([])); }, [load]);

  const nameOf = (u: Staff) => `${u.firstName} ${u.lastName}`.trim() || u.username;

  /** Runs one change, says what came of it, and reads the list again. */
  const run = async (work: () => Promise<string>, byStatus?: Record<number, string>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const done = await work();
      await load();
      setNotice(done);
      setQuestion(null);
      return true;
    } catch (e) {
      setError(explain(e, s, byStatus));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const show = (username: string, password: string) => { setSecret({ username, password }); setCopied(false); };

  const create = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (k: string) => String(form.get(k) ?? '').trim();
    const password = temporaryPassword();
    const body = { username: value('username'), password, firstName: value('firstName'), lastName: value('lastName') || undefined, role: value('role') };
    const ok = await run(async () => {
      await createStaff(body);
      show(body.username, password);
      return s.team.created(body.username);
    }, { 409: s.errors.usernameTaken });
    if (ok) setAdding(false);
  };

  const confirm = (u: Staff, what: Question) => run(async () => {
    if (what === 'password') {
      const password = temporaryPassword();
      await resetStaffPassword(u.id, password);
      show(u.username, password);
      return s.team.done.password(nameOf(u));
    }
    const r = await changeStaff(u.id, what);
    return `${s.team.done[what](nameOf(u))}${r.data.mevRemoval === 'waiting' ? ` ${s.team.removalWaiting}` : ''}`;
  });
  const reactivate = (u: Staff) => run(async () => { await changeStaff(u.id, 'reactivate'); return s.team.done.reactivate(nameOf(u)); });
  const sync = () => run(async () => {
    const { registered = [], removed = [], failed = [], removalsWaiting = [] } = (await syncStaffWithMev()).data;
    return s.team.synced(registered, removed, [...failed, ...removalsWaiting]);
  });
  const copy = () => navigator.clipboard?.writeText(secret?.password ?? '').then(() => setCopied(true)).catch(() => setCopied(false));

  const visible = (staff ?? []).filter((u) => former || u.isActive);
  const hidden = (staff ?? []).filter((u) => !u.isActive).length;
  const toSync = (staff ?? []).some((u) => (u.isActive ? !u.mevRegisteredAt : u.mevRemovalPendingAt));

  return (
    <Layout>
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-2">
          <h2 className="text-2xl font-bold text-gray-900">{s.team.title}</h2>
          {canChange && (
            <button type="button" onClick={() => { setAdding(!adding); setError(''); }} aria-expanded={adding} className={adding ? 'btn-secondary' : 'btn-primary'}>
              {adding ? s.team.cancel : s.team.add}
            </button>
          )}
        </div>
        <p className="text-sm text-gray-500 mb-6">{s.team.intro}</p>

        {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700 mb-4">{error}</div>}
        {notice && <div role="status" className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-800 mb-4">{notice}</div>}

        {secret && (
          <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 mb-4" data-testid="temporary-password">
            <p className="font-medium text-amber-900">{s.team.secretTitle(secret.username)}</p>
            <div className="flex flex-wrap items-center gap-3 my-2">
              <code className="text-lg tracking-wide text-gray-900 bg-white border border-amber-200 rounded px-3 py-1 select-all">{secret.password}</code>
              <button type="button" onClick={copy} className={small}>{copied ? s.team.copied : s.team.copy}</button>
              <button type="button" onClick={() => setSecret(null)} className={small}>{s.team.hide}</button>
            </div>
            <p className="text-sm text-amber-900">{s.team.secretHint}</p>
          </div>
        )}

        {adding && canChange && (
          <form onSubmit={create} className="card mb-6 grid gap-4 sm:grid-cols-2" data-testid="add-person">
            <div>
              <label htmlFor="staff-first" className="block text-sm font-medium text-gray-700 mb-1">{s.team.firstName}</label>
              <input id="staff-first" name="firstName" required maxLength={100} autoComplete="off" className={field} />
            </div>
            <div>
              <label htmlFor="staff-last" className="block text-sm font-medium text-gray-700 mb-1">{s.team.lastName}</label>
              <input id="staff-last" name="lastName" maxLength={100} autoComplete="off" className={field} />
            </div>
            <div>
              <label htmlFor="staff-username" className="block text-sm font-medium text-gray-700 mb-1">{s.team.username}</label>
              <input id="staff-username" name="username" required pattern="[A-Za-z0-9._@\-]{3,60}" title={s.team.usernameHint} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="staff-username-hint" className={field} />
              <p id="staff-username-hint" className="text-xs text-gray-500 mt-1">{s.team.usernameHint}</p>
            </div>
            <fieldset>
              <legend className="block text-sm font-medium text-gray-700 mb-1">{s.team.role}</legend>
              {ROLES.map((r) => (
                <label key={r} className="flex items-baseline gap-2 text-sm text-gray-700 py-0.5">
                  <input type="radio" name="role" value={r} defaultChecked={r === 'CASHIER'} />
                  <span><span className="font-medium">{s.roles[r]}</span> <span className="text-gray-500">{s.team.roleHints[r]}</span></span>
                </label>
              ))}
            </fieldset>
            <div className="sm:col-span-2"><button type="submit" disabled={busy} className="btn-primary disabled:opacity-50">{s.team.create}</button></div>
          </form>
        )}

        {staff && !visible.length && <p className="card text-sm text-gray-500">{s.team.empty}</p>}
        <ul className="space-y-3" data-testid="staff-list">
          {visible.map((u) => {
            const changeable = canChange && u.role !== 'SYSTEM' && u.id !== me?.id && u.state !== 'erased';
            const since = u.erasedAt ?? u.closedAt ?? u.deactivatedAt;
            return (
              <li key={u.id} className="card p-4" data-username={u.username}>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-medium text-gray-900">{u.state === 'erased' ? s.states.erased : nameOf(u)}</span>
                  {u.state !== 'erased' && <span className="text-sm text-gray-500 break-all">{u.username}{u.id === me?.id ? ` · ${s.team.you}` : ''}</span>}
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  <span className="badge-blue">{s.roles[u.role]}</span>
                  <span className={STATE_BADGE[u.state]}>{s.states[u.state]}{since && !u.isActive ? ` · ${dateOnly(since, lang)}` : ''}</span>
                  {u.isActive && u.mustChangePassword && <span className="badge-yellow">{s.team.temporary}</span>}
                  {u.isActive && <span className={u.mevRegisteredAt ? 'badge-green' : 'badge-yellow'}>{u.mevRegisteredAt ? s.team.mevRegistered : s.team.mevMissing}</span>}
                  {!u.isActive && u.mevRemovalPendingAt && <span className="badge-yellow">{s.team.mevRemoval}</span>}
                </div>
                {u.role !== 'SYSTEM' && u.state !== 'erased' && <p className="text-xs text-gray-500 mt-2">{u.lastLoginAt ? s.team.lastLogin(dateTime(u.lastLoginAt, lang)) : s.team.neverLoggedIn}</p>}

                <div className="flex flex-wrap gap-2 mt-3">
                  {changeable && u.isActive && <button type="button" disabled={busy} onClick={() => setQuestion({ id: u.id, what: 'password' })} className={small}>{s.team.actions.password}</button>}
                  {changeable && u.isActive && <button type="button" disabled={busy} onClick={() => setQuestion({ id: u.id, what: 'deactivate' })} className={small}>{s.team.actions.deactivate}</button>}
                  {changeable && !u.isActive && <button type="button" disabled={busy} onClick={() => reactivate(u)} className={small}>{s.team.actions.reactivate}</button>}
                  {changeable && u.state !== 'closed' && <button type="button" disabled={busy} onClick={() => setQuestion({ id: u.id, what: 'close' })} className={small}>{s.team.actions.close}</button>}
                  <button type="button" onClick={() => setPerson({ id: u.id, name: u.state === 'erased' ? s.states.erased : nameOf(u) })} className={small}>{s.team.actions.activity}</button>
                </div>

                {question?.id === u.id && (
                  <div role="group" aria-label={s.team.confirm[question.what]} className="mt-3 rounded-lg border border-gray-300 bg-gray-50 p-3" data-testid="question">
                    <p className="text-sm text-gray-800 mb-3">{s.team.ask[question.what](nameOf(u))}</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy} onClick={() => confirm(u, question.what)}
                              className={`text-sm font-medium text-white px-3 py-1.5 rounded-lg disabled:opacity-50 ${question.what === 'password' ? 'bg-brand-500 hover:bg-brand-600' : 'bg-red-600 hover:bg-red-700'}`}>
                        {s.team.confirm[question.what]}
                      </button>
                      <button type="button" onClick={() => setQuestion(null)} className={small}>{s.team.cancel}</button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <div className="flex flex-wrap items-center gap-4 mt-4">
          {hidden > 0 && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={former} onChange={(e) => setFormer(e.target.checked)} /> {s.team.showFormer(hidden)}
            </label>
          )}
          {toSync && !me?.operatorClosed && <button type="button" onClick={sync} disabled={busy} className={small}>{s.team.sync}</button>}
        </div>

        <ActivityLog person={person} version={version} onEveryone={() => setPerson(null)} />
      </div>
    </Layout>
  );
}
