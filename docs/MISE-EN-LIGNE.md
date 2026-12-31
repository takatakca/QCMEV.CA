# QCMEV.CA — prêt à mettre en ligne : ce qui reste et qui le fait

Rédigé le 2026-12-31 à 10 h 40 HNE. Signé : Claude (cloud, Fable 5.2), pour Taktak, sur ordre direct de Matt.

**État honnête : rien n'est en ligne.** Le code de `main` est prouvé en local (voir « Preuves »). Trois gestes
appartiennent à Matt seul ; tout le reste est prêt.

## 1. Les trois gestes de Matt

| # | Geste | Coût / effet | Où |
|---|---|---|---|
| M-1 | **Acheter le domaine `qcmev.ca`** (libre au 2026-12-31 : NXDOMAIN) | Un `.ca` coûte en général **10 $ à 20 $ CA par an** selon le registraire (fourchette publiée par l'ACEI/CIRA). Le prix exact du registraire choisi doit être montré à Matt avant l'achat. Le titulaire doit satisfaire à l'exigence de présence canadienne. | Registraire certifié ACEI au choix de Matt ; liste des registraires : https://www.cira.ca |
| M-2 | **Signer le SW-10** et adopter la résolution | Ouvre le dossier concepteur chez Revenu Québec. Aucun envoi sans le oui de Matt pour cet envoi précis. | `docs/revenu-quebec/` (`SW-10-Revers-Canada-corrige-A-SIGNER.pdf`, `Resolution-CA-Revers-Canada-SW-10-A-SIGNER.pdf`, `ENVOI-ET-SUIVI.md`) |
| M-3 | **Certification Revenu Québec** | Accès DEV puis ESSAI, cas SW-77 officiels, démonstration, numéro de certification. Tant que ce n'est pas fait, le logiciel **n'est pas un SEV certifié** et ne doit servir à aucune facturation réelle. | `docs/TASK_QUEUE.md` § B, `CERTIFICATION.md`, `SPEC_GAPS.md` |

**Option sans achat (décision de Matt) :** servir d'abord la pile en mode `SIMULATOR` sur un sous-domaine d'un domaine
que Takatak possède déjà (par exemple `qcmev.takatak.ca`). Cela demande un enregistrement DNS A, donc le oui de Matt
pour ce DNS précis, mais aucun paiement. Le site affiche alors « Logiciel non certifié · simulateur / DEV seulement ».

## 2. Mise en ligne, pas à pas (dès que M-1 ou l'option sans achat est faite)

1. **DNS** : enregistrement `A` du domaine vers le serveur Coolify. Vérifier : `dig +short A <domaine>`.
2. **Coolify** (https://coolify.takatak.ca) → *New resource* → dépôt `takatakca/QCMEV.CA`, branche `main`,
   **Docker Compose**, fichier `docker-compose.yml` à la racine.
3. **Advanced → Build → Source commit availability : « Available during build »**. Sans ce réglage, `/api/release`
   dit `unknown` et la preuve par SHA échoue.
4. **Domaine** : `https://<domaine>` sur le service **`frontend`**, port 3000, et sur lui seul. Le backend n'a pas de
   domaine public.
5. **Variables** : sur un poste de confiance, lancer `scripts/coolify-env.sh https://<domaine>` et coller le bloc dans
   *Environment*. Ranger aussitôt `PRIVATE_KEY_ENCRYPTION_KEY` et `POSTGRES_PASSWORD` au coffre. Le bloc ferme
   l'inscription publique (`QCMEV_PUBLIC_REGISTRATION=false`) ; Matt l'ouvre s'il le décide.
6. **Volumes** `postgres-data` et `postgres-backups` : persistants. Jamais `down -v`.
7. **Deploy.** Un seul déploiement à la fois. Le backend applique `prisma migrate deploy`, puis démarre.
8. **Preuve live par SHA** (résultat attendu : 14/14 en HTTPS) :

   ```bash
   node scripts/verify-live.mjs --url https://<domaine> --sha "$(git rev-parse origin/main)" --json verify-live.json
   ```

   Sans ce résultat, ne pas écrire « en ligne ». Noter le résultat dans l'issue #8 et dans Drive.
9. **Sauvegarde quotidienne et exercice de restauration** : `docs/DEPLOYMENT.md` § 6.

## 3. Retour arrière

- **Code** : Coolify → *Deployments* → redéployer le déploiement réussi précédent (ou fixer le commit précédent), puis
  relancer `verify-live` avec ce SHA.
- **Données** : avant tout déploiement qui contient une migration, lancer `scripts/db-backup.sh`. Si la migration est
  passée et qu'il faut revenir, restaurer cette sauvegarde ; vérifier d'abord avec `scripts/db-restore-check.sh --strict`.
- **Premier déploiement** : il n'y a rien à restaurer. En cas d'échec, arrêter la ressource ; ne supprimer aucun volume.
- Jamais `prisma migrate reset`, `migrate resolve` ni `docker compose down -v`.

## 4. Preuves du 2026-12-31 (local, Node 22, PostgreSQL 16, sans GitHub Actions)

À `main` = `10def3463978e12a766b55887cea54c9949dabde` :

| Contrôle | Résultat |
|---|---|
| Backend : `tsc`, lint, build | 0 erreur (2 avertissements de lint) |
| Backend : jest avec base (`QCMEV_DB_TESTS=1`), dont la préparation SW-77 | 247/247 |
| Frontend : `tsc`, lint, build | 0 erreur |
| `npm audit --omit=dev`, backend et frontend | 0 vulnérabilité |
| `tools/local-run/run-local.mjs --skip-unit` (migrations, dérive, SW-77, 2 appareils CRT + UTL, scénarios internes, contrat Food Hub avant et après redémarrage, limite de connexion) | 14 étapes, toutes vertes |
| `scripts/verify-live.test.mjs` | 6/6 |
| Pile locale (API + tableau de bord, `SIMULATOR`) : `scripts/verify-live.mjs --sha` | 13/13, même commit servi des deux côtés |
| Chromium : inscription d'un marchand (`check-signup.mjs`) | 15/15 |
| Chromium : Loi 25, FR/EN/ES, pop-up, bulle d'aide (`check-site.mjs`) | 41/41 |
| Sauvegarde puis exercice de restauration (`--strict`) | réussi |

**Non exécuté ici** : la construction des images Docker et `docker compose up` (aucun démon Docker dans la session),
GitHub Actions (budget), Coolify, Revenu Québec DEV/ESSAI. Chromium a tourné avec Playwright 1.63.0 au lieu de 1.65.2.
