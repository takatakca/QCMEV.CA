/** Texts of the activity log and of the closure of the account, in the three languages. A text missing in one does not compile. */
import type { Lang } from './i18n';

/** What was done to an account (backend/src/logging/audit-log.service.ts). */
export type AuditAction =
  | 'created' | 'role' | 'passwordReset' | 'passwordChanged' | 'accessRemoved' | 'accessGivenBack' | 'closed'
  | 'mevRegistered' | 'mevRemoved' | 'mevChecked' | 'mevFailed' | 'businessCreated' | 'businessClosed' | 'businessReopened';
export type StaffState = 'active' | 'inactive' | 'closed' | 'erased';

const fr = {
  errors: {
    generic: 'L’opération n’a pas abouti.',
    network: 'Le serveur ne répond pas. Vérifiez la connexion, puis recommencez.',
    tooMany: 'Trop d’essais. Attendez une minute, puis recommencez.',
    wrongPassword: 'Le mot de passe actuel est incorrect.',
    closed: 'Le compte de l’entreprise est fermé : il se consulte, mais ne se modifie plus.',
  },
  activity: {
    title: 'Journal d’activité',
    intro: 'Qui a fait quoi, et quand. Le journal ne se modifie pas.',
    person: 'Personne',
    everyone: 'Tout le monde',
    when: 'Date', what: 'Action', who: 'Par', about: 'Compte visé',
    more: 'Afficher la suite',
    empty: 'Aucune activité à afficher.',
    erased: 'identité effacée',
    automatic: 'automatique',
    actions: {
      created: 'Compte créé', role: 'Rôle changé', passwordReset: 'Mot de passe temporaire donné', passwordChanged: 'Mot de passe changé', accessRemoved: 'Accès retiré', accessGivenBack: 'Accès rendu', closed: 'Compte fermé',
      mevRegistered: 'Inscrit au MEV-WEB', mevRemoved: 'Retiré du MEV-WEB', mevChecked: 'Inscription au MEV-WEB vérifiée', mevFailed: 'Avis au MEV-WEB non transmis',
      businessCreated: 'Compte de l’entreprise créé', businessClosed: 'Compte de l’entreprise fermé', businessReopened: 'Compte de l’entreprise rouvert',
    } as Record<AuditAction, string>,
    events: {
      AUTH_LOGIN: 'Connexion', AUTH_LOGIN_FAILED: 'Mot de passe refusé', SETTINGS_CHANGED: 'Réglage modifié', USER_REGISTERED: 'Inscription au MEV-WEB',
      TRANSACTION_CREATED: 'Vente', TRANSACTION_MODIFIED: 'Vente modifiée', TRANSACTION_CREDITED: 'Note de crédit', TRANSACTION_REPRINTED: 'Facture réimprimée',
      CERTIFICATE_REQUESTED: 'Certificat demandé', CERTIFICATE_RECEIVED: 'Certificat reçu', CERTIFICATE_REVOKED: 'Certificat désactivé', USER_REPORT_GENERATED: 'Rapport de l’utilisateur',
      OFFLINE_MODE_ACTIVATED: 'Mode hors ligne', OFFLINE_MODE_DEACTIVATED: 'Retour en ligne', OFFLINE_DEADLINE_WARNING: 'Délai de transmission à surveiller', BATCH_SUBMITTED: 'Ventes en attente transmises',
      MEV_ERROR: 'Erreur du MEV-WEB', INTEGRATION_SALE: 'Vente Food Hub', INTEGRATION_REJECTED: 'Vente Food Hub refusée', SYSTEM_ERROR: 'Erreur du système',
    } as Record<string, string>,
  },
  closure: {
    title: 'Fermer le compte de l’entreprise',
    intro: 'Pour un restaurant qui arrête d’utiliser Takatak MEV. Rien n’est effacé par la fermeture, et un administrateur peut rouvrir le compte.',
    start: 'Préparer la fermeture...',
    cancel: 'Annuler',
    loadError: 'Impossible de vérifier l’état du compte.',
    effects: [
      'Plus aucune vente, aucun changement : le compte se consulte seulement.',
      'Les gérants et les caissiers n’ont plus accès ; les administrateurs gardent la consultation.',
      'Les ventes, les factures et les rapports restent au dossier.',
      'La durée de conservation des renseignements personnels commence.',
    ],
    duties: 'La fermeture de ce compte ne change rien à vos obligations envers Revenu Québec.',
    blocked: 'À régler avant de fermer',
    waiting: (n: number) => (n === 1 ? 'Une vente signée doit encore être transmise au MEV-WEB.' : `${n} ventes signées doivent encore être transmises au MEV-WEB.`),
    toDevices: 'Les envoyer (page Appareils)',
    certificate: (d: string) => `L’appareil ${d} a encore un certificat actif.`,
    deactivate: 'Désactiver ce certificat',
    deactivateAsk: (d: string) => `Désactiver le certificat de ${d} ? Cet appareil ne pourra plus produire de factures.`,
    rejected: (n: number) => (n === 1 ? 'Une vente refusée par le MEV-WEB est au dossier : vérifiez-la avant de fermer.' : `${n} ventes refusées par le MEV-WEB sont au dossier : vérifiez-les avant de fermer.`),
    kept: (n: number) => (n === 0 ? 'Aucune vente au dossier.' : n === 1 ? 'Une vente au dossier.' : `${n} ventes au dossier.`),
    confirmName: (n: string) => `Pour confirmer, écrivez le nom de l’entreprise : ${n}`,
    password: 'Votre mot de passe',
    submit: 'Fermer le compte de l’entreprise',
    mismatch: 'Le nom écrit n’est pas celui de l’entreprise.',
    closedTitle: 'Le compte de l’entreprise est fermé',
    closedSince: (d: string) => `Fermé le ${d}. Le compte se consulte seulement.`,
    reopen: 'Rouvrir le compte',
  },
};

