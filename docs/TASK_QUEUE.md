# QCMEV.CA — file des tâches

Mise à jour le 2026-12-11 à 22 h 30 HNE. Signé : Taktak (rédigé par Claude). Classée par ordre d'exécution ; cocher et
dater une tâche dès qu'elle est faite et prouvée.

## A. Matt : mise en ligne (bloquant)

1. [ ] Relire puis fusionner la PR #11 (`claude/mise-en-service-verifiable` → `main`). La CI de la PR doit être verte.
2. [ ] Enregistrer `qcmev.ca` (le domaine prévu ; `mevqc.ca` en option). C'est un achat : Matt seulement.
3. [ ] Coolify : créer la ressource Docker Compose, les variables et le domaine, en suivant `docs/DEPLOYMENT.md`
       (§ 2 à 4).
4. [ ] Après le premier déploiement, lancer `node scripts/verify-live.mjs --url https://qcmev.ca --sha <commit>`
       (§ 5). Il doit répondre 14/14 en HTTPS.
5. [ ] Programmer la sauvegarde quotidienne et l'exercice de restauration mensuel (§ 6).
6. [ ] Si un rabais nouveau client existe pour QCMEV, fournir son texte exact (`NEXT_PUBLIC_NEW_CUSTOMER_OFFER`). Sans ce
       texte, le pop-up n'affiche aucun montant.
7. [ ] Confirmer le courriel de contact de la politique Loi 25. Par défaut c'est `takatak.ca@gmail.com` ;
       `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` permet de le changer.

## B. Matt et Revenu Québec : certification (bloquant pour PROD)

1. [ ] SW-10 signé, résolution adoptée, puis dépôt sécurisé. Aucun envoi sans le oui de Matt pour cet envoi précis.
2. [ ] Identifiants développeur, URL DEV et ESSAI, documents SW-73 / A / B / D, cas SW-77 personnalisés.
3. [ ] Fermer les 32 lignes de `SPEC_GAPS.md`, exécuter en DEV puis en ESSAI, faire la démonstration officielle et obtenir
       le numéro de certification.
4. [ ] Clés d'appareil dans Google Cloud KMS niveau HSM (`SEV_KEY_CUSTODY=gcp-kms`), testées contre le vrai KMS.
5. [ ] Clover : application, permissions et essais sur un appareil physique.

## C. Agent : sans Matt

1. [x] 2026-12-11 — Récupérer le travail perdu du 6 au 9 déc. (FR/EN/ES, Loi 25, pop-up, bulle d'aide, commit servi,
       sauvegardes) : commit `cbfeb9c`.
2. [x] 2026-12-11 — Le prouver : CI 6/6 (run 48724503870), `verify-live` 13/13 sur la pile Compose, Chromium 15/15 et 28/28,
       exercice de restauration.
3. [x] 2026-12-11 — Rédiger les notes : ce dossier `docs/`, PR #11, issue #8 et Drive.
4. [ ] Garder la CI de la PR #11 verte jusqu'à la fusion ; ne rien pousser sur `main`.
5. [ ] Après la mise en ligne par Matt : relancer `verify-live` sur `https://qcmev.ca` et noter le résultat (issue #8,
       Drive).
6. [ ] Seulement si Matt le demande : traduire aussi les écrans de travail (ventes, appareils, rapports) en anglais et
       en espagnol. Voir `docs/DECISIONS.md`, D-2.

## D. Interdit sans le oui de Matt

Fusion, déploiement, achat, paiement, signature, envoi externe et courriel de session (ordre du 11 déc.). Aucune
réinitialisation : ni `reset`, ni `down -v`, ni `migrate reset`, ni `migrate resolve`. Aucune fonction fiscale devinée
avant les documents officiels.

## Ajout du 2026-12-15

- [x] 2026-12-15 — Couche FR/EN/ES : langue du document, titres traduits, `noindex` connecté ; contrôle Chromium du
      formulaire espagnol et du menu connecté (41/41). Notes AVANT / PENDANT / APRÈS sur l'issue #8 et dans Drive.
- [ ] Toujours ouvert : C-4 (CI verte jusqu'à la fusion), C-5 (relancer `verify-live` sur `https://qcmev.ca` après la
      mise en ligne), C-6 (écrans de travail en EN/ES, seulement si Matt le demande).
