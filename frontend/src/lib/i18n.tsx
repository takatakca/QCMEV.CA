/**
 * Choix de langue du tableau de bord : français, anglais, espagnol (directive TAKATAK du 2026-12-06).
 *
 * - Le sélecteur est toujours visible (pages publiques : en haut à droite ; pages connectées : menu latéral).
 * - Par défaut : la langue du navigateur (fr, en ou es ; sinon le français), puis le choix du visiteur, mémorisé dans ce
 *   navigateur (préférence, pas un témoin de suivi).
 * - Seul l'essentiel est traduit : navigation, connexion, création de compte, compte et équipe (i18n-team.ts), journal
 *   d'activité et fermeture des comptes (i18n-closure.ts), tableau de bord (i18n-dashboard.ts), menu (i18n-menu.ts), caisse
 *   (i18n-closings.ts), tablette partagée (i18n-station.ts), premiers pas (i18n-start.ts), aide (help.ts), pop-up et politique de
 *   confidentialité. Les écrans de travail (ventes, appareils, rapports) restent en
 *   français, la langue des documents de Revenu Québec.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { closingsEn, closingsEs, closingsFr } from './i18n-closings';
import { closureEn, closureEs, closureFr } from './i18n-closure';
import { dashboardEn, dashboardEs, dashboardFr } from './i18n-dashboard';
import { menuEn, menuEs, menuFr } from './i18n-menu';
import { startEn, startEs, startFr } from './i18n-start';
import { stationEn, stationEs, stationFr } from './i18n-station';
import { teamEn, teamEs, teamFr } from './i18n-team';
import { twoStepsEn, twoStepsEs, twoStepsFr } from './i18n-two-steps';

export type Lang = 'fr' | 'en' | 'es';
export const LANGS: Lang[] = ['fr', 'en', 'es'];
export const LANG_KEY = 'qcmev_lang';

/** First supported language in the browser's list; French when none matches (a Québec product). */
export function browserLang(languages: readonly string[] | undefined): Lang {
  for (const l of languages ?? []) {
    const base = l.toLowerCase().split('-')[0];
    if (base === 'fr' || base === 'en' || base === 'es') return base;
  }
  return 'fr';
}

