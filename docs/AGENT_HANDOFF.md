# QCMEV.CA — relève pour l'agent suivant

## Passe du 2027-01-02 — le livre des ventes (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-livre-des-ventes-20270102`, posée sur les deux papiers : elle contient toutes les PR ouvertes, #22 et #24 à #51. Serveur : `backend/src/reports/sales-book.ts`, une ligne par jour, trois lectures et les fermetures de caisse dans une seule transaction en lecture répétable. Aucune migration. **Chaque ligne s'équilibre** : la somme des modes de paiement est celle des ventes nettes, de la TPS, de la TVQ, des pourboires et de l'arrondi du comptant ; un nouveau montant sur une transaction doit entrer des deux côtés. **Un pourboire rendu par une correction** n'est pas dans la note de crédit : `CORRECTED_SQL` (`transactions/sales.ts`) le retire, pour la liste, le rapport et le livre, comme `closings/summary.ts` ; tout nouveau total de pourboires doit en tenir compte. Site : `components/ReportFrame.tsx` porte maintenant la période, la caisse, l'adresse et la lecture de tous les rapports ; un nouveau rapport passe par `useReport`. `lib/book.ts` fait les sommes par mois. Les lignes 101, 103 et 203 viennent du guide FPZ-2034.G de Revenu Québec ; les pages de l'Agence du revenu du Canada décrivent un autre formulaire. Un an de 95 000 ventes se lit en moins d'une demi-seconde. Règles : D-49. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — le bon de cuisine et le document complémentaire (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-deux-papiers-20270102`, posée sur les deux étapes, où la PR #48 (montant dû) est fusionnée : elle contient toutes les PR ouvertes, #22 et #24 à #50. Serveur : `backend/src/transactions/kitchen-state.ts` (le calcul, sans base de données) et `kitchen.ts` (la route). Une migration, additive : `Transaction.kitchen`, un JSON qui dit ce que la cuisine a de cette addition, et le dernier bon. **Un geste qui remplace une ou plusieurs additions passe `before`** à `TransactionsService.issue` : leurs identifiants, dans l'ordre des documents émis ; `handOn` répartit alors ce que la cuisine a. Oublié, la cuisine se ferait redemander tout. Le verrou est celui de la caisse, comme pour tout ce qui décide d'une addition. Les plats se comptent par nom et par ce qui est écrit dessous ; « Nachos (1/3) » vaut un tiers de « Nachos ». Site : `components/KitchenSlip.tsx`, `CompanyDocument.tsx` ; `printAfter` (`lib/print.ts`) attend la fin de l'impression en cours. **Un papier ne va jamais dans une rangée (`flex`)** : il n'y a aucune largeur, et s'imprime vide ; `check-slips.mjs` regarde ce qui sort vraiment. Le document complémentaire n'existe que dans le navigateur : ne rien en garder. Règles : D-46, D-47, `docs/IMPRESSION.md`. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — la vérification en deux étapes (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-deux-etapes-20270102`, posée sur la page de secours, où la PR #47 (contrat, boissons, précisions) est fusionnée : elle contient toutes les PR ouvertes, #22 et #24 à #47. Serveur : `backend/src/auth/two-steps.ts` (les routes et les règles), `totp.ts` (RFC 6238, sans dépendance, vérifié contre les valeurs des RFC 4226, 4648 et 6238), et dans `auth.ts` la connexion qui répond un `ticket` au lieu d'une session. Une migration, additive : six colonnes sur `SEVUser`. **Un jeton qui a un champ `for` n'est jamais une session** : `JwtStrategy.validate` le refuse ; tout nouveau ticket doit passer par `AuthService.ticket`. **Ce qui remplace ou retire un mot de passe prend aussi `NO_TWO_STEPS`**, comme `NO_PIN` : sinon, quelqu'un reste dehors. Les essais sont comptés avant que le code soit regardé, dans la même requête : ne pas séparer les deux. Site : `components/TwoSteps.tsx` (« Mon compte »), `LoginCode.tsx` (la deuxième étape), `lib/i18n-two-steps.ts`. Dans les contrôles Chromium, `authenticator()` de `lib.mjs` donne les codes ; chacun ne sert qu'une fois, d'où quelques attentes. Règles : D-43 et `docs/EQUIPE-ET-ACCES.md`. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — une page ouverte sans connexion (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-hors-connexion-20270102`, posée sur les premiers pas et l'aide : elle contient tout ce que ceux-ci contiennent. `frontend/public/sw.js` répond à une seule chose, une page qui s'ouvre (`mode: navigate`), et seulement quand le réseau échoue ou qu'un relais répond 502, 503 ou 504 : il montre `frontend/public/hors-ligne.html`. **Ne rien ajouter à ce qu'il garde** sans une nouvelle décision : une caisse ne doit jamais montrer une vieille version. Modifier `hors-ligne.html` change le nom du cache dans `sw.js` : `scripts/offline-page.test.mjs` échoue et dit lequel écrire. Il n'est enregistré qu'en production (`_app.tsx`). Dans les contrôles Chromium, `lib.mjs` le coupe par défaut ; `check-offline.mjs` le laisse travailler et coupe la connexion pour de vrai. Règles : D-42. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — les premiers pas et l'aide (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-premiers-pas-20270102`, posée sur le rapport des ventes : elle contient tout ce que celui-ci contient. Serveur : `GET /api/operators/first-steps` (`backend/src/operators/first-steps.ts`), une lecture, rien de gardé, sans migration. Site : `components/FirstSteps.tsx` (au tableau de bord, pour les gérants, jusqu'à la première transaction réelle), `?formation=1` coche « Mode formation » dans `transactions/new.tsx`, et la page Appareils reprend `AttentionList` pour finir une caisse. L'aide : **tout est dans `lib/help.ts`**, en trois langues ; `GROUPS` dit sur quelles pages la bulle propose chaque question. Un mot entre guillemets doit être écrit à l'écran : `backend/test/dashboard-help.spec.ts` le cherche dans les fichiers du site. Un bouton qui change de nom fait échouer ce test : corriger l'aide dans les trois langues. La bulle (`HelpBubble.tsx`) charge `HelpPanel.tsx` après la page, pour que la réponse à une panne soit là sans connexion. Contrôle : `check-start.mjs`, aussi dans la CI. Règles : D-41 ; `SPEC_GAPS.md`, ligne 38. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — le rapport des ventes (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-rapport-ventes-20270102`, posée sur la numérisation (PR #45), où la PR #43 (menus gardés) est fusionnée : elle contient toutes les PR ouvertes, #22 et #24 à #45. Serveur : `backend/src/reports/sales-report.ts` (`GET /api/reports/sales`, et `/items` en CSV), une seule lecture de la base (`REPEATABLE READ`), sans migration. Ce qui compte comme une vente est écrit à deux endroits qui doivent rester pareils : `COUNTED` et `COUNTED_SQL` (`transactions/sales.ts`) ; `integration/sales-report.spec.ts` compare leurs totaux. La personne d'une vente refaite, corrigée ou remboursée se retrouve en remontant `redoOfId` et `relatedTransactionId` : un nouveau geste qui remplace une vente doit remplir l'un des deux. Une année de 95 000 ventes se lit en 1,4 à 2,4 secondes ici. Site : `pages/reports/sales.tsx`, `lib/report.ts` (colonnes, échelle, mots ; testé côté backend, sans React), `components/Columns.tsx` (le graphique : pointeur, doigt, flèches, tableau). « Rapports » mène maintenant à cette page ; le rapport de l'utilisateur est à côté (`components/ReportTabs.tsx`). Contrôle : `check-report.mjs`, qui recalcule chaque chiffre à partir des ventes, aussi dans la CI. Règles : D-38. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — un contrat, les boissons comprises, les précisions (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-contrat-20270102`, posée sur `claude/qcmev-menus-gardes-20270102` (PR #43). Règles : `backend/src/transactions/item-details.ts`. Une migration, additive : `details`, `drinks` et `contract` sur `TransactionItem`, `drinks` sur `MenuItem` et `MenuItemVersion`. **Un article porte ce qu'on dit sous lui** : `detailLines` en fait les lignes, à l'envoi (`toMevItems`) et à l'impression (`receipt.service.ts`), et chaque document qui copie un article le copie avec (`linesOf`). Une ligne de plus sous un article se fait là, jamais comme un article de plus à 0 $. Le serveur écrit « Contrat 2027-014 : Service de traiteur » ; le site écrit le même nom avant d'émettre (`contractName`, comparés par `backend/test/item-details.spec.ts`). Les boissons sont comptées pour la quantité de la ligne : deux entrées, « Comprend 2 boissons » ; une des deux remboursée, « Comprend 1 boisson ». Site : `ContractFields.tsx`, `ItemDetails.tsx`, les boutons de `PriceChanges.tsx`, et `drinksNamed` dans `lib/menu.ts` (un article tapé sous son nom du menu apporte ses boissons). Contrôle : `tools/demo-video/check-contract.mjs`, aussi dans la CI. Décision D-39 ; ce que Revenu Québec ne publie pas : `SPEC_GAPS.md`, ligne 49. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — le montant dû d'un paiement comptant (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-montant-du-20270102`, posée sur `claude/qcmev-contrat-20270102`. Source, jamais utilisée avant par le projet : la page « Montants à transmettre ». Règle : `paidInCash` dans `backend/src/transactions/trans-builder.ts`, appelée par tout ce que le personnel émet et qui se paie (vente, reçu d'une addition, facture corrigée, note de crédit, prix changé après coup). Aucune migration : les colonnes `adjustCents` et `amountDueCents` attendaient vides depuis le début, et le rapport de l'utilisateur les additionnait déjà. **Le total signé ne change jamais.** Une copie reprend les deux montants de l'original (`contentOf`), même vides. `creditNote` ne les calcule que pour un remboursement fait à la main (`byHand`) : Food Hub dit lui-même ce qu'il rend. Le tiroir (`closings/summary.ts`) arrondit de la même façon : `test/integration/amount-due.spec.ts` compare les deux, avec le rapport et le fichier CSV, qui a une colonne de plus. Décision D-40 ; ce que Revenu Québec ne publie pas, dont les versements : `SPEC_GAPS.md`, ligne 50. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — garder les menus (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-menus-gardes-20270102`, posée sur `claude/qcmev-descriptions-exigees-20270102`. Règles : `backend/src/menu/menu-history.ts`. Une migration, additive : `MenuItem.contents`, et la table `MenuItemVersion` (une ligne par version d'un article, `until` vide pour celle en vigueur). **Tout code qui change le menu doit passer par `changingMenu`** : il verrouille la ligne de l'entreprise, puis `keepVersions` compare le menu avec ce qui est gardé, avant et après. Il n'y a donc rien à noter geste par geste, et un menu changé par la version précédente du logiciel, après un retour en arrière, est rattrapé au changement suivant ou à la première consultation. Site : `pages/menu/history.tsx`, le champ « Ce qu'il comprend » de `menu.tsx`, `isGeneric` dans `lib/menu.ts` (les noms qui ne disent pas ce qui est servi), et le lien depuis une facture. `startOfDay` (`common/time.ts`) : le début d'un jour civil ici. Contrôles : `backend/test/integration/menu-history.spec.ts`, `tools/demo-video/check-menu-history.mjs`, aussi dans la CI. Décision D-36 ; ce que Revenu Québec ne publie pas : `SPEC_GAPS.md`, ligne 47. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — les descriptions exigées par Revenu Québec (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-descriptions-exigees-20270102`, où sont fusionnées la PR #38, la PR #40 et la branche `claude/qcmev-grouper-additions-20270102` : elle contient les PR #24 à #40, et le groupement des additions. Source, jamais utilisée avant par le projet : la page « Description suffisamment détaillée de chaque repas, bien ou service » (restauration). Règles : `backend/src/transactions/descriptions.ts` (`saleLines` : des articles saisis aux lignes de la vente), le même calcul côté site dans `frontend/src/lib/price-changes.ts` (`priceSale`, qui remplace `sale-preview.ts` ; `enteredSale` relit un document émis pour le formulaire), comparés sur 600 ventes par `descriptions.spec.ts`. Une ligne de rabais, de frais, de forfait ou d'annulation a un `kind` ; un article ordinaire n'en a pas. `refunds.ts` et `lib/refund.ts` : ces lignes suivent l'article remboursé, comparés sur 800 ventes. **Toute liste d'articles à choisir doit écarter les lignes avec un `kind`, et leur faire suivre les articles** : `isSold` pour un remboursement ; pour une addition séparée, `splitLines` et `splitPreview` font de chaque part une vente comme une autre (`enteredOf` relit ce qui avait été saisi, `saleLines` refait les lignes), comparés sur 800 additions. Grouper et déplacer (`together` et `takeOut` dans `group.ts`, le même calcul côté site dans `frontend/src/lib/group.ts`) : comparés sur 1200 tirages. Site : `PriceChanges.tsx`, `CloseBill.tsx` (annuler). Une migration, additive : quatre colonnes de `TransactionItem`. Contrôles : `integration/descriptions.spec.ts`, `check-discount.mjs`, aussi dans la CI. Décisions D-31 et D-32 ; ce que Revenu Québec ne publie pas : `SPEC_GAPS.md`, lignes 45 et 46. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — ce que le MEV-WEB a refusé (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-ventes-refusees-20270102`, où la PR #36 est fusionnée : elle contient les PR #24 à #36. La fermeture de caisse lit les ventes refusées par `summaryOf` (`closings.ts`) : le premier document dit dans quelle fermeture l'argent a bougé, celui qui compte aujourd'hui dit combien. Règles : `backend/src/transactions/refused.ts` (refaire une transaction, les refaire toutes, dire ce qu'elle est devenue) et `refused-state.ts` (ce qui reste à régler, ce qui compte encore). `issue({ redoOf })` règle l'ancienne et crée la nouvelle dans la même transaction de base. `submitBatch` écrit le doute (`Transaction.maybeReceived`) avant l'envoi, et ne l'efface qu'avec la réponse, ou quand rien n'est parti (`MevUnreachableError.maybeReceived`) ; hors panne, il envoie une vente à la fois. **Tout nouveau total de ventes doit prendre `COUNTS`**, sinon une vente refaite compte deux fois. Tableau de bord : un refus reste jusqu'à ce qu'il soit réglé, et `batchToCheck` rappelle « Mon dossier ». Site : `RefusedSale.tsx`, `RedoRefused.tsx` ; `signOut` (`lib/session.ts`) envoie ce qui attend ; `statusChanged` (`lib/mev-status.ts`) rafraîchit le bandeau. Simulateur : `refuseNext` et `lostAnswers`. Une migration, additive : trois colonnes de `Transaction`, une d'`Operator`, deux index. Contrôles : `refused.spec.ts`, `check-refused.mjs`, aussi dans la CI. Règles : `docs/DECISIONS.md`, D-27 ; ce que Revenu Québec ne publie pas : `SPEC_GAPS.md`, ligne 44. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-01 — le service aux tables, selon le scénario publié (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-service-aux-tables-20270101`, où les PR #31 et #32 sont fusionnées : elle contient les PR #24 à #32. Source, jamais utilisée avant par le projet : la page de Revenu Québec « Remise de la facture ou de la note de crédit – Secteur de la restauration ». Saisie (`transactions/new.tsx`) : service et table en haut ; aux tables, « Enregistrer la commande » (addition, `formImpr NON`) ; le service est gardé par le navigateur ; une table qui a déjà une addition est signalée, et ce qui est saisi s'y ajoute (`?ajout=saisie`). `CloseBill.tsx` : « Imprimer l'addition » émet la dernière version en un geste (`POST /transactions/:id/revise` sans `items`) ; le reçu n'est facultatif que si le client a l'addition et que rien ne s'y ajoute, sauf le mode de paiement. `assertGiven` et `supportAfter` (`trans-builder.ts`) : une facture ou une note de crédit émise par le personnel est toujours à remettre au client. Le contrat de Food Hub est inchangé. Aucune migration. Contrôles : `bills.spec.ts`, `check-bills.mjs`, et la vidéo de démonstration suit le scénario. Règles : `docs/DECISIONS.md`, D-25 ; ce qui reste à confirmer : `SPEC_GAPS.md`, ligne 42. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-01 — modifier une addition déjà remise (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-facture-revisee-20270101`, posée sur la PR #29, qui contient les PR #24 à #28 : elle les contient aussi. Ajouts : `POST /api/transactions/:id/revise` (`backend/src/transactions/bills.ts`), `bill-state.ts` refait (la version qui compte, qui attend encore ; recalculé après chaque émission et chaque refus), `TransactionsService.refuse` (un refus attend la signature en cours sur le même appareil), page `frontend/src/pages/transactions/[id]/revise.tsx`, qui remplit le formulaire de vente. Modifier a la même clé que fermer et annuler (PR #27). Une migration, additive : `Transaction.replaces`. Contrôles : `bills.spec.ts`, `same-request.spec.ts`, `check-bills.mjs`, `check-once.mjs`, tous dans la CI. Réparé : `tools/demo-video/record.mjs`, que la fenêtre d'inscription arrêtait à la connexion. Règles : `docs/DECISIONS.md`, D-19 ; ce que Revenu Québec ne publie pas : `SPEC_GAPS.md`, ligne 39. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-01 — de l'addition au reçu de fermeture (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-fermer-addition-20270101`, posée sur la PR #24 (tableau de bord) et sur `claude/qcmev-imprimer-facture-20270101` : à fusionner après elles. Ajouts : `backend/src/transactions/bills.ts` (fermer, parti sans payer, saisie annulée), `bill-state.ts` (ce qui attend encore), les écrans `CloseBill.tsx`, `EndEntry.tsx`, `OpenBills.tsx`, et `lib/entry.ts` (une saisie laissée de côté revient). Une migration, additive : `Transaction.awaitsClosing`, remplie pour les additions déjà émises, et deux index. Contrôles : `backend/test/integration/bills.spec.ts` et `tools/demo-video/check-bills.mjs`, aussi dans la CI. Règles : `docs/DECISIONS.md`, D-17 ; ce que Revenu Québec ne publie pas : `SPEC_GAPS.md`, lignes 36 et 37. **Rien n'est déployé** ; la fusion revient à Matt. Ensuite : modifier une addition déjà remise (« FACTURE RÉVISÉE »).

