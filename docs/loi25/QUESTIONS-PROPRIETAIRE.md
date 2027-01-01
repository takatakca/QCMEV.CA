# Questions exactes au propriétaire — Loi 25, QCMEV.CA

2027-01-01 — Claude (cloud, Fable 5.2), pour Taktak. Chaque question se répond en une ligne. La réponse proposée est
celle qui ne coûte rien et qui garde la politique publiée vraie. Aucune n'engage un achat.

| N° | Question | Réponse proposée | Ce que la réponse débloque |
|---|---|---|---|
| Q-1 | Le serveur Coolify (`209.145.49.63`, bloc Contabo Inc., St. Louis, États-Unis selon ARIN) est-il bien aux États-Unis ? Quel centre de données indique le panneau Contabo ? | À lire dans le panneau Contabo (Matt seulement, aucune connexion par un agent) | Dit si l'évaluation de `EFVP-HEBERGEMENT.md` est obligatoire |
| Q-2 | Si le serveur est hors Québec : **oui ou non** à « aucun vrai marchand sur ce serveur avant que Pierre Lévesque ait signé l'évaluation » ? | Oui | Garde vraie la promesse du § 4 de la politique ; le simulateur avec données fictives reste permis |
| Q-3 | Le courriel du responsable reste-t-il `takatak.ca@gmail.com`, ou une autre adresse ? | Une adresse du domaine, quand elle existe ; sinon garder celle-ci | Variable `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` (déjà `docs/TASK_QUEUE.md` A-7) |
| Q-4 | Pierre Lévesque accepte-t-il par écrit la fonction de responsable, et qui le remplace en son absence ? | Oui, avec un remplaçant nommé | Délégation écrite que la loi demande quand ce n'est pas le plus haut dirigeant |
| Q-5 | Combien de temps garder un compte **après sa fermeture**, hors documents fiscaux ? | 12 mois, puis destruction ou anonymisation | `CONSERVATION.md` ligne C-2, puis une tâche de code |
| Q-6 | Combien de temps garder le journal d'audit (connexions, gestes) ? | 24 mois | `CONSERVATION.md` ligne C-5, puis une tâche de code |
| Q-7 | Où se tient le registre réel des incidents et des demandes, et qui y a accès ? | Un dossier Drive privé, accès : Matt et Pierre Lévesque | Rend utilisables `REGISTRE-INCIDENTS.md` et `PROCEDURE-DEMANDES.md` |
| Q-8 | Oui ou non à la fusion de la PR #16 (export et correction en libre-service) ? | Oui | Ferme l'écart entre la politique § 7 et le produit |

## La seule ligne dont Taktak a besoin aujourd'hui

> Matt : **oui ou non** — fusionner la PR #16 de QCMEV.CA à la tête `fc4b795884ed49a5ccea9e24d3605a959dee77fa`
> (https://github.com/takatakca/QCMEV.CA/pull/16) ?

Les questions Q-1 à Q-7 peuvent attendre le premier vrai marchand. Q-1 et Q-2 doivent être réglées **avant** lui.
