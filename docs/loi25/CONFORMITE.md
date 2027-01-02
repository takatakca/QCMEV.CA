# QCMEV.CA — conformité Loi 25 : état, preuves, reste

Rédigé le 2026-12-31. Signé : Claude (cloud, Fable 5.2), pour Taktak. Ce fichier dit ce que le **code** fait et ce qui
reste à l'entreprise. Ce n'est pas un avis juridique : le responsable (Pierre Lévesque) ou un conseiller valide. Rien ici
ne touche la conformité fiscale (MEV-WEB, SW-73, SW-77), qui reste dans `READINESS.md` et `SPEC_GAPS.md`.

Loi visée : Loi sur la protection des renseignements personnels dans le secteur privé (RLRQ, c. P-39.1), modifiée par
la Loi 25.

| Obligation | État | Où et preuve |
|---|---|---|
| Responsable nommé, titre et moyen de le joindre publiés | Fait | `/confidentialite` § 1 (FR/EN/ES) ; `verify-live` « privacy policy (Loi 25) » ; Chromium |
| Politique en termes simples, accessible sans connexion, liée de chaque page | Fait | `frontend/src/pages/confidentialite.tsx` ; Chromium (`check-site.mjs`) |
| Information à la collecte (fins, droits) sur le formulaire d'inscription | Fait | `reg.notice` sur `/register` ; Chromium |
| Aucun témoin de suivi, aucune requête vers un tiers | Fait | Chromium « no request to any third party » |
| **Accès et portabilité en format structuré (art. 27)** | **Fait le 2026-12-31** | `GET /api/privacy/export` (JSON), bouton dans Paramètres ; `backend/test/privacy.spec.ts` ; Chromium « Loi 25: … » |
| **Rectification (art. 28)** : son propre prénom et nom | **Fait le 2026-12-31** | `PUT /api/privacy/me` ; mêmes tests. Coordonnées de l'entreprise : `PUT /api/operators/me` (gérant) |
| Journal des accès et corrections | Fait | Piste d'audit, entrées `PrivacyExport` / `PrivacyRectification`, sans les valeurs corrigées |
| Secrets jamais exportés (mot de passe, clés, codes, NEQ, TPS, TVQ, dossier) | Fait | Test « never exports a secret or an identity value » ; Chromium |
| Suppression, retrait du consentement, autres demandes | Par demande au responsable (30 jours) | Formulaire « Exercer mes droits » de `/confidentialite`. Pas de suppression en libre-service : les documents fiscaux doivent être gardés |
| Registre des incidents de confidentialité | **Modèle fourni, à tenir par le responsable** | `docs/loi25/REGISTRE-INCIDENTS.md` (aucun incident consigné à ce jour dans les notes du projet) |
| Évaluation des facteurs relatifs à la vie privée avant toute communication hors Québec | **À faire par l'entreprise** | Dépend de l'emplacement du serveur Coolify, que les notes ne donnent pas |
| Courriel du responsable confirmé | **À confirmer par Matt** | Par défaut `takatak.ca@gmail.com` ; `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` (`docs/TASK_QUEUE.md` A-7) |
| Durée de conservation chiffrée des renseignements non fiscaux, et destruction à la fermeture d'un compte | **Outil fait le 2027-01-01 ; durées à décider par l'entreprise** | Fermeture, journal lisible et `npm run retention` : `docs/FERMETURE-ET-CONSERVATION.md`. Aucune durée par défaut : rien n'est effacé sans la réponse de Matt (Q-5, Q-6) |

## Ce que l'export contient

- Pour tout le monde : son compte (nom d'utilisateur, prénom, nom, rôle, nom d'utilisateur MEV, dates), ses propres
  entrées du journal (1 000 plus récentes), le nombre de ventes faites sous ce compte.
- Pour un gérant ou un administrateur, en plus : les coordonnées de l'entreprise données à l'inscription, les comptes
  du personnel et les appareils **de son propre exploitant**.
- Jamais : mot de passe, clés privées, code d'autorisation, numéro de dossier, NEQ, numéros de TPS et de TVQ, contenu
  des factures (documents fiscaux : pages Transactions et Rapports), données d'un autre exploitant.

## Limites connues

- La rectification en libre-service ne touche pas le nom d'utilisateur transmis au MEV-WEB (`mevUserName`) : il suit
  les règles UTL de Revenu Québec.
- Aucun nouveau type d'événement d'audit n'a été créé (pas de migration) : les deux gestes sont des entrées
  `SETTINGS_CHANGED` reconnaissables à leur `entityType`.
- `scripts/verify-live.mjs` n'est pas modifié (réservation « déploiement » d'une autre session le 2026-12-31). Ajout
  possible ensuite : `GET /api/privacy/export` sans session doit répondre 401.