## Passe du 2027-01-01 — imprimer la facture, écrans sur téléphone (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-imprimer-facture-20270101`, posée sur la PR #23 : à fusionner après elle. Ajouts : `POST /api/transactions/:id/printed`, support propre à chaque copie, feuille d'impression (`frontend/src/components/ReceiptSheet.tsx`, `lib/print.ts`, `styles/globals.css`), menu de téléphone dans `Layout.tsx`, formulaire de vente refait. Une migration, additive : `Transaction.printedAt`. Contrôles : `check-print.mjs` et `check-phone.mjs`, aussi dans la CI ; ce qu'ils partagent est dans `tools/demo-video/lib.mjs`. Règles et limites : `docs/IMPRESSION.md`. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — numériser le code QR d'une facture (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-numeriser-20270102`, posée sur la tablette partagée : elle contient tout ce que celle-ci contient. Serveur : `POST /api/transactions/scanned` (`backend/src/transactions/sales.ts`) compare le lien lu à `Transaction.qrContent` ; une migration, additive : un index de hachage sur cette colonne (200 000 ventes : moins d'un dixième de milliseconde). Site : `transactions/scan.tsx` ; `lib/scan.ts` (la caméra et les photos ; le lecteur de l'appareil s'il en a un, sinon `jsqr`, seule dépendance ajoutée, Apache-2.0) ; `lib/code-reader.ts`, sans le décodeur, pour que la liste des transactions reste légère. `next.config.js` permet la caméra à ce site seulement. Contrôles : `integration/scan.spec.ts`, `check-scan.mjs`, qui fabrique la vidéo d'une vraie facture et la donne à la caméra de Chromium (`launch` dans `tools/demo-video/lib.mjs`). Règles : D-37 ; `SPEC_GAPS.md`, ligne 48. Jamais essayé sur une vraie tablette ni avec un vrai lecteur. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — la tablette partagée (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-poste-partage-20270102`, où la branche `claude/qcmev-descriptions-exigees-20270102` (rabais, frais, forfait, PR #42) est fusionnée, et la PR #22 (renouveler un certificat) : elle contient toutes les PR ouvertes, #22 et #24 à #42. Le conflit avec la #22 est réglé dans `issue()` : le certificat de chaque appareil qui signe est tenu jusqu'à ce que tous les documents soient écrits (`renewal.spec.ts`, deux appareils). Serveur : `backend/src/auth/stations.ts` (les tablettes, « Qui sert ? », l'entrée par NIP) et `pin.ts`. Une migration, additive : `SEVUser.pinHash`, `pinDigits`, `pinFailures`, et la table `Station`. Le jeton d'une session ouverte par NIP porte `st` (la tablette) et `pin` (l'empreinte du NIP) : `JwtStrategy` le refuse dès que l'un des deux n'est plus là, et donne à un administrateur les droits d'un gérant. **Tout ce qui retire ou remplace un mot de passe doit aussi prendre `NO_PIN`** (`team.ts`, `cli/temporary-password.ts`, `retention.ts`). Limites : `common/throttle.ts` ; une personne connectée compte pour elle-même, par son jeton vérifié (`app.module.ts`). Site : `lib/station.ts` (le secret de la tablette reste dans le navigateur), `WhoServes.tsx`, `PinForm.tsx`, `Stations.tsx`, et `Layout.tsx` (le bouton au nom de la personne, le retour automatique). Sur une tablette partagée, la vente commencée (`lib/entry.ts`) et la clé d'une demande (`lib/request-key.ts`) sont à chacun. `components/SaleUnread.tsx` lit la vente des six pages d'une transaction : **une nouvelle page d'une transaction le prend**. `next.config.js` : le relais du site attend 65 secondes, au lieu de 30. Contrôles : `stations.spec.ts` (deux), `check-station.mjs`, `check-once.mjs`, `check-a11y.mjs`. Règles : `docs/EQUIPE-ET-ACCES.md`, D-35. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — grouper et déplacer (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-grouper-additions-20270102`, posée sur la PR #40 : elle contient les PR #24 à #40. Règles : `backend/src/transactions/group.ts` (`POST /api/transactions/:id/group`, `:id/move`, `GET :id/others`, `joinShares`). Une migration, additive : `Transaction.groupedIntoId`, mise sur la première version de l'addition prise, vers la version qui l'a prise. `bill-state.ts` : `readBill` donne `groupedInto`, `revisionOf` dit à quoi se réfère toute nouvelle version (**à prendre dans tout nouveau code qui révise une addition**), et un refus du MEV-WEB remet l'addition prise en attente, ou la suit vers la version faite ensuite. `issue()` signe maintenant sur plusieurs appareils dans une même transaction de base (`alsoLocks`, `together[].deviceId`) : leurs lignes sont prises toujours dans le même ordre. `ChainContext.refs` est une liste. Site : `transactions/[id]/move.tsx`, et `BillList.tsx`, partagé avec la page de la table séparée. Contrôles : `backend/test/group.spec.ts`, `backend/test/integration/group.spec.ts`, `tools/demo-video/check-group.mjs`, tous dans la CI. Règles : `docs/DECISIONS.md`, D-34 ; ce que Revenu Québec ne publie pas : `SPEC_GAPS.md`, ligne 37. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — des écrans accessibles (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-accessible-20270102`, posée sur `claude/qcmev-separer-addition-20270102` : elle contient les PR #24 à #38 et l'addition séparée. `tools/demo-video/check-a11y.mjs` passe toutes les pages de `frontend/src/pages` à axe-core, et ce qui s'y ouvre ; **une page de plus s'ajoute à sa liste**, sinon il échoue. `Layout.tsx` : le contenu est une région qui défile au clavier (`#page`), `lang` est mis sur les écrans restés en français ; `_app.tsx` : le lien « Aller au contenu ». La partie Food Hub de la page Appareils est exclue (`data-testid="food-hub"`), pas corrigée. Aucune migration, aucun changement de l'API. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — séparer l'addition (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-separer-addition-20270102` : elle contient les PR #24 à #38 ; la #37 (ventes refusées) et la #38 (site public) y sont fusionnées, conflits réglés. Règles : `backend/src/transactions/split.ts` (`POST /api/transactions/:id/split`, `splitLines`, `billsOf`). `issue({ together })` signe plusieurs documents dans la même transaction de base : tous, ou aucun ; `sign` est l'ancien corps de `issue`. Pendant une panne, `submitBatch` marque aussi ce qui attend derrière, pour que chaque document le dise ; une transaction à renvoyer part avec celles qui la suivent. Une migration, additive : `Transaction.splitFromId`, la première version de l'addition séparée ; une addition refaite après un refus le garde. `GET :id/settlement` donne aussi `split`, toutes les additions de la table. Site : `transactions/[id]/split.tsx` (qui prend quoi) et `lib/split.ts`, dont `backend/test/split.spec.ts` compare les montants à ceux du serveur ; `[id]/bills.tsx` (la table) ; `SplitTable.tsx` ; `printSheets` imprime plusieurs documents d'un coup. Contrôle : `tools/demo-video/check-split.mjs`, aussi dans la CI. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — le site public (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-site-public-20270102`, posée sur la PR #36 (caisse) : elle contient les PR #24 à #36. `pages/index.tsx` : `PublicHome` pour un visiteur, `Dashboard` pour une personne connectée (`useSignedIn`) ; la page servie est celle d'un visiteur, et `_document.tsx` la cache avant le premier affichage quand une session existe. Mots : `lib/home-content.ts`. Facture d'exemple : `lib/sample-sale.ts`, comparée au vrai rendu par `backend/test/home.spec.ts`. Images, icônes et image de partage : `tools/demo-video/home-screens.mjs`, à relancer quand un de ces écrans change. `GET /api/operators/register` dit si les inscriptions sont ouvertes (`lib/signup.ts`, `SignUpLink.tsx`). L'adresse `https://qcmev.ca` est écrite dans `lib/site.ts`, `public/robots.txt` et `public/sitemap.xml`. `verify-live` vérifie aussi que l'accueil dit de la certification ce que dit l'API : 15/15 en HTTPS. **Le jour de la certification, changer les mots** nommés en tête de `home-content.ts`. Contrôle : `check-home.mjs`, aussi dans la CI. Aucune migration. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — fermer la caisse (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-fermer-la-caisse-20270102`, posée sur la PR #35 (menu) : elle contient les PR #24 à #35. Règles : `backend/src/closings/summary.ts` (ce qui compte, sans base de données), `closings.ts` (`/api/closings`), `closing-renderer.ts` (le sommaire, 42 colonnes). Une fermeture couvre les transactions `fromSeq` < `deviceSeq` ≤ `toSeq` d'un appareil, c'est-à-dire ce que la page montrait. Une migration, additive : table `RegisterClosing`. Site : `pages/closings/`, `components/DrawerForm.tsx` ; `components/CashDue.tsx` pour un paiement comptant (`new.tsx`, `CloseBill.tsx`), et `?rendu=` sur la page de la vente. Politique de confidentialité, inventaire et export Loi 25 mis à jour. **Ce qui change les règles d'une vente qui compte** (`COUNTED`) doit changer aussi ici : une vente refusée puis refaite (PR « ventes refusées » de l'autre session) ne doit être comptée qu'une fois. Contrôles : `backend/test/closings.spec.ts`, `backend/test/integration/closings.spec.ts`, `tools/demo-video/check-closing.mjs`, aussi dans la CI. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-02 — le menu du restaurant (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-menu-20270102`, posée sur `claude/qcmev-facture-corrigee-20270101`. Règles : `backend/src/menu/menu.ts` (`/api/menu`) ; une migration, additive : table `MenuItem`. Site : page `menu.tsx`, `components/MenuPicker.tsx` au-dessus des articles de `transactions/new.tsx` (vente, ajout à une table, facture corrigée), `lib/menu.ts` (lecture d'une liste collée, recherche, ajout à la vente). **Une nouvelle route de l'API doit être ajoutée à `STAFF` dans `frontend/next.config.js`**, sinon le site répond 404. Contrôles : `backend/test/menu.spec.ts`, `backend/test/integration/menu.spec.ts`, `tools/demo-video/check-menu.mjs`, aussi dans la CI. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-01 — la facture corrigée (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-facture-corrigee-20270101`, posée sur la PR #33 : elle contient les PR #24 à #33. Règles : `backend/src/transactions/corrections.ts` (`POST /api/transactions/:id/correct`) ; `GET /api/transactions/:id` donne aussi `correctedBy`. Site : `transactions/[id]/correct.tsx` remplit le formulaire de `new.tsx` (`wrong`) ; la page d'une note de crédit ouverte avec `?next=` mène à la facture corrigée, pour remettre les deux. Aucune migration. Contrôle : `tools/demo-video/check-correct.mjs`, aussi dans la CI. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-01 — mettre à jour sans perdre une vente (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-mise-a-jour-sure-20270101`, posée sur la PR #31 (qui contient #24 à #30). `scripts/rehearse-update.mjs` joue avec Docker, sur une même base : version d'avant, nouvelle, retour arrière, nouvelle, pendant qu'une caisse vend ; job `update-and-rollback` de la CI. `backend/Dockerfile` (`exec node`), `frontend/Dockerfile` (sans npm), `stop_grace_period`, `prisma.service.ts` et `offline-watch.service.ts` : ce qui est commencé se termine. `graceful-stop.ts` et `frontend/graceful-stop.cjs` (les deux pareils) : sans eux, une seule connexion ouverte et jamais utilisée retenait l'arrêt une minute. Volume `simulator-state`. `docs/DEPLOYMENT.md` § 7 : un retour arrière ne restaure plus de sauvegarde. **Toute migration doit seulement ajouter** : ce job le prouve. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-01 — rembourser une partie d'une vente (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-remboursement-partiel-20270101`, posée sur la PR #29 (qui contient #24 à #28). Règles : `backend/src/transactions/refunds.ts` (ce qui reste, article par article ; les arrondis ; la note de crédit refusée), appelé par `creditNote` dans `transactions.service.ts` ; le même calcul côté site, `frontend/src/lib/refund.ts`, comparé par `backend/test/refunds.spec.ts`. Site : `RefundSale.tsx`, `LinkedSales.tsx`. `GET /api/transactions/:id` donne aussi `related`, `creditNotes` et `left`. Une migration, additive : `TransactionItem.refundsItemId` (rempli pour les notes de crédit existantes) et `Transaction.creditedTo`. Food Hub continue d'envoyer ses propres lignes : la vente ne se rembourse alors plus article par article ici (`left` nul). Contrôle : `tools/demo-video/check-refund.mjs`, aussi dans la CI. **Rien n'est déployé** ; la fusion revient à Matt. Ensuite : « Facture corrigée » depuis le site.

