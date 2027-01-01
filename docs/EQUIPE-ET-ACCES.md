# Équipe, mots de passe et accès

2027-01-01 — Claude (cloud, Opus 5.6), pour Taktak. Code : `backend/src/operators/team.ts`, `backend/src/auth/auth.ts` ;
écrans : `frontend/src/pages/team.tsx`, `account.tsx`, `login.tsx`.

## Ce que chacun peut faire

| | Caissier | Gérant | Administrateur |
|---|---|---|---|
| Ventes, réimpression | oui | oui | oui |
| Notes de crédit, appareils, certificats, rapports | – | oui | oui |
| Voir l'équipe | – | oui | oui |
| Ajouter quelqu'un, changer un rôle, mot de passe temporaire, retirer ou rendre un accès | – | – | oui |
| Changer son propre mot de passe (« Mon compte ») | oui | oui | oui |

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
6. **Mot de passe** : 12 caractères ou plus, 72 octets au plus (bcrypt ignore le reste sans le dire). Dix essais par minute
   et par adresse, à la connexion comme au changement.
7. **Journal** : chaque geste y est, avec son auteur (`userId`) et la personne visée (`entityId`). Jamais un mot de passe.

## Le seul administrateur a perdu son mot de passe

QCMEV n'envoie aucun courriel : il n'y a pas de lien de réinitialisation. Après avoir vérifié à qui on parle, sur le
serveur (Coolify : terminal du service `backend`) :

```bash
node dist/cli/temporary-password.js <nom d'utilisateur>
```

La commande affiche un mot de passe temporaire une seule fois. Elle refuse un compte système et un accès retiré.

## Vérifier

```bash
cd backend && npx jest test/team-access                                          # sans base
QCMEV_DB_TESTS=1 DATABASE_URL=… npx jest test/integration --runInBand             # PostgreSQL + simulateur
node tools/demo-video/check-team.mjs <demo.json> <dossier de captures>            # Chromium, sur une pile démarrée
```

## Limites connues

- UTL `SUP` n'est vérifié que contre notre simulateur. Ce que le vrai MEV-WEB répond pour un nom déjà retiré attend SW-73.
- Le nom inscrit au MEV-WEB ne se change pas après coup.
- Le nom d'utilisateur est unique dans tout QCMEV, pas seulement dans le restaurant.
