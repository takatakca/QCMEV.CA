# QCMEV.CA — mise en service sur Coolify (procédure)

Rédigé le 2026-12-11. Signé : Taktak (rédigé par Claude). **Rien n'est déployé.** Ce document dit comment faire quand
Matt l'aura décidé. Chaque geste marqué « Matt » lui revient.

## 0. État au 2026-12-11

- `qcmev.ca` et `mevqc.ca` : le registre .ca répond NXDOMAIN, donc ces domaines n'existent pas encore.
- Aucun accès Coolify dans les sessions d'agents.
- La pile qui sera déployée est celle du fichier `docker-compose.yml`. Elle est prouvée à chaque PR par la CI : job
  `compose-onboarding`.

## 1. Prérequis (Matt)

1. Domaine enregistré, avec un enregistrement A ou AAAA qui pointe vers le serveur Coolify.
2. Projet Coolify ; PostgreSQL tourne dans la pile Compose (`postgres:16-alpine`). Pas de MongoDB, pas de WordPress.
3. Un coffre (gestionnaire de mots de passe) pour les secrets. Ils ne vont jamais dans git ni dans une note publique.

## 2. Ressource Coolify

1. Nouvelle ressource → dépôt Git `takatakca/QCMEV.CA`, branche `main`, stratégie **Docker Compose**, fichier
   `docker-compose.yml`, à la racine.
2. Domaine `https://qcmev.ca` sur le service **`frontend`** (port 3000) seulement. Mettre `QCMEV_WEB_BIND=127.0.0.1:13000` :
   sans cela le tableau de bord est aussi servi en HTTP clair sur le port 3000 de l'adresse publique du serveur. Le backend n'a pas de port public :
   Food Hub le joint en interne sur `http://qcmev-backend:3001`.
3. **Advanced → Build → Source commit availability : « Available during build ».** Sans ce réglage, les images
   n'apprennent pas le commit, `/api/release` dit `unknown` et `verify-live --sha` échoue.
4. Volumes `postgres-data` (les données), `postgres-backups` (les sauvegardes) et `simulator-state` (ce que le simulateur sait
   des appareils) : persistants, jamais supprimés. Sans le dernier, chaque mise à jour obligerait tous les restaurants d'essai
   à redemander leur certificat.

## 3. Variables (Coolify → Environment, jamais dans git)

| Variable | Valeur |
|---|---|
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | à choisir ; le mot de passe est aléatoire et long |
| `JWT_SECRET`, `PRIVATE_KEY_ENCRYPTION_KEY` | `openssl rand -hex 32` chacun ; garder la clé de chiffrement au coffre, **à part** des sauvegardes |
| `MEV_ENVIRONMENT` | `SIMULATOR` tant que Revenu Québec n'a pas donné l'accès DEV/ESSAI ; `PROD` est refusé sans certification |
| `FRONTEND_URL` | `https://qcmev.ca` |
| `QCMEV_PUBLIC_REGISTRATION` | `true` (ouvert) ou `false` (décision de Matt) |
| `QCMEV_FOODHUB_ENABLED`, `QCMEV_FOODHUB_SECRET` | désactivé tant que Food Hub réel n'est pas prêt |
| `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` | facultatif ; par défaut `takatak.ca@gmail.com` |
| `NEXT_PUBLIC_NEW_CUSTOMER_OFFER` | facultatif : **seulement** le texte exact donné par Matt ; vide = aucun montant affiché |

Toutes les variables du backend sont décrites dans `backend/.env.example`. `NEXT_PUBLIC_*` est lu à la construction :
après un changement, il faut reconstruire.

## 4. Premier déploiement

1. Faire une sauvegarde d'abord, s'il existe déjà une base (§ 6).
2. Déployer. Le backend applique `prisma migrate deploy`, puis démarre. Les migrations vont seulement vers l'avant.
3. **Jamais** `docker compose down -v`, `prisma migrate reset` ni `migrate resolve` pour forcer un passage
   (`READINESS.md`, point 6). En cas de blocage, s'arrêter et noter.

## 5. Prouver ce qui est servi

```bash
node scripts/verify-live.mjs --url https://qcmev.ca --sha <commit déployé> --json verify-live.json
```

En HTTPS, le résultat attendu est 14/14. En HTTP local ou en CI, il est 13/13, parce que la vérification HSTS ne
s'applique qu'en HTTPS ; c'est le tableau de bord lui-même qui envoie l'en-tête HSTS. Les vérifications portent sur :

- HTTPS et HSTS ;
- base de données prête ;
- environnement annoncé tel qu'il est ;
- l'API et le tableau de bord servent le même commit ;
- en-têtes de sécurité ;
- politique Loi 25 ;
- API Food Hub et écritures du simulateur non exposées.

Noter le résultat dans l'issue #8 et dans Drive.

## 6. Sauvegardes et exercice de restauration

Sur le serveur, en cron sous l'utilisateur qui a accès à Docker :

```bash
# quotidien
QCMEV_PG_MODE=container QCMEV_PG_CONTAINER=<conteneur postgres> scripts/db-backup.sh /var/backups/qcmev
# mensuel : restaure dans une base jetable et compare (tables, migrations, nombre de lignes)
QCMEV_PG_MODE=container QCMEV_PG_CONTAINER=<conteneur postgres> scripts/db-restore-check.sh /var/backups/qcmev/<fichier>.dump
```

Une copie va hors du serveur. Rien n'est supprimé automatiquement : la rotation se fait à la main, de façon délibérée.
Une sauvegarde ne sert à rien sans `PRIVATE_KEY_ENCRYPTION_KEY`, et cette clé ne doit jamais être rangée avec elle.

**Un administrateur seul a perdu son mot de passe** : aucune réinitialisation par courriel. Terminal du service `backend`,
`node dist/cli/temporary-password.js <nom d'utilisateur>` (voir `docs/EQUIPE-ET-ACCES.md`).

## 7. Retour arrière

Redéployer le commit précédent dans Coolify, **et garder la base telle qu'elle est**. Les migrations ajoutent seulement : la
version précédente marche sur la base migrée. Noter le geste et sa cause dans l'issue #8.

**Ne pas restaurer la sauvegarde d'avant le déploiement** : les ventes faites depuis y manqueraient, alors que Revenu Québec les
a reçues, et les suivantes reprendraient leurs numéros. Une restauration sert à une base perdue ou abîmée, pas à un retour.

## 8. Ce qui se passe pendant une mise à jour

Une caisse ouverte attend une quinzaine de secondes, le temps que les conteneurs soient remplacés. Le backend finit d'abord les
ventes qu'il a reçues (60 secondes au plus), et ferme aussitôt les connexions qui n'attendent rien. Une vente envoyée pendant la coupure repart quand la personne appuie de nouveau, et
n'est émise qu'une fois (décision D-18). Les sessions restent ouvertes.

C'est répété à chaque PR par le job `update-and-rollback` de la CI, et à la main avec Docker :

```bash
node scripts/rehearse-update.mjs <commit servi aujourd'hui> <commit à déployer>
```

Sur une même base : la version d'avant, la nouvelle, celle d'avant de nouveau, puis la nouvelle, pendant qu'une caisse vend sans
arrêt. À la fin, chaque vente est là une seule fois, acceptée, et la chaîne de signatures n'a pas de trou. Le script dit aussi
quels documents la nouvelle version met en page autrement. Il ne touche que des conteneurs à lui, et les retire.
