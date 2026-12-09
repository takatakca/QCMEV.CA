# Analyse concurrentielle — QCMEV / Clover MEV Web
Date de vérification initiale : 2026-12-06
Revalidation de la fiche officielle : 2026-12-09
Auteur : Taktak

## Portée et source faisant autorité

Concurrent direct retenu : **Clover MEV Web**, conçu par **15535743 Canada inc.**

Source principale : fiche officielle de Revenu Québec, « Systèmes d'enregistrement des ventes certifiés conçus pour communiquer avec le MEV-WEB — Secteur de la restauration » :
https://www.revenuquebec.ca/fr/partenaires/produits-autorises/systemes-denregistrement-des-ventes-certifies/sev-compatibles-avec-le-mev-web-restauration/

La ligne Clover MEV Web a été relue le 2026-12-09. Elle indique notamment : Android, impression papier, comptoir, tables, numéro de table, nombre de clients, client parti sans payer, pourboire, livraison par l'exploitant, commande par plateforme numérique, scan QR, factures hors ligne, rapport utilisateur, duplicata, reçu de fermeture, note de crédit, reproduction de facture, transfert/répartition/regroupement d'items et factures, modes bar/restaurant/camion de restauration, plusieurs appareils et employés. Les modes de paiement listés sont argent comptant, autre, carte de crédit et carte de débit.

La fiche publique ne liste pas, pour cette ligne Clover, le montant dû, les paiements par versements, les frais de service, la taxe supplémentaire, l'impression électronique, les certificats-cadeaux, le paiement mixte, le coupon ou le programme de fidélisation. « Non listé » signifie seulement absent de cette ligne de caractéristiques certifiées, pas nécessairement absent de toute offre commerciale du fournisseur.

La page précise que le restaurateur doit confirmer auprès du concepteur qu'un SEV répond à ses besoins et que les listes peuvent ne pas être exhaustives. Cette comparaison porte sur les caractéristiques déclarées dans la fiche officielle, non sur le prix, l'expérience utilisateur, les fonctions non déclarées ou la qualité réelle. Aucun prix n'est inventé.

## Comparaison corrigée — fiche officielle contre CERTIFICATION.md

| Domaine | QCMEV selon CERTIFICATION.md | Clover MEV Web selon la fiche RQ revalidée le 2026-12-09 | Lecture honnête |
|---|---|---|---|
| Certification MEV-WEB | Non certifié | Répertorié comme certifié | Écart P0 absolu : QCMEV ne peut pas être commercialisé comme SEV fiscal certifié |
| Service au comptoir | Construit (simulateur) | Listé | Parité déclarée, QCMEV non validé officiellement |
| Tables, numéro de table, nombre de clients | Partiel : champs envoyés, workflow de salle absent | Listés | Écart fonctionnel QCMEV P1 |
| Livraison exploitant et plateforme numérique | Construits dans le contrat Food Hub | Listés | Parité déclarée; validation réglementaire QCMEV manquante |
| Scan QR | Non construit | Listé | Écart QCMEV P1 |
| Transfert, répartition, regroupement d'items/factures | Non construit | Listé | Écart QCMEV P1 |
| Client parti sans payer | Partiel : champ / code prévu, workflow absent | Listé | Écart QCMEV P1 |
| Annulation de transaction | Partiel : note de crédit complète; workflow ANN absent | Listé | Écart QCMEV P1 |
| Montant dû et paiements par versements | Non construits | Non listés sur la ligne Clover consultée | Lacune produit QCMEV, mais pas un écart concurrentiel démontré |
| Taxe supplémentaire | Non construite | Non listée sur la ligne Clover consultée | Ne pas présenter comme un avantage actuel de Clover; lacune de conformité potentielle à clarifier via SW-73 |
| Pourboire | Construit selon CERTIFICATION.md | Listé | Parité déclarée; test officiel QCMEV manquant |
| Frais de service | Construit selon CERTIFICATION.md | Non listé sur la ligne Clover consultée | Différenciateur potentiel QCMEV, sous réserve de validation officielle |
| Bar et camion de restauration | Non construits (pas de workflow) | Listés | Écart QCMEV P2 |
| Plusieurs appareils / employés | Construits selon la matrice interne | Listés | Parité déclarée; QCMEV non validé DEV/ESSAI |
| Mode hors ligne | Construit contre simulateur | Listé | Parité simulée, pas encore prouvée officiellement pour QCMEV |
| Impression électronique | Construite selon CERTIFICATION.md | Papier listé seulement | Différenciateur potentiel QCMEV, à confirmer dans la portée de certification |
| Certificat-cadeau / paiement mixte | Construits selon CERTIFICATION.md | Non listés sur la ligne Clover consultée | Différenciateur potentiel, sous réserve de confirmation SW-73 et tests |
| Android | Pas de client Android physique certifié par Revenu Québec | Listé | Écart de support matériel/plateforme à clarifier pour QCMEV; le dashboard navigateur ne prouve pas la parité Clover |

