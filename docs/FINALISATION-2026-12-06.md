# Relève de finalisation — QCMEV.CA
Date : 2026-12-06
Signataire : Taktak

## Source de vérité et périmètre lu

Dépôt : https://github.com/takatakca/QCMEV.CA
Branche de production examinée : main
SHA main vérifié : fc277e613029a04e1bbee0e8e0ede29d45f74c31

Documents relus dans le dépôt :
- README.md
- HANDOFF.md
- READINESS.md
- CERTIFICATION.md
- SPEC_GAPS.md
- docs/revenu-quebec/REPRISE.md
- docs/revenu-quebec/ENVOI-ET-SUIVI.md
- docs/revenu-quebec/KEY_CUSTODY.md

Drive :
- Relève QCMEV/Clover/Food Hub du 2026-10-27 (archivée comme superseded dans Drive).
- Index/navigation Drive du 2026-12-05.
- Relève des agents du 2026-12-05.
- Registre Drive QCMEV : les anciennes relèves d'octobre ne remplacent pas la source GitHub; en cas d'écart, GitHub gagne.

## État GitHub vérifié le 2026-12-06

- PR #6 fusionnée dans main : correctif SEV_KEY_CUSTODY vide + démarrage Compose + parcours d'inscription Chromium sur pile temporaire.
- PR #7 fusionnée dans main : Next.js 15.5.29 et follow-redirects 1.16.3.
- SHA main après fusion : fc277e613029a04e1bbee0e8e0ede29d45f74c31.
- CI du SHA fusionné, run 47590287322 : 6/6 jobs réussis (backend, frontend, e2e-simulator, backend-image, frontend-container, compose-onboarding). Le commentaire de suivi #8 rapporte 219 tests unitaires backend, 25 tests PostgreSQL, 13 scénarios simulateur, contrôles Food Hub 40/40 puis 2/2 après redémarrage et 15/15 contrôles Chromium.
- Ces contrôles utilisent simulateur, données fictives et pile temporaire. Ils ne prouvent ni certification ni service fiscal réel.
- Issue #8 demeure ouverte : suivi des essais Revenu Québec, mise en service et premier reçu vérifié.

## Démarche Revenu Québec — vérification Gmail directe

Le 2026-12-06, lecture directe du fil Gmail :
- Un courriel de procédure / ouverture du dossier partenaire a bien été envoyé le 2026-10-26.
- Le fil retrouvé contient le message sortant, sans réponse de Revenu Québec.
- Ce message ne transmettait pas le SW-10 final signé; aucune pièce jointe n'était incluse.
- L'ancien document Drive qui disait « courriel prêt, non envoyé » est donc dépassé pour ce courriel de procédure seulement.
- Le fil de refus antérieur SW-10 / DA125324 signalait un problème de signature, le champ nom/adresse, une signature placée du mauvais côté et l'absence du numéro d'identification à 10 chiffres.
- Les notes de préparation indiquent que le numéro d'identification à 10 chiffres est resté vide faute de valeur confirmée.
- La résolution du conseil d'administration n'est pas confirmée adoptée ni signée.
- Aucun dépôt final du SW-10, aucun accès DEV/ESSAI, aucun SW-73/SW-77 personnalisé et aucune certification ne sont prouvés.

Ne pas publier dans ce dépôt public les documents administratifs complets, identifiants personnels, secrets, certificats ou liens de transmission sécurisée.

## État des dépendances bloquantes

### Propriétaire / Revenu Québec
1. Fournir/confirmer le numéro d'identification à 10 chiffres demandé par RQ.
2. Faire adopter et signer la résolution par les personnes habilitées.
3. Signer le SW-10 conformément au canal accepté et le transmettre; conserver accusé et référence.
4. Obtenir réponse de RQ, référence du dossier partenaire, identifiants développeur, SW-73/SW-73.A/SW-73.B/SW-73.D, accès DEV/ESSAI et scénarios SW-77 personnalisés.
5. Obtenir l'attestation / le numéro de certification officiel avant toute exploitation fiscale PROD.
6. Choisir et provisionner Google Cloud KMS à niveau HSM, compte de service et permissions minimales; valider le vrai service, pas seulement le faux KMS.
7. Fournir l'accès à la cible Coolify, au domaine/DNS, à la base PostgreSQL persistante, aux sauvegardes/restaurations et aux secrets de production.
8. Créer/configurer l'application Clover requise, fournir le Dev Kit physique et faire approuver les permissions / publication nécessaires.

### Vérifications externes non acquises
- Dernière note GitHub #8 : les requêtes DNS de qcmev.ca et mevqc.ca avaient retourné NXDOMAIN le 2026-12-05. La vérification web de cette session n'a pas permis de charger ces deux domaines; leur disponibilité actuelle n'est donc pas confirmée.
- Aucun déploiement Coolify ni SHA servi sur domaine public n'est prouvé.
- Aucun reçu client réel, QR de production, accusé MEV-WEB réel ou parcours Clover physique n'est prouvé.
- Aucun message de suivi à RQ n'a été envoyé dans cette session.

## Analyse concurrentielle ajoutée

PR #9 : https://github.com/takatakca/QCMEV.CA/pull/9
Fichier : docs/COMPETITIVE-ANALYSIS-CLOVER-MEV-WEB-2026-12-06.md
Concurrent : Clover MEV Web, 15535743 Canada inc.
Source : fiche officielle Revenu Québec consultée le 2026-12-06.

Écarts documentés par rapport à CERTIFICATION.md : workflow tables / nombre de clients, scan QR, transfert/split/group d'items et factures, montant dû et paiements par versements, taxe supplémentaire, profils Bar et camion de restauration. Les ajouts sont classés P1/P2 et restent conditionnels aux spécifications officielles et à la certification. La PR #9 est ouverte; elle n'est pas fusionnée et son statut CI n'est pas fourni (documentation seule).

## Règles à maintenir

- Aucun achat ou abonnement.
- Aucun courriel, dépôt ou envoi externe sans approbation explicite de Matt pour l'item.
- SMTP seulement pour les courriels du produit.
- PostgreSQL auto-hébergé sur Coolify; MongoDB interdit.
- Ne jamais supprimer, expirer, révoquer ou renouveler une clé Stripe existante.
- Secrets, certificats, numéros d'autorisation et données fiscales identifiantes hors Git.
- Ne pas activer PROD ou déclarer QCMEV certifié sans preuve officielle.
- Ne pas refaire les travaux déjà fusionnés et vérifiés.

## Conclusion honnête au 2026-12-06

QCMEV est un logiciel avancé, avec code fusionné et contrôles CI verts. Il n'est pas certifié et sa mise en production fiscale réelle n'est pas vérifiée. Les blocages restants dépendent de signatures et renseignements du propriétaire, de Revenu Québec, du vrai KMS HSM, de Coolify/DNS et d'un appareil Clover physique.

La phrase « projet complété à 100 % d'après les notes GitHub et Drive » ne peut pas être déclarée aujourd'hui.

— Taktak
