# QCMEV.CA — prêt à mettre en ligne : ce qui reste et qui le fait

Rédigé le 2026-12-31 à 10 h 40 HNE, révisé à 13 h 20 après l'audit du premier déploiement. Signé : Claude (cloud, Fable 5.2), pour Taktak, sur ordre direct de Matt.

**État honnête : rien n'est en ligne.** Le code de `main` est prouvé en local (voir « Preuves »). Trois gestes
appartiennent à Matt seul ; tout le reste est prêt.

## 1. Les trois gestes de Matt

| # | Geste | Coût / effet | Où |
|---|---|---|---|
| M-1 | **Acheter le domaine `qcmev.ca`** (libre au 2026-12-31 : NXDOMAIN) | Un `.ca` coûte en général **10 $ à 20 $ CA par an** selon le registraire (fourchette publiée par l'ACEI/CIRA). Le prix exact du registraire choisi doit être montré à Matt avant l'achat. Le titulaire doit satisfaire à l'exigence de présence canadienne. | Registraire certifié ACEI au choix de Matt ; liste des registraires : https://www.cira.ca |
| M-2 | **Signer le SW-10** et adopter la résolution | Ouvre le dossier concepteur chez Revenu Québec. Aucun envoi sans le oui de Matt pour cet envoi précis. | `docs/revenu-quebec/` (`SW-10-Revers-Canada-corrige-A-SIGNER.pdf`, `Resolution-CA-Revers-Canada-SW-10-A-SIGNER.pdf`, `ENVOI-ET-SUIVI.md`) |
| M-3 | **Certification Revenu Québec** | Accès DEV puis ESSAI, cas SW-77 officiels, démonstration, numéro de certification. Tant que ce n'est pas fait, le logiciel **n'est pas un SEV certifié** et ne doit servir à aucune facturation réelle. | `docs/TASK_QUEUE.md` § B, `CERTIFICATION.md`, `SPEC_GAPS.md` |

**Voie sans achat retenue pour le simulateur :** le sous-domaine `qcmev.takatak.ca`, décrit au § 2. Le site affiche
alors « Pas encore certifié par Revenu Québec : ventes fictives seulement ».

## 2. Simulateur sur `qcmev.takatak.ca` : ce que Matt fait, puis la passe unique de l'agent

État au 2026-12-31 à 13 h : `coolify.takatak.ca` charge dans Chrome mais demande une connexion ; `qcmev.ca` et
`qcmev.takatak.ca` n'existent pas (NXDOMAIN) ; aucun SHA n'est servi. Aucun paiement n'est nécessaire pour cette voie.

### 2.1 Ce que Matt fait lui-même (deux gestes, puis une décision)

| # | Geste | Détail exact |
|---|---|---|
| C-1 | **Ouvrir la session Coolify** dans le Chrome relié à l'agent | https://coolify.takatak.ca — Matt saisit lui-même ses identifiants. L'agent n'en saisit aucun. |
| C-2 | **Dire oui au DNS** `qcmev.takatak.ca` | Enregistrement `A` → l'adresse IP du serveur Coolify (affichée dans Coolify → *Servers*). La zone `takatak.ca` est servie par les serveurs de noms de MochaHost (`ns1` à `ns4.mysecurecloudhost.com`, réponse de `latte.ns.mochahost.com` le 2026-12-31) : l'enregistrement se crée dans l'espace client MochaHost existant, sans achat. Si l'agent n'a pas de session ouverte chez ce fournisseur DNS, Matt crée l'enregistrement. |
| C-3 | **Décider la preuve du parcours** | (a) inscription publique fermée, preuve par SHA et santé seulement (défaut) ; ou (b) ouvrir l'inscription le temps d'un essai avec un marchand fictif « ESSAI », puis la refermer. |

Les secrets de l'étape 5 passent par la session de l'agent s'il les colle lui-même. Si Matt préfère, il lance
`scripts/coolify-env.sh` sur son poste et colle le bloc ; sinon l'agent le fait et Matt fait tourner les secrets plus tard.

### 2.2 La passe unique, avec la preuve attendue à chaque étape

| # | Étape | Preuve attendue |
|---|---|---|
| 1 | **DNS** : `A qcmev.takatak.ca` → serveur Coolify | `https://dns.google/resolve?name=qcmev.takatak.ca&type=A` répond `Status: 0` et la bonne adresse |
| 2 | **Coolify** → *New resource* → dépôt public `https://github.com/takatakca/QCMEV.CA`, branche `main`, **Docker Compose**, fichier `/docker-compose.yml` | la ressource montre trois services : `postgres`, `qcmev-backend`, `frontend` |
| 3 | **Advanced → Build → Source commit availability : « Available during build »** | réglage visible ; sans lui `/api/release` dit `unknown` |
| 4 | **Domaine** `https://qcmev.takatak.ca` sur le service **`frontend`**, port 3000, et sur lui seul | aucun domaine sur `qcmev-backend` ni `postgres` |
| 5 | **Variables** : coller le bloc de `scripts/coolify-env.sh https://qcmev.takatak.ca` ; ranger `PRIVATE_KEY_ENCRYPTION_KEY` et `POSTGRES_PASSWORD` au coffre | douze variables (liste ci-dessous) ; `MEV_ENVIRONMENT=SIMULATOR` ; `QCMEV_PUBLIC_REGISTRATION=false` |
| 6 | **Volumes** `postgres-data`, `postgres-backups` et `simulator-state` persistants | visibles dans *Storages* ; jamais `down -v` |
| 7 | **Deploy**, un seul à la fois | journal de construction sans erreur ; journal du backend : `prisma migrate deploy` terminé, puis `MEV_ENVIRONMENT=SIMULATOR, certified=false` et `Operator self-registration closed` ; les trois conteneurs `healthy` |
| 8 | **Preuve live par SHA** (commande ci-dessous) | toutes les vérifications `PASS`, dont HSTS ; `api-release` et `dashboard-release` égaux au SHA de `main` ; `environment` = `SIMULATOR` ; `certified` = `false` |
| 9 | **Parcours**, selon C-3 | (a) `/login` répond 200 et `/confidentialite` nomme le responsable ; (b) `check-signup.mjs` 15/15 avec le marchand « ESSAI », puis inscription refermée et redéploiement |
| 10 | **Cible de retour arrière** notée | identifiant du déploiement réussi dans Coolify → *Deployments*, écrit dans l'issue #8 |
| 11 | **Sauvegarde et exercice de restauration** (`docs/DEPLOYMENT.md` § 6) | `db-restore-check.sh --strict` réussi |

```bash
node scripts/verify-live.mjs --url https://qcmev.takatak.ca --sha "$(git rev-parse origin/main)" --json verify-live.json
```

Sans le résultat de l'étape 8, ne pas écrire « en ligne ». Le résultat va dans l'issue #8 et dans Drive.

**Variables (noms seulement)** : `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `JWT_SECRET`, `JWT_EXPIRES_IN`,
`PRIVATE_KEY_ENCRYPTION_KEY`, `SEV_KEY_CUSTODY`, `MEV_ENVIRONMENT`, `FRONTEND_URL`, `QCMEV_PUBLIC_REGISTRATION`,
`QCMEV_FOODHUB_ENABLED`, `QCMEV_WEB_BIND`. Coolify fournit `SOURCE_COMMIT`. Facultatives à la construction :
`NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL`, `NEXT_PUBLIC_NEW_CUSTOMER_OFFER` (jamais un montant inventé).

**Comment les variables arrivent aux conteneurs** : sous Coolify, un service ne reçoit que les variables que son bloc
`environment:` nomme dans `docker-compose.yml` ; le `env_file: .env` du dépôt y est ignoré (le fichier n'est pas dans
git). Les douze variables ci-dessus y sont donc nommées une à une, et un test le garde (`scripts/deploy-config.test.mjs`).
`JWT_SECRET` et `PRIVATE_KEY_ENCRYPTION_KEY` sont obligatoires : Coolify refuse de déployer tant qu'elles sont vides.
Toute autre variable de `backend/.env.example` (Food Hub, KMS, valeurs de Revenu Québec) doit d'abord être ajoutée à ce
bloc avant de servir sous Coolify.

**Ports** : seul le tableau de bord est publié. `QCMEV_WEB_BIND=127.0.0.1:13000` le lie à la boucle locale du serveur :
le proxy de Coolify l'atteint par le réseau Docker, et le site n'est jamais servi en HTTP clair sur l'adresse publique.
Si le port 13000 est déjà pris sur le serveur, changer ce seul nombre. Le backend (3001) et PostgreSQL (5432) n'ont
aucun port sur l'hôte.

**Inscription fermée** : aucun marchand ne peut se créer seul. Le premier se crée avec
`SEED_FILE=… node dist/cli/seed-operator.js` dans le conteneur `qcmev-backend` (fichier hors dépôt, valeurs saisies par
le propriétaire), ou par l'option (b) de C-3. Le site le sait : l'accueil et la connexion proposent d'écrire au soutien, et
`/register` n'affiche pas de formulaire.

Le même pas-à-pas vaut pour `qcmev.ca` après l'achat du domaine (M-1) : remplacer le nom de domaine partout.

## 3. Retour arrière

- **Code** : Coolify → *Deployments* → redéployer le déploiement réussi précédent (ou fixer le commit précédent), puis
  relancer `verify-live` avec ce SHA.
- **Données** : garder la base telle qu'elle est, même si une migration est passée (`docs/DEPLOYMENT.md` § 7). Avant tout
  déploiement qui contient une migration, lancer quand même `scripts/db-backup.sh` : cette sauvegarde sert si la base est
  abîmée, pas pour revenir en arrière.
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
