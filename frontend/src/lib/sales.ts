/**
 * Ce que les pages Transactions disent d'une vente, en mots clairs, et les périodes qu'elles proposent.
 * Aucune dépendance : vérifié par backend/test/dashboard-sales.spec.ts contre les mots et les codes du backend.
 */
export const KIND_LABEL: Record<string, string> = { RECEIPT: 'Facture', CREDIT_NOTE: 'Note de crédit', ADDITION: 'Addition', ESTIMATE: 'Estimation', QUOTE: 'Soumission' };
export const COPY_LABEL: Record<string, string> = { RPR: 'Reproduction', DUP: 'Copie du commerçant', PSP: 'Parti sans payer', ANN: 'Annulation' };
/** « Reproduction : Addition révisée ». */
export const documentName = (t: { printMode: string; documentKind: string; replaces?: number }): string => [COPY_LABEL[t.printMode], `${KIND_LABEL[t.documentKind]}${t.replaces ? ' révisée' : ''}`].filter(Boolean).join(' : ');
export const PAYMENT_LABEL: Record<string, string> = {
  ARG: 'Argent comptant', CHQ: 'Chèque', CRE: 'Carte de crédit', DEB: 'Carte de débit', CPR: 'Certificat-cadeau', MIX: 'Paiement mixte', AUT: 'Autre', INC: 'Inconnu', AUC: 'Aucun paiement',
};
export const SERVICE_LABEL: Record<string, string> = { CMP: 'Au comptoir', TBL: 'Aux tables', LVR: "Livraison par l'exploitant", LVT: 'Plateforme numérique' };
/** État au MEV-WEB : le mot, et ce que ça veut dire. */
export const STATE_LABEL: Record<string, { label: string; help: string }> = {
  ACCEPTED: { label: 'Acceptée', help: 'Le MEV-WEB a reçu et accepté cette transaction.' },
  PENDING: { label: 'En cours d’envoi', help: 'Signée ici, pas encore envoyée au MEV-WEB.' },
  OFFLINE_PENDING: { label: 'En attente', help: 'Signée pendant une panne de connexion : elle sera envoyée au retour, dans les 48 heures.' },
  RETRY_BATCH: { label: 'À renvoyer', help: 'Le MEV-WEB a demandé de la renvoyer : elle partira avec la prochaine.' },
  REJECTED: { label: 'Refusée', help: 'Le MEV-WEB l’a refusée : elle est à refaire ou à régler.' },
};
/** Refused, then done again or nothing to send. */
export const stateName = (t: { mevStatus: string; settledAt?: string | null }): string => `${STATE_LABEL[t.mevStatus]?.label ?? t.mevStatus}${t.settledAt ? ', réglée' : ''}`;

/** Revenu Québec (pages read on 2027-01-02). In Spanish, the French page: there is no Spanish one. */
export const MY_ACCOUNT = { fr: 'https://www.revenuquebec.ca/fr/entreprises/mon-dossier-pour-les-entreprises/', en: 'https://www.revenuquebec.ca/en/businesses/my-account-for-businesses/' };
export const CONTACT = { fr: 'https://www.revenuquebec.ca/fr/nous-joindre/questions-concernant-la-facturation-obligatoire-nous-joindre/', en: 'https://www.revenuquebec.ca/en/contact-us/contact-us-mandatory-billing/' };

/** Le même état pour un rapport de l'utilisateur. */
export const REPORT_STATE: Record<string, string> = { ACCEPTED: 'Accepté', PENDING: 'En cours d’envoi', OFFLINE_PENDING: 'En attente', RETRY_BATCH: 'À renvoyer', REJECTED: 'Refusé' };

/** Filtres de GET /api/transactions/search. */
export const KIND_FILTERS = [
  ['', 'Tous les documents'],
  ['SALES', 'Ventes et notes de crédit'],
  ['RECEIPT', 'Ventes'],
  ['CREDIT_NOTE', 'Notes de crédit'],
  ['DISCOUNTED', 'Avec un rabais'],
  ['OPEN', 'Additions à fermer'],
  ['UNPAID', 'Additions, estimations, soumissions'],
  ['LOST', 'Partis sans payer et annulations'],
  ['COPY', 'Reproductions et copies'],
  ['TRAINING', 'Formation'],
] as const;
export const STATE_FILTERS = [['', 'Tous les états'], ['ACCEPTED', 'Acceptées'], ['WAITING', 'En attente'], ['REJECTED', 'Refusées'], ['TO_SETTLE', 'Refusées, à régler']] as const;
export const PERIODS = [
  ['', 'Toutes les dates'],
  ['today', "Aujourd'hui"],
  ['yesterday', 'Hier'],
  ['week', '7 derniers jours'],
  ['month', 'Ce mois-ci'],
  ['last-month', 'Le mois dernier'],
  ['custom', 'Dates choisies'],
] as const;
/** Celles d'un comptable. Les trimestres sont ceux de l'année civile ; un autre se choisit par ses dates. */
export const BOOK_PERIODS = [
  ['month', 'Ce mois-ci'],
  ['last-month', 'Le mois dernier'],
  ['quarter', 'Ce trimestre'],
  ['last-quarter', 'Le trimestre dernier'],
  ['year', 'Cette année'],
  ['last-year', "L'année dernière"],
  ['custom', 'Dates choisies'],
] as const;
export type Period = (typeof PERIODS)[number][0] | (typeof BOOK_PERIODS)[number][0];

