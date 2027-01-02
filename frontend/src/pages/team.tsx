/**
 * Équipe : qui peut se connecter, avec quel rôle. Un administrateur ajoute une personne, change un rôle, donne un mot de
 * passe temporaire, retire ou rend un accès, ferme le compte d'une personne partie ; un gérant voit la liste ; un caissier n'a pas cette page.
 * Les règles sont celles de l'API (backend/src/operators/team.ts) : jamais sur soi-même, toujours un administrateur.
 */
import React, { useCallback, useEffect, useState } from 'react';
import Layout from '../components/Layout';
import Stations from '../components/Stations';
import { addTeamMember, closeStaffAccount, giveAccessBack, giveTemporaryPassword, listTeam, removeAccess, setTeamRole, syncTeamWithMev, TeamMember } from '../lib/api';
import { Lang, MessageKey, useI18n } from '../lib/i18n';
import { canChange, errorKey, fullName, isManager, MAX_PASSWORD, passwordProblem, roleLabel, SessionUser, suggestPassword, useUser } from '../lib/session';

const ROLES = ['CASHIER', 'MANAGER', 'ADMIN'] as const;
const USERNAME = /^[a-z0-9._@-]{3,60}$/i;
const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500';
const label = 'block text-sm font-medium text-gray-700 mb-1';
const LOCALE: Record<Lang, string> = { fr: 'fr-CA', en: 'en-CA', es: 'es' };

interface Notice { key: MessageKey; vars?: Record<string, string>; roleVar?: TeamMember['role'] }
/** What the admin must hand over, shown once. */
interface Given { name: string; username: string; password: string }

/** Someone still to be registered with MEV-WEB, or to be removed from it. */
const pendingAtMev = (p: TeamMember) => (p.isActive ? p.mevRegisteredAt === null : p.mevRemovalDue);

/** « Hélène D'Amour » → « helene.damour ». */
function suggestUsername(first: string, last: string): string {
  const part = (s: string) => s.normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  return [part(first), part(last)].filter(Boolean).join('.').slice(0, 60);
}

