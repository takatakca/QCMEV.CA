/**
 * Politique de confidentialité (Loi 25 du Québec — Loi sur la protection des renseignements personnels dans le secteur
 * privé), en français, en anglais et en espagnol, accessible sans connexion et liée depuis toutes les pages.
 * Le formulaire « Exercer mes droits » ne transmet rien au serveur : il prépare un courriel au responsable.
 * L'accès, la portabilité et la rectification du nom se font aussi en libre-service, une fois connecté : page Paramètres
 * (components/PrivacyRights.tsx, GET /api/privacy/export et PUT /api/privacy/me).
 */
import React, { useState } from 'react';
import Link from 'next/link';
import { Lang, useI18n } from '../lib/i18n';
import { PRIVACY_CONTACT_EMAIL, PRIVACY_OFFICER } from '../lib/site';

type Section = { h: string; p: (string | string[])[] };
type Rights = { title: string; intro: string; type: string; types: [string, string][]; name: string; details: string; send: string; subject: string };

const CONTENT: Record<Lang, { intro: string; sections: Section[]; rights: Rights }> = {
  fr: {
    intro: "Takatak MEV (qcmev.ca) est un système d'enregistrement des ventes pour les restaurants du Québec. Cette politique explique quels renseignements personnels nous recueillons, pourquoi, avec qui ils sont communiqués, combien de temps ils sont gardés et comment exercer vos droits.",
    sections: [
      { h: '1. Responsable de la protection des renseignements personnels', p: [
        `${PRIVACY_OFFICER} est la personne responsable de la protection des renseignements personnels. Pour toute question, demande ou plainte : ${PRIVACY_CONTACT_EMAIL}.`,
      ] },
      { h: '2. Renseignements recueillis', p: [[
        "Le compte : prénom, nom, nom d'utilisateur, mot de passe et, si vous en choisissez un, NIP (tous deux gardés seulement sous forme chiffrée irréversible). Si vous activez la vérification en deux étapes : sa clé, chiffrée, et l'empreinte de vos codes de secours ; votre numéro de téléphone n'est jamais demandé. Sur une tablette que le restaurant partage, la page de connexion montre le prénom des personnes qui ont un NIP.",
        "L'entreprise : nom, NEQ, numéros de TPS et de TVQ, adresse, téléphone et courriel fournis à l'inscription.",
        'Les appareils : nom, numéro de série, numéro de dossier et code d\'autorisation de Revenu Québec (chiffré), certificats.',
        'Les ventes : le contenu des factures que la loi oblige à transmettre au module d\'enregistrement des ventes (MEV-WEB) de Revenu Québec.',
        "Les clients d'un restaurant : le nom écrit sur une note de crédit, que Revenu Québec demande ; pour une facture envoyée par courriel ou message texte, seulement les quatre premiers caractères du courriel ou les quatre derniers chiffres du téléphone, que demande le rapport de Revenu Québec. L'adresse complète n'est pas gardée.",
        'Les fermetures de caisse : la personne qui a compté, l\'écart, et ce que chaque personne a vendu et reçu en pourboires.',
        "La caméra : elle ne s'ouvre que pour lire le code QR d'une facture, avec votre permission. Ses images restent dans votre appareil ; elles ne sont ni gardées, ni envoyées.",
        "Les données techniques : l'adresse IP sert un court instant, en mémoire, à limiter les tentatives de connexion.",
      ]] },
      { h: '3. Pourquoi', p: [
        "Ouvrir et protéger votre compte, émettre les certificats de vos appareils, enregistrer vos ventes, les transmettre à Revenu Québec comme l'exige la facturation obligatoire du secteur de la restauration, fermer la caisse à la fin du service, et montrer aux gérants ce que le restaurant a vendu, aussi par personne. Aucune autre fin, aucune vente ni location de renseignements, aucune publicité.",
      ] },
      { h: '4. Communication à des tiers', p: [[
        'Revenu Québec, pour les transactions et certificats exigés par la loi.',
        "Food Hub (ON2GO), seulement si vous reliez vous-même une cuisine dans Appareils.",
        "Notre hébergement (serveur et base de données PostgreSQL gérés par l'entreprise). Toute communication à l'extérieur du Québec est précédée d'une évaluation des facteurs relatifs à la vie privée, comme le prévoit la Loi 25.",
      ]] },
      { h: '5. Conservation', p: [
        "Les documents fiscaux (ventes, rapports) sont gardés pendant la durée exigée par les lois fiscales, puis détruits. Les autres renseignements du compte sont détruits ou anonymisés quand le compte est fermé, sauf si la loi nous oblige à les garder.",
      ] },
      { h: '6. Témoins et outils de suivi', p: [
        "Ce site n'utilise aucun témoin publicitaire ni outil de mesure d'audience. Il garde seulement, dans votre navigateur, ce qui est nécessaire : la session de connexion, une vente commencée et pas encore émise, ce qui reconnaît une tablette partagée, ou un appareil où vous ne voulez plus taper de code à la connexion, votre choix de langue, le fait d'avoir fermé le pop-up d'inscription, et une page de secours, la même pour tout le monde, pour quand la connexion coupe. Si un outil facultatif était ajouté un jour, il ne se chargerait qu'après votre consentement.",
      ] },
      { h: '7. Vos droits', p: [
        `Vous pouvez demander l'accès à vos renseignements, leur rectification, leur suppression (sous réserve des documents fiscaux que la loi oblige à garder), leur transfert dans un format structuré, et retirer votre consentement. Une fois connecté, la page Paramètres vous permet de télécharger vous-même vos renseignements dans un format structuré (JSON) et de corriger votre nom. Pour toute autre demande, écrivez au responsable : nous répondons dans les 30 jours. Vous pouvez aussi porter plainte à la Commission d'accès à l'information du Québec.`,
      ] },
      { h: '8. Incidents de confidentialité', p: [
        "Nous tenons un registre des incidents. Si un incident présente un risque de préjudice sérieux, nous avisons la Commission d'accès à l'information et les personnes concernées.",
      ] },
    ],
    rights: { title: 'Exercer mes droits', intro: `Ce formulaire prépare un courriel à ${PRIVACY_OFFICER} ; rien n'est envoyé tant que vous ne l'expédiez pas depuis votre messagerie.`,
      type: 'Ma demande', types: [['access', 'Accès à mes renseignements'], ['rectify', 'Rectification'], ['delete', 'Suppression'], ['withdraw', 'Retrait du consentement'], ['port', 'Transfert de mes renseignements']],
      name: "Nom de l'entreprise ou nom d'utilisateur", details: 'Précisions (facultatif)', send: 'Préparer le courriel', subject: 'Demande Loi 25 — Takatak MEV' },
  },
  en: {
    intro: 'Takatak MEV (qcmev.ca) is a sales recording system for Québec restaurants. This policy explains which personal information we collect, why, who it is shared with, how long it is kept and how to exercise your rights under Québec\'s Law 25.',
    sections: [
      { h: '1. Person in charge of personal information', p: [
        `${PRIVACY_OFFICER} is the person in charge of the protection of personal information. For any question, request or complaint: ${PRIVACY_CONTACT_EMAIL}.`,
      ] },
      { h: '2. Information collected', p: [[
        'Account: first name, last name, username, password and, if you choose one, PIN (both kept only as irreversible hashes). If you turn on two-step sign-in: its key, encrypted, and fingerprints of your recovery codes; your phone number is never asked for. On a tablet that the restaurant shares, the sign-in page shows the first names of the people who have a PIN.',
        'Business: name, NEQ, GST and QST numbers, address, phone and email given at sign-up.',
        'Devices: name, serial number, Revenu Québec file number and authorization code (encrypted), certificates.',
        "Sales: the invoice content the law requires to be sent to Revenu Québec's sales recording module (MEV-WEB).",
        "A restaurant's customers: the name written on a credit note, which Revenu Québec asks for; for an invoice sent by email or text message, only the first four characters of the email address or the last four digits of the phone number, which Revenu Québec's report asks for. The full address is not kept.",
        'Register closings: the person who counted, the difference, and what each person sold and received in tips.',
        'The camera: it only opens to read the QR code of an invoice, with your permission. Its pictures stay in your device; they are neither kept nor sent.',
        'Technical data: the IP address is used briefly, in memory, to limit sign-in attempts.',
      ]] },
      { h: '3. Why', p: [
        "To open and protect your account, issue your devices' certificates, record your sales, send them to Revenu Québec as mandatory billing in the restaurant sector requires, close the register at the end of a shift, and show managers what the restaurant sold, also by person. No other purpose, no sale or rental of information, no advertising.",
      ] },
      { h: '4. Sharing', p: [[
        'Revenu Québec, for the transactions and certificates the law requires.',
        'Food Hub (ON2GO), only if you link a kitchen yourself under Devices.',
        'Our hosting (server and PostgreSQL database run by the business). Any transfer outside Québec is preceded by a privacy impact assessment, as Law 25 requires.',
      ]] },
      { h: '5. Retention', p: [
        'Tax records (sales, reports) are kept for the period tax laws require, then destroyed. Other account information is destroyed or anonymized when the account is closed, unless the law requires us to keep it.',
      ] },
      { h: '6. Cookies and tracking', p: [
        'This site uses no advertising cookie and no audience measurement tool. It only keeps, in your browser, what is necessary: the sign-in session, a sale that was started and not issued yet, what identifies a shared tablet, or a device on which you do not want to enter a code when you sign in, your language choice, whether you closed the sign-up pop-up, and a fallback page, the same for everyone, for when the connection is cut. If an optional tool were ever added, it would only load after your consent.',
      ] },
      { h: '7. Your rights', p: [
        'You may request access to your information, its correction, its deletion (subject to tax records the law requires us to keep), its transfer in a structured format, and withdraw your consent. Once signed in, the Settings page lets you download your information yourself in a structured format (JSON) and correct your name. For any other request, write to the person in charge: we answer within 30 days. You may also complain to the Commission d\'accès à l\'information du Québec.',
      ] },
      { h: '8. Confidentiality incidents', p: [
        'We keep a register of incidents. If an incident presents a risk of serious injury, we notify the Commission d\'accès à l\'information and the people concerned.',
      ] },
    ],
    rights: { title: 'Exercise my rights', intro: `This form prepares an email to ${PRIVACY_OFFICER}; nothing is sent until you send it from your own mail app.`,
      type: 'My request', types: [['access', 'Access to my information'], ['rectify', 'Correction'], ['delete', 'Deletion'], ['withdraw', 'Withdrawal of consent'], ['port', 'Transfer of my information']],
      name: 'Business name or username', details: 'Details (optional)', send: 'Prepare the email', subject: 'Law 25 request — Takatak MEV' },
  },
  es: {
    intro: 'Takatak MEV (qcmev.ca) es un sistema de registro de ventas para restaurantes de Quebec. Esta política explica qué datos personales recopilamos, por qué, con quién se comparten, cuánto tiempo se conservan y cómo ejercer sus derechos según la Ley 25 de Quebec.',
    sections: [
      { h: '1. Responsable de la protección de datos personales', p: [
        `${PRIVACY_OFFICER} es la persona responsable de la protección de los datos personales. Para cualquier pregunta, solicitud o queja: ${PRIVACY_CONTACT_EMAIL}.`,
      ] },
      { h: '2. Datos recopilados', p: [[
        'Cuenta: nombre, apellido, nombre de usuario, contraseña y, si elige uno, PIN (ambos conservados solo como hash irreversible). Si activa la verificación en dos pasos: su clave, cifrada, y la huella de sus códigos de recuperación; nunca se le pide su número de teléfono. En una tableta que el restaurante comparte, la página de inicio de sesión muestra el nombre de las personas que tienen un PIN.',
        'Empresa: nombre, NEQ, números de TPS y TVQ, dirección, teléfono y correo indicados al registrarse.',
        'Dispositivos: nombre, número de serie, número de expediente y código de autorización de Revenu Québec (cifrado), certificados.',
        'Ventas: el contenido de las facturas que la ley obliga a transmitir al módulo de registro de ventas (MEV-WEB) de Revenu Québec.',
        'Los clientes de un restaurante: el nombre escrito en una nota de crédito, que pide Revenu Québec; para una factura enviada por correo o mensaje de texto, solo los cuatro primeros caracteres del correo o las cuatro últimas cifras del teléfono, que pide el informe de Revenu Québec. La dirección completa no se conserva.',
        'Cierres de caja: la persona que contó, la diferencia, y lo que cada persona vendió y recibió en propinas.',
        'La cámara: solo se abre para leer el código QR de una factura, con su permiso. Sus imágenes se quedan en su dispositivo; no se guardan ni se envían.',
        'Datos técnicos: la dirección IP se usa un breve instante, en memoria, para limitar los intentos de inicio de sesión.',
      ]] },
      { h: '3. Para qué', p: [
        'Abrir y proteger su cuenta, emitir los certificados de sus dispositivos, registrar sus ventas, transmitirlas a Revenu Québec como lo exige la facturación obligatoria del sector de la restauración, cerrar la caja al final del servicio y mostrar a los gerentes lo que vendió el restaurante, también por persona. Ningún otro fin, ninguna venta ni alquiler de datos, ninguna publicidad.',
      ] },
      { h: '4. Comunicación a terceros', p: [[
        'Revenu Québec, para las transacciones y certificados que exige la ley.',
        'Food Hub (ON2GO), solo si usted mismo vincula una cocina en Dispositivos.',
        'Nuestro alojamiento (servidor y base de datos PostgreSQL gestionados por la empresa). Toda comunicación fuera de Quebec va precedida de una evaluación de impacto sobre la privacidad, como lo exige la Ley 25.',
      ]] },
      { h: '5. Conservación', p: [
        'Los documentos fiscales (ventas, informes) se conservan durante el plazo que exigen las leyes fiscales y luego se destruyen. Los demás datos de la cuenta se destruyen o anonimizan al cerrar la cuenta, salvo que la ley obligue a conservarlos.',
      ] },
      { h: '6. Cookies y seguimiento', p: [
        'Este sitio no usa cookies publicitarias ni herramientas de medición de audiencia. Solo guarda en su navegador lo necesario: la sesión, una venta empezada y aún no emitida, lo que identifica una tableta compartida, o un dispositivo en el que no quiere volver a escribir un código al iniciar sesión, su idioma, si cerró la ventana de registro y una página de emergencia, igual para todos, para cuando se corta la conexión. Si algún día se añadiera una herramienta opcional, solo se cargaría tras su consentimiento.',
      ] },
      { h: '7. Sus derechos', p: [
        'Puede solicitar el acceso a sus datos, su rectificación, su supresión (salvo los documentos fiscales que la ley obliga a conservar), su transferencia en un formato estructurado, y retirar su consentimiento. Una vez conectado, la página Configuración le permite descargar usted mismo sus datos en un formato estructurado (JSON) y corregir su nombre. Para cualquier otra solicitud, escriba al responsable: respondemos en un plazo de 30 días. También puede presentar una queja ante la Commission d\'accès à l\'information du Québec.',
      ] },
      { h: '8. Incidentes de confidencialidad', p: [
        'Llevamos un registro de incidentes. Si un incidente presenta un riesgo de perjuicio grave, avisamos a la Commission d\'accès à l\'information y a las personas afectadas.',
      ] },
    ],
    rights: { title: 'Ejercer mis derechos', intro: `Este formulario prepara un correo a ${PRIVACY_OFFICER}; no se envía nada hasta que usted lo envíe desde su propio correo.`,
      type: 'Mi solicitud', types: [['access', 'Acceso a mis datos'], ['rectify', 'Rectificación'], ['delete', 'Supresión'], ['withdraw', 'Retiro del consentimiento'], ['port', 'Transferencia de mis datos']],
      name: 'Nombre de la empresa o nombre de usuario', details: 'Detalles (opcional)', send: 'Preparar el correo', subject: 'Solicitud Ley 25 — Takatak MEV' },
  },
};