const fr = {
  ...teamFr,
  ...closureFr,
  ...dashboardFr,
  ...menuFr,
  ...closingsFr,
  ...stationFr,
  ...startFr,
  ...twoStepsFr,
  'lang.label': 'Langue',
  'lang.fr': 'Français',
  'lang.en': 'English',
  'lang.es': 'Español',
  'footer.privacy': 'Confidentialité',
  'footer.uncertified': 'Pas encore certifié par Revenu Québec : ventes fictives seulement',
  'nav.dashboard': 'Tableau de bord',
  'nav.transactions': 'Transactions',
  'nav.newSale': 'Nouvelle vente',
  'nav.devices': 'Appareils',
  'nav.reports': 'Rapports',
  'nav.settings': 'Paramètres',
  'nav.logout': 'Déconnexion',
  'nav.skip': 'Aller au contenu',
  'nav.content': 'Contenu de la page',
  'nav.openMenu': 'Ouvrir le menu',
  'nav.closeMenu': 'Fermer le menu',
  'nav.offline': "Pas de connexion : aucune vente ne peut être émise d'ici. Essayez un autre réseau, par exemple le partage de connexion d'un téléphone.",
  'app.subtitle': "Système d'Enregistrement des Ventes",
  'login.username': "Nom d'utilisateur",
  'login.password': 'Mot de passe',
  'login.submit': 'Se connecter',
  'login.loading': 'Connexion...',
  'login.invalid': 'Identifiants invalides',
  'login.new': 'Nouveau restaurant ?',
  'login.create': 'Créer un compte',
  'reg.title': 'Créer un compte Takatak MEV',
  'reg.subtitle': "Système d'Enregistrement des Ventes · secteur restauration",
  'reg.ask': "Demander un compte d'essai",
  'reg.closed': "Les inscriptions sont fermées pour l'instant. Pour essayer Takatak MEV, écrivez-nous :",
  'reg.bad.neq': 'Un NEQ a 10 chiffres.',
  'reg.bad.noTPS': "Un numéro de TPS s'écrit comme 123456789RT0001.",
  'reg.bad.noTVQ': "Un numéro de TVQ s'écrit comme 1234567890TQ0001.",
  'reg.bad.postalCode': "Un code postal s'écrit comme H2X 1Y4.",
  'err.neq_taken': "Cette entreprise a déjà un compte. Demandez un accès à la personne qui l'administre.",
  'reg.trial': "Takatak MEV n'est pas encore certifié par Revenu Québec. Ce compte sert à l'essayer avec des ventes fictives ; vos vraies factures doivent venir d'un système certifié.",
  'reg.clover': 'Caisse Clover reliée par TAKATAK MEV. Après la création du compte, ajoutez votre caisse dans Appareils : la cuisine Food Hub {code} (locataire {tenant}) sera déjà remplie.',
  'reg.company': "L'entreprise",
  'reg.name': 'Nom commercial (celui de vos factures)',
  'reg.neq': 'NEQ (10 chiffres)',
  'reg.tps': 'No TPS',
  'reg.tvq': 'No TVQ',
  'reg.taxNote': 'Les numéros de TPS et de TVQ sont écrits dans le certificat de chaque appareil : ils ne changent plus après la première demande de certificat.',
  'reg.address': "Adresse de l'établissement",
  'reg.addressNote': "Revenu Québec exige l'adresse complète sur chaque facture. Camion de restauration : laissez l'adresse, le code postal et la ville vides.",
  'reg.postal': 'Code postal',
  'reg.city': 'Ville',
  'reg.phone': 'Téléphone',
  'reg.email': 'Courriel',
  'reg.manager': 'Le gérant (premier administrateur)',
  'reg.first': 'Prénom',
  'reg.last': 'Nom',
  'reg.username': "Nom d'utilisateur",
  'reg.password': 'Mot de passe (12 caractères ou plus)',
  'reg.confirm': 'Confirmer le mot de passe',
  'reg.mismatch': 'Les deux mots de passe ne sont pas identiques.',
  'reg.submit': 'Créer le compte',
  'reg.loading': 'Création du compte...',
  'reg.have': 'Déjà un compte ?',
  'reg.login': 'Se connecter',
  'reg.notice': "Nous recueillons ces renseignements pour ouvrir votre compte, émettre les certificats de vos appareils et transmettre vos ventes à Revenu Québec, comme la loi l'exige. Détails et droits :",
  'popup.title': 'Essayez une caisse faite pour la facturation obligatoire',
  'popup.body': "Un compte d'essai se crée en quelques minutes : la caisse, les factures et la fermeture, avec des ventes fictives. Le logiciel n'est pas encore certifié par Revenu Québec.",
  'popup.offer': 'Offre nouveau client : {offer}',
  'popup.cta': 'Créer mon compte',
  'popup.later': 'Plus tard',
  'popup.close': 'Fermer',
  'help.open': "Besoin d'aide ?",
  'help.title': 'Aide',
  'help.start': 'Créer un compte pour mon restaurant',
  'help.login': 'Je suis déjà inscrit : me connecter',
  'help.privacy': 'Confidentialité et mes droits (Loi 25)',
  'help.contact': 'Écrire au soutien',
  'help.close': "Fermer l'aide",
  'privacy.title': 'Politique de confidentialité',
  'rights.title': "Mes renseignements personnels (Loi 25)",
  'rights.intro': "Téléchargez les renseignements que Takatak MEV détient sur vous dans un format structuré (JSON), ou corrigez votre nom. Chaque téléchargement et chaque correction sont inscrits au journal.",
  'rights.download': "Télécharger mes renseignements (JSON)",
  'rights.downloaded': "Fichier téléchargé.",
  'rights.failed': "La demande a échoué. Réessayez, ou écrivez au responsable.",
  'rights.rectifyTitle': "Corriger mon nom",
  'rights.first': "Nouveau prénom",
  'rights.last': "Nouveau nom",
  'rights.save': "Enregistrer la correction",
  'rights.saved': "Correction enregistrée.",
  'rights.more': "Suppression, retrait du consentement ou autre demande :",
  'privacy.updated': "Mise à jour : 2 janvier 2027",
  'title.login': 'Connexion',
  'title.register': 'Créer un compte',
  'title.privacy': 'Politique de confidentialité',
  'missing.title': "Cette page n'existe pas",
  'missing.text': "L'adresse est peut-être mal écrite, ou la page a changé de place.",
  'missing.home': "Aller à l'accueil",
  'missing.dashboard': 'Aller au tableau de bord',
  'broken.title': "Cette page n'a pas pu s'ouvrir",
  'broken.text': "Réessayez dans un instant. Si une vente était en cours, regardez d'abord dans Transactions si elle a été émise.",
  'broken.again': 'Réessayer',
  'meta.description': 'Une caisse pour les restaurants du Québec : vente, facture, tables, remboursement, fermeture. Conçue pour le MEV-WEB de Revenu Québec, pas encore certifiée. À essayer avec des ventes fictives.',
  'privacy.back': 'Retour',
} as const;

