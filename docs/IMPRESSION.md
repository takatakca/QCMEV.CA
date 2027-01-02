# QCMEV.CA — imprimer les factures

Écrit le 2027-01-01. Signé : Claude (cloud, Opus 5.6) pour Taktak. Décision D-16. **Jamais essayé sur une vraie imprimante** :
les preuves viennent de Chromium, pas d'un rouleau de papier.

## La règle

Une facture, une note de crédit ou une addition s'imprime une seule fois. Une autre copie pour le client est une
reproduction (`RPR`) ; une copie pour le commerce est un duplicata (`DUP`). Chacune est une nouvelle transaction, transmise
au MEV-WEB. Source : Revenu Québec, page « Modes d'impression ».

Une vente payée a toujours une facture, à remettre au client : lui demander s'il en veut une ne suffit pas. Source : « Remise de
la facture ou de la note de crédit – Secteur de la restauration » (décision D-25).

| Situation | Ce que fait le tableau de bord |
|---|---|
| Vente, note de crédit, reproduction ou copie du commerçant sur papier | Le document s'imprime dès qu'il est émis |
| Document déjà imprimé, sur n'importe quel écran | Plus de bouton « Imprimer » ; « Reproduction » à la place |
| Rien n'est sorti de l'imprimante | « Réessayer » : le même document, et le journal d'activité dit qui et quand |
| Commande à une table | Transmise sans imprimer, à chaque ajout ; « Imprimer l'addition », à la fin du repas, émet la dernière version et l'imprime |
| Reçu de fermeture, le client ayant déjà l'addition | Facultatif si rien ne s'ajoute, sauf le mode de paiement ; à remettre avec un pourboire |
| Facture électronique | Pas d'impression ; une reproduction sur papier, si le client la demande |
| Vente de Food Hub | Food Hub l'imprime ; ici, une reproduction seulement |
| Document refusé par le MEV-WEB | Il ne s'imprime pas tout seul : on le refait, et c'est le nouveau qui s'imprime pour le client. « L'imprimer quand même » reste possible |
| Commande d'impression du navigateur (Ctrl+P) | Un avis, jamais la facture |

## Deux papiers qui ne sont pas des factures

Rien n'est signé ni transmis, et aucun montant n'y est écrit. Les deux sortent sur le même rouleau que les factures.

**Le bon de cuisine** (`backend/src/transactions/kitchen.ts`, décision D-47). Sur la page d'une commande, ou d'une vente au comptoir
du jour : la table ou le numéro à appeler, l'heure, qui sert, les articles et leurs précisions.

- Il dit seulement ce que la cuisine n'a pas encore, et ce qu'elle ne doit plus préparer. Séparer, grouper ou déplacer ne
  redemande rien : chaque plat est demandé une fois.
- « Sur cet appareil, l'imprimer à chaque commande » : il sort tout seul, après la facture s'il y en a une. Ce sont deux
  impressions : la seconde peut aller à l'imprimante de la cuisine.
- Rien n'est sorti : « Réimprimer le dernier bon » redonne le même.
- Une vente de Food Hub n'en a pas ici : Food Hub a sa cuisine.

**Le document complémentaire** (`frontend/src/components/CompanyDocument.tsx`, décision D-46). À partir de 500 $, taxes comprises : le
nom du client et les modalités de paiement, avec le numéro et la date de la facture. Une entreprise en a besoin pour ses demandes
de CTI et de RTI. Le nom n'est ni gardé, ni envoyé : il passe du clavier au papier.

## Régler l'imprimante

1. Brancher l'imprimante et installer son pilote. Papier : rouleau de 80 mm ou de 58 mm, ou feuille ordinaire.
2. Dans Takatak MEV : Paramètres, « Imprimer une page d'essai ». Ce n'est pas une facture et rien n'est transmis.
3. Dans la fenêtre d'impression, choisir l'imprimante et son papier, puis décocher « En-têtes et pieds de page ».
4. La ligne de chiffres doit finir par 2, à droite. Si elle est coupée, le papier choisi n'est pas le bon.

Pour que la facture sorte sans qu'on touche à cette fenêtre, Chrome a l'option de lancement `--kiosk-printing` : il appuie
lui-même sur « Imprimer », avec l'imprimante et le papier choisis avant. Non essayée ici.

## Ce qui est vérifié

- `backend/test/integration/printing.spec.ts` : une seule impression, même avec six demandes au même instant ; le support
  déclaré de chaque copie ; les droits.
- `tools/demo-video/check-print.mjs` : pour des papiers de 80, 72, 58 et 48 mm et une feuille lettre, rien d'autre que le
  document, les 42 colonnes dans la largeur imprimable, le code QR à 40 mm, une seule page.
- `tools/demo-video/check-slips.mjs` : le bon de cuisine et le document complémentaire, seuls sur un rouleau de 80 mm, sans montant.
- À la main, le 2027-01-01 : le code QR relu sur ces cinq papiers, rendus à 203 points par pouce (la résolution courante des
  imprimantes thermiques). Son contenu est identique.

## Ce qui reste

- Essayer sur une vraie imprimante de 80 mm et une de 58 mm, sous Windows et Android.
- La taille du code QR (40 mm) est un choix pour la lecture : les pages publiques n'en donnent aucune.
- Savoir ce que Revenu Québec attend quand l'imprimante tombe en panne (`SPEC_GAPS.md`, ligne 33).
