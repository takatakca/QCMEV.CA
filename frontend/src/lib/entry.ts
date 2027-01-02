/**
 * Une vente en cours de saisie. Revenu Québec veut recevoir une saisie abandonnée : changer de page ne la fait donc pas
 * disparaître en silence. Elle est gardée dans cet onglet et revient avec la page, jusqu'à ce qu'elle soit émise ou annulée.
 */
import { readUser } from './session';

/** Une autre entreprise peut se connecter dans le même onglet : chacune retrouve la sienne. */
const key = () => `takatak_entry_${readUser()?.operatorId ?? ''}`;

export function keptEntry<T>(): T | null {
  try { return JSON.parse(sessionStorage.getItem(key()) ?? 'null'); } catch { return null; }
}
export function keepEntry(entry: object | null): void {
  try {
    if (entry) sessionStorage.setItem(key(), JSON.stringify(entry));
    else sessionStorage.removeItem(key());
  } catch { /* private window: the entry lives as long as the page */ }
}