export type MessageKey = keyof typeof fr;
type Dict = Record<MessageKey, string>;

const en: Dict = {
  ...teamEn,
  ...closureEn,
  ...dashboardEn,
  ...menuEn,
  ...closingsEn,
  ...stationEn,
  ...startEn,
  ...twoStepsEn,
  'lang.label': 'Language',
  'lang.fr': 'Français',
  'lang.en': 'English',
  'lang.es': 'Español',
  'footer.privacy': 'Privacy',
  'footer.uncertified': 'Not yet certified by Revenu Québec: sample sales only',
  'nav.dashboard': 'Dashboard',
  'nav.transactions': 'Transactions',
  'nav.newSale': 'New sale',
  'nav.devices': 'Devices',
  'nav.reports': 'Reports',
  'nav.settings': 'Settings',
  'nav.logout': 'Sign out',
  'nav.skip': 'Skip to content',
  'nav.content': 'Page content',
  'nav.openMenu': 'Open the menu',
  'nav.closeMenu': 'Close the menu',
  'nav.offline': 'No connection: no sale can be issued from here. Try another network, such as the hotspot of a phone.',
  'app.subtitle': 'Sales Recording System',
  'login.username': 'Username',
  'login.password': 'Password',
  'login.submit': 'Sign in',
  'login.loading': 'Signing in...',
  'login.invalid': 'Invalid credentials',
  'login.new': 'New restaurant?',
  'login.create': 'Create an account',
  'reg.title': 'Create a Takatak MEV account',
  'reg.subtitle': 'Sales Recording System · restaurant sector',
  'reg.ask': 'Ask for a trial account',
  'reg.closed': 'Sign-up is closed for now. To try Takatak MEV, write to us:',
  'reg.bad.neq': 'A NEQ has 10 digits.',
  'reg.bad.noTPS': 'A GST number looks like 123456789RT0001.',
  'reg.bad.noTVQ': 'A QST number looks like 1234567890TQ0001.',
  'reg.bad.postalCode': 'A postal code looks like H2X 1Y4.',
  'err.neq_taken': 'This business already has an account. Ask the person who administers it for access.',
  'reg.trial': 'Takatak MEV is not yet certified by Revenu Québec. This account is for trying it with sample sales; your real invoices must come from a certified system.',
  'reg.clover': 'Clover register linked by TAKATAK MEV. Once the account exists, add your register under Devices: the Food Hub kitchen {code} (tenant {tenant}) will already be filled in.',
  'reg.company': 'The business',
  'reg.name': 'Trade name (the one on your invoices)',
  'reg.neq': 'NEQ (10 digits)',
  'reg.tps': 'GST number',
  'reg.tvq': 'QST number',
  'reg.taxNote': "The GST and QST numbers are written into each device's certificate: they cannot change after the first certificate request.",
  'reg.address': 'Address of the establishment',
  'reg.addressNote': 'Revenu Québec requires the complete address on every invoice. Food truck: leave the address, the postal code and the city empty.',
  'reg.postal': 'Postal code',
  'reg.city': 'City',
  'reg.phone': 'Phone',
  'reg.email': 'Email',
  'reg.manager': 'The manager (first administrator)',
  'reg.first': 'First name',
  'reg.last': 'Last name',
  'reg.username': 'Username',
  'reg.password': 'Password (12 characters or more)',
  'reg.confirm': 'Confirm password',
  'reg.mismatch': 'The two passwords do not match.',
  'reg.submit': 'Create the account',
  'reg.loading': 'Creating the account...',
  'reg.have': 'Already have an account?',
  'reg.login': 'Sign in',
  'reg.notice': 'We collect this information to open your account, issue your devices\' certificates and send your sales to Revenu Québec, as the law requires. Details and your rights:',
  'popup.title': 'Try a register built for mandatory billing',
  'popup.body': 'A trial account takes a few minutes: the register, the invoices and the closing, with sample sales. The software is not yet certified by Revenu Québec.',
  'popup.offer': 'New customer offer: {offer}',
  'popup.cta': 'Create my account',
  'popup.later': 'Later',
  'popup.close': 'Close',
  'help.open': 'Need help?',
  'help.title': 'Help',
  'help.start': 'Create an account for my restaurant',
  'help.login': 'I already have an account: sign in',
  'help.privacy': 'Privacy and my rights (Québec Law 25)',
  'help.contact': 'Write to support',
  'help.close': 'Close help',
  'privacy.title': 'Privacy policy',
  'rights.title': "My personal information (Law 25)",
  'rights.intro': "Download the information Takatak MEV holds about you in a structured format (JSON), or correct your name. Every download and every correction is written to the audit trail.",
  'rights.download': "Download my information (JSON)",
  'rights.downloaded': "File downloaded.",
  'rights.failed': "The request failed. Try again, or write to the person in charge.",
  'rights.rectifyTitle': "Correct my name",
  'rights.first': "New first name",
  'rights.last': "New last name",
  'rights.save': "Save the correction",
  'rights.saved': "Correction saved.",
  'rights.more': "Deletion, withdrawal of consent or any other request:",
  'privacy.updated': "Updated: January 2, 2027",
  'title.login': 'Sign in',
  'title.register': 'Create an account',
  'title.privacy': 'Privacy policy',
  'missing.title': 'This page does not exist',
  'missing.text': 'The address may be misspelled, or the page has moved.',
  'missing.home': 'Go to the home page',
  'missing.dashboard': 'Go to the dashboard',
  'broken.title': 'This page could not open',
  'broken.text': 'Try again in a moment. If a sale was in progress, look in Transactions first to see whether it was issued.',
  'broken.again': 'Try again',
  'meta.description': "A register for Québec restaurants: sales, invoices, tables, refunds, closing. Built for Revenu Québec's MEV-WEB, not yet certified. Try it with sample sales.",
  'privacy.back': 'Back',
};

