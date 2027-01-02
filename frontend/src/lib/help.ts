/**
 * L'aide : les gestes de tous les jours, en quelques étapes (page « Aide », et la bulle en bas à droite de chaque page).
 *
 * - Un mot entre guillemets est écrit à l'écran, tel quel : backend/test/dashboard-help.spec.ts le cherche dans le site, et échoue
 *   quand un bouton change de nom. En anglais et en espagnol, les écrans de travail sont en français : le mot cité l'est aussi, et sa
 *   traduction suit entre parenthèses.
 * - Ce que Revenu Québec demande vient de ses pages publiques, lues le 2027-01-02 : « Configuration du SEV », « Équipement requis »,
 *   « Transmission des renseignements exigés ».
 * - Sans React, pour que le test puisse le lire.
 */
type Lang = 'fr' | 'en' | 'es';
/** A paragraph, or steps to follow in order. */
export type Block = string | string[];
export interface Answer { q: string; a: Block[] }

/** Each group, its questions, and the pages on which the bubble offers them first. */
export const GROUPS = {
  start: { code: ['/devices'], device: ['/devices'], menu: ['/menu'], training: ['/transactions/new'], team: ['/team'], tablet: ['/team', '/account', '/login'], twoSteps: ['/account'] },
  sell: { table: ['/transactions/new'], kitchen: ['/transactions/new'], split: ['/transactions/[id]', '/transactions/[id]/split', '/transactions/[id]/bills'], group: ['/transactions/[id]', '/transactions/[id]/move'], discount: ['/transactions/new'], company: ['/transactions'] },
  fix: { before: ['/transactions/[id]', '/transactions/[id]/revise'], after: ['/transactions/[id]', '/transactions/[id]/correct'], refund: ['/transactions', '/transactions/[id]', '/transactions/scan'], copy: ['/transactions', '/transactions/[id]'], unpaid: ['/transactions/[id]'] },
  end: { closing: ['/closings', '/closings/[id]'], report: ['/reports/sales'], book: ['/reports/book', '/reports/sales'], inspector: ['/reports/user-report'] },
  trouble: { internet: ['/'], mevweb: ['/', '/transactions'], printer: ['/transactions/[id]', '/settings'], password: ['/login', '/team', '/account'], noPhone: ['/login', '/team', '/account'], lost: ['/team'] },
} as const satisfies Record<string, Record<string, readonly string[]>>;
export type GroupId = keyof typeof GROUPS;
type TopicsOf<G> = G extends unknown ? keyof G : never;
export type TopicId = TopicsOf<(typeof GROUPS)[GroupId]>;
export const GROUP_IDS = Object.keys(GROUPS) as GroupId[];
export const topicsIn = (group: GroupId) => Object.keys(GROUPS[group]) as TopicId[];
/** What someone on this page is the most likely to ask. */
export const topicsFor = (pathname: string): TopicId[] => GROUP_IDS.flatMap((g) => Object.entries<readonly string[]>(GROUPS[g]).filter(([, pages]) => pages.includes(pathname)).map(([id]) => id as TopicId));

/** Official pages that an answer ends with. */
export const OFFICIAL: Partial<Record<TopicId, 'account' | 'contact'>> = { code: 'account', internet: 'contact' };

export interface HelpText { title: string; intro: string; search: string; none: string; more: string; back: string; official: { account: string; contact: string }; groups: Record<GroupId, string>; topics: Record<TopicId, Answer> }