## Passe du 2027-01-01 — la facture électronique en PDF (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-facture-electronique-20270101`, posée sur la PR #28 (qui contient #24 à #27). Le PDF est écrit sans bibliothèque : `backend/src/receipts/receipt-pdf.ts` (Courier, code QR en vecteurs, lien sous le code ; mêmes octets pour le même document). `GET /api/transactions/:id/receipt.pdf`, `POST /api/transactions/:id/sent` ; site : `SendDocument.tsx`, `lib/share.ts`. Une migration, additive : `Transaction.sentAt` et `sentTo` (masqué). La politique de confidentialité et `docs/loi25/INVENTAIRE.md` disent ce qui est gardé du client. Contrôle : `tools/demo-video/check-electronic.mjs`, aussi dans la CI. **Rien n'est envoyé par le serveur, rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-01 — le nom et l'adresse sur la facture (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-adresse-facture-20270101`, posée sur la PR #27 (qui contient #24, #25 et #26). Règle unique : `backend/src/receipts/establishment.ts` (`establishmentOf`), rendu par `establishmentLines` ; saisie et validation : `establishment.dto.ts` ; site : `BusinessProfile.tsx` (Paramètres) et `DeviceEstablishment.tsx` (Appareils). Une migration, additive : cinq colonnes de `Device` et `Transaction.establishment`, rempli pour les documents existants avec ce qu'ils montrent aujourd'hui. Contrôle : `tools/demo-video/check-establishment.mjs`, aussi dans la CI. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-01 — une vente jamais émise deux fois (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-vente-unique-20270101`. Elle contient les PR #24, #25 et #26 : la fusionner seule apporte les quatre. Ajouts : en-tête `Idempotency-Key` sur tout ce qui émet une transaction : ventes, fermetures, ventes non payées ou annulées, notes de crédit, copies (`backend/src/transactions/same-request.ts`, `TransactionsService.once`), clé gardée par l'onglet jusqu'à la réponse (`frontend/src/lib/request-key.ts`, fonction `issue` de `lib/api.ts`, `components/AlreadyIssued.tsx`), bandeau « Pas de connexion » corrigé. Une migration, additive : `Transaction.requestKey` et `requestHash`. Contrôle : `tools/demo-video/check-once.mjs`, aussi dans la CI. **Toute nouvelle route qui émet une transaction** : `@RequestKey()`, `once(…)` autour de `issue({ request, … })`, et côté site `issue(quoi, …)`. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-01 — retrouver une vente (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-retrouver-vente-20270101`, à jour avec `main` = `52ea139` (PR #20 et #21 comprises). Ajouts : `GET /api/transactions/search` et `/export` (`backend/src/transactions/sales.ts`), page « Transactions » refaite (`frontend/src/pages/transactions/index.tsx`, mots et périodes dans `frontend/src/lib/sales.ts`), état des ventes en mots. Une migration, additive : un index `(operatorId, civilDate, datTrans)`. Contrôle dans Chromium : `tools/demo-video/check-sales.mjs`, aussi dans la CI. Règles : `docs/DECISIONS.md`, D-15. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2027-01-01 — fermeture des comptes, journal et conservation (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-cycle-comptes-20270101`, qui part de `claude/qcmev-equipe-acces-20270101` : **fusionner celle-là d'abord**. Ajouts : fermer le compte d'une personne ou de l'entreprise, page « Journal d'activité », `npm run retention` (aucune durée choisie), garde à la désactivation d'un certificat. Règles, commandes et limites : `docs/FERMETURE-ET-CONSERVATION.md`.
Une migration, additive : `closedAt`, `erasedAt`, `contactErasedAt`, un index. **Rien n'est déployé** ; la fusion revient à Matt. Ce qui l'attend : les durées Q-5 et Q-6.