const es: Dict = {
  ...teamEs,
  ...closureEs,
  ...dashboardEs,
  ...menuEs,
  ...closingsEs,
  ...stationEs,
  ...startEs,
  ...twoStepsEs,
  'lang.label': 'Idioma',
  'lang.fr': 'Français',
  'lang.en': 'English',
  'lang.es': 'Español',
  'footer.privacy': 'Privacidad',
  'footer.uncertified': 'Todavía no certificado por Revenu Québec: solo ventas ficticias',
  'nav.dashboard': 'Panel',
  'nav.transactions': 'Transacciones',
  'nav.newSale': 'Nueva venta',
  'nav.devices': 'Dispositivos',
  'nav.reports': 'Informes',
  'nav.settings': 'Configuración',
  'nav.logout': 'Cerrar sesión',
  'nav.skip': 'Ir al contenido',
  'nav.content': 'Contenido de la página',
  'nav.openMenu': 'Abrir el menú',
  'nav.closeMenu': 'Cerrar el menú',
  'nav.offline': 'Sin conexión: no se puede emitir ninguna venta desde aquí. Pruebe otra red, por ejemplo la conexión compartida de un teléfono.',
  'app.subtitle': 'Sistema de registro de ventas',
  'login.username': 'Nombre de usuario',
  'login.password': 'Contraseña',
  'login.submit': 'Iniciar sesión',
  'login.loading': 'Iniciando sesión...',
  'login.invalid': 'Credenciales no válidas',
  'login.new': '¿Restaurante nuevo?',
  'login.create': 'Crear una cuenta',
  'reg.title': 'Crear una cuenta Takatak MEV',
  'reg.subtitle': 'Sistema de registro de ventas · sector de restauración',
  'reg.ask': 'Pedir una cuenta de prueba',
  'reg.closed': 'El registro está cerrado por ahora. Para probar Takatak MEV, escríbanos:',
  'reg.bad.neq': 'Un NEQ tiene 10 cifras.',
  'reg.bad.noTPS': 'Un número de TPS se escribe como 123456789RT0001.',
  'reg.bad.noTVQ': 'Un número de TVQ se escribe como 1234567890TQ0001.',
  'reg.bad.postalCode': 'Un código postal se escribe como H2X 1Y4.',
  'err.neq_taken': 'Esta empresa ya tiene una cuenta. Pida acceso a la persona que la administra.',
  'reg.trial': 'Takatak MEV todavía no está certificado por Revenu Québec. Esta cuenta sirve para probarlo con ventas ficticias; sus facturas reales deben salir de un sistema certificado.',
  'reg.clover': 'Caja Clover vinculada por TAKATAK MEV. Después de crear la cuenta, agregue su caja en Dispositivos: la cocina Food Hub {code} (inquilino {tenant}) ya estará completada.',
  'reg.company': 'La empresa',
  'reg.name': 'Nombre comercial (el de sus facturas)',
  'reg.neq': 'NEQ (10 dígitos)',
  'reg.tps': 'N.º de TPS (GST)',
  'reg.tvq': 'N.º de TVQ (QST)',
  'reg.taxNote': 'Los números de TPS y TVQ se escriben en el certificado de cada dispositivo: ya no cambian después de la primera solicitud de certificado.',
  'reg.address': 'Dirección del establecimiento',
  'reg.addressNote': 'Revenu Québec exige la dirección completa en cada factura. Camión de comida: deje vacíos la dirección, el código postal y la ciudad.',
  'reg.postal': 'Código postal',
  'reg.city': 'Ciudad',
  'reg.phone': 'Teléfono',
  'reg.email': 'Correo electrónico',
  'reg.manager': 'El gerente (primer administrador)',
  'reg.first': 'Nombre',
  'reg.last': 'Apellido',
  'reg.username': 'Nombre de usuario',
  'reg.password': 'Contraseña (12 caracteres o más)',
  'reg.confirm': 'Confirmar la contraseña',
  'reg.mismatch': 'Las dos contraseñas no coinciden.',
  'reg.submit': 'Crear la cuenta',
  'reg.loading': 'Creando la cuenta...',
  'reg.have': '¿Ya tiene una cuenta?',
  'reg.login': 'Iniciar sesión',
  'reg.notice': 'Recopilamos estos datos para abrir su cuenta, emitir los certificados de sus dispositivos y transmitir sus ventas a Revenu Québec, como lo exige la ley. Detalles y derechos:',
  'popup.title': 'Pruebe una caja hecha para la facturación obligatoria',
  'popup.body': 'Una cuenta de prueba se crea en pocos minutos: la caja, las facturas y el cierre, con ventas ficticias. El software todavía no está certificado por Revenu Québec.',
  'popup.offer': 'Oferta para nuevos clientes: {offer}',
  'popup.cta': 'Crear mi cuenta',
  'popup.later': 'Más tarde',
  'popup.close': 'Cerrar',
  'help.open': '¿Necesita ayuda?',
  'help.title': 'Ayuda',
  'help.start': 'Crear una cuenta para mi restaurante',
  'help.login': 'Ya tengo una cuenta: iniciar sesión',
  'help.privacy': 'Privacidad y mis derechos (Ley 25 de Quebec)',
  'help.contact': 'Escribir al soporte',
  'help.close': 'Cerrar la ayuda',
  'privacy.title': 'Política de privacidad',
  'rights.title': "Mis datos personales (Ley 25)",
  'rights.intro': "Descargue los datos que Takatak MEV conserva sobre usted en un formato estructurado (JSON), o corrija su nombre. Cada descarga y cada corrección quedan anotadas en el registro.",
  'rights.download': "Descargar mis datos (JSON)",
  'rights.downloaded': "Archivo descargado.",
  'rights.failed': "La solicitud falló. Inténtelo de nuevo o escriba al responsable.",
  'rights.rectifyTitle': "Corregir mi nombre",
  'rights.first': "Nuevo nombre",
  'rights.last': "Nuevo apellido",
  'rights.save': "Guardar la corrección",
  'rights.saved': "Corrección guardada.",
  'rights.more': "Supresión, retiro del consentimiento u otra solicitud:",
  'privacy.updated': "Actualización: 2 de enero de 2027",
  'title.login': 'Iniciar sesión',
  'title.register': 'Crear una cuenta',
  'title.privacy': 'Política de privacidad',
  'missing.title': 'Esta página no existe',
  'missing.text': 'Puede que la dirección esté mal escrita, o que la página haya cambiado de lugar.',
  'missing.home': 'Ir a la página de inicio',
  'missing.dashboard': 'Ir al panel',
  'broken.title': 'Esta página no pudo abrirse',
  'broken.text': 'Inténtelo de nuevo en un momento. Si había una venta en curso, mire primero en Transacciones si se emitió.',
  'broken.again': 'Intentar de nuevo',
  'meta.description': 'Una caja para los restaurantes de Quebec: venta, factura, mesas, reembolsos, cierre. Hecha para el MEV-WEB de Revenu Québec, todavía no certificada. Pruébela con ventas ficticias.',
  'privacy.back': 'Volver',
};

