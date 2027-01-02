/**
 * Les mots de la page d'accueil, dans les trois langues. Seulement ce qui est vrai aujourd'hui : la caisse n'est pas certifiée, aucun
 * prix n'est fixé, aucun client n'est nommé. Le jour de la certification, `status`, `certification` et la première question changent
 * ici, avec `footer.uncertified` et `popup.body` dans i18n.tsx (docs/TASK_QUEUE.md, B-3).
 */
import type { Lang } from './i18n';

export type HomePicture = 'menu' | 'comptant' | 'table' | 'remboursement' | 'fermeture';
export interface HomeContent {
  /** <title> */
  title: string;
  status: string;
  h1: string;
  lead: string;
  create: string;
  signIn: string;
  demo: { invite: string; reset: string; note: string; label: string; total: string };
  day: { title: string; rows: Array<{ time: string; title: string; text: string; picture: HomePicture; alt: string }> };
  certification: { title: string; text: string; steps: Array<{ done: boolean; text: string }>; done: string; next: string; until: string; list: string };
  questions: { title: string; items: Array<{ q: string; a: string }>; privacy: string };
  last: { title: string; text: string };
  footer: string;
}

/** La liste officielle de Revenu Québec (page lue le 2027-01-02). */
export const CERTIFIED_LIST = 'https://www.revenuquebec.ca/fr/partenaires/produits-autorises/systemes-denregistrement-des-ventes-certifies/sev-compatibles-avec-le-mev-web-restauration/';

/** Un signe ne commence jamais une ligne : « maintenant ? », « 28,40 $ », « 10 h 30 ». */
const tidy = <T,>(words: T): T => JSON.parse(JSON.stringify(words).replace(/ ([?:;!$])/g, '\u00a0$1').replace(/(\d) h (\d)/g, '$1\u00a0h\u00a0$2'));