export default function PrivacyPage() {
  const { lang, t } = useI18n();
  const c = CONTENT[lang];
  const [kind, setKind] = useState('access');
  const [who, setWho] = useState('');
  const [details, setDetails] = useState('');

  const label = c.rights.types.find(([k]) => k === kind)?.[1] ?? kind;
  const mailto = `mailto:${PRIVACY_CONTACT_EMAIL}?subject=${encodeURIComponent(`${c.rights.subject} — ${label}`)}`
    + `&body=${encodeURIComponent(`${c.rights.type} : ${label}\n${c.rights.name} : ${who}\n\n${details}`)}`;
  const field = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500';

  return (
    <div className="min-h-screen bg-gray-50 px-4 pt-8 pb-24">
      <article className="mx-auto max-w-3xl rounded-2xl bg-white p-6 shadow-sm sm:p-10">
        <Link href="/login" className="text-sm text-brand-700 hover:underline">← {t('privacy.back')}</Link>
        <h1 className="mt-4 text-2xl font-bold text-brand-900">{t('privacy.title')}</h1>
        <p className="mt-1 text-xs text-gray-600">{t('privacy.updated')}</p>
        <p className="mt-4 text-sm text-gray-700">{c.intro}</p>

        {c.sections.map((s) => (
          <section key={s.h} className="mt-6">
            <h2 className="text-base font-semibold text-gray-900">{s.h}</h2>
            {s.p.map((p, i) => Array.isArray(p)
              ? <ul key={i} className="mt-2 list-disc space-y-1 pl-5 text-sm text-gray-700">{p.map((li) => <li key={li}>{li}</li>)}</ul>
              : <p key={i} className="mt-2 text-sm text-gray-700">{p}</p>)}
          </section>
        ))}

        <section className="mt-8 rounded-xl border border-gray-200 bg-gray-50 p-5" aria-labelledby="rights-title">
          <h2 id="rights-title" className="text-base font-semibold text-gray-900">{c.rights.title}</h2>
          <p className="mt-1 text-xs text-gray-500">{c.rights.intro}</p>
          <div className="mt-4 grid gap-3">
            <div>
              <label htmlFor="rights-type" className="mb-1 block text-sm font-medium text-gray-700">{c.rights.type}</label>
              <select id="rights-type" value={kind} onChange={(e) => setKind(e.target.value)} className={field}>
                {c.rights.types.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="rights-who" className="mb-1 block text-sm font-medium text-gray-700">{c.rights.name}</label>
              <input id="rights-who" value={who} onChange={(e) => setWho(e.target.value)} maxLength={200} className={field} />
            </div>
            <div>
              <label htmlFor="rights-details" className="mb-1 block text-sm font-medium text-gray-700">{c.rights.details}</label>
              <textarea id="rights-details" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} rows={3} className={field} />
            </div>
            <a href={mailto} className="btn-primary text-center" data-testid="rights-mailto">{c.rights.send}</a>
          </div>
        </section>
      </article>
    </div>
  );
}