export type AccountsText = typeof fr;

const en: AccountsText = {
  errors: {
    generic: 'That did not go through.',
    network: 'The server is not answering. Check the connection, then try again.',
    tooMany: 'Too many attempts. Wait a minute, then try again.',
    wrongPassword: 'The current password is wrong.',
    closed: 'The business account is closed: it can be read, no longer changed.',
  },
  activity: {
    title: 'Activity log',
    intro: 'Who did what, and when. The log cannot be edited.',
    person: 'Person',
    everyone: 'Everyone',
    when: 'Date', what: 'Action', who: 'By', about: 'Account concerned',
    more: 'Show more',
    empty: 'No activity to show.',
    erased: 'identity erased',
    automatic: 'automatic',
    actions: {
      created: 'Account created', role: 'Role changed', passwordReset: 'Temporary password given', passwordChanged: 'Password changed', accessRemoved: 'Access removed', accessGivenBack: 'Access given back', closed: 'Account closed',
      mevRegistered: 'Registered with MEV-WEB', mevRemoved: 'Removed from MEV-WEB', mevChecked: 'MEV-WEB registration checked', mevFailed: 'MEV-WEB could not be told',
      businessCreated: 'Business account created', businessClosed: 'Business account closed', businessReopened: 'Business account reopened',
    },
    events: {
      AUTH_LOGIN: 'Sign-in', AUTH_LOGIN_FAILED: 'Password refused', SETTINGS_CHANGED: 'Setting changed', USER_REGISTERED: 'Registration with MEV-WEB',
      TRANSACTION_CREATED: 'Sale', TRANSACTION_MODIFIED: 'Sale changed', TRANSACTION_CREDITED: 'Credit note', TRANSACTION_REPRINTED: 'Invoice reprinted',
      CERTIFICATE_REQUESTED: 'Certificate requested', CERTIFICATE_RECEIVED: 'Certificate received', CERTIFICATE_REVOKED: 'Certificate deactivated', USER_REPORT_GENERATED: 'User report',
      OFFLINE_MODE_ACTIVATED: 'Offline mode', OFFLINE_MODE_DEACTIVATED: 'Back online', OFFLINE_DEADLINE_WARNING: 'Transmission deadline to watch', BATCH_SUBMITTED: 'Waiting sales sent',
      MEV_ERROR: 'MEV-WEB error', INTEGRATION_SALE: 'Food Hub sale', INTEGRATION_REJECTED: 'Food Hub sale refused', SYSTEM_ERROR: 'System error',
    },
  },
  closure: {
    title: 'Close the business account',
    intro: 'For a restaurant that stops using Takatak MEV. Closing erases nothing, and an administrator can reopen the account.',
    start: 'Prepare the closure...',
    cancel: 'Cancel',
    loadError: 'The state of the account could not be checked.',
    effects: [
      'No more sales, no more changes: the account can only be read.',
      'Managers and cashiers lose their access; administrators can still read.',
      'Sales, invoices and reports stay on file.',
      'The retention period of the personal information starts.',
    ],
    duties: 'Closing this account changes nothing in your obligations to Revenu Québec.',
    blocked: 'To settle before closing',
    waiting: (n) => (n === 1 ? 'One signed sale still has to be sent to MEV-WEB.' : `${n} signed sales still have to be sent to MEV-WEB.`),
    toDevices: 'Send them (Devices page)',
    certificate: (d) => `The device ${d} still has an active certificate.`,
    deactivate: 'Deactivate this certificate',
    deactivateAsk: (d) => `Deactivate the certificate of ${d}? This device will no longer be able to produce invoices.`,
    rejected: (n) => (n === 1 ? 'One sale refused by MEV-WEB is on file: check it before closing.' : `${n} sales refused by MEV-WEB are on file: check them before closing.`),
    kept: (n) => (n === 0 ? 'No sales on file.' : n === 1 ? 'One sale on file.' : `${n} sales on file.`),
    confirmName: (n) => `To confirm, type the name of the business: ${n}`,
    password: 'Your password',
    submit: 'Close the business account',
    mismatch: 'The name typed is not the name of the business.',
    closedTitle: 'The business account is closed',
    closedSince: (d) => `Closed on ${d}. The account can only be read.`,
    reopen: 'Reopen the account',
  },
};