export const HOME: Record<Lang, HomeContent> = tidy({
  fr: {
    title: 'Takatak MEV : une caisse faite pour la facturation obligatoire des restaurants du Québec',
    status: "Pas encore certifiée par Revenu Québec. Pour l'instant, on l'essaie avec des ventes fictives.",
    h1: 'Une caisse faite pour la facturation obligatoire',
    lead: 'Pour les restaurants du Québec. On touche les articles, le client reçoit sa facture, et la vente part pour Revenu Québec. Tout se passe dans un navigateur : ordinateur, tablette ou téléphone.',
    create: "Créer un compte d'essai",
    signIn: 'Se connecter',
    demo: { invite: "Touchez un article : il s'ajoute à la facture.", reset: 'Recommencer', note: 'Exemple : le casse-croûte et la vente sont fictifs.', label: 'Exemple de facture', total: 'Total de la facture : {total}' },
    day: {
      title: 'Une journée au restaurant',
      rows: [
        { time: '10 h 30', title: 'Le menu est prêt', text: "Collez votre liste depuis un tableur : chaque article garde son prix, sa taxe et sa catégorie. Plus de soupe ? Un geste la marque épuisée.", picture: 'menu', alt: 'Une liste de six articles collée dans la page Menu, et ce que la caisse en a lu.' },
        { time: '12 h 15', title: 'Le midi, au comptoir', text: "La facture s'imprime, ou part en PDF par courriel ou message texte. Si le client paie en argent, la caisse dit combien lui rendre.", picture: 'comptant', alt: 'Paiement comptant : 28,40 $ à payer, 40 $ reçus, 11,60 $ à rendre.' },
        { time: '18 h 30', title: 'Le soir, aux tables', text: "Chaque table a son addition, qu'on tient sur un téléphone. Un dessert de plus ? L'addition révisée remplace la première.", picture: 'table', alt: "L'addition de la table 4 sur un téléphone, avec le menu à toucher." },
        { time: '20 h 10', title: 'Un plat revient en cuisine', text: "Remboursez cet article seulement, ou corrigez la facture au complet. Rien ne s'efface : chaque document renvoie à l'autre.", picture: 'remboursement', alt: "Une note de crédit : un seul article coché, 10,64 $ à rembourser." },
        { time: '22 h 45', title: 'On ferme', text: "Comptez les billets et les pièces. La caisse dit l'écart, ce qu'il faut déposer et ce qui reste pour demain.", picture: 'fermeture', alt: 'Le compte du tiroir, billet par billet, avec le total et le montant à déposer.' },
      ],
    },
    certification: {
      title: 'Où en est la certification',
      text: "Un restaurant visé par la facturation obligatoire doit produire ses factures avec un système certifié par Revenu Québec. Takatak MEV ne l'est pas encore.",
      steps: [
        { done: true, text: 'La caisse fonctionne du début à la fin avec un simulateur.' },
        { done: false, text: "Les essais dans l'environnement de Revenu Québec." },
        { done: false, text: 'La certification.' },
      ],
      done: 'Fait',
      next: 'À venir',
      until: "D'ici là, vos vraies factures doivent venir d'un système de la liste officielle :",
      list: 'systèmes certifiés par Revenu Québec',
    },
    questions: {
      title: 'Questions',
      items: [
        { q: "Puis-je m'en servir dès maintenant ?", a: "Pour l'essayer, oui. Pour vos vraies ventes, non : depuis le 1er juin 2025, il faut un système certifié, et Takatak MEV ne l'est pas encore." },
        { q: 'De quoi ai-je besoin ?', a: "D'Internet et d'un appareil avec un navigateur à jour : ordinateur, tablette ou téléphone. Pour le papier, d'une imprimante de reçus de 80 ou 58 mm." },
        { q: 'Et si Internet coupe ?', a: "Si c'est Revenu Québec qui ne répond pas, vous continuez à vendre : la vente est gardée, puis transmise dans les 48 heures permises. Si c'est votre connexion, passez sur un autre réseau, par exemple le partage d'un téléphone. Sans Internet, la caisse ne peut pas faire de facture." },
        { q: 'Combien ça coûte ?', a: "Aucun prix n'est annoncé. Le compte d'essai ne demande aucun paiement." },
        { q: 'Qui voit mes ventes ?', a: "Votre équipe, selon le rôle de chacun. Ce site n'a ni publicité ni outil de suivi." },
      ],
      privacy: 'Politique de confidentialité',
    },
    last: { title: 'Essayez une journée complète', text: "Un compte d'essai, des ventes fictives, aucun paiement." },
    footer: 'Takatak MEV est un produit de GROUPE TAKATAK, à Montréal, sans lien avec Revenu Québec.',
  },
  en: {
    title: 'Takatak MEV: a register built for mandatory billing in Québec restaurants',
    status: 'Not yet certified by Revenu Québec. For now, you try it with made-up sales.',
    h1: 'A register built for mandatory billing',
    lead: 'For Québec restaurants. Tap the items, the customer gets an invoice, and the sale goes to Revenu Québec. It all runs in a browser: computer, tablet or phone.',
    create: 'Create a trial account',
    signIn: 'Sign in',
    demo: { invite: 'Tap an item: it goes on the invoice.', reset: 'Start over', note: 'Example: the snack bar and the sale are made up.', label: 'Sample invoice', total: 'Invoice total: {total}' },
    day: {
      title: 'A day at the restaurant',
      rows: [
        { time: '10:30 a.m.', title: 'The menu is ready', text: 'Paste your list from a spreadsheet: each item keeps its price, tax and category. Out of soup? One tap marks it sold out.', picture: 'menu', alt: 'A list of six items pasted into the Menu page, and what the register read from it.' },
        { time: '12:15 p.m.', title: 'Lunch, at the counter', text: 'The invoice prints, or goes out as a PDF by email or text message. When the customer pays cash, the register says how much to give back.', picture: 'comptant', alt: 'Cash payment: $28.40 to pay, $40 received, $11.60 to give back.' },
        { time: '6:30 p.m.', title: 'Dinner, at the tables', text: 'Each table has its own bill, kept on a phone. One more dessert? The revised bill replaces the first one.', picture: 'table', alt: 'The bill of table 4 on a phone, with the menu to tap.' },
        { time: '8:10 p.m.', title: 'A dish comes back', text: 'Refund that item only, or correct the whole invoice. Nothing is erased: each document refers to the other.', picture: 'remboursement', alt: 'A credit note: one item ticked, $10.64 to refund.' },
        { time: '10:45 p.m.', title: 'Closing', text: 'Count the bills and coins. The register says the difference, what to deposit and what stays for tomorrow.', picture: 'fermeture', alt: 'The drawer counted bill by bill, with the total and the amount to deposit.' },
      ],
    },
    certification: {
      title: 'Where certification stands',
      text: 'A restaurant covered by mandatory billing must produce its invoices with a system certified by Revenu Québec. Takatak MEV is not certified yet.',
      steps: [
        { done: true, text: 'The register works from start to finish with a simulator.' },
        { done: false, text: "Tests in Revenu Québec's environment." },
        { done: false, text: 'Certification.' },
      ],
      done: 'Done',
      next: 'To come',
      until: 'Until then, your real invoices must come from a system on the official list:',
      list: 'systems certified by Revenu Québec (in French)',
    },
    questions: {
      title: 'Questions',
      items: [
        { q: 'Can I use it now?', a: 'To try it, yes. For your real sales, no: since June 1, 2025, a certified system is required, and Takatak MEV is not certified yet.' },
        { q: 'What do I need?', a: 'Internet and a device with an up-to-date browser: computer, tablet or phone. For paper, an 80 or 58 mm receipt printer.' },
        { q: 'What if the Internet goes down?', a: "If Revenu Québec is the one not answering, you keep selling: the sale is kept, then sent within the 48 hours allowed. If it is your connection, switch to another network, such as a phone's hotspot. Without Internet, the register cannot make an invoice." },
        { q: 'How much does it cost?', a: 'No price has been announced. The trial account asks for no payment.' },
        { q: 'Who sees my sales?', a: "Your team, according to each person's role. This site has no advertising and no tracking tool." },
      ],
      privacy: 'Privacy policy',
    },
    last: { title: 'Try a whole day', text: 'A trial account, made-up sales, no payment.' },
    footer: 'Takatak MEV is a product of GROUPE TAKATAK, in Montréal. It is not affiliated with Revenu Québec.',
  },
  es: {
    title: 'Takatak MEV: una caja hecha para la facturación obligatoria de los restaurantes de Quebec',
    status: 'Todavía no certificada por Revenu Québec. Por ahora se prueba con ventas ficticias.',
    h1: 'Una caja hecha para la facturación obligatoria',
    lead: 'Para los restaurantes de Quebec. Se tocan los artículos, el cliente recibe su factura y la venta va a Revenu Québec. Todo funciona en un navegador: computadora, tableta o teléfono.',
    create: 'Crear una cuenta de prueba',
    signIn: 'Iniciar sesión',
    demo: { invite: 'Toque un artículo: se añade a la factura.', reset: 'Empezar de nuevo', note: 'Ejemplo: el restaurante y la venta son ficticios.', label: 'Factura de ejemplo', total: 'Total de la factura: {total}' },
    day: {
      title: 'Un día en el restaurante',
      rows: [
        { time: '10:30', title: 'El menú está listo', text: 'Pegue su lista desde una hoja de cálculo: cada artículo guarda su precio, su impuesto y su categoría. ¿Se acabó la sopa? Un toque la marca como agotada.', picture: 'menu', alt: 'Una lista de seis artículos pegada en la página Menú, y lo que la caja leyó.' },
        { time: '12:15', title: 'El almuerzo, en el mostrador', text: 'La factura se imprime, o sale en PDF por correo o mensaje de texto. Si el cliente paga en efectivo, la caja dice cuánto devolverle.', picture: 'comptant', alt: 'Pago en efectivo: 28,40 $ a pagar, 40 $ recibidos, 11,60 $ a devolver.' },
        { time: '18:30', title: 'La cena, en las mesas', text: 'Cada mesa tiene su cuenta, que se lleva en un teléfono. ¿Un postre más? La cuenta revisada reemplaza a la primera.', picture: 'table', alt: 'La cuenta de la mesa 4 en un teléfono, con el menú para tocar.' },
        { time: '20:10', title: 'Un plato vuelve a la cocina', text: 'Reembolse solo ese artículo o corrija toda la factura. Nada se borra: cada documento remite al otro.', picture: 'remboursement', alt: 'Una nota de crédito: un solo artículo marcado, 10,64 $ a reembolsar.' },
        { time: '22:45', title: 'El cierre', text: 'Cuente los billetes y las monedas. La caja dice la diferencia, lo que hay que depositar y lo que queda para mañana.', picture: 'fermeture', alt: 'El cajón contado billete por billete, con el total y lo que hay que depositar.' },
      ],
    },
    certification: {
      title: 'Cómo va la certificación',
      text: 'Un restaurante sujeto a la facturación obligatoria debe hacer sus facturas con un sistema certificado por Revenu Québec. Takatak MEV todavía no lo está.',
      steps: [
        { done: true, text: 'La caja funciona de principio a fin con un simulador.' },
        { done: false, text: 'Las pruebas en el entorno de Revenu Québec.' },
        { done: false, text: 'La certificación.' },
      ],
      done: 'Hecho',
      next: 'Por venir',
      until: 'Mientras tanto, sus facturas reales deben salir de un sistema de la lista oficial:',
      list: 'sistemas certificados por Revenu Québec (en francés)',
    },
    questions: {
      title: 'Preguntas',
      items: [
        { q: '¿Puedo usarla ya?', a: 'Para probarla, sí. Para sus ventas reales, no: desde el 1 de junio de 2025 se exige un sistema certificado, y Takatak MEV todavía no lo está.' },
        { q: '¿Qué necesito?', a: 'Internet y un aparato con un navegador actualizado: computadora, tableta o teléfono. Para el papel, una impresora de recibos de 80 o 58 mm.' },
        { q: '¿Y si se corta Internet?', a: 'Si es Revenu Québec quien no responde, usted sigue vendiendo: la venta se guarda y se transmite dentro de las 48 horas permitidas. Si es su conexión, pase a otra red, por ejemplo la de un teléfono. Sin Internet, la caja no puede hacer facturas.' },
        { q: '¿Cuánto cuesta?', a: 'No se ha anunciado ningún precio. La cuenta de prueba no pide ningún pago.' },
        { q: '¿Quién ve mis ventas?', a: 'Su equipo, según el papel de cada persona. Este sitio no tiene publicidad ni herramientas de seguimiento.' },
      ],
      privacy: 'Política de confidencialidad',
    },
    last: { title: 'Pruebe un día completo', text: 'Una cuenta de prueba, ventas ficticias, ningún pago.' },
    footer: 'Takatak MEV es un producto de GROUPE TAKATAK, en Montreal, sin vínculo con Revenu Québec.',
  },
});
