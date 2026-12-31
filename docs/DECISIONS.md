# QCMEV.CA — décisions

Commencé le 2026-12-11. Signé : Taktak (rédigé par Claude). Les décisions antérieures sont dans le journal de
`HANDOFF.md`, dans `READINESS.md` et dans `docs/HANDOFF-CLOVER-MEV.md`. Une décision de Matt l'emporte toujours. Pour
en changer une, ajouter une ligne datée au lieu d'effacer.

| N° | Date | Décision | Pourquoi / source |
|---|---|---|---|
| D-1 | 2026-12-11 | Le travail perdu du 6 au 9 déc. est **rejoué tel quel** depuis la transcription de sa session, sur la même base `fc277e6` (commit `cbfeb9c`), puis vérifié de nouveau. | Ne jamais remplacer le travail existant ni le réécrire de mémoire. |
| D-2 | 2026-12-08 | Choix de langue FR/EN/ES toujours visible. Les pages publiques (connexion, inscription, pop-up, aide, politique) et la navigation sont traduites. Les écrans de travail (ventes, appareils, rapports) restent en français, la langue des documents de Revenu Québec. **Matt peut demander leur traduction** (`TASK_QUEUE` C-6). | Directive TAKATAK du 2026-12-06. |
| D-3 | 2026-12-08 | Le pop-up d'inscription n'affiche un rabais que si `NEXT_PUBLIC_NEW_CUSTOMER_OFFER` contient le texte exact de Matt ; vide = aucun montant. Au 11 déc., les notes GitHub et Drive ne donnent aucun montant pour QCMEV. | « Jamais inventer un montant. » |
| D-4 | 2026-12-08 | Loi 25 : le responsable nommé est Pierre Lévesque. Le contact par défaut est `takatak.ca@gmail.com` (`docs/revenu-quebec/REPRISE.md`), remplaçable par `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL`. Aucun témoin de suivi, aucune requête vers un tiers (vérifié dans Chromium) : il n'y a rien à faire consentir. | Ordre de Matt du 2026-12-06 pour tous les sites. |
| D-5 | 2026-12-08 | La bulle d'aide reste en bas à droite, petite, et ne doit jamais cacher un bouton ni un lien. C'est vérifié sur téléphone pour chaque page publique. | Précision de Matt du 2026-12-06. |
| D-6 | 2026-12-08 | Commit servi : `SOURCE_COMMIT` (Coolify) devient `QCMEV_RELEASE` et `QCMEV_BUILD_RELEASE`, que montrent `/api/health` et `/api/release`. `verify-live` les compare. Toute valeur qui n'est pas hexadécimale donne `unknown` et n'est jamais recopiée. | Prouver ce qui est servi, pas seulement ce qui est fusionné. |
| D-7 | 2026-12-09 | Sauvegardes : `pg_dump` au format custom avec un fichier SHA-256. L'exercice de restauration se fait dans une base jetable, toujours supprimée ensuite. Aucune suppression automatique de sauvegarde. | `READINESS.md`, point 5. |
| D-8 | 2026-12-11 | Aucun courriel de session. Les fins de tâche sont signalées par les notes GitHub et Drive. | Ordre de Matt du 2026-12-11 à 00 h 02. |
| D-9 | constant | PostgreSQL seulement (MongoDB interdit). Courriel par SMTP seulement, jamais Resend : QCMEV n'envoie aucun courriel aujourd'hui. Pas de WordPress. | Règles de l'écosystème TAKATAK. |
| D-10 | constant | Fusion, déploiement, achat, paiement, signature et envoi externe : Matt seulement. Aucune réinitialisation. Aucune fonction fiscale devinée avant SW-73 et SW-77. | Notes du 9 au 11 déc., issue #10. |
| D-11 | 2026-12-15 | Le HTML servi déclare `lang="fr-CA"` (langue par défaut du produit) ; le navigateur la remplace par le choix du visiteur. Chaque écran a un titre traduit ; les écrans connectés portent `noindex, nofollow` (rien à indexer derrière la connexion). | Directive FR/EN/ES du 2026-12-06 ; accessibilité et référencement des pages publiques seulement. |
| D-12 | 2026-12-31 | Loi 25 : l'accès, la portabilité (JSON) et la rectification du nom se font en libre-service (`/api/privacy`). L'export ne contient jamais de secret ni de valeur d'identité (NEQ, TPS, TVQ, dossier). La suppression reste une demande au responsable, parce que les documents fiscaux doivent être gardés. Pas de migration : les gestes sont journalisés en `SETTINGS_CHANGED`. | Écart entre la politique (§ 7) et le produit ; art. 27 et 28 de la loi. |
