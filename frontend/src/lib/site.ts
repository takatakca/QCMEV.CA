/**
 * Réglages publics du site, fixés à la construction de l'image (NEXT_PUBLIC_*, voir frontend/Dockerfile et
 * docs/DEPLOYMENT.md). Aucun secret ici : tout ce qui suit est visible par n'importe quel visiteur.
 */
import type { Lang } from './i18n';

/** L'adresse du site : celle des liens partagés et des moteurs de recherche. `public/robots.txt` et `public/sitemap.xml` la disent aussi. */
export const SITE_URL = 'https://qcmev.ca';

/** Responsable de la protection des renseignements personnels (Loi 25), nommé par le propriétaire le 2026-12-06. */
export const PRIVACY_OFFICER = 'Pierre Lévesque';

/**
 * Où écrire au responsable et au soutien. Valeur par défaut : la boîte de l'entreprise déjà utilisée pour Takatak MEV
 * (docs/revenu-quebec/REPRISE.md). Le propriétaire peut la remplacer par NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL.
 */
export const PRIVACY_CONTACT_EMAIL = (process.env.NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL ?? '').trim() || 'takatak.ca@gmail.com';

/**
 * Offre « nouveau client » du pop-up d'inscription : le texte vient des notes du propriétaire, jamais d'un montant
 * inventé. Vide (cas au 2026-12-08 : aucun montant dans les notes du projet) = le pop-up invite à s'inscrire sans offre.
 * Une seule phrase (« 1 mois offert ») ou une traduction par langue en JSON ({"fr":"…","en":"…","es":"…"}).
 */
export function newCustomerOffer(lang: Lang, raw = process.env.NEXT_PUBLIC_NEW_CUSTOMER_OFFER ?? ''): string {
  const value = raw.trim();
  if (!value) return '';
  if (value.startsWith('{')) {
    try {
      const byLang = JSON.parse(value) as Partial<Record<Lang, unknown>>;
      const text = byLang[lang] ?? byLang.fr;
      return typeof text === 'string' ? text.trim().slice(0, 160) : '';
    } catch {
      return '';
    }
  }
  return value.slice(0, 160);
}

/** Navigateur où un compte existe déjà : jamais de pop-up d'inscription (directive TAKATAK du 2026-12-06). */
export const REGISTERED_KEY = 'qcmev_registered';
/** Jusqu'à quand le visiteur a demandé « Plus tard » (ms depuis 1970). */
export const POPUP_SNOOZE_KEY = 'qcmev_signup_popup_until';
export const POPUP_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;

export function markRegistered(): void {
  try { localStorage.setItem(REGISTERED_KEY, '1'); } catch { /* nothing else to do */ }
}

/** Show the sign-up pop-up? Never to a signed-in or already-registered browser, nor during a snooze. */
export function shouldOfferSignup(storage: Pick<Storage, 'getItem'>, now = Date.now()): boolean {
  try {
    if (storage.getItem(REGISTERED_KEY) || storage.getItem('takatak_token') || storage.getItem('takatak_user')) return false;
    const until = Number(storage.getItem(POPUP_SNOOZE_KEY) ?? 0);
    return !(Number.isFinite(until) && until > now);
  } catch {
    return false;
  }
}