function AddPerson({ onSaved, onCancel }: { onSaved: (given: Given) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [f, setF] = useState({ firstName: '', lastName: '', username: '', mevUserName: '' });
  const [typed, setTyped] = useState(false); // the username was written by hand: no longer suggested
  const [role, setRole] = useState<(typeof ROLES)[number]>('CASHIER');
  const [password, setPassword] = useState(suggestPassword);
  const [error, setError] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = { ...f, [k]: e.target.value };
    if (k === 'username') setTyped(e.target.value !== '');
    else if (!typed) next.username = suggestUsername(next.firstName, next.lastName);
    setF(next);
    setError(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const username = f.username.trim();
    if (!USERNAME.test(username)) return setError('err.username_form');
    const problem = passwordProblem(password);
    if (problem) return setError(problem);
    setSaving(true);
    try {
      const body = { firstName: f.firstName.trim(), lastName: f.lastName.trim(), username, role, password, ...(f.mevUserName.trim() ? { mevUserName: f.mevUserName.trim() } : {}) };
      await addTeamMember(body);
      onSaved({ name: fullName(body), username, password });
    } catch (err) {
      setError(errorKey(err));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="card mb-6 space-y-4">
      <h3 className="font-semibold text-gray-900">{t('team.new')}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="team-first" className={label}>{t('team.first')}</label>
          <input id="team-first" value={f.firstName} onChange={set('firstName')} required maxLength={100} autoComplete="off" autoFocus className={field} />
        </div>
        <div>
          <label htmlFor="team-last" className={label}>{t('team.last')}</label>
          <input id="team-last" value={f.lastName} onChange={set('lastName')} maxLength={100} autoComplete="off" className={field} />
        </div>
        <div>
          <label htmlFor="team-username" className={label}>{t('team.username')}</label>
          <input id="team-username" value={f.username} onChange={set('username')} required maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="team-username-note" className={`${field} font-mono`} />
          <p id="team-username-note" className="mt-1 text-xs text-gray-500">{t('team.usernameNote')}</p>
        </div>
        <div>
          <label htmlFor="team-password" className={label}>{t('team.temporary')}</label>
          <input id="team-password" value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={MAX_PASSWORD} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="team-password-note" className={`${field} font-mono`} />
          <p id="team-password-note" className="mt-1 text-xs text-gray-500">
            {t('team.temporaryNote')} <button type="button" onClick={() => setPassword(suggestPassword())} className="text-brand-700 hover:underline">{t('team.another')}</button>
          </p>
        </div>
      </div>
      <fieldset>
        <legend className={label}>{t('team.role')}</legend>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {ROLES.map((r) => (
            <label key={r} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${role === r ? 'border-brand-500 bg-brand-50' : 'border-gray-200'}`}>
              <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="mt-0.5" />
              <span><span className="font-medium text-gray-900">{t(roleLabel(r))}</span><span className="mt-0.5 block text-xs text-gray-600">{t(`role.${r}.can`)}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="team-mev" className={label}>{t('team.mevName')}</label>
        <input id="team-mev" value={f.mevUserName} onChange={set('mevUserName')} minLength={2} maxLength={50} autoComplete="off" aria-describedby="team-mev-note" className={field} />
        <p id="team-mev-note" className="mt-1 text-xs text-gray-500">{t('team.mevNameNote')}</p>
      </div>
      {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{t(error)}</div>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={saving} className="btn-primary disabled:opacity-50">{saving ? t('team.saving') : t('team.save')}</button>
        <button type="button" onClick={onCancel} className="btn-secondary">{t('team.cancel')}</button>
      </div>
    </form>
  );
}

function HandOver({ given, onClose }: { given: Given; onClose: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const address = `${window.location.origin}/login`; // shown after a click: always in the browser
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${t('team.address')} : ${address}\n${t('team.username')} : ${given.username}\n${t('team.temporary')} : ${given.password}`);
      setCopied(true);
    } catch { /* no clipboard (plain HTTP, or refused): everything is on the screen */ }
  };
  return (
    <div role="status" data-testid="team-given" className="mb-6 rounded-xl border border-green-200 bg-green-50 p-5">
      <h3 className="font-semibold text-green-900">{t('team.ready', { name: given.name })}</h3>
      <p className="mt-1 text-sm text-green-900">{t('team.readyNote')}</p>
      <dl className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <div className="sm:col-span-2"><dt className="text-green-800">{t('team.address')}</dt><dd className="font-mono text-base text-gray-900 break-all">{address}</dd></div>
        <div><dt className="text-green-800">{t('team.username')}</dt><dd data-testid="given-username" className="font-mono text-base text-gray-900 break-all">{given.username}</dd></div>
        <div><dt className="text-green-800">{t('team.temporary')}</dt><dd data-testid="given-password" className="font-mono text-base text-gray-900 break-all">{given.password}</dd></div>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" onClick={copy} className="btn-secondary text-sm">{copied ? t('team.copied') : t('team.copy')}</button>
        <button type="button" onClick={onClose} className="btn-secondary text-sm">{t('team.close')}</button>
      </div>
    </div>
  );
}

interface PersonProps {
  person: TeamMember;
  me: SessionUser | null;
  busy: boolean;
  onRole: (p: TeamMember, role: TeamMember['role']) => void;
  onPassword: (p: TeamMember) => void;
  onRemove: (p: TeamMember) => void;
  onRestore: (p: TeamMember) => void;
  onClose: (p: TeamMember) => void;
}

function Person({ person: p, me, busy, onRole, onPassword, onRemove, onRestore, onClose }: PersonProps) {
  const { t, lang } = useI18n();
  const [role, setRole] = useState(p.role);
  const [asking, setAsking] = useState<'password' | 'remove' | 'close' | null>(null);
  useEffect(() => { setRole(p.role); setAsking(null); }, [p]);

  const name = p.erasedAt ? t('team.erased') : fullName(p);
  const mine = p.id === me?.id;
  const system = p.role === 'SYSTEM';
  const acts = canChange(me) && !mine && !system && !p.erasedAt;
  const red = 'bg-red-600 hover:bg-red-700 text-white font-medium px-4 py-2 rounded-lg';
  const confirm = asking === 'remove'
    ? { ask: t('team.removeAsk', { name }), yes: t('team.removeYes'), go: () => onRemove(p), tone: red }
    : asking === 'close'
    ? { ask: t('team.closeAsk', { name }), yes: t('team.closeYes'), go: () => onClose(p), tone: red }
    : { ask: t('team.givePasswordAsk', { name }), yes: t('team.givePasswordYes'), go: () => onPassword(p), tone: 'btn-primary' };

  return (
    <li className={`card ${p.isActive ? '' : 'bg-gray-50'}`} data-testid="team-person" data-username={p.username}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className={`font-semibold ${p.isActive ? 'text-gray-900' : 'text-gray-500'}`}>{name}</h3>
        {mine && <span className="badge-blue">{t('team.you')}</span>}
        <span className="badge-blue">{t(roleLabel(p.role))}</span>
        {!p.isActive && !p.erasedAt && <span className="badge-red">{p.closedAt ? t('team.closed', { date: new Date(p.closedAt).toLocaleDateString(LOCALE[lang], { dateStyle: 'long' }) }) : t('team.removed')}</span>}
        {p.isActive && p.mustChangePassword && <span className="badge-yellow">{t('team.mustChange')}</span>}
        {p.isActive && p.twoSteps && <span className="badge-green">{t('two.badge')}</span>}
        {p.isActive && <span className={p.mevRegisteredAt ? 'badge-green' : 'badge-yellow'}>{t(p.mevRegisteredAt ? 'team.mevOk' : 'team.mevWait')}</span>}
        {p.mevRemovalDue && <span className="badge-yellow">{t('team.mevLeaving')}</span>}
      </div>
      <p className="mt-1 text-sm text-gray-500">
        {system ? t('team.systemNote') : p.erasedAt ? t('team.erasedNote') : (
          <><span className="font-mono">{p.username}</span> · {p.lastLoginAt ? t('team.lastLogin', { date: new Date(p.lastLoginAt).toLocaleString(LOCALE[lang], { dateStyle: 'medium', timeStyle: 'short' }) }) : t('team.neverLogin')}</>
        )}
      </p>

      {acts && !asking && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {p.isActive ? (
            <>
              <select aria-label={t('team.roleOf', { name })} value={role} disabled={busy} onChange={(e) => setRole(e.target.value as TeamMember['role'])} className="border border-gray-300 rounded-lg px-3 py-2 text-sm">
                {ROLES.map((r) => <option key={r} value={r}>{t(roleLabel(r))}</option>)}
              </select>
              {role !== p.role && <button type="button" disabled={busy} onClick={() => onRole(p, role)} className="btn-primary text-sm disabled:opacity-50">{t('team.roleSave')}</button>}
              <button type="button" disabled={busy} onClick={() => setAsking('password')} className="btn-secondary text-sm disabled:opacity-50">{t('team.givePassword')}</button>
              <button type="button" disabled={busy} onClick={() => setAsking('remove')} className="btn-secondary text-sm disabled:opacity-50">{t('team.remove')}</button>
            </>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={() => onRestore(p)} className="btn-secondary text-sm disabled:opacity-50">{t('team.restore')}</button>
              {!p.closedAt && <button type="button" disabled={busy} onClick={() => setAsking('close')} className="btn-secondary text-sm disabled:opacity-50">{t('team.closeAccount')}</button>}
            </>
          )}
        </div>
      )}
      {acts && asking && (
        <div role="alertdialog" aria-label={confirm.ask} className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm text-amber-900">{confirm.ask}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={confirm.go} className={`${confirm.tone} text-sm disabled:opacity-50`}>{busy ? t('team.saving') : confirm.yes}</button>
            <button type="button" autoFocus disabled={busy} onClick={() => setAsking(null)} className="btn-secondary text-sm disabled:opacity-50">{t('team.cancel')}</button>
          </div>
        </div>
      )}
    </li>
  );
}

export default function TeamPage() {
  const { t } = useI18n();
  const me = useUser();
  const manager = isManager(me);
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [given, setGiven] = useState<Given | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const people = (await listTeam()).data;
    setTeam(people);
    return people;
  }, []);
  useEffect(() => { if (manager) load().catch((err) => setError(errorKey(err))); }, [manager, load]);

  /** One action at a time; the list is read again even after a refusal (someone else may have changed it). */
  const run = async (action: () => Promise<Notice | null>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    setGiven(null);
    try {
      setNotice(await action());
    } catch (err) {
      setError(errorKey(err));
    }
    await load().catch(() => undefined);
    setBusy(false);
  };

  const onRole = (p: TeamMember, role: TeamMember['role']) => run(async () => {
    await setTeamRole(p.id, role);
    return { key: 'team.roleDone', vars: { name: fullName(p) }, roleVar: role };
  });
  const onPassword = (p: TeamMember) => run(async () => {
    const password = suggestPassword();
    await giveTemporaryPassword(p.id, password);
    setGiven({ name: fullName(p), username: p.username, password });
    return null;
  });
  const onRemove = (p: TeamMember) => run(async () => {
    const { mevWeb } = (await removeAccess(p.id)).data;
    const key = mevWeb.status !== 'waiting' ? 'team.removeDone' : mevWeb.reason === 'sales_waiting' ? 'team.removeSales' : 'team.removeLater';
    return { key, vars: { name: fullName(p) } };
  });
  const onRestore = (p: TeamMember) => run(async () => {
    await giveAccessBack(p.id);
    return { key: 'team.restoreDone', vars: { name: fullName(p) } };
  });
  const onClose = (p: TeamMember) => run(async () => {
    await closeStaffAccount(p.id);
    return { key: 'team.closeDone', vars: { name: fullName(p) } };
  });
  const onSync = () => run(async () => {
    await syncTeamWithMev();
    return { key: (await load()).some(pendingAtMev) ? 'team.syncStill' : 'team.syncDone' };
  });

  // Who works here, then who left, then the accounts of the integrations.
  const rank = (p: TeamMember) => (p.role === 'SYSTEM' ? 2 : p.isActive ? 0 : 1);
  const people = [...(team ?? [])].sort((a, b) => rank(a) - rank(b));

  return (
    <Layout>
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-2">
          <h2 className="text-2xl font-bold text-gray-900">{t('team.title')}</h2>
          {canChange(me) && !adding && <button type="button" onClick={() => { setAdding(true); setGiven(null); setNotice(null); setError(null); }} className="btn-primary">{t('team.add')}</button>}
        </div>
        {me && !manager ? <div className="card mt-4 text-gray-600">{t('team.forbidden')}</div> : (
          <>
            <p className="text-sm text-gray-500 mb-6">{t('team.intro')} {me?.role === 'MANAGER' && t('team.readOnly')}</p>

            {error && <div role="alert" className="mb-4 bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{t(error)}</div>}
            {notice && <div role="status" className="mb-4 bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-800">{t(notice.key, { ...notice.vars, ...(notice.roleVar ? { role: t(roleLabel(notice.roleVar)) } : {}) })}</div>}
            {given && <HandOver given={given} onClose={() => setGiven(null)} />}
            {adding && <AddPerson onCancel={() => setAdding(false)} onSaved={(g) => { setAdding(false); run(async () => null).then(() => setGiven(g)); }} />}

            {team === null ? !error && <div className="text-center py-12 text-gray-500">{t('team.loading')}</div> : (
              <>
                {!me?.operatorClosed && team.some(pendingAtMev) && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    <span className="flex-1 basis-64">{t('team.syncNote')}</span>
                    <button type="button" disabled={busy} onClick={onSync} className="btn-secondary text-sm disabled:opacity-50">{busy ? t('team.saving') : t('team.sync')}</button>
                  </div>
                )}
                <ul className="space-y-3">
                  {people.map((p) => <Person key={p.id} person={p} me={me} busy={busy} onRole={onRole} onPassword={onPassword} onRemove={onRemove} onRestore={onRestore} onClose={onClose} />)}
                </ul>
              </>
            )}
            {manager && <Stations readOnly={!!me?.operatorClosed} />}
          </>
        )}
      </div>
    </Layout>
  );
}
