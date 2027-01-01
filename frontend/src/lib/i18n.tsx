/**
 * Choix de langue du tableau de bord : français, anglais, espagnol (directive TAKATAK du 2026-12-06).
 *
 * - Le sélecteur est toujours visible (pages publiques : en haut à droite ; pages connectées : menu latéral).
 * - Par défaut : la langue du navigateur (fr, en ou es ; sinon le français), puis le choix du visiteur, mémorisé dans ce
 *   navigateur (préférence, pas un témoin de suivi).
 * - Seul l'essentiel est traduit : navigation, connexion, création de compte, pop-up, bulle d'aide et politique de
 *   confidentialité. Les écrans de travail (ventes, appareils, rapports) restent en français, la langue des documents
 *   de Revenu Québec.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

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
  'lang.label': 'Langue',
  'lang.fr': 'Français',
  'lang.en': 'English',
  'lang.es': 'Español',
  'footer.privacy': 'Confidentialité',
  'footer.uncertified': 'Logiciel non certifié · simulateur / DEV seulement',
  'nav.dashboard': 'Tableau de bord',
  'nav.transactions': 'Transactions',
  'nav.newSale': 'Nouvelle vente',
  'nav.devices': 'Appareils',
  'nav.reports': 'Rapports',
  'nav.settings': 'Paramètres',
  'nav.activity': 'Journal d’activité',
  'nav.closed': 'Le compte de l’entreprise est fermé : il se consulte, mais ne se modifie plus.',
  'nav.reserved': 'Cette page est réservée aux gérants et aux administrateurs.',
  'role.ADMIN': 'administrateur',
  'role.MANAGER': 'gérant',
  'role.CASHIER': 'caissier',
  'nav.logout': 'Déconnexion',
  'nav.offline': 'Mode hors ligne — Les transactions seront soumises au MEV-WEB lors du rétablissement de la connexion',
  'app.subtitle': "Système d'Enregistrement des Ventes",
  'login.username': "Nom d'utilisateur",
  'login.password': 'Mot de passe',
  'login.submit': 'Se connecter',
  'login.loading': 'Connexion...',
  'login.invalid': 'Identifiants invalides',
  'login.closed': 'Le compte de cette entreprise est fermé. Adressez-vous à son administrateur.',
  'login.tooMany': 'Trop d’essais. Attendez une minute, puis recommencez.',
  'login.unreachable': 'Le serveur ne répond pas. Vérifiez la connexion, puis recommencez.',
  'login.new': 'Nouveau restaurant ?',
  'login.create': 'Créer un compte',
  'reg.title': 'Créer un compte Takatak MEV',
  'reg.subtitle': "Système d'Enregistrement des Ventes · secteur restauration",
  'reg.clover': 'Caisse Clover reliée par TAKATAK MEV. Après la création du compte, ajoutez votre caisse dans Appareils : la cuisine Food Hub {code} (locataire {tenant}) sera déjà remplie.',
  'reg.company': "L'entreprise",
  'reg.name': 'Nom légal ou commercial',
  'reg.neq': 'NEQ (10 chiffres)',
  'reg.tps': 'No TPS',
  'reg.tvq': 'No TVQ',
  'reg.taxNote': 'Les numéros de TPS et de TVQ sont écrits dans le certificat de chaque appareil : ils ne changent plus après la première demande de certificat.',
  'reg.address': 'Adresse',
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
  'reg.failed': 'La création du compte a échoué.',
  'reg.submit': 'Créer le compte',
  'reg.loading': 'Création du compte...',
  'reg.have': 'Déjà un compte ?',
  'reg.login': 'Se connecter',
  'reg.notice': "Nous recueillons ces renseignements pour ouvrir votre compte, émettre les certificats de vos appareils et transmettre vos ventes à Revenu Québec, comme la loi l'exige. Détails et droits :",
  'popup.title': 'Votre restaurant est-il prêt pour la facturation obligatoire ?',
  'popup.body': 'Créez votre compte Takatak MEV en quelques minutes : vos caisses, vos certificats et vos ventes transmises au MEV-WEB, au même endroit.',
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
  'privacy.updated': "Mise à jour : 31 décembre 2026",
  'title.login': 'Connexion',
  'title.register': 'Créer un compte',
  'title.privacy': 'Politique de confidentialité',
  'meta.description': "Takatak MEV : le système d'enregistrement des ventes des restaurants du Québec, relié au MEV-WEB de Revenu Québec et aux caisses Clover.",
  'privacy.back': 'Retour',
} as const;

export type MessageKey = keyof typeof fr;
type Dict = Record<MessageKey, string>;

const en: Dict = {
  'lang.label': 'Language',
  'lang.fr': 'Français',
  'lang.en': 'English',
  'lang.es': 'Español',
  'footer.privacy': 'Privacy',
  'footer.uncertified': 'Uncertified software · simulator / DEV only',
  'nav.dashboard': 'Dashboard',
  'nav.transactions': 'Transactions',
  'nav.newSale': 'New sale',
  'nav.devices': 'Devices',
  'nav.reports': 'Reports',
  'nav.settings': 'Settings',
  'nav.activity': 'Activity log',
  'nav.closed': 'The business account is closed: it can be read, no longer changed.',
  'nav.reserved': 'This page is reserved for managers and administrators.',
  'role.ADMIN': 'administrator',
  'role.MANAGER': 'manager',
  'role.CASHIER': 'cashier',
  'nav.logout': 'Sign out',
  'nav.offline': 'Offline — transactions will be sent to MEV-WEB when the connection is back',
  'app.subtitle': 'Sales Recording System',
  'login.username': 'Username',
  'login.password': 'Password',
  'login.submit': 'Sign in',
  'login.loading': 'Signing in...',
  'login.invalid': 'Invalid credentials',
  'login.closed': 'The account of this business is closed. Please contact its administrator.',
  'login.tooMany': 'Too many attempts. Wait a minute, then try again.',
  'login.unreachable': 'The server is not answering. Check the connection, then try again.',
  'login.new': 'New restaurant?',
  'login.create': 'Create an account',
  'reg.title': 'Create a Takatak MEV account',
  'reg.subtitle': 'Sales Recording System · restaurant sector',
  'reg.clover': 'Clover register linked by TAKATAK MEV. Once the account exists, add your register under Devices: the Food Hub kitchen {code} (tenant {tenant}) will already be filled in.',
  'reg.company': 'The business',
  'reg.name': 'Legal or trade name',
  'reg.neq': 'NEQ (10 digits)',
  'reg.tps': 'GST number',
  'reg.tvq': 'QST number',
  'reg.taxNote': "The GST and QST numbers are written into each device's certificate: they cannot change after the first certificate request.",
  'reg.address': 'Address',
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
  'reg.failed': 'The account could not be created.',
  'reg.submit': 'Create the account',
  'reg.loading': 'Creating the account...',
  'reg.have': 'Already have an account?',
  'reg.login': 'Sign in',
  'reg.notice': 'We collect this information to open your account, issue your devices\' certificates and send your sales to Revenu Québec, as the law requires. Details and your rights:',
  'popup.title': 'Is your restaurant ready for mandatory billing?',
  'popup.body': 'Create your Takatak MEV account in minutes: your registers, your certificates and your sales sent to MEV-WEB, all in one place.',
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
  'privacy.updated': "Updated: December 31, 2026",
  'title.login': 'Sign in',
  'title.register': 'Create an account',
  'title.privacy': 'Privacy policy',
  'meta.description': "Takatak MEV: the sales recording system for Québec restaurants, linked to Revenu Québec's MEV-WEB and to Clover registers.",
  'privacy.back': 'Back',
};

const es: Dict = {
  'lang.label': 'Idioma',
  'lang.fr': 'Français',
  'lang.en': 'English',
  'lang.es': 'Español',
  'footer.privacy': 'Privacidad',
  'footer.uncertified': 'Software no certificado · solo simulador / DEV',
  'nav.dashboard': 'Panel',
  'nav.transactions': 'Transacciones',
  'nav.newSale': 'Nueva venta',
  'nav.devices': 'Dispositivos',
  'nav.reports': 'Informes',
  'nav.settings': 'Configuración',
  'nav.activity': 'Registro de actividad',
  'nav.closed': 'La cuenta de la empresa está cerrada: se puede consultar, pero ya no modificar.',
  'nav.reserved': 'Esta página está reservada a los gerentes y administradores.',
  'role.ADMIN': 'administrador',
  'role.MANAGER': 'gerente',
  'role.CASHIER': 'cajero',
  'nav.logout': 'Cerrar sesión',
  'nav.offline': 'Sin conexión — las transacciones se enviarán al MEV-WEB cuando vuelva la conexión',
  'app.subtitle': 'Sistema de registro de ventas',
  'login.username': 'Nombre de usuario',
  'login.password': 'Contraseña',
  'login.submit': 'Iniciar sesión',
  'login.loading': 'Iniciando sesión...',
  'login.invalid': 'Credenciales no válidas',
  'login.closed': 'La cuenta de esta empresa está cerrada. Contacte con su administrador.',
  'login.tooMany': 'Demasiados intentos. Espere un minuto e inténtelo de nuevo.',
  'login.unreachable': 'El servidor no responde. Compruebe la conexión e inténtelo de nuevo.',
  'login.new': '¿Restaurante nuevo?',
  'login.create': 'Crear una cuenta',
  'reg.title': 'Crear una cuenta Takatak MEV',
  'reg.subtitle': 'Sistema de registro de ventas · sector de restauración',
  'reg.clover': 'Caja Clover vinculada por TAKATAK MEV. Después de crear la cuenta, agregue su caja en Dispositivos: la cocina Food Hub {code} (inquilino {tenant}) ya estará completada.',
  'reg.company': 'La empresa',
  'reg.name': 'Nombre legal o comercial',
  'reg.neq': 'NEQ (10 dígitos)',
  'reg.tps': 'N.º de TPS (GST)',
  'reg.tvq': 'N.º de TVQ (QST)',
  'reg.taxNote': 'Los números de TPS y TVQ se escriben en el certificado de cada dispositivo: ya no cambian después de la primera solicitud de certificado.',
  'reg.address': 'Dirección',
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
  'reg.failed': 'No se pudo crear la cuenta.',
  'reg.submit': 'Crear la cuenta',
  'reg.loading': 'Creando la cuenta...',
  'reg.have': '¿Ya tiene una cuenta?',
  'reg.login': 'Iniciar sesión',
  'reg.notice': 'Recopilamos estos datos para abrir su cuenta, emitir los certificados de sus dispositivos y transmitir sus ventas a Revenu Québec, como lo exige la ley. Detalles y derechos:',
  'popup.title': '¿Su restaurante está listo para la facturación obligatoria?',
  'popup.body': 'Cree su cuenta Takatak MEV en pocos minutos: sus cajas, sus certificados y sus ventas enviadas al MEV-WEB, en un solo lugar.',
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
  'privacy.updated': "Actualización: 31 de diciembre de 2026",
  'title.login': 'Iniciar sesión',
  'title.register': 'Crear una cuenta',
  'title.privacy': 'Política de privacidad',
  'meta.description': 'Takatak MEV: el sistema de registro de ventas de los restaurantes de Quebec, vinculado al MEV-WEB de Revenu Québec y a las cajas Clover.',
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