## Corrections par rapport à la version du 6 décembre

La première version de cette analyse attribuait à tort à Clover MEV Web l'absence de certaines fonctions et lui attribuait des fonctions qui ne figurent pas sur sa ligne officielle. Après relecture de la ligne Clover MEV Web (2026-12-09) :
- Clover liste déjà les tables, le numéro de table, le nombre de clients, le scan QR et le transfert/répartition/regroupement d'items et de factures. Ces points sont donc de vrais écarts fonctionnels QCMEV, et non des avantages futurs QCMEV.
- Clover liste déjà les profils Bar et Camion de restauration. QCMEV ne les a pas construits.
- Clover liste le pourboire, contrairement à la première version. Les frais de service, eux, ne sont pas listés.
- Clover ne liste pas le montant dû ni les paiements par versements sur cette ligne; QCMEV ne doit pas les présenter comme un avantage concurrentiel perdu.
- La taxe supplémentaire n'est pas listée sur la ligne Clover consultée; la lacune QCMEV demeure une question de spécification/certification, pas une preuve de supériorité de Clover.

## Plan d'écart — ordre d'exécution recommandé

### P0 — certification avant mise en production fiscale
1. Finaliser le dossier SW-10 (signature/adoption et transmission sécurisée autorisée); conserver accusé et référence.
2. Obtenir SW-73, SW-73.A, SW-73.B, SW-73.D et les cas SW-77 personnalisés.
3. Réconcilier chaque élément de SPEC_GAPS avec les documents officiels; ne pas deviner les champs, codes ou formats.
4. Obtenir les accès et identifiants officiels DEV/ESSAI; exécuter les essais requis.
5. Obtenir la décision et le numéro de certification officiels.
6. Provisionner et tester le vrai Google Cloud KMS HSM, les permissions minimales et la non-exportabilité.
7. Prouver sauvegarde/restauration, déploiement, DNS/HTTPS et parcours sur appareil Clover physique, uniquement après les autorisations appropriées.

### P1 — parité à développer après réception des spécifications
- Workflow de salle : tables, numéro de table, couverts, additions temporaires et clôture.
- Scan QR : lecture, validation, erreurs et traçabilité; jamais accepter un QR non authentifié.
- Transfert, séparation et regroupement d'items/factures avec journal d'audit et références immuables.
- Annulation et client parti sans payer : parcours, corrections, idempotence et reçus conformes.
- Compléter les écarts du rapport utilisateur et du cycle de vie certificat à partir des documents SW-73.

### P2 — différenciation et expansion
- Profils Bar et camion de restauration.
- Expérience électronique de facture, seulement si la portée de certification l'autorise.
- Cartes-cadeaux, paiement mixte, rapprochement comptable et traçabilité.
- Tableau de bord multi-emplacements et supervision de santé des appareils/queues.
- Intégration native Food Hub/Clover et onboarding autonome déjà construits, à activer après approbations et raccordements.

## Garde-fous

- Ne pas copier le code, les textes, les visuels ou les actifs du concurrent.
- Ne jamais déclarer une fonctionnalité certifiée sur la seule base d'un test interne.
- Ne pas inventer les formats MEV-WEB; toute fonction fiscale nouvelle attend les documents officiels.
- Aucun déploiement fiscal PROD avant certification et exigences HSM.
- PostgreSQL auto-hébergé sur Coolify; MongoDB interdit.
- SMTP seulement pour les courriels.
- Aucun achat ou envoi externe sans accord explicite pour l'item concerné.
- Secrets, certificats et données fiscales identifiantes hors du dépôt public.

## Conclusion

Clover MEV Web conserve l'avantage décisif d'être déjà inscrit comme SEV certifié par Revenu Québec. La fiche officielle confirme aussi une couverture fonctionnelle plus avancée pour les tables, QR, transferts d'items/factures, bar et camion de restauration. La priorité QCMEV reste d'obtenir sa certification, puis de combler ces écarts sur la base des spécifications officielles. Les intégrations Food Hub/Clover, l'onboarding autonome et les options électroniques sont des différenciateurs potentiels, pas des substituts à la certification.

— Taktak
