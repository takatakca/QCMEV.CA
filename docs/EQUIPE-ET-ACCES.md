# Équipe, mots de passe et accès

2027-01-02 — Claude (cloud, Opus 5.6), pour Taktak. Code : `backend/src/operators/team.ts`, `backend/src/auth/auth.ts`,
`backend/src/auth/stations.ts` ; écrans : `frontend/src/pages/team.tsx`, `account.tsx`, `login.tsx`.

## Ce que chacun peut faire

| | Caissier | Gérant | Administrateur |
|---|---|---|---|
| Ventes, réimpression | oui | oui | oui |
| Notes de crédit, appareils, certificats, rapports | – | oui | oui |
| Voir l'équipe | – | oui | oui |
| Ajouter quelqu'un, changer un rôle, mot de passe temporaire, retirer ou rendre un accès | – | – | oui |
| Changer son propre mot de passe, choisir son NIP (« Mon compte ») | oui | oui | oui |
| Partager une tablette, ne plus la partager | – | oui | oui |

Le menu et les boutons suivent ce tableau. L'API le fait respecter : elle relit le rôle dans la base à chaque requête.

## Les règles

1. **Mot de passe temporaire.** Celui qu'un administrateur donne (à la création, ou après un oubli) se change à la
   première connexion. D'ici là, tout le reste répond 403 `password_change_required`.
2. **Sessions.** Une session dure autant que le mot de passe qui l'a ouverte. Changer le mot de passe, en donner un
   temporaire ou retirer l'accès ferme tout de suite les sessions ouvertes de la personne.
3. **Toujours un administrateur.** Personne ne change son propre rôle ni son propre accès. Deux administrateurs qui se
   retirent l'un l'autre au même instant : un seul des deux gestes passe.
4. **Départ.** L'accès se ferme d'abord ici, même sans certificat ou pendant une panne du MEV-WEB. Le nom est ensuite
   retiré du MEV-WEB (UTL `SUP`), mais seulement quand aucune vente de cette personne n'attend d'être transmise : le
   MEV-WEB refuserait une vente signée par un nom qu'il ne connaît plus. Ce qui attend est repris par « Synchroniser avec
   le MEV-WEB » et chaque nuit à 3 h 30.
5. **Un nom, une personne.** Deux employés du même nom : le second est inscrit au MEV-WEB sous son nom d'utilisateur.
6. **Mot de passe** : 12 caractères ou plus, 72 octets au plus (bcrypt ignore le reste sans le dire). À la connexion, dix
   essais par minute pour un même nom d'utilisateur depuis une même adresse, et 60 pour une adresse : toute une équipe commence
   à la même heure, derrière la même adresse. Redemandé à quelqu'un déjà connecté : dix par minute et par personne.
7. **Journal** : chaque geste y est, avec son auteur (`userId`) et la personne visée (`entityId`). Jamais un mot de passe ni
   un NIP.

## Une tablette pour plusieurs personnes

Chaque transaction part au MEV-WEB sous le nom de la personne connectée. Sur une tablette partagée, changer de personne prend
deux secondes : on touche son prénom, puis on tape son NIP.

1. **La préparer.** Sur la tablette même, un gérant ouvre « Équipe », puis « Partager cette tablette ». Chacun y entre une
   première fois avec son mot de passe et choisit son NIP.
2. **S'en servir.** La page de connexion demande « Qui sert ? ». Le bouton au nom de la personne, sur chaque page, passe à la
   suivante. Chacun retrouve sa page et sa vente commencée. Après 5 minutes sans y toucher, les prénoms reviennent seuls ; le
   gérant choisit 1, 2, 5, 15 ou 30 minutes, ou jamais. Changer de personne envoie les ventes qui attendent, comme une
   déconnexion.
3. **Le NIP** a de 4 à 8 chiffres ; 1234, 0000 et les suites sont refusés. Il n'ouvre rien ailleurs que sur une tablette
   partagée. Après cinq erreurs de suite, il faut le mot de passe, qui rend le NIP. Un mot de passe temporaire ou un accès
   retiré l'efface. Il est gardé haché, avec une clé qui n'est pas dans la base de données.
4. **Un administrateur entré avec un NIP** a les droits d'un gérant : l'équipe et la fermeture du compte demandent le mot de
   passe.
5. **Tablette perdue ou volée** : « Ne plus partager », depuis n'importe quel autre écran. Ce qui y était ouvert avec un NIP
   se ferme tout de suite.
6. La page « Qui sert ? » montre les prénoms de ceux qui ont un NIP, et l'initiale du nom quand deux prénoms sont pareils.
   Rien d'autre. La politique de confidentialité le dit.

## Le seul administrateur a perdu son mot de passe

QCMEV n'envoie aucun courriel : il n'y a pas de lien de réinitialisation. Après avoir vérifié à qui on parle, sur le
serveur (Coolify : terminal du service `backend`) :

```bash
node dist/cli/temporary-password.js <nom d'utilisateur>
```

La commande affiche un mot de passe temporaire une seule fois. Elle refuse un compte système et un accès retiré.

## Vérifier

```bash
cd backend && npx jest test/team-access test/stations                            # sans base
QCMEV_DB_TESTS=1 DATABASE_URL=… npx jest test/integration --runInBand             # PostgreSQL + simulateur
node tools/demo-video/check-team.mjs <demo.json> <dossier de captures>            # Chromium, sur une pile démarrée
node tools/demo-video/check-station.mjs <demo.json> <dossier de captures>         # la tablette partagée
```

## Limites connues

- UTL `SUP` n'est vérifié que contre notre simulateur. Ce que le vrai MEV-WEB répond pour un nom déjà retiré attend SW-73.
- Le nom inscrit au MEV-WEB ne se change pas après coup.
- Le nom d'utilisateur est unique dans tout QCMEV, pas seulement dans le restaurant.
