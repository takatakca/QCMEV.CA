/**
 * « Qui sert ? » : sur une tablette partagée, on touche son prénom, puis on tape son NIP ; le dernier chiffre fait entrer. Pas de
 * champ de texte : ni le clavier de la tablette, ni « enregistrer le mot de passe ? » ne viennent devant.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { pinSignIn, whoServes, WhoServes as Crew } from '../lib/api';
import { hasEntry } from '../lib/entry';
import { MessageKey, useI18n } from '../lib/i18n';
import { errorKey, saveSession } from '../lib/session';
import { saveStation, Station, takePlace } from '../lib/station';

type Person = Crew['people'][number];
type Said = { key: MessageKey; n?: string } | null;

/** `onPassword`: the usual form instead, for whoever has no PIN or needs their password. */
export default function WhoServes({ station, onPassword }: { station: Station; onPassword: (said?: MessageKey) => void }) {
  const router = useRouter();
  const { t } = useI18n();
  const [crew, setCrew] = useState<Crew | null>(null);
  const [failed, setFailed] = useState(false);
  const [who, setWho] = useState<Person | null>(null);
  const [pin, setPin] = useState('');
  const [said, setSaid] = useState<Said>(null);
  const [busy, setBusy] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const { data } = await whoServes(station.secret);
      setCrew(data);
      if (data.name !== station.name || data.lockMinutes !== station.lockMinutes) saveStation({ ...station, name: data.name, lockMinutes: data.lockMinutes }); // changed from another browser
    } catch (err: any) {
      if (err.response?.data?.error !== 'station_unknown') return setFailed(true);
      saveStation(null);
      onPassword('who.gone');
    }
  }, [station, onPassword]);
  useEffect(() => { void load(); }, [load]);

  const choose = (person: Person | null) => {
    if (person?.blocked) return onPassword('who.blocked');
    setWho(person);
    setPin('');
    setSaid(null);
  };
  useEffect(() => { title.current?.focus(); }, [who]); // what was pressed is gone

  const enter = useCallback(async (person: Person, typed: string) => {
    setBusy(true);
    setSaid(null);
    try {
      const { data } = await pinSignIn(station.secret, person.id, typed);
      const place = takePlace(data.user.id);
      saveSession(data);
      await router.replace(place);
    } catch (err: any) {
      const { error, left } = err.response?.data ?? {};
      setBusy(false);
      setPin('');
      if (error === 'pin_blocked' || (error === 'pin_wrong' && left === 0)) return onPassword('who.blocked');
      if (error === 'station_unknown') return void load();
      if (error === 'pin_wrong') setSaid(left === 1 ? { key: 'who.wrongOnce' } : { key: 'who.wrong', n: String(left ?? '') });
      else setSaid({ key: errorKey(err) });
    }
  }, [station, router, load, onPassword]);

  const press = useCallback((key: string) => {
    if (!who || busy) return;
    const next = key === 'back' ? pin.slice(0, -1) : (pin + key).slice(0, who.digits);
    setPin(next);
    if (key !== 'back' && next.length === who.digits) void enter(who, next);
  }, [who, busy, pin, enter]);
  useEffect(() => {
    if (!who) return;
    const typed = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Escape') setWho(null);
    };
    window.addEventListener('keydown', typed);
    return () => window.removeEventListener('keydown', typed);
  }, [who, press]);

  const key = 'h-16 rounded-xl bg-gray-100 text-2xl font-semibold text-gray-900 hover:bg-gray-200 active:bg-brand-100 disabled:opacity-50';
  return (
    <div data-testid="who-serves">
      <p className="text-center text-sm text-gray-500">{station.name}</p>
      <h1 ref={title} tabIndex={-1} className="mb-6 text-center text-2xl font-bold text-brand-900 focus:outline-none">{who ? t('who.pin', { name: who.name }) : t('who.title')}</h1>

      {failed && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {t('who.failed')} <button type="button" onClick={() => void load()} className="btn-secondary text-sm">{t('who.retry')}</button>
        </div>
      )}

      {!who && crew && (crew.people.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {crew.people.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => choose(p)} data-testid="person" className="h-full min-h-[5rem] w-full rounded-xl border border-gray-300 bg-white px-3 py-3 text-lg font-semibold text-gray-900 hover:border-brand-500 hover:bg-brand-50">
                <span className="block break-words">{p.name}</span>
                {(p.blocked || hasEntry(p.id)) && <span className="block text-xs font-normal text-amber-800">{t(p.blocked ? 'who.needsPassword' : 'who.entry')}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="text-center text-sm text-gray-700">{t('who.none')}</p>)}

      {who && (
        <div className="mx-auto max-w-xs">
          <p role="status" className="sr-only">{t('who.typed', { n: String(pin.length), of: String(who.digits) })}</p>
          <p aria-hidden="true" className="mb-4 flex h-6 items-center justify-center gap-3" data-testid="dots">
            {Array.from({ length: who.digits }, (_, i) => <span key={i} className={`h-4 w-4 rounded-full border-2 border-brand-500 ${i < pin.length ? 'bg-brand-500' : ''}`} />)}
          </p>
          {said && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-center text-sm text-red-700">{t(said.key, { n: said.n ?? '' })}</p>}
          <div className="grid grid-cols-3 gap-3">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" disabled={busy} onClick={() => press(d)} className={key}>{d}</button>)}
            <span />
            <button type="button" disabled={busy} onClick={() => press('0')} className={key}>0</button>
            <button type="button" disabled={busy || !pin} onClick={() => press('back')} aria-label={t('who.erase')} className={key}>⌫</button>
          </div>
          <p className="mt-6 text-center"><button type="button" onClick={() => choose(null)} className="text-sm font-medium text-brand-700 hover:underline">{t('who.back')}</button></p>
        </div>
      )}

      <p className="mt-6 text-center"><button type="button" onClick={() => onPassword()} className="text-sm text-brand-700 hover:underline">{t('who.password')}</button></p>
    </div>
  );
}
