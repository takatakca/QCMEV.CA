# Calendrier de conservation proposé — QCMEV.CA

2027-01-01 — Claude (cloud, Fable 5.2), pour Taktak. **Proposition.** La loi demande de détruire ou d'anonymiser un
renseignement quand sa fin est accomplie, sauf délai prévu par une loi. Deux durées sont à fixer par Matt (Q-5, Q-6 de
`QUESTIONS-PROPRIETAIRE.md`). Mise à jour du 2027-01-01 (Opus 5.6) : l'outil existe, sans aucune durée choisie
(`docs/FERMETURE-ET-CONSERVATION.md`). Rien n'est effacé tant que Matt n'a pas répondu.

| N° | Renseignement | Durée proposée | Pourquoi | Dans le code aujourd'hui |
|---|---|---|---|---|
| C-1 | Ventes, rapports, fermetures de caisse, menus gardés (aucun renseignement personnel), journaux de transmission MEV-WEB ; avec elles, le nom du client sur une note de crédit et le masque de celui d'une facture électronique | 6 ans après la fin de la dernière année visée | Registres fiscaux (Loi sur l'administration fiscale ; Loi de l'impôt sur le revenu) — délai à confirmer avec le comptable | Gardés sans limite |
| C-2 | Compte d'un exploitant fermé (coordonnées, comptes du personnel) | **À fixer** — proposé : 12 mois après la fermeture | Répondre aux demandes et aux litiges, puis détruire | Fermeture : fait. Effacement : `npm run retention`, durée à donner |
| C-3 | Nom d'un employé lié à des ventes gardées (C-1) | Aussi longtemps que les ventes | Le registre fiscal nomme l'utilisateur | Nom inscrit au MEV-WEB gardé si une vente ou un rapport le porte, et dans les échanges avec le MEV-WEB (C-1) dans tous les cas ; le reste du compte suit C-2 |
| C-4 | Compte d'un employé parti, sans vente | Comme C-2 | Plus de fin | « Fermer le compte » (page Équipe), puis comme C-2 |
| C-5 | Journal d'audit | **À fixer** — proposé : 24 mois | Sécurité et preuve | Connexions et gestes sur les comptes : `npm run retention`, durée à donner. Ce qui documente une vente ou un certificat suit C-1 |
| C-6 | Sauvegardes | 30 jours glissants | Reprise après incident | Hors du code : réglage du serveur |
| C-7 | Registre des incidents | 5 ans après la prise de connaissance | Règlement sur les incidents de confidentialité | Hors du code |
| C-8 | Registre des demandes d'accès et de correction | **À fixer** — proposé : 3 ans après la réponse | Preuve du traitement | Hors du code |

## Ce qui suivra dans le code, une fois Q-5 et Q-6 répondues

1. [x] 2027-01-01 — Fermeture d'un compte, et du compte de l'entreprise, par un administrateur.
2. [x] 2027-01-01 — Outil qui efface les comptes fermés depuis plus de la durée C-2, sans toucher aux ventes (C-1, C-3).
3. [x] 2027-01-01 — Le même outil purge les connexions et les gestes sur les comptes plus vieux que C-5.
4. [ ] Après les réponses de Matt : lancer l'outil avec ses durées, décider s'il tourne à date fixe, et mettre les durées
       dans la politique (§ 5), en FR/EN/ES.
