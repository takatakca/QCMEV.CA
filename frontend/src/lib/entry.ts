/**
 * Une vente en cours de saisie. Revenu Québec veut recevoir une saisie abandonnée : changer de page ne la fait donc pas
 * disparaître en silence. Elle est gardée dans cet onglet et revient avec la page, jusqu'à ce qu'elle soit émise ou annulée.
 */
import { readUser } from './session';
import { readStation } from './station';

/** Une autre entreprise peut se connecter dans le même onglet : chacune retrouve la sienne. */
const ofBusiness = () => `takatak_entry_${readUser()?.operatorId ?? ''}`;
/** Sur une tablette partagée, la vente part sous le nom de la personne qui l'a commencée : elle l'attend, et son prénom le dit. */
const ofPerson = (userId: string) => `takatak_entry_person_${userId}`;
const key = () => (readStation() ? ofPerson(readUser()?.id ?? '') : ofBusiness());

export function keptEntry<T>(): T | null {
  // Commencée juste avant que la tablette soit partagée : elle est encore à l'ancienne place.
  try { return JSON.parse(sessionStorage.getItem(key()) ?? sessionStorage.getItem(ofBusiness()) ?? 'null'); } catch { return null; }
}
export function keepEntry(entry: object | null): void {
  try {
    sessionStorage.removeItem(ofBusiness());
    if (entry) sessionStorage.setItem(key(), JSON.stringify(entry));
    else sessionStorage.removeItem(key());
  } catch { /* private window: the entry lives as long as the page */ }
}
export function hasEntry(userId: string): boolean {
  try { return sessionStorage.getItem(ofPerson(userId)) !== null; } catch { return false; }
}
