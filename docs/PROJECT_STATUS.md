# QCMEV.CA — état du projet (Takatak MEV)

Mis à jour le 2026-12-11 à 22 h 30 HNE. Signé : Taktak (rédigé par Claude, session claude.ai).

Ce fichier ne remplace rien. `READINESS.md`, `CERTIFICATION.md`, `SPEC_GAPS.md` et `HANDOFF.md` restent les références
détaillées. Les preuves fiscales, signatures, numéros et secrets restent hors de ce dépôt public.

## En une minute

- **Produit.** Système d'enregistrement des ventes (SEV) pour les restaurants du Québec, relié au MEV-WEB de Revenu
  Québec. Il comprend un backend NestJS avec PostgreSQL et un tableau de bord Next.js, livrés en Docker Compose pour
  Coolify.
- **Code.** `main` = `fc277e6` (6 déc.). Le travail récent est dans la PR #11 (branche
  `claude/mise-en-service-verifiable`), qui reste **non fusionnée** : la fusion revient à Matt.
- **En ligne : non.** Au 11 déc., le registre .ca répond NXDOMAIN pour `qcmev.ca` et pour `mevqc.ca`. Aucun serveur
  Coolify n'est branché.
- **Certifié : non.** Seul le simulateur interne est utilisé. Le code refuse `PROD` sans numéro de certification et
  sans clés HSM.

## Vérifié (avec preuves)

| Élément | Preuve |
|---|---|
| Directives des sites : Loi 25 (Pierre Lévesque), choix FR/EN/ES toujours visible, pop-up sans montant inventé, bulle d'aide qui ne cache aucun bouton | Chromium 28/28 en local (11 déc.) ; étape CI « Site directives in Chromium » réussie |
| Inscription d'un restaurant jusqu'au certificat d'appareil (simulateur) | Chromium 15/15 en local ; étape CI « Exercise merchant onboarding » réussie |
| Commit servi prouvé, en-têtes de sécurité, API Food Hub et écritures du simulateur fermées au public | `scripts/verify-live.mjs` 13/13 sur la pile Compose réelle (CI, run [48724503870](https://github.com/takatakca/QCMEV.CA/actions/runs/48724503870) : l'API et le tableau de bord servent `cbfeb9cd…`) |
| Sauvegarde et restauration PostgreSQL | Exercice réussi : 16 tables, 2 migrations, comptes identiques (CI et local) ; une sauvegarde altérée est refusée (local) |
| Backend | 222 tests unitaires, 25 tests PostgreSQL 16, typecheck, lint (0 erreur), build |
| Images Docker | jobs CI `backend-image` et `frontend-container` réussis |
| Parcours simulateur de bout en bout | job CI `e2e-simulator` réussi |

## Pas fait : dépend de Matt ou de Revenu Québec

1. **Domaine.** Il faut enregistrer `qcmev.ca` (ou `mevqc.ca`), ce qui est un achat → Matt.
2. **Coolify.** Créer la ressource, PostgreSQL, les variables, le domaine et HTTPS selon `docs/DEPLOYMENT.md` → Matt,
   ou le développeur de son côté.
3. **Fusion** de la PR #11 (et de la PR #9, documentation) → Matt.
4. **Revenu Québec.** SW-10 signé, résolution, identifiants DEV et ESSAI, SW-73, cas SW-77, puis certification → Matt et
   Revenu Québec. Le détail est dans `READINESS.md` et `docs/revenu-quebec/REPRISE.md`.
5. **Clés HSM.** Créer le trousseau Google Cloud KMS et le compte de service → Matt (`docs/revenu-quebec/KEY_CUSTODY.md`).
6. **Clover et Food Hub réels.** Appareil physique et commandes réelles → Matt.
7. **Rabais nouveau client.** Les notes ne donnent aucun montant ; Matt fournit le texte (`NEXT_PUBLIC_NEW_CUSTOMER_OFFER`).

## Restant sans Matt

Voir `docs/TASK_QUEUE.md`, section C. Il ne reste aucune tâche de code sûre qui ne dépende ni de Matt ni des documents
officiels de Revenu Québec. Les nouvelles fonctions fiscales attendent SW-73 et SW-77 (issue #10) : il ne faut pas
deviner les codes ni les structures du MEV-WEB.

## Mise à jour du 2026-12-15 — Taktak (rédigé par Claude)

- **Fait et vérifié sans Matt** : la couche FR/EN/ES du tableau de bord est terminée (langue du document servie en
  `fr-CA`, titres traduits, `noindex` sur les écrans connectés) et prouvée par un vrai compte créé en espagnol puis le
  menu connecté (Chromium 41/41), en plus de l'inscription (15/15), de `verify-live` (13/13) et de la restauration.
  Détail : `docs/AGENT_HANDOFF.md`, section du 2026-12-15.
- **Inchangé, dépend de Matt** : domaine (`qcmev.ca` ne sert rien le 14 déc.), Coolify, fusion des PR #11 et #9,
  Revenu Québec (SW-10, DEV/ESSAI, SW-73, SW-77, certification), clés HSM, Clover réel, texte du rabais nouveau client.