export const MESSAGES: Record<Lang, Dict> = { fr, en, es };

export function translate(lang: Lang, key: MessageKey, vars: Record<string, string> = {}): string {
  const text = MESSAGES[lang][key] ?? MESSAGES.fr[key];
  return text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);
}

interface I18n { lang: Lang; setLang: (l: Lang) => void; t: (key: MessageKey, vars?: Record<string, string>) => string }

const I18nContext = createContext<I18n>({ lang: 'fr', setLang: () => undefined, t: (k, v) => translate('fr', k, v) });

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // French on the server render; the browser's language (or the remembered choice) right after hydration.
  const [lang, setLangState] = useState<Lang>('fr');

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(LANG_KEY); } catch { /* storage refused: browser language only */ }
    setLangState(saved && (LANGS as string[]).includes(saved) ? (saved as Lang) : browserLang(navigator.languages ?? [navigator.language]));
  }, []);

  useEffect(() => { document.documentElement.lang = lang === 'fr' ? 'fr-CA' : lang === 'en' ? 'en-CA' : 'es'; }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem(LANG_KEY, l); } catch { /* the choice still applies to this page */ }
  }, []);

  const value = useMemo<I18n>(() => ({ lang, setLang, t: (k, v) => translate(lang, k, v) }), [lang, setLang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export const useI18n = () => useContext(I18nContext);