const fr: HelpText = {
  title: 'Aide',
  intro: 'Les gestes de tous les jours, en quelques étapes.',
  search: 'Chercher dans l’aide',
  none: 'Rien sur ce mot. Essayez-en un autre, ou écrivez au soutien :',
  more: 'Toutes les réponses',
  back: 'Revenir aux questions',
  official: { account: 'Ouvrir Mon dossier pour les entreprises', contact: 'Joindre Revenu Québec' },
  groups: { start: 'Pour commencer', sell: 'Vendre', fix: 'Corriger, rembourser, retrouver', end: 'Fin de service et rapports', trouble: 'Quand ça va mal' },
  topics: {
    code: { q: 'Où prendre le numéro de dossier et le code d’autorisation ?', a: [
      'Revenu Québec les donne à l’ouverture d’un dossier d’exploitant, dans Mon dossier pour les entreprises ou avec le formulaire FO-350.',
      'Le même numéro et le même code servent à toutes les caisses de l’établissement. Gardez le code en lieu sûr.',
      'Un code tout neuf peut prendre jusqu’à 90 minutes avant de fonctionner.'] },
    device: { q: 'Comment ajouter une caisse ?', a: [[
      'Un gérant ouvre « Appareils », puis « + Enregistrer un appareil ».',
      'Il lui donne un nom, puis écrit le numéro de dossier et le code d’autorisation.',
      'Il touche « Enregistrer », puis « Demander le certificat ».',
      'Dès qu’elle est marquée « Prêt à facturer », la caisse peut vendre.']] },
    menu: { q: 'Comment entrer tout mon menu d’un coup ?', a: [[
      'Un gérant ouvre « Menu », puis « Coller une liste ».',
      'Il colle les cellules d’un tableur, ou le texte du menu : une ligne par article, son nom puis son prix avant taxes.',
      'Il vérifie ce qui a été lu, puis l’ajoute au menu.']] },
    training: { q: 'Comment s’exercer sans faire une vraie vente ?', a: [[
      'Ouvrez « Nouvelle vente » et cochez « Mode formation (document sans valeur) ».',
      'Vendez comme d’habitude. La facture dit que c’est un document de formation, et elle ne compte pas dans vos ventes.'],
      'La vente suivante est de nouveau une vraie vente : cochez la case chaque fois.'] },
    team: { q: 'Comment donner un accès à quelqu’un ?', a: [[
      'Un administrateur ouvre « Équipe », puis « + Ajouter une personne ».',
      'Il écrit son nom, choisit son rôle, puis touche « Créer l’accès ».',
      'Il lui remet son nom d’utilisateur et un mot de passe temporaire, à changer à la première connexion.'],
      'Un accès par personne : chaque vente est transmise à Revenu Québec sous le nom de qui la fait.'] },
    tablet: { q: 'Comment servir à plusieurs avec une seule tablette ?', a: [[
      'Sur la tablette, un gérant ouvre « Équipe », puis « Partager cette tablette ».',
      'Chacun se connecte une fois et choisit son NIP dans « Mon compte ».',
      'Ensuite, on touche son prénom et on tape son NIP.',
      'Le bouton à votre nom, en haut, passe à la personne suivante.']] },
    twoSteps: { q: 'Comment protéger mon compte si mon mot de passe est volé ?', a: [[
      'Installez une application d’authentification sur votre téléphone.',
      'Ouvrez « Mon compte ». Sous « Vérification en deux étapes », touchez « Activer ».',
      'Lisez le code QR avec l’application, puis écrivez le code de six chiffres qu’elle montre.',
      'Gardez vos codes de secours ailleurs que dans le téléphone.'],
      'À la connexion, le code de l’application est demandé après le mot de passe.'] },
    table: { q: 'Comment servir une table, de la commande au paiement ?', a: [[
      'Ouvrez « Nouvelle vente ». Choisissez « Aux tables » et écrivez le numéro de la table.',
      'Choisissez les articles, puis touchez « Enregistrer la commande ».',
      'Pour en ajouter, ouvrez l’addition et touchez « Ajouter ou modifier ».',
      'Quand le client demande l’addition, imprimez-la ou envoyez-la depuis la même page.',
      'Quand il a payé, choisissez le mode de paiement et touchez « Paiement reçu : fermer ».'],
      'Les additions ouvertes sont au tableau de bord.'] },
    kitchen: { q: 'Comment donner la commande à la cuisine ?', a: [[
      'Enregistrez la commande ou la vente.',
      'Sur sa page, touchez « Bon de cuisine » : la table, les articles et leurs précisions, sans aucun prix.',
      'Pour qu’il sorte tout seul, cochez « Sur cet appareil, l’imprimer à chaque commande ».'],
      'Quand vous ajoutez à une commande, le bon suivant dit seulement ce qui est nouveau, et ce qu’il ne faut plus préparer.'] },
    split: { q: 'Comment séparer l’addition entre les clients ?', a: [[
      'Ouvrez l’addition et touchez « Séparer ».',
      'Dites combien de clients paient. Choisissez un client, puis touchez ce qu’il prend. « Tout partager en parts égales » le fait d’un coup.',
      'Imprimez ou envoyez les additions. Fermez chacune quand elle est payée.']] },
    group: { q: 'Comment grouper deux tables, ou déplacer un article ?', a: [[
      'Ouvrez une des additions et touchez « Déplacer ou grouper ».',
      'Choisissez l’autre addition.',
      'Groupez les deux, ou touchez seulement les articles à déplacer.']] },
    discount: { q: 'Comment faire un rabais ?', a: [[
      'Pendant la vente, touchez « + Rabais ».',
      'Choisissez un article ou « Toute la facture », puis un pourcentage ou un montant.'],
      'Les frais de service et les forfaits s’ajoutent au même endroit.'] },
    company: { q: 'Une entreprise veut son nom par écrit, pour ses taxes ?', a: [[
      'Ouvrez sa facture, de 500 $ ou plus, et touchez « Document complémentaire ».',
      'Écrivez son nom et les modalités de paiement, puis imprimez.'],
      'Revenu Québec permet ce document en plus de la facture. Pour moins de 500 $, le nom n’est pas exigé.'] },
    before: { q: 'Une erreur sur une addition pas encore payée ?', a: [[
      'Ouvrez l’addition et touchez « Modifier ».',
      'Corrigez, puis enregistrez : la nouvelle addition remplace l’ancienne.'],
      'Si elle n’aurait jamais dû exister, un gérant touche « Annuler l’addition ».'] },
    after: { q: 'Une erreur sur une facture déjà payée ?', a: [[
      'Un gérant ouvre la vente et touche « Corriger ».',
      'Il écrit la facture comme elle aurait dû être. La page dit combien rendre au client, ou combien lui demander.'],
      'Une note de crédit et la bonne facture sont émises ensemble. Les deux se remettent au client.'] },
    refund: { q: 'Comment rembourser un client ?', a: [[
      'Dans « Transactions », touchez « Numériser une facture » et montrez le code QR à la caméra. Sans la facture, cherchez la vente par son montant ou un article.',
      'Un gérant touche « Note de crédit ».',
      'Il choisit ce qui est remboursé, et comment. Un article ne se rembourse qu’une fois.']] },
    copy: { q: 'Comment donner une autre copie d’une facture ?', a: [[
      'Retrouvez la vente dans « Transactions » et ouvrez-la.',
      'Touchez « Reproduction » pour le papier, ou « Envoyer une copie ».'],
      'Pour vos dossiers, prenez « Copie du commerçant » : elle ne se remet pas au client.'] },
    unpaid: { q: 'Un client est parti sans payer ?', a: [[
      'Ouvrez son addition et touchez « Client parti sans payer ».',
      'Touchez « Confirmer ».'],
      'Revenu Québec est avisé que rien n’a été payé, et la vente ne compte pas dans vos totaux.'] },
    closing: { q: 'Comment fermer la caisse à la fin du service ?', a: [[
      'Ouvrez « Caisse ».',
      'Comptez l’argent du tiroir. « Compter les billets et les pièces » fait l’addition pour vous.',
      'Écrivez le fonds laissé pour la prochaine fois, puis touchez « Fermer la caisse ».',
      'La page dit l’écart avec les ventes, et combien déposer.']] },
    report: { q: 'Qu’est-ce qui s’est vendu, et quand ?', a: [[
      'Un gérant ouvre « Rapports » et choisit la période.',
      'La page montre les ventes par jour, par heure, par article, par personne et par mode de paiement.',
      '« Articles (CSV) » les donne dans un fichier pour un tableur. « Imprimer » les met sur papier.']] },
    book: { q: 'Que donner à mon comptable pour la TPS et la TVQ ?', a: [[
      'Un gérant ouvre « Rapports », puis « Livre des ventes ».',
      'Il choisit le mois, le trimestre ou d’autres dates.',
      'En haut, les trois montants de la déclaration : les ventes sans les taxes, la TPS et la TVQ perçues. En dessous, chaque jour.',
      '« Livre (CSV) » donne le tout dans un fichier pour un tableur. « Imprimer » le met sur papier.'],
      'Ces montants viennent seulement des factures faites ici. Votre comptable les confirme.'] },
    inspector: { q: 'Revenu Québec demande le rapport de l’utilisateur ?', a: [[
      'Un gérant ouvre « Rapports », puis « Rapport de l’utilisateur ».',
      'Il touche « Produire le rapport ». Le rapport s’affiche et peut être imprimé.']] },
    internet: { q: 'Pas d’Internet au restaurant ?', a: [
      'Sans connexion, aucune vente ne peut être faite ici. Essayez un autre réseau : le partage de connexion d’un téléphone suffit.',
      'Une vente commencée reste sur l’appareil et se termine au retour de la connexion.',
      'Si un bris vous empêche de remettre des factures, Revenu Québec demande de l’en informer rapidement et de faire réparer l’équipement au plus vite.'] },
    mevweb: { q: 'Le MEV-WEB ne répond pas, ou refuse une vente ?', a: [
      'S’il ne répond pas, continuez à vendre. Les factures sont signées ici et partent toutes seules dès qu’il répond. La limite est de 48 heures : le tableau de bord dit ce qui attend, et jusqu’à quand.',
      'S’il refuse une vente, elle reste au tableau de bord jusqu’à ce qu’elle soit réglée. Ouvrez-la : la page propose de la refaire, et elle ne compte qu’une fois.'] },
    printer: { q: 'L’imprimante n’a rien sorti ?', a: [[
      'Vérifiez qu’elle est allumée, branchée, et qu’elle a du papier.',
      'Sur la page de la vente, touchez « Rien n’est sorti ? Réessayer ».',
      'Pour l’essayer sans vendre : « Paramètres », puis « Imprimer une page d’essai ».']] },
    password: { q: 'Mot de passe oublié ?', a: [
      'Un administrateur vous en donne un autre : dans « Équipe », à votre nom, il touche « Mot de passe temporaire ». Vous choisissez ensuite le vôtre à la connexion.',
      'Trop d’erreurs avec votre NIP ? Entrez une fois avec votre mot de passe : le NIP marche de nouveau.'] },
    noPhone: { q: 'Un code est demandé, et je n’ai plus mon téléphone ?', a: [
      'Écrivez un de vos codes de secours à la place. Chacun sert une fois.',
      'Sans code de secours, un administrateur vous donne un « Mot de passe temporaire » dans « Équipe » : le code n’est plus demandé.',
      'Avec un nouveau téléphone, ouvrez « Mon compte », touchez « Désactiver », puis « Activer ».'] },
    lost: { q: 'Une tablette est perdue ou volée ?', a: [[
      'De n’importe quel écran, un gérant ouvre « Équipe ».',
      'À côté de la tablette, il touche « Ne plus partager » : les sessions ouvertes avec un NIP se ferment tout de suite.',
      'Qui s’y était connecté avec son mot de passe le change dans « Mon compte » : ses autres sessions se ferment.'],
      'Vos ventes et vos certificats ne sont pas dans la tablette.'] },
  },
};

