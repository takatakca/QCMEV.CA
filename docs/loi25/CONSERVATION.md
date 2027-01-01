# Calendrier de conservation proposé — QCMEV.CA

2027-01-01 — Claude (cloud, Fable 5.2), pour Taktak. **Proposition.** La loi demande de détruire ou d'anonymiser un
renseignement quand sa fin est accomplie, sauf délai prévu par une loi. Deux durées sont à fixer par Matt (Q-5, Q-6 de
`QUESTIONS-PROPRIETAIRE.md`). Aucune tâche du code n'applique encore ce calendrier.

| N° | Renseignement | Durée proposée | Pourquoi | Dans le code aujourd'hui |
|---|---|---|---|---|
| C-1 | Ventes, rapports, journaux de transmission MEV-WEB | 6 ans après la fin de la dernière année visée | Registres fiscaux (Loi sur l'administration fiscale ; Loi de l'impôt sur le revenu) — délai à confirmer avec le comptable | Gardés sans limite |
| C-2 | Compte d'un exploitant fermé (coordonnées, comptes du personnel) | **À fixer** — proposé : 12 mois après la fermeture | Répondre aux demandes et aux litiges, puis détruire | Rien ne ferme ni ne détruit un compte |
| C-3 | Nom d'un employé lié à des ventes gardées (C-1) | Aussi longtemps que les ventes | Le registre fiscal nomme l'utilisateur | Gardé |
| C-4 | Compte d'un employé désactivé, sans vente | Comme C-2 | Plus de fin | Désactivé, jamais détruit |
| C-5 | Journal d'audit | **À fixer** — proposé : 24 mois | Sécurité et preuve | Gardé sans limite |
| C-6 | Sauvegardes | 30 jours glissants | Reprise après incident | Hors du code : réglage du serveur |
| C-7 | Registre des incidents | 5 ans après la prise de connaissance | Règlement sur les incidents de confidentialité | Hors du code |
| C-8 | Registre des demandes d'accès et de correction | **À fixer** — proposé : 3 ans après la réponse | Preuve du traitement | Hors du code |

## Ce qui suivra dans le code, une fois Q-5 et Q-6 répondues

1. Fermeture d'un compte par l'admin de l'exploitant (désactivation, date de fermeture).
2. Tâche planifiée : anonymiser les comptes fermés depuis plus de la durée C-2, sans toucher aux ventes (C-1, C-3).
3. Tâche planifiée : purger le journal d'audit plus vieux que C-5.
4. Mettre la durée dans la politique (§ 5), en FR/EN/ES.

Ces tâches demandent une migration : à faire dans une PR à part, jamais pendant un déploiement en cours.