/** Montants en dollars canadiens, comme sur la facture : « 1 234,50 $ ». */
export const money = (cents: number, locale = 'fr-CA') => (cents / 100).toLocaleString(locale, { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol' });

/** Un paiement comptant se fait au 5 cents près depuis la fin du cent noir ; la facture garde son montant exact. */
export const roundCash = (cents: number) => Math.sign(cents) * Math.round(Math.abs(cents) / 5) * 5;

/** Le jour civil au Québec (AAAA-MM-JJ), quel que soit le fuseau de l'appareil : celui des factures. */
export function civilToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Premier et dernier jour d'une période proposée, compris. « Toutes les dates » et « Dates choisies » n'en ont pas. */
export function periodDates(period: Period, today: string): { from?: string; to?: string } {
  const monthStart = `${today.slice(0, 7)}-01`;
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const firstOf = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}-01`;
  const quarterStart = firstOf(year, month - ((month - 1) % 3));
  switch (period) {
    case 'today': return { from: today, to: today };
    case 'yesterday': return { from: shift(today, -1), to: shift(today, -1) };
    case 'week': return { from: shift(today, -6), to: today };
    case 'month': return { from: monthStart, to: today };
    case 'last-month': {
      const end = shift(monthStart, -1);
      return { from: `${end.slice(0, 7)}-01`, to: end };
    }
    case 'quarter': return { from: quarterStart, to: today };
    case 'last-quarter': {
      const end = shift(quarterStart, -1);
      return { from: firstOf(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 2), to: end };
    }
    case 'year': return { from: firstOf(year, 1), to: today };
    case 'last-year': return { from: firstOf(year - 1, 1), to: `${year - 1}-12-31` };
    default: return {};
  }
}

/** Nombre de jours d'une période, les deux bouts compris ; null si elle est incomplète ou à l'envers. */
export function periodDays(from?: string, to?: string): number | null {
  if (!from || !to || from > to) return null;
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
}

/** « 1 janv. 2027, 18 h 09 » à partir de datTrans (AAAAMMJJhhmmss), l'heure écrite sur la facture. */
export function invoiceMoment(datTrans: string): string {
  const [y, mo, d, h, mi] = [datTrans.slice(0, 4), datTrans.slice(4, 6), datTrans.slice(6, 8), datTrans.slice(8, 10), datTrans.slice(10, 12)];
  return new Date(`${y}-${mo}-${d}T${h}:${mi}:00Z`).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
}

/** « Poutine, Café et 2 autres articles » */
export function itemsSummary(names: string[], count: number): string {
  const shown = names.slice(0, 2);
  const more = count - shown.length;
  return shown.join(', ') + (more > 0 ? ` et ${more} autre${more > 1 ? 's' : ''}` : '');
}

/** 423 location_not_ready : ce qui manque pour signer une facture, et qui peut le régler. */
const NOT_READY: Record<string, string> = {
  deviceReady: "Cet appareil n'est pas prêt : il est désactivé ou il lui manque son numéro de dossier. Un gérant le corrige dans Appareils.",
  certReady: "Cet appareil n'a pas de certificat valide. Un gérant le demande dans Paramètres.",
  usersReady: "Votre nom n'est pas encore inscrit au MEV-WEB. Un gérant l'inscrit dans Équipe.",
};
/** Une description que le serveur refuse (lib/price-changes.ts, descriptionProblem). */
export const DESCRIPTION: Record<string, string> = {
  vague: "Revenu Québec n'accepte pas le mot « divers » : dites ce qui est vendu.",
  discount: 'Un article ajoute son prix. Pour un rabais, utilisez « + Rabais », plus bas.',
  contract: 'Un contrat dit aussi sa date, le nombre de personnes et quand il est payable : utilisez « + Contrat », plus bas.',
};
/** Ce qui est écrit sous un article (lib/price-changes.ts, detailsProblem). */
export const DETAILS: Record<string, string> = {
  vague: DESCRIPTION.vague,
  long: 'Chaque ligne a au plus 90 caractères.',
  drinks: 'Décrivez chaque boisson comprise : Revenu Québec le demande.',
};
const REFUSED: Record<string, string> = {
  already_issued: "La dernière demande envoyée d'ici est déjà émise, et celle-ci est différente. Regardez la liste des transactions.",
  already_printed: 'Ce document est déjà imprimé. Pour une autre copie, faites une reproduction.',
  not_on_paper: 'Ce document ne va pas sur papier. Faites une reproduction.',
  already_sent: "Ce document est déjà envoyé. Pour une autre copie, utilisez « Envoyer une copie ».",
  not_electronic: "Ce document n'est pas électronique. Utilisez « Envoyer une copie ».",
  printed_elsewhere: 'Food Hub imprime cette facture. Pour une autre copie, faites une reproduction.',
  bill_closed: "Ce document vient d'être fermé depuis un autre écran.",
  already_refunded: "Un de ces articles vient d'être remboursé depuis un autre écran. Voici ce qui reste.",
  already_corrected: 'Cette facture est déjà corrigée, depuis un autre écran. Ouvrez-la pour voir la bonne.',
  credit_note_refused: "Le MEV-WEB a refusé la note de crédit : rien n'est corrigé. Voyez l'erreur sur la page de la note de crédit, puis recommencez.",
  refunded_elsewhere: 'Food Hub a déjà remboursé une partie de cette vente. Remboursez le reste dans Food Hub.',
  bill_replaced: "Ce document vient d'être remplacé depuis un autre écran.",
  bill_grouped: "Cette addition vient d'être groupée avec une autre, depuis un autre écran.",
  kitchen_has_it: 'La cuisine a déjà ce bon : un autre écran vient de le donner.',
  no_kitchen: "Cette commande a changé depuis un autre écran. Ouvrez sa dernière version.",
  maybe_received: 'Revenu Québec l’a peut-être déjà : un gérant doit d’abord la chercher dans Mon dossier pour les entreprises.',
  redo_first: 'La transaction à laquelle elle se rapporte est refusée aussi : refaites celle-là d’abord.',
  redo_by_hand: 'Refaites ce document depuis la page de la bonne vente, puis marquez celui-ci comme réglé.',
  issued_elsewhere: 'Food Hub a émis cette vente : refaites-la dans Food Hub, puis marquez celle-ci comme réglée.',
  operator_closed: "Le compte de l'entreprise est fermé : il se consulte, mais ne se modifie plus.",
};

/**
 * Ce qu'on dit quand l'API refuse une vente, une copie ou une impression, ou quand sa réponse n'arrive pas : la vente peut
 * alors être déjà émise. Une demande qui a sa clé (lib/request-key.ts) se refait sans risque.
 */
export function saleError(err: { config?: { headers?: object }; response?: { status?: number; data?: { error?: string; field?: string; message?: unknown; errors?: Array<{ message?: string }> } } }): string {
  const { status, data } = err.response ?? {};
  if (!status || status >= 500) {
    return err.config?.headers && 'Idempotency-Key' in err.config.headers
      ? "La réponse n'est pas arrivée. Appuyez de nouveau : rien ne partira deux fois."
      : 'Le serveur ne répond pas. Avant de recommencer, regardez la liste des transactions : la vente y est peut-être déjà.';
  }
  if (data?.error === 'location_not_ready' && data.field && NOT_READY[data.field]) return NOT_READY[data.field];
  if (data?.error && REFUSED[data.error]) return REFUSED[data.error];
  if (status === 429) return 'Trop de demandes à la fois. Attendez quelques secondes.';
  const text = Array.isArray(data?.message) ? data.message.join(' ') : data?.message ?? data?.errors?.[0]?.message;
  return typeof text === 'string' && text ? text : "Une erreur est survenue. La demande n'a pas abouti.";
}

/** Le code QR qu'on vient de numériser n'ouvre aucune transaction. */
export function scanError(err: { response?: { status?: number; data?: { error?: string } } }): string {
  const { status, data } = err.response ?? {};
  if (data?.error === 'scan_elsewhere') return "Aucune transaction de ce restaurant n'a ce code. La facture vient d'un autre commerce, ou d'une autre caisse.";
  if (data?.error === 'scan_not_invoice') return "Ce code n'est pas celui d'une facture.";
  return status === 429 ? 'Trop de demandes à la fois. Attendez quelques secondes.' : "La transaction n'a pas pu être cherchée. Vérifiez la connexion.";
}