const en: HelpText = {
  title: 'Help',
  intro: 'What you do every day, in a few steps.',
  search: 'Search the help',
  none: 'Nothing about this word. Try another one, or write to support:',
  more: 'All the answers',
  back: 'Back to the questions',
  official: { account: 'Open My Account for businesses', contact: 'Contact Revenu Québec' },
  groups: { start: 'Getting started', sell: 'Selling', fix: 'Correct, refund, find', end: 'End of the shift and reports', trouble: 'When something goes wrong' },
  topics: {
    code: { q: 'Where do I get the file number and the authorization code?', a: [
      'Revenu Québec gives them when you open an operator’s file, in My Account for businesses or with form FO-350.',
      'The same number and the same code are used for every register of the establishment. Keep the code in a safe place.',
      'A brand-new code can take up to 90 minutes before it works.'] },
    device: { q: 'How do I add a register?', a: [[
      'A manager opens “Devices”, then “+ Enregistrer un appareil” (add a device).',
      'They give it a name, then enter the file number and the authorization code.',
      'They touch “Enregistrer” (save), then “Request the certificate”.',
      'As soon as it is marked “Ready to invoice”, the register can sell.']] },
    menu: { q: 'How do I enter my whole menu at once?', a: [[
      'A manager opens “Menu”, then “Paste a list”.',
      'They paste the cells of a spreadsheet, or the text of the menu: one line per item, its name then its price before taxes.',
      'They check what was read, then add it to the menu.']] },
    training: { q: 'How do I practise without making a real sale?', a: [[
      'Open “New sale” and check “Mode formation (document sans valeur)” (training mode).',
      'Sell as usual. The invoice says that it is a training document, and it does not count in your sales.'],
      'The next sale is a real one again: check the box every time.'] },
    team: { q: 'How do I give someone access?', a: [[
      'An administrator opens “Team”, then “+ Add a person”.',
      'They enter the name, choose the role, then touch “Create the access”.',
      'They hand over the username and a temporary password, to be changed at the first sign-in.'],
      'One access per person: each sale is sent to Revenu Québec under the name of who makes it.'] },
    tablet: { q: 'How do several people work with one tablet?', a: [[
      'On the tablet, a manager opens “Team”, then “Share this tablet”.',
      'Everyone signs in once and chooses their PIN in “My account”.',
      'After that, you touch your first name and type your PIN.',
      'The button with your name, at the top, goes to the next person.']] },
    twoSteps: { q: 'How do I protect my account if my password is stolen?', a: [[
      'Install an authenticator app on your phone.',
      'Open “My account”. Under “Two-step sign-in”, touch “Turn on”.',
      'Scan the QR code with the app, then enter the six-digit code that it shows.',
      'Keep your recovery codes somewhere else than in the phone.'],
      'When you sign in, the code of the app is asked after the password.'] },
    table: { q: 'How do I serve a table, from the order to the payment?', a: [[
      'Open “New sale”. Choose “Aux tables” (at a table) and enter the table number.',
      'Choose the items, then touch “Enregistrer la commande” (save the order).',
      'To add some, open the bill and touch “Ajouter ou modifier” (add or change).',
      'When the customer asks for the bill, print it or send it from the same page.',
      'Once paid, choose the payment method and touch “Paiement reçu : fermer” (payment received: close).'],
      'The open bills are on the dashboard.'] },
    kitchen: { q: 'How do I give the order to the kitchen?', a: [[
      'Save the order or the sale.',
      'On its page, touch “Bon de cuisine” (kitchen slip): the table, the items and their details, without any price.',
      'To have it come out by itself, check “Sur cet appareil, l’imprimer à chaque commande” (on this device, print it for every order).'],
      'When you add to an order, the next slip says only what is new, and what is not to be made any more.'] },
    split: { q: 'How do I split the bill between customers?', a: [[
      'Open the bill and touch “Séparer” (split).',
      'Say how many customers are paying. Choose one, then touch what they take. “Tout partager en parts égales” (share everything equally) does it at once.',
      'Print or send the bills. Close each one when it is paid.']] },
    group: { q: 'How do I join two tables, or move an item?', a: [[
      'Open one of the bills and touch “Déplacer ou grouper” (move or join).',
      'Choose the other bill.',
      'Join the two, or touch only the items to move.']] },
    discount: { q: 'How do I give a discount?', a: [[
      'During the sale, touch “+ Rabais” (discount).',
      'Choose an item or “Toute la facture” (the whole invoice), then a percentage or an amount.'],
      'Service charges and packages are added in the same place.'] },
    company: { q: 'A company wants its name in writing, for its taxes?', a: [[
      'Open its invoice, of $500 or more, and touch “Document complémentaire” (complementary document).',
      'Enter its name and the terms of payment, then print.'],
      'Revenu Québec allows this document in addition to the invoice. Under $500, the name is not required.'] },
    before: { q: 'A mistake on a bill that is not paid yet?', a: [[
      'Open the bill and touch “Modifier” (change).',
      'Correct it, then save: the new bill replaces the old one.'],
      'If it should never have existed, a manager touches “Annuler l’addition” (cancel the bill).'] },
    after: { q: 'A mistake on an invoice that is already paid?', a: [[
      'A manager opens the sale and touches “Corriger” (correct).',
      'They write the invoice as it should have been. The page says how much to give back to the customer, or to ask for.'],
      'A credit note and the right invoice are issued together. Both are given to the customer.'] },
    refund: { q: 'How do I refund a customer?', a: [[
      'In “Transactions”, touch “Numériser une facture” (scan an invoice) and show its QR code to the camera. Without the invoice, search for the sale by its amount or an item.',
      'A manager touches “Note de crédit” (credit note).',
      'They choose what is refunded, and how. An item can only be refunded once.']] },
    copy: { q: 'How do I give another copy of an invoice?', a: [[
      'Find the sale in “Transactions” and open it.',
      'Touch “Reproduction” for paper, or “Envoyer une copie” (send a copy).'],
      'For your own files, take “Copie du commerçant” (merchant’s copy): it is not given to the customer.'] },
    unpaid: { q: 'A customer left without paying?', a: [[
      'Open their bill and touch “Client parti sans payer” (left without paying).',
      'Touch “Confirmer” (confirm).'],
      'Revenu Québec is told that nothing was paid, and the sale does not count in your totals.'] },
    closing: { q: 'How do I close the register at the end of the shift?', a: [[
      'Open “Cash drawer”.',
      'Count the money in the drawer. “Count the bills and the coins” adds it up for you.',
      'Enter the float left for next time, then touch “Close the register”.',
      'The page says the difference with the sales, and how much to deposit.']] },
    report: { q: 'What was sold, and when?', a: [[
      'A manager opens “Reports” and chooses the period.',
      'The page shows the sales by day, hour, item, person and payment method.',
      '“Articles (CSV)” gives the items in a file for a spreadsheet. “Imprimer” (print) puts the report on paper.']] },
    book: { q: 'What do I give my accountant for the GST and the QST?', a: [[
      'A manager opens “Reports”, then “Livre des ventes” (sales book).',
      'They choose the month, the quarter or other dates.',
      'At the top, the three amounts of the return: the sales without taxes, the GST and the QST collected. Below, each day.',
      '“Livre (CSV)” (book) gives it all in a file for a spreadsheet. “Imprimer” (print) puts it on paper.'],
      'These amounts come only from the invoices made here. Your accountant confirms them.'] },
    inspector: { q: 'Revenu Québec asks for the user report?', a: [[
      'A manager opens “Reports”, then “Rapport de l’utilisateur” (user report).',
      'They touch “Produire le rapport” (produce the report). It shows on the screen and can be printed.']] },
    internet: { q: 'No Internet at the restaurant?', a: [
      'Without a connection, no sale can be made here. Try another network: the hotspot of a phone is enough.',
      'A sale that was started stays on the device and is finished when the connection is back.',
      'If a breakdown keeps you from giving invoices, Revenu Québec asks you to let them know quickly and to have the equipment repaired as soon as possible.'] },
    mevweb: { q: 'MEV-WEB does not answer, or refuses a sale?', a: [
      'If it does not answer, go on selling. The invoices are signed here and leave by themselves as soon as it answers. The limit is 48 hours: the dashboard says what is waiting, and until when.',
      'If it refuses a sale, the sale stays on the dashboard until it is settled. Open it: the page offers to do it again, and it counts only once.'] },
    printer: { q: 'Nothing came out of the printer?', a: [[
      'Check that it is on, connected, and has paper.',
      'On the page of the sale, touch “Rien n’est sorti ? Réessayer” (nothing came out? try again).',
      'To try it without selling: “Settings”, then “Imprimer une page d’essai” (print a test page).']] },
    password: { q: 'Forgot your password?', a: [
      'An administrator gives you another one: in “Team”, next to your name, they touch “Temporary password”. You then choose your own when you sign in.',
      'Too many mistakes with your PIN? Sign in once with your password: the PIN works again.'] },
    noPhone: { q: 'A code is asked for, and I no longer have my phone?', a: [
      'Enter one of your recovery codes instead. Each one works once.',
      'Without a recovery code, an administrator gives you a “Temporary password” in “Team”: the code is no longer asked for.',
      'With a new phone, open “My account”, touch “Turn off”, then “Turn on”.'] },
    lost: { q: 'A tablet is lost or stolen?', a: [[
      'From any screen, a manager opens “Team”.',
      'Next to the tablet, they touch “Stop sharing”: the sessions opened with a PIN end at once.',
      'Anyone who had signed in on it with their password changes it in “My account”: their other sessions end.'],
      'Your sales and your certificates are not in the tablet.'] },
  },
};