const es: AccountsText = {
  errors: {
    generic: 'La operación no se completó.',
    network: 'El servidor no responde. Compruebe la conexión e inténtelo de nuevo.',
    tooMany: 'Demasiados intentos. Espere un minuto e inténtelo de nuevo.',
    wrongPassword: 'La contraseña actual es incorrecta.',
    closed: 'La cuenta de la empresa está cerrada: se puede consultar, pero ya no modificar.',
  },
  activity: {
    title: 'Registro de actividad',
    intro: 'Quién hizo qué, y cuándo. El registro no se puede modificar.',
    person: 'Persona',
    everyone: 'Todas las personas',
    when: 'Fecha', what: 'Acción', who: 'Por', about: 'Cuenta afectada',
    more: 'Mostrar más',
    empty: 'No hay actividad que mostrar.',
    erased: 'identidad borrada',
    automatic: 'automático',
    actions: {
      created: 'Cuenta creada', role: 'Función cambiada', passwordReset: 'Contraseña temporal entregada', passwordChanged: 'Contraseña cambiada', accessRemoved: 'Acceso retirado', accessGivenBack: 'Acceso devuelto', closed: 'Cuenta cerrada',
      mevRegistered: 'Inscrito en el MEV-WEB', mevRemoved: 'Retirado del MEV-WEB', mevChecked: 'Inscripción en el MEV-WEB comprobada', mevFailed: 'Aviso al MEV-WEB no enviado',
      businessCreated: 'Cuenta de la empresa creada', businessClosed: 'Cuenta de la empresa cerrada', businessReopened: 'Cuenta de la empresa reabierta',
    },
    events: {
      AUTH_LOGIN: 'Conexión', AUTH_LOGIN_FAILED: 'Contraseña rechazada', SETTINGS_CHANGED: 'Ajuste modificado', USER_REGISTERED: 'Inscripción en el MEV-WEB',
      TRANSACTION_CREATED: 'Venta', TRANSACTION_MODIFIED: 'Venta modificada', TRANSACTION_CREDITED: 'Nota de crédito', TRANSACTION_REPRINTED: 'Factura reimpresa',
      CERTIFICATE_REQUESTED: 'Certificado solicitado', CERTIFICATE_RECEIVED: 'Certificado recibido', CERTIFICATE_REVOKED: 'Certificado desactivado', USER_REPORT_GENERATED: 'Informe del usuario',
      OFFLINE_MODE_ACTIVATED: 'Modo sin conexión', OFFLINE_MODE_DEACTIVATED: 'De nuevo en línea', OFFLINE_DEADLINE_WARNING: 'Plazo de transmisión por vigilar', BATCH_SUBMITTED: 'Ventas pendientes enviadas',
      MEV_ERROR: 'Error del MEV-WEB', INTEGRATION_SALE: 'Venta Food Hub', INTEGRATION_REJECTED: 'Venta Food Hub rechazada', SYSTEM_ERROR: 'Error del sistema',
    },
  },
  closure: {
    title: 'Cerrar la cuenta de la empresa',
    intro: 'Para un restaurante que deja de usar Takatak MEV. El cierre no borra nada, y un administrador puede reabrir la cuenta.',
    start: 'Preparar el cierre...',
    cancel: 'Cancelar',
    loadError: 'No se pudo comprobar el estado de la cuenta.',
    effects: [
      'No más ventas ni cambios: la cuenta solo se consulta.',
      'Los gerentes y los cajeros pierden el acceso; los administradores conservan la consulta.',
      'Las ventas, las facturas y los informes siguen en el expediente.',
      'Empieza el plazo de conservación de los datos personales.',
    ],
    duties: 'El cierre de esta cuenta no cambia nada en sus obligaciones con Revenu Québec.',
    blocked: 'Por resolver antes de cerrar',
    waiting: (n) => (n === 1 ? 'Una venta firmada todavía debe enviarse al MEV-WEB.' : `${n} ventas firmadas todavía deben enviarse al MEV-WEB.`),
    toDevices: 'Enviarlas (página Dispositivos)',
    certificate: (d) => `El dispositivo ${d} todavía tiene un certificado activo.`,
    deactivate: 'Desactivar este certificado',
    deactivateAsk: (d) => `¿Desactivar el certificado de ${d}? Este dispositivo ya no podrá emitir facturas.`,
    rejected: (n) => (n === 1 ? 'Una venta rechazada por el MEV-WEB está en el expediente: compruébela antes de cerrar.' : `${n} ventas rechazadas por el MEV-WEB están en el expediente: compruébelas antes de cerrar.`),
    kept: (n) => (n === 0 ? 'Ninguna venta en el expediente.' : n === 1 ? 'Una venta en el expediente.' : `${n} ventas en el expediente.`),
    confirmName: (n) => `Para confirmar, escriba el nombre de la empresa: ${n}`,
    password: 'Su contraseña',
    submit: 'Cerrar la cuenta de la empresa',
    mismatch: 'El nombre escrito no es el de la empresa.',
    closedTitle: 'La cuenta de la empresa está cerrada',
    closedSince: (d) => `Cerrada el ${d}. La cuenta solo se consulta.`,
    reopen: 'Reabrir la cuenta',
  },
};

export const ACCOUNTS_TEXT: Record<Lang, AccountsText> = { fr, en, es };

/** What went wrong, in the person's language: the API answers with a code, and a sentence in English. */
export function explain(err: any, s: AccountsText, byStatus: Record<number, string> = {}): string {
  const { status, data } = err?.response ?? {};
  if (!status) return s.errors.network;
  const known: Record<string, string> = { wrong_password: s.errors.wrongPassword, operator_closed: s.errors.closed, confirm_mismatch: s.closure.mismatch };
  if (known[data?.error]) return known[data.error];
  if (byStatus[status]) return byStatus[status];
  if (status === 429) return s.errors.tooMany;
  const detail = Array.isArray(data?.message) ? data.message.join(' · ') : data?.message;
  return detail ? `${s.errors.generic} (${detail})` : s.errors.generic;
}

const LOCALES: Record<Lang, string> = { fr: 'fr-CA', en: 'en-CA', es: 'es' };
export const dateTime = (iso: string, lang: Lang) => new Date(iso).toLocaleString(LOCALES[lang], { dateStyle: 'medium', timeStyle: 'short' });
export const dateOnly = (iso: string, lang: Lang) => new Date(iso).toLocaleDateString(LOCALES[lang], { dateStyle: 'long' });
