# Inventaire des renseignements personnels — QCMEV.CA

2027-01-01 — Claude (cloud, Fable 5.2), pour Taktak. Tiré du code à `main` = `87b6364` (`backend/prisma/schema.prisma`,
`backend/src`). Un renseignement personnel concerne une personne physique et permet de l'identifier. Les données d'une
entreprise n'en sont pas, sauf si l'entreprise est une personne (travailleur autonome) : on les traite alors de même.

| Renseignement | Table | Fin | Qui y accède | Sort du système ? |
|---|---|---|---|---|
| Prénom, nom, nom d'utilisateur, rôle du personnel | `SEVUser` | Compte, attribution des ventes | La personne ; gérant et admin du même exploitant | Le nom d'utilisateur MEV va à Revenu Québec (exigence fiscale) |
| Mot de passe | `SEVUser.passwordHash` | Connexion | Personne (hachage irréversible, jamais retourné) | Non |
| Vérification en deux étapes, si la personne l'active | `SEVUser.twoStepSecretEnc` (clé, chiffrée), `recoveryCodes` (empreintes), `twoStepSince` | Connexion | Personne (montrés une fois, à la personne seulement) | Non |
| Dernière connexion, dates du compte | `SEVUser` | Sécurité | Comme le compte | Non |
| Nom, adresse, téléphone, courriel de l'entreprise | `Operator` | Compte, mentions de la facture | Gérant et admin | L'adresse figure sur les factures |
| NEQ, numéros de TPS et de TVQ | `Operator` | Exigence fiscale | Jamais retournés par l'API | Revenu Québec |
| Numéro de dossier, code d'autorisation (chiffré), clés privées (chiffrées) | `Device`, `Certificate` | Certificats de Revenu Québec | Jamais retournés | Revenu Québec |
| Journal d'audit : qui a fait quoi, quand (des identifiants, jamais un nom) | `AuditLog` | Sécurité, preuve | Gérant et admin (page « Journal d'activité ») ; chacun voit le sien dans son export | Non |
| Adresse IP | `AuditLog.ipAddress` existe, **aucun code ne l'écrit** ; la limite de débit l'utilise en mémoire | Protection contre les abus | Personne | Non |
| Ventes (articles, montants, table, mode de paiement ; pour un contrat, le numéro de la convention, la date et le nombre de personnes : le site dit qu'aucun nom n'est nécessaire) | `Transaction` et tables liées | Exigence fiscale | Personnel de l'exploitant | Revenu Québec |
| Client d'une facture électronique : 4 premiers caractères du courriel, ou 4 derniers chiffres du téléphone (ajout du 2027-01-01) | `Transaction.sentTo` | Rapport de l'utilisateur, demandé par Revenu Québec | Personnel de l'exploitant | Affiché sur ce rapport ; pas transmis au MEV-WEB |
| Nom du client sur une note de crédit, quand il est donné (ajout du 2027-01-01) | `Transaction.creditedTo` | Demandé sur la note de crédit par Revenu Québec | Personnel de l'exploitant | Écrit sur la note de crédit ; pas transmis au MEV-WEB |
| Ventes, pourboires et remboursements de chaque personne, dans le rapport des ventes : calculés à la demande à partir des ventes, rien de plus n'est gardé (ajout du 2027-01-02) | aucun | Gestion du restaurant | Gérant et admin | Non |
| Fermetures de caisse : qui a compté, l'écart, ce que chaque personne a vendu et reçu en pourboires (des identifiants, jamais un nom) (ajout du 2027-01-02) | `RegisterClosing` | Gestion de la caisse de l'entreprise | Gérant et admin ; chacun voit les siennes, aussi dans son export | Non |
| Requêtes et réponses MEV-WEB | `MevRequestLog` | Preuve de transmission | Gérant et admin | Déjà transmis à Revenu Québec |

## Ce que le système ne recueille pas

- Aucune carte d'un **client** du restaurant, et son nom seulement sur une note de crédit. Le courriel ou le téléphone à qui part une facture électronique est
  masqué dès sa réception : il n'est écrit nulle part en entier, ni dans la base, ni dans le journal.
- Aucun témoin de suivi, aucune mesure d'audience, aucune requête vers un tiers (contrôle Chromium).
- Aucun courriel envoyé par le système.
- Aucune décision automatisée, aucun profilage, aucune biométrie, aucun renseignement sensible.

## Points à surveiller

1. La colonne `AuditLog.ipAddress` est vide aujourd'hui. Si un code l'écrit un jour, la politique (§ 2) doit changer d'abord.
2. `Transaction.requestJson` garde la requête fiscale complète : y ajouter un champ client en ferait un renseignement
   personnel.
3. Un compte fermé est gardé jusqu'à ce que Matt fixe la durée : voir `CONSERVATION.md`.