const es: HelpText = {
  title: 'Ayuda',
  intro: 'Lo de todos los días, en pocos pasos.',
  search: 'Buscar en la ayuda',
  none: 'Nada sobre esta palabra. Pruebe con otra, o escriba al soporte:',
  more: 'Todas las respuestas',
  back: 'Volver a las preguntas',
  official: { account: 'Abrir Mon dossier pour les entreprises (en francés)', contact: 'Contactar con Revenu Québec (en francés)' },
  groups: { start: 'Para empezar', sell: 'Vender', fix: 'Corregir, reembolsar, encontrar', end: 'Fin del servicio e informes', trouble: 'Cuando algo va mal' },
  topics: {
    code: { q: '¿Dónde se obtienen el número de expediente y el código de autorización?', a: [
      'Revenu Québec los da al abrir un expediente de explotador, en Mon dossier pour les entreprises o con el formulario FO-350.',
      'El mismo número y el mismo código sirven para todas las cajas del establecimiento. Guarde el código en un lugar seguro.',
      'Un código recién creado puede tardar hasta 90 minutos en funcionar.'] },
    device: { q: '¿Cómo se añade una caja?', a: [[
      'Un gerente abre « Dispositivos » y luego « + Enregistrer un appareil » (añadir un dispositivo).',
      'Le da un nombre y escribe el número de expediente y el código de autorización.',
      'Toca « Enregistrer » (guardar) y luego « Solicitar el certificado ».',
      'En cuanto aparece « Listo para facturar », la caja puede vender.']] },
    menu: { q: '¿Cómo se introduce todo el menú de una vez?', a: [[
      'Un gerente abre « Menú » y luego « Pegar una lista ».',
      'Pega las celdas de una hoja de cálculo o el texto del menú: una línea por artículo, su nombre y luego su precio antes de impuestos.',
      'Comprueba lo que se ha leído y lo añade al menú.']] },
    training: { q: '¿Cómo se practica sin hacer una venta real?', a: [[
      'Abra « Nueva venta » y marque « Mode formation (document sans valeur) » (modo de práctica).',
      'Venda como siempre. La factura dice que es un documento de práctica y no cuenta en sus ventas.'],
      'La venta siguiente vuelve a ser real: marque la casilla cada vez.'] },
    team: { q: '¿Cómo se da acceso a alguien?', a: [[
      'Un administrador abre « Equipo » y luego « + Agregar a una persona ».',
      'Escribe su nombre, elige su rol y toca « Crear el acceso ».',
      'Le entrega su nombre de usuario y una contraseña temporal, que debe cambiar en el primer inicio de sesión.'],
      'Un acceso por persona: cada venta se transmite a Revenu Québec con el nombre de quien la hace.'] },
    tablet: { q: '¿Cómo trabajan varias personas con una sola tableta?', a: [[
      'En la tableta, un gerente abre « Equipo » y luego « Compartir esta tableta ».',
      'Cada persona inicia sesión una vez y elige su PIN en « Mi cuenta ».',
      'Después, se toca el nombre y se escribe el PIN.',
      'El botón con su nombre, arriba, pasa a la persona siguiente.']] },
    twoSteps: { q: '¿Cómo se protege la cuenta si roban la contraseña?', a: [[
      'Instale una aplicación de autenticación en su teléfono.',
      'Abra « Mi cuenta ». En « Verificación en dos pasos », toque « Activar ».',
      'Escanee el código QR con la aplicación y escriba el código de seis cifras que muestra.',
      'Guarde sus códigos de recuperación fuera del teléfono.'],
      'Al iniciar sesión, el código de la aplicación se pide después de la contraseña.'] },
    table: { q: '¿Cómo se atiende una mesa, del pedido al pago?', a: [[
      'Abra « Nueva venta ». Elija « Aux tables » (en mesa) y escriba el número de la mesa.',
      'Elija los artículos y toque « Enregistrer la commande » (guardar el pedido).',
      'Para añadir más, abra la cuenta y toque « Ajouter ou modifier » (añadir o cambiar).',
      'Cuando el cliente pide la cuenta, imprímala o envíela desde la misma página.',
      'Cuando haya pagado, elija el modo de pago y toque « Paiement reçu : fermer » (pago recibido: cerrar).'],
      'Las cuentas abiertas están en el panel.'] },
    kitchen: { q: '¿Cómo se pasa el pedido a la cocina?', a: [[
      'Guarde el pedido o la venta.',
      'En su página, toque « Bon de cuisine » (vale de cocina): la mesa, los artículos y sus detalles, sin ningún precio.',
      'Para que salga solo, marque « Sur cet appareil, l’imprimer à chaque commande » (en este dispositivo, imprimirlo con cada pedido).'],
      'Cuando se añade algo a un pedido, el vale siguiente dice solo lo nuevo y lo que ya no hay que preparar.'] },
    split: { q: '¿Cómo se divide la cuenta entre los clientes?', a: [[
      'Abra la cuenta y toque « Séparer » (dividir).',
      'Diga cuántos clientes pagan. Elija un cliente y toque lo que toma. « Tout partager en parts égales » (todo a partes iguales) lo hace de una vez.',
      'Imprima o envíe las cuentas. Cierre cada una cuando esté pagada.']] },
    group: { q: '¿Cómo se juntan dos mesas o se pasa un artículo a otra?', a: [[
      'Abra una de las cuentas y toque « Déplacer ou grouper » (mover o juntar).',
      'Elija la otra cuenta.',
      'Junte las dos, o toque solo los artículos que se mueven.']] },
    discount: { q: '¿Cómo se hace un descuento?', a: [[
      'Durante la venta, toque « + Rabais » (descuento).',
      'Elija un artículo o « Toute la facture » (toda la factura), y luego un porcentaje o un importe.'],
      'Los cargos por servicio y los paquetes se añaden en el mismo lugar.'] },
    company: { q: '¿Una empresa quiere su nombre por escrito, para sus impuestos?', a: [[
      'Abra su factura, de 500 $ o más, y toque « Document complémentaire » (documento complementario).',
      'Escriba su nombre y las condiciones de pago, e imprima.'],
      'Revenu Québec permite este documento además de la factura. Por menos de 500 $, no se exige el nombre.'] },
    before: { q: '¿Un error en una cuenta aún no pagada?', a: [[
      'Abra la cuenta y toque « Modifier » (cambiar).',
      'Corríjala y guárdela: la cuenta nueva sustituye a la anterior.'],
      'Si nunca debió existir, un gerente toca « Annuler l’addition » (anular la cuenta).'] },
    after: { q: '¿Un error en una factura ya pagada?', a: [[
      'Un gerente abre la venta y toca « Corriger » (corregir).',
      'Escribe la factura como debió ser. La página dice cuánto devolver al cliente, o cuánto pedirle.'],
      'Se emiten juntas una nota de crédito y la factura correcta. Las dos se entregan al cliente.'] },
    refund: { q: '¿Cómo se reembolsa a un cliente?', a: [[
      'En « Transacciones », toque « Numériser une facture » (escanear una factura) y muestre el código QR a la cámara. Sin la factura, busque la venta por su importe o un artículo.',
      'Un gerente toca « Note de crédit » (nota de crédito).',
      'Elige lo que se reembolsa, y cómo. Un artículo solo se reembolsa una vez.']] },
    copy: { q: '¿Cómo se da otra copia de una factura?', a: [[
      'Encuentre la venta en « Transacciones » y ábrala.',
      'Toque « Reproduction » para el papel, o « Envoyer une copie » (enviar una copia).'],
      'Para sus archivos, tome « Copie du commerçant » (copia del comerciante): no se entrega al cliente.'] },
    unpaid: { q: '¿Un cliente se fue sin pagar?', a: [[
      'Abra su cuenta y toque « Client parti sans payer » (se fue sin pagar).',
      'Toque « Confirmer » (confirmar).'],
      'Se informa a Revenu Québec de que no se pagó nada, y la venta no cuenta en sus totales.'] },
    closing: { q: '¿Cómo se cierra la caja al final del servicio?', a: [[
      'Abra « Caja ».',
      'Cuente el dinero del cajón. « Contar los billetes y las monedas » lo suma por usted.',
      'Escriba el fondo que deja para la próxima vez y toque « Cerrar la caja ».',
      'La página dice la diferencia con las ventas y cuánto depositar.']] },
    report: { q: '¿Qué se ha vendido, y cuándo?', a: [[
      'Un gerente abre « Informes » y elige el período.',
      'La página muestra las ventas por día, hora, artículo, persona y modo de pago.',
      '« Articles (CSV) » da los artículos en un archivo para una hoja de cálculo. « Imprimer » (imprimir) pone el informe en papel.']] },
    book: { q: '¿Qué le doy a mi contador para la TPS y la TVQ?', a: [[
      'Un gerente abre « Informes » y luego « Livre des ventes » (libro de ventas).',
      'Elige el mes, el trimestre u otras fechas.',
      'Arriba, los tres importes de la declaración: las ventas sin impuestos, la TPS y la TVQ cobradas. Debajo, cada día.',
      '« Livre (CSV) » (libro) lo da todo en un archivo para una hoja de cálculo. « Imprimer » (imprimir) lo pone en papel.'],
      'Estos importes vienen solo de las facturas hechas aquí. Su contador los confirma.'] },
    inspector: { q: '¿Revenu Québec pide el informe del usuario?', a: [[
      'Un gerente abre « Informes » y luego « Rapport de l’utilisateur » (informe del usuario).',
      'Toca « Produire le rapport » (producir el informe). Aparece en la pantalla y se puede imprimir.']] },
    internet: { q: '¿No hay Internet en el restaurante?', a: [
      'Sin conexión, aquí no se puede hacer ninguna venta. Pruebe otra red: basta con la conexión compartida de un teléfono.',
      'Una venta empezada se queda en el dispositivo y se termina cuando vuelve la conexión.',
      'Si una avería le impide entregar facturas, Revenu Québec pide que se le informe rápidamente y que se repare el equipo cuanto antes.'] },
    mevweb: { q: '¿El MEV-WEB no responde, o rechaza una venta?', a: [
      'Si no responde, siga vendiendo. Las facturas se firman aquí y salen solas en cuanto responde. El límite es de 48 horas: el panel dice qué espera, y hasta cuándo.',
      'Si rechaza una venta, esta se queda en el panel hasta que se resuelva. Ábrala: la página propone rehacerla, y solo cuenta una vez.'] },
    printer: { q: '¿No salió nada de la impresora?', a: [[
      'Compruebe que está encendida, conectada y con papel.',
      'En la página de la venta, toque « Rien n’est sorti ? Réessayer » (¿no salió nada? reintentar).',
      'Para probarla sin vender: « Configuración » y luego « Imprimer une page d’essai » (imprimir una página de prueba).']] },
    password: { q: '¿Olvidó su contraseña?', a: [
      'Un administrador le da otra: en « Equipo », junto a su nombre, toca « Contraseña temporal ». Después usted elige la suya al iniciar sesión.',
      '¿Demasiados errores con su PIN? Entre una vez con su contraseña: el PIN vuelve a funcionar.'] },
    noPhone: { q: '¿Piden un código y ya no tiene su teléfono?', a: [
      'Escriba en su lugar uno de sus códigos de recuperación. Cada uno sirve una vez.',
      'Sin código de recuperación, un administrador le da una « Contraseña temporal » en « Equipo »: el código ya no se pide.',
      'Con un teléfono nuevo, abra « Mi cuenta », toque « Desactivar » y luego « Activar ».'] },
    lost: { q: '¿Una tableta perdida o robada?', a: [[
      'Desde cualquier pantalla, un gerente abre « Equipo ».',
      'Junto a la tableta, toca « Dejar de compartir »: las sesiones abiertas con un PIN se cierran de inmediato.',
      'Quien hubiera entrado en ella con su contraseña la cambia en « Mi cuenta »: sus otras sesiones se cierran.'],
      'Sus ventas y sus certificados no están en la tableta.'] },
  },
};

export const HELP: Record<Lang, HelpText> = { fr, en, es };

/** French and Spanish typography: no line begins with « : » nor ends with an opening quote. */
export const typeset = (text: string) => text.replace(/« /g, '«\u00a0').replace(/ ([»:;?!])/g, '\u00a0$1');

/** Without accents, capitals nor typographic apostrophes: « separer » finds « Séparer ». */
const bare = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').toLowerCase();
/** The questions whose text holds every word; all of them without a word. */
export function findTopics(lang: Lang, words: string): TopicId[] {
  const wanted = bare(words).split(/\s+/).filter(Boolean);
  return GROUP_IDS.flatMap(topicsIn).filter((id) => { const { q, a } = HELP[lang].topics[id]; const text = bare([q, ...a.flat()].join(' ')); return wanted.every((w) => text.includes(w)); });
}
