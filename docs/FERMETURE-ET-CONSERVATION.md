# Fermer un compte, lire le journal, conserver et effacer

2027-01-01 — Claude (cloud, Opus 5.6), pour Taktak. Code : `backend/src/operators/closure.ts`,
`backend/src/logging/audit-trail.ts`, `backend/src/retention/retention.ts` ; écrans : pages « Équipe », « Journal
d'activité » et « Paramètres ». Mots de passe, rôles et accès : `docs/EQUIPE-ET-ACCES.md`.

## Ce qui attend Matt

Aucune durée n'est choisie dans le code. Tant que **Q-5** (compte fermé) et **Q-6** (journal) n'ont pas de réponse
(`docs/loi25/QUESTIONS-PROPRIETAIRE.md`), rien n'est effacé. Une fois les réponses données, il reste à lancer la commande
plus bas et à écrire les durées dans la politique de confidentialité (§ 5), en FR/EN/ES.

## Fermer le compte d'une personne

Pour quelqu'un qui est parti pour de bon, ou qui le demande. Page « Équipe » : « Retirer l'accès », puis « Fermer le
compte » (administrateur seulement, jamais son propre compte).

- L'accès est coupé tout de suite, comme pour un départ ordinaire ; le MEV-WEB est avisé dès que c'est possible.
- La durée de conservation commence. Rien n'est effacé, et les ventes restent au dossier.
- « Rendre l'accès » rouvre le compte, tant que l'identité n'est pas effacée.

## Fermer le compte de l'entreprise

Page « Paramètres », dernière carte (administrateur seulement). Il faut écrire le nom de l'entreprise et son mot de passe.

La fermeture est **refusée** tant qu'il reste :
- une vente signée à transmettre (elle a 48 heures pour partir) ;
- un certificat actif : il se désactive d'abord, dans la même carte. Un appareil sans certificat ne facture plus.

Ensuite : les administrateurs consultent et ne modifient plus rien ; les gérants et les caissiers n'ont plus accès. Trois
gestes restent ouverts aux administrateurs : rouvrir le compte, changer son mot de passe, corriger son nom (Loi 25).
Les ventes refusées par le MEV-WEB et pas encore réglées (refaites, ou réglées par un gérant) sont signalées, mais ne bloquent pas.

## Journal d'activité

Page « Journal d'activité » (gérants et administrateurs) ou `GET /api/operators/audit?take&before&userId&type`. Avant, le
journal s'écrivait sans qu'aucune page ni route ne permette de le lire.

- Une entrée garde des identifiants, **jamais un nom**. Le nom affiché est lu dans le compte : quand l'identité est
  effacée, elle disparaît aussi du journal.
- Ce que le système dit au MEV-WEB au sujet d'une personne est affiché « automatique », pas comme un geste de cette personne.

## Effacer ce qui est échu

Une commande, sur le serveur (Coolify : terminal du service `backend`). Aucune tâche automatique, aucune variable, aucune
durée par défaut.

```bash
npm run retention                                                             # ce qui existe ; rien n'est échu
npm run retention -- --closed-account-months=N --access-log-months=N          # essai à blanc : ce qui serait effacé
npm run retention -- --closed-account-months=N --access-log-months=N --apply  # efface ; définitif
```

Faire une sauvegarde d'abord (`scripts/db-backup.sh`). La réponse est un JSON qui ne contient que des nombres. Codes de
sortie : 0 fait, 64 mauvais argument (rien lu, rien écrit), 1 échec.

| Ce qui est échu | Effacé | Gardé |
|---|---|---|
| Compte d'une personne, N mois après sa fermeture ou celle de l'entreprise | Prénom, nom, nom d'utilisateur, mot de passe, lien d'intégration, dernière connexion | La ligne vide, à laquelle les ventes sont rattachées. Le nom inscrit au MEV-WEB, dans le compte si une vente ou un rapport le porte, et **dans tous les cas dans les échanges avec le MEV-WEB** (voir plus bas) |
| Entreprise fermée depuis N mois | Téléphone, courriel | Nom, adresse, NEQ, TPS, TVQ : ils sont sur les factures |
| Journal, entrées de plus de N mois | Connexions, mots de passe refusés, gestes sur les comptes, exports et corrections Loi 25 | Tout ce qui documente une vente, un certificat ou une transmission |

Jamais touchés, quelle que soit la durée : ventes, rapports, menus gardés, échanges avec le MEV-WEB, certificats, appareils. Leur propre
durée (C-1 de `docs/loi25/CONSERVATION.md`) est à confirmer avec le comptable.

**À dire à la personne qui demande un effacement** : les échanges avec le MEV-WEB (`MevRequestLog`) gardent le nom sous
lequel elle a été inscrite à Revenu Québec, même si elle n'a jamais fait de vente. Ils prouvent la transmission et suivent
la durée C-1. Un test cherche le nom dans toutes les tables et refuse tout autre endroit.

Un compte dont le retrait du MEV-WEB n'est pas encore passé attend : son nom est nécessaire pour l'aviser. La commande le
compte à part (`waitingForMevRemoval`).

## Désactiver un certificat

`POST /api/certificates/:id/revoke` répond 409 `waiting_transactions` tant que des ventes signées avec ce certificat
attendent : sans lui, elles ne pourraient plus partir. `{"force": true}` passe outre (clé volée, par exemple) ; les ventes
restent alors en attente. Une vente en cours de signature est attendue, puis comptée.

Un renouvellement n'a pas ce problème : il envoie d'abord les ventes en attente (`SPEC_GAPS.md` n° 9).

## Vérifier

```bash
cd backend && npx jest test/closure                                               # sans base
QCMEV_DB_TESTS=1 DATABASE_URL=… npx jest test/integration --runInBand             # PostgreSQL + simulateur
node tools/demo-video/check-closure.mjs <demo.json> <dossier de captures>         # Chromium, sur une pile démarrée
```

## Limites connues

- Effacer les comptes d'une entreprise fermée efface aussi ceux de ses administrateurs : plus personne n'y entre. Les
  ventes restent dans la base ; il faut alors passer par le serveur pour les remettre à qui y a droit.
- « Effacer » enlève les champs qui nomment la personne. Ce n'est pas une « anonymisation » au sens du règlement québécois,
  qui a ses propres conditions.
- Un effacement demandé avant l'échéance, pour une seule personne, n'a pas encore de commande.
- Les sauvegardes gardent l'ancien contenu jusqu'à leur propre fin (C-6).
- L'annulation d'un certificat auprès de Revenu Québec (CRT `SUP`) n'est pas faite : sa forme exacte attend SW-73.
- Vérifié seulement contre notre simulateur. Rien n'est déployé.
