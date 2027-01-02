/**
 * « Qui sert ? » : ce navigateur est une tablette que plusieurs personnes se partagent (backend/src/auth/stations.ts). Un gérant
 * l'a choisie ; son secret reste ici. Chacun y retrouve sa page et sa vente commencée.
 */
import { useMemo, useSyncExternalStore } from 'react';

export interface Station { id: string; name: string; secret: string; lockMinutes: number }

const KEY = 'takatak_station';
const CHANGED = 'takatak-station-changed';
const PLACE_MS = 30 * 60_000;

const raw = (): string | null => { try { return localStorage.getItem(KEY); } catch { return null; } };
function parse(text: string | null): Station | null {
  try { return JSON.parse(text ?? 'null'); } catch { return null; }
}
export const readStation = (): Station | null => parse(raw());

/** Null: this browser is not shared, or no longer. */
export function saveStation(station: Station | null): void {
  if (station) localStorage.setItem(KEY, JSON.stringify(station));
  else localStorage.removeItem(KEY);
  document.documentElement.toggleAttribute('data-station', !!station);
  window.dispatchEvent(new Event(CHANGED));
}

function onChange(changed: () => void): () => void {
  window.addEventListener(CHANGED, changed);
  window.addEventListener('storage', changed);
  return () => {
    window.removeEventListener(CHANGED, changed);
    window.removeEventListener('storage', changed);
  };
}
/** Null on the first render too: the served page is the same for every browser. */
export function useStation(): Station | null {
  const text = useSyncExternalStore(onChange, raw, () => null);
  return useMemo(() => parse(text), [text]);
}

/** Where each person was when they left: they find it again if they come back soon. */
const placeKey = (userId: string) => `takatak_place_${userId}`;
export function keepPlace(userId: string, path: string): void {
  try { sessionStorage.setItem(placeKey(userId), JSON.stringify({ path, at: Date.now() })); } catch { /* private window: the dashboard */ }
}
export function takePlace(userId: string): string {
  try {
    const kept = JSON.parse(sessionStorage.getItem(placeKey(userId)) ?? 'null') as { path: string; at: number } | null;
    sessionStorage.removeItem(placeKey(userId));
    if (kept && Date.now() - kept.at < PLACE_MS && /^\/(?![/\\]|login)/.test(kept.path)) return kept.path;
  } catch { /* the dashboard */ }
  return '/';
}
