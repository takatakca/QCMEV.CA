# Analyse concurrentielle — QCMEV / Clover MEV Web
Date de vérification : 2026-12-06
Auteur : Taktak

## Portée et source faisant autorité

Concurrent direct retenu : **Clover MEV Web**, conçu par **15535743 Canada inc.**

La fiche officielle de Revenu Québec le présente dans la liste des SEV commerciaux certifiés conçus pour communiquer avec le MEV-WEB — secteur de la restauration. La ligne officielle indique notamment Android, papier, service au comptoir et aux tables, livraison par l'exploitant, commandes par plateforme numérique, QR, mode hors ligne, plusieurs appareils et employés, et taxe supplémentaire.

Source officielle vérifiée le 2026-12-06 :
- https://www.revenuquebec.ca/fr/partenaires/produits-autorises/systemes-denregistrement-des-ventes-certifies/sev-compatibles-avec-le-mev-web-restauration/
- Ligne « Clover MEV Web » / concepteur « 15535743 Canada inc. »

La page de Revenu Québec précise que le restaurateur doit confirmer auprès du concepteur qu'un SEV répond à ses besoins. Cette analyse compare les caractéristiques déclarées sur la fiche officielle, pas la qualité réelle, le prix, l'expérience utilisateur ou la disponibilité commerciale du concurrent. Aucun prix n'a été inventé.

## Comparaison fondée sur les fiches

| Domaine | QCMEV selon le code et CERTIFICATION.md | Clover MEV Web selon la fiche officielle | Écart / décision |
|---|---|---|---|
| MEV-WEB certifié | Non certifié | Répertorié comme certifié | Bloquant réglementaire absolu pour QCMEV |
| Comptoir | Construit | Certifié | Parité fonctionnelle déclarée, validation officielle QCMEV manquante |
| Tables / numéro de table / nombre de clients | Partiel : champs transmis, workflow tableau incomplet | Fonctionnalités listées | Priorité P1 : workflow de salle complet |
| Livraison exploitant | Construit | Listée | Conserver la parité |
| Commande plateforme numérique | Construite dans le contrat Food Hub | Listée | Conserver la parité |
| QR : numérisation | Non construit | Listée | Priorité P1 : lecture/validation QR côté flux autorisé |
| Transfert, séparation et regroupement d'items/factures | Non construit | Listé | Priorité P1 : opérations de salle et factures liées |
| Montant dû et paiements par versements | Non construits | « Déterminer le montant dû » et « Gérer les paiements par versements » listés | Priorité P1 : solde dû, échéancier et rapprochement sans double facturation |
| Taxe supplémentaire | Non construite | Taxe supplémentaire et facture correspondante listées | Priorité P1 : moteur fiscal multi-taux, seulement après spécification officielle |
| Bar / camion de restauration | Non construits | Bar et camion de restauration listés | Priorité P2 : profils d'établissement et parcours dédiés |
| Plusieurs appareils et employés | Construits selon la matrice interne | Listés | Maintenir la parité |
| Mode hors ligne | Construit contre le simulateur | Listé | QCMEV doit encore être validé par RQ |
| Facture électronique | Prévue dans le code / matrice interne | La fiche officielle de ce produit liste papier | Différenciateur potentiel QCMEV, à ne pas commercialiser avant certification applicable |
| Cartes-cadeaux, paiement mixte | Codes présents dans QCMEV | Non listés dans la fiche consultée pour Clover MEV Web | Différenciateur potentiel, à confirmer dans la portée certifiée et les règles SW-73 |
| Pourboire et frais de service | Construits selon la matrice interne | Non listés sur la ligne consultée | Différenciateur potentiel; vérifier l'équivalence réglementaire avant toute revendication |

« Non listé » signifie seulement absent de la ligne de fonctionnalités certifiées consultée; cela ne prouve pas que l'éditeur n'offre aucune fonction annexe.

## Plan d'écart — ordre d'exécution recommandé

### P0 — condition de mise en production, avant toute nouvelle fonction
1. Faire parvenir le dossier SW-10 selon le canal officiel; consigner réception et référence.
2. Obtenir SW-73, SW-73.A, SW-73.B, SW-73.D et les cas SW-77 personnalisés.
3. Fermer les écarts SPEC documentés à partir des documents officiels, sans deviner les champs, codes ou formats.
4. Obtenir l'accès et les identifiants officiels DEV/ESSAI; exécuter les validations officielles exigées.
5. Obtenir la décision de certification et le numéro applicable.
6. Déployer le vrai Google Cloud KMS HSM, confirmer les clés non exportables, sauvegarde/restauration et cible de production.
7. Valider le parcours complet avec un appareil Clover physique et un reçu/QR/accusé autorisés.

Aucun raccourci vers PROD. Le code actuel refuse déjà PROD sans numéro de certification et garde HSM comme exigence.

### P1 — parité de fonctions à développer après réception des spécifications
- Workflow de salle : tables, couverts, additions temporaires et clôture.
- Scanner QR : lecture, validation, traitement d'erreur et traçabilité; ne jamais accepter un QR non authentifié.
- Transfert, séparation et regroupement d'items/factures avec journal d'audit et références immuables.
- Montant dû et versements : solde exact en cents, paiements rapprochés, idempotence, reçus correctifs et prévention du double débit.
- Taxe supplémentaire : règles configurables par autorité, arrondis exacts et conservation de la provenance fiscale.

### P2 — différenciation commerciale
- Profils Bar et camion de restauration.
- Expérience de reçu électronique, sous réserve de certification et des exigences applicables.
- Cartes-cadeaux et paiement mixte, avec rapprochement comptable et traçabilité.
- Tableau de bord multi-emplacements et supervision de la santé des appareils/queues.
- Parcours d'intégration Food Hub/Clover et onboarding autonome déjà construits, à activer uniquement après les approbations et raccordements nécessaires.

## Garde-fous d'implémentation

- Ne pas copier le code, les textes, les visuels ou les actifs du concurrent.
- Ne jamais déclarer une fonctionnalité certifiée sur la seule base d'un test interne.
- Ne pas inventer les formats MEV-WEB : toute fonction fiscale nouvelle attend les spécifications et cas officiels.
- Pas de mise en production fiscale avant certification.
- PostgreSQL auto-hébergé sur Coolify; MongoDB interdit.
- SMTP seulement pour le courriel.
- Aucun achat, abonnement ou envoi externe sans accord explicite de Matt pour l'item concerné.
- Ne jamais supprimer, expirer, révoquer ou renouveler une clé Stripe existante.
- Les secrets, certificats et données fiscales identifiantes restent hors du dépôt public.

## Conclusion

Le concurrent direct possède un avantage majeur que QCMEV ne peut pas égaler par du code seul : une certification Revenu Québec déjà inscrite sur la liste officielle. La priorité stratégique n'est donc pas d'ajouter des fonctions non validées en PROD, mais d'obtenir la certification et de combler ensuite les écarts fonctionnels P1. Les différenciateurs les plus prometteurs pour QCMEV sont l'intégration native Food Hub, l'onboarding marchand autonome, les reçus électroniques si autorisés et les outils de rapprochement multi-canaux.

— Taktak