## Passe du 2027-01-01 — équipe et mots de passe (Claude cloud, Opus 5.6, ordre direct de Matt)

Branche `claude/qcmev-equipe-acces-20270101`, à jour avec `main` = `b540d5cce0edb311dad5b0467ad5d701c3449fa5` (PR #16 et #18 comprises). Ajouts : page « Équipe », « Mon compte », mots de passe temporaires, sessions qui tombent avec leur mot de passe, accès retiré et rendu, menu selon le rôle, connexion corrigée. Règles, commandes et limites : `docs/EQUIPE-ET-ACCES.md`.
Une migration, additive : `SEVUser.mustChangePassword` (faux par défaut). Le retour au code précédent sur une base migrée a été répété : il fonctionne. Toutes les sessions ouvertes avant ce code se reconnectent une fois.
Partage du travail (issue #8, commentaire 8293174569) : la fermeture de compte, la conservation et la lecture du journal sont à l'autre session, branche `claude/qcmev-cycle-comptes-20270101`, qui part de celle-ci. **Rien n'est déployé** ; la fusion revient à Matt.

## Passe du 2026-12-31 — prêt à mettre en ligne (Claude cloud, Fable 5.2, ordre direct de Matt)

`main` = `10def3463978e12a766b55887cea54c9949dabde` revérifié en local : voir `docs/MISE-EN-LIGNE.md` § 4. Ajouts de cette passe : `docs/MISE-EN-LIGNE.md` (les trois gestes de Matt, la marche à suivre Coolify, le retour arrière) et `scripts/coolify-env.sh` (bloc de variables avec secrets aléatoires, affiché une fois, écrit nulle part). Aucun code d'application modifié.
**Rien n'est en ligne** : `qcmev.ca` n'est pas enregistré (achat = Matt), aucune ressource Coolify n'existe, le logiciel n'est pas certifié par Revenu Québec. Prochaine action exacte : geste M-1 ou l'option sans achat, puis `docs/MISE-EN-LIGNE.md` § 2, puis `verify-live --sha`. Le tableau d'agents (foodhubca #105) n'a été ni lu ni écrit : FoodHub est exclu par ordre de Matt ; la réservation est dans l'issue #8 et dans Drive.

## Passe du 2026-12-26 — PR des lockfiles (Claude C6, Taktak)

La branche `taktak/semver-audit-fix-20261220` a maintenant une PR (non fusionnée, non déployée). Ajout : `axios` 1.20.0 → 1.23.0 (GHSA-26pv-57r2-4g6r, haute, apparue après le 20 déc.), backend et frontend, lockfiles seulement. `npm audit --omit=dev` : 0 dans les deux paquets. Des alertes modérées restent dans les dépendances de développement (`npm audit`). La mention « aucune PR » ci-dessous est dépassée.

## Passe du 2026-12-20 — certification locale et correctif `npm audit` (Taktak, Claude)

Base `main` = `888b587`. Branche `taktak/semver-audit-fix-20261220` : **non fusionnée, non déployée, aucune PR**. Fichiers : `backend/package-lock.json`, `frontend/package-lock.json` seulement (`npm audit fix`, sans `--force`, `package.json` inchangés). `npm audit --omit=dev` : 1 faille modérée (semver, ReDoS) dans chaque paquet → 0.
Preuves locales (Node 22, sans CI : budget Actions) : backend `tsc` 0 erreur, lint 0 erreur (2 avertissements), jest 247/247 avec `QCMEV_DB_TESTS=1` sur PostgreSQL 16 local (migrations `prisma migrate deploy`, dont 25 tests SW-77 de préparation), mêmes 222 réussis + 25 ignorés sans base ; frontend `tsc` 0 erreur et `next build` OK, avant et après.
Non prouvé : GitHub Actions, images Docker, Coolify, Revenu Québec DEV/ESSAI (l'application reste NON certifiée), le site LIVE. Le tableau d'agents (foodhubca #105) n'a pas de réclamation récente pour ce dépôt (dernier commentaire 2026-10-30) ; aucun message publié.

Mise à jour le 2026-12-11 à 22 h 30 HNE. Signé : Taktak (rédigé par Claude, session claude.ai).

## Lire dans cet ordre

1. `AGENTS.md` : tableau des agents (foodhubca, issue #105).
   *Note :* la phrase « le code le plus récent est sur `claude/nice-cray-4fhekg` (PR #4) » est périmée. La PR #4 a été
   fusionnée le 2026-10-30 ; le code le plus récent est `main`, plus la PR #11.
2. `docs/PROJECT_STATUS.md`, puis `docs/TASK_QUEUE.md` : où on en est et quoi faire.
3. `docs/DEPLOYMENT.md` (Coolify) et `docs/DECISIONS.md`.
4. Puis `READINESS.md`, `CERTIFICATION.md`, `SPEC_GAPS.md` et `HANDOFF.md`. Ce dernier est un long historique ; sa
   première ligne renvoie ici.
5. Les notes Drive, dans le dossier des relèves QCMEV : la plus récente d'abord.
6. L'issue #8, qui suit la mise en service et Revenu Québec ; l'issue #10, qui suit la parité après réception des
   spécifications.

## Où est le code

- `main` = `fc277e6`.
- PR #11 : branche `claude/mise-en-service-verifiable`, ouverte, **non fusionnée**.
- PR #9 : documentation concurrentielle (Codex), ouverte.
- Les deux fusions reviennent à Matt.

## Vérifier sans rien déployer

```bash
# PostgreSQL 16 local (port 55432), puis :
cd backend && npm ci && npx prisma generate && npm run typecheck && npm run lint && npx jest --ci
QCMEV_DB_TESTS=1 DATABASE_URL=postgresql://qcmev@127.0.0.1:55432/qcmev_sw77 npx jest test/sw77 --ci --runInBand
npm run build && DATABASE_URL=... npx prisma migrate deploy && node dist/main.js     # MEV_ENVIRONMENT=SIMULATOR
cd ../frontend && npm ci && npm run build && QCMEV_RELEASE=<sha> npx next start -p 3000
cd .. && node scripts/verify-live.mjs --url http://127.0.0.1:3000 --allow-http --sha <sha>
echo '{"web":"http://127.0.0.1:3000"}' > /tmp/demo.json    # Playwright : NODE_PATH et PLAYWRIGHT_BROWSERS_PATH
node tools/demo-video/check-signup.mjs /tmp/demo.json /tmp/s1 && EXPECTED_SHA=<sha> node tools/demo-video/check-site.mjs /tmp/demo.json /tmp/s2
QCMEV_PG_MODE=local PGHOST=127.0.0.1 PGPORT=55432 PGUSER=qcmev PGDATABASE=qcmev scripts/db-backup.sh /tmp/b   # puis db-restore-check.sh <dump> --strict
```

La CI (`.github/workflows/ci.yml`) fait la même chose sur une pile Compose réelle, à chaque PR. C'est la preuve en
ligne tant que le domaine n'existe pas.

## Règles en vigueur

- Aucun courriel de session (ordre de Matt du 2026-12-11). Les notes vont dans GitHub (ce dossier, l'issue #8) et dans
  Drive, signées.
- Aucune fusion, aucun déploiement, aucun achat, aucune signature et aucun envoi externe sans le oui de Matt. Aucune
  réinitialisation.
- PostgreSQL seulement (MongoDB interdit). Le courriel passe par SMTP seulement, jamais Resend ; QCMEV n'envoie aucun
  courriel aujourd'hui.
- Ne jamais remplacer le travail existant : on travaille par-dessus.
- **Pousser tôt.** Le travail du 6 au 9 déc. a été perdu parce que rien n'avait été poussé avant que l'espace de travail
  soit recyclé. Il fallait le rejouer depuis la transcription de la session (commit `cbfeb9c`).

## 2026-12-15 — Couche FR/EN/ES terminée et prouvée sur la pile réelle — Taktak (rédigé par Claude)

- **Reprise du 14–15 déc.** La copie locale du travail du 6–9 déc. a été comparée à la PR #11 : code identique, rien de
  perdu. Le travail continue **par-dessus** `fe04a4d`, sur la même branche ; rien n'est fusionné.
- **Ajouté** : `<html lang="fr-CA">` dans le HTML servi (`frontend/src/pages/_document.tsx`) ; titre de page traduit
  pour chaque écran (FR/EN/ES) et description ; `noindex, nofollow` sur les écrans connectés
  (`frontend/src/pages/_app.tsx`, clés `title.*` et `meta.description` dans `frontend/src/lib/i18n.tsx`).
- **Contrôle étendu** (`tools/demo-video/check-site.mjs`, 41 vérifications) : un gérant hispanophone crée un vrai compte
  par le formulaire en espagnol (refus des mots de passe différents en espagnol compris), puis le menu connecté :
  sélecteur visible, navigation traduite, lien Confidentialité, titre traduit, `noindex`, bulle qui ne cache aucun
  bouton, passage à l'anglais mémorisé, et aucun pop-up d'inscription après la déconnexion d'un gérant inscrit.
- **Vérifié le 15 déc. (local, API + tableau de bord + PostgreSQL 16, tête `fe04a4d` + ces changements)** : Chromium
  inscription 15/15, directives 41/41, `verify-live` 13/13 (les deux services servent `fe04a4d…`), restauration réussie
  (16 tables, 2 migrations, comptes identiques), tests de `verify-live` 6/6.
- **`qcmev.ca/login`, lecture unique autorisée le 14 déc. à 22 h 16 HNE (15 déc. 03 h 16 UTC)** : rien n'est servi (le tunnel échoue), ce qui
  concorde avec le NXDOMAIN noté le 11 déc. Pas de nouvel essai.

## 2026-12-31 — Loi 25 en libre-service : accès, portabilité, rectification — Claude (cloud, Fable 5.2), pour Taktak

- **Pourquoi.** La politique promettait l'accès et le transfert « dans un format structuré », mais le produit n'offrait
  qu'un courriel au responsable. C'était le seul écart de conformité fermable par du code seul.
- **Ajouté.** `GET /api/privacy/export` (JSON, pour la personne connectée) et `PUT /api/privacy/me` (son prénom et son
  nom) dans `backend/src/privacy/privacy.ts` ; carte « Mes renseignements personnels (Loi 25) » dans Paramètres, en
  FR/EN/ES (`frontend/src/components/PrivacyRights.tsx`) ; route `privacy` ajoutée au proxy du tableau de bord ;
  politique § 7 et date mises à jour ; `docs/loi25/CONFORMITE.md` et `docs/loi25/REGISTRE-INCIDENTS.md`.
- **Pas touché.** Aucune migration, aucune fonction fiscale, rien du déploiement (`docker-compose.yml`,
  `scripts/coolify-env.sh`, `docs/MISE-EN-LIGNE.md`, `scripts/verify-live.mjs`) : réservation d'une autre session.
- **Tests.** Backend 235 tests (13 nouveaux dans `test/privacy.spec.ts`), typecheck, lint, build ; frontend typecheck,
  lint, build ; scripts 11/11 ; Chromium `check-site.mjs` 51/51 sur la pile locale (PostgreSQL embarqué, API,
  tableau de bord), dont 10 contrôles Loi 25 nouveaux.
- **Reste.** Voir `docs/loi25/CONFORMITE.md` : registre à tenir, évaluation hors Québec, courriel du responsable,
  durée de conservation. Ce sont des gestes de l'entreprise.
