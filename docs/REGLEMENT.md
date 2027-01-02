# Le Règlement, point par point

2027-01-02 — Claude (cloud, Opus 5.6), pour Taktak. Décision D-44. Simulateur seulement : lire le Règlement et s'y comparer ne
prouve pas la conformité. Seul Revenu Québec certifie.

## La source

**Règlement sur la taxe de vente du Québec** (RLRQ, c. T-0.1, r. 2), sur LégisQuébec : articles 350.60.4R1 à 350.60.4R15
(exploitant d'un établissement de restauration), annexe V (ce qui est transmis) et annexe VI (ce que la facture contient).
Lu le 2027-01-02 dans une copie du 2026-12-13. Les phrases d'ici sont les nôtres : en cas de doute, le texte officiel.

Jusqu'ici, le projet s'appuyait sur les pages d'aide de Revenu Québec et sur un exemple de 2022. Le Règlement est au-dessus :
quand les deux diffèrent, c'est lui qui compte. Il dit **quoi** ; les noms des champs, eux, restent dans les documents du
partenariat (SW-73), et `SPEC_GAPS.md` garde ces questions.

## Ce que la comparaison a changé

| Point | Avant | Maintenant |
|---|---|---|
| Code QR (VI, 39°) | cinq données devinées | les treize données publiées, dans leur ordre |
| Code QR du rapport (VI, 50°) | pas de signature | le rapport est signé, avec l'empreinte du certificat |
| Copie (VI, 33°) | « REPRODUCTION » sous la dernière ligne | entre les montants et « PAIEMENT REÇU » |
| « Copie électronique » (VI, 38°) | sous la dernière ligne | juste avant le code QR |
| Heure de Revenu Québec, l'été (VI, 40°) | sans fuseau | « UTC-05:00 » à côté |
| Article à 0 $ (VI, 10° k) | « 0,00 $ » | « Gratuit » |
| Boisson alcoolique (VI, 10° h) | rien | la lettre S, et la taxe spécifique dite comprise dans le prix |
| Contrat (VI, 10° b) | la date à payer toujours exigée ; un numéro seulement | la date si elle diffère du jour de l'entente ; le nom du client si rien n'est écrit |
| Facture corrigée (R5, 2°) | renvoie à la mauvaise facture | renvoie aussi à la transaction qui l'a annulée |
| Rapport : transactions de paiement (V, 63°) | une vente de 0 $ comptait | elle ne compte pas |
| Établissement (V, 6° et 10°) | pas transmis | son nom, son numéro civique et son code postal partent avec chaque transaction |

## Les articles

| Article | Ce qu'il demande | Dans le code |
|---|---|---|
| R1 | Facture originale : avant le paiement. Reçu de fermeture : payée, portée au compte, ou les deux. Un verre servi sans repas, dans un lieu avec permis d'alcool, peut être facturé avec un mode de paiement inconnu | `typTrans` `ADDI` et `RFER` ; le verre sans repas et « porté au compte » : pas offerts |
| R2, R7 | Transmettre et facturer par un SEV certifié, avec un certificat numérique | `mev-web/`, `certificates/` |
| R3 | Ce qui est transmis, selon le cas ; ce qui n'est pas entré au bon endroit est réputé ne pas l'être | `transactions/trans-builder.ts` ; annexe V, plus bas |
| R4 | Rien n'a été remis et quelque chose change : on identifie la transaction et on la transmet de nouveau | Une commande modifiée (`transactions/bills.ts`, `revise`) |
| R5, 1° | Une addition erronée : on l'identifie, on transmet la bonne, le client la reçoit | `revise` : « FACTURE RÉVISÉE » |
| R5, 2° | Un reçu erroné : d'abord le même, en négatif, qui l'identifie ; tout de suite après, le bon, qui identifie cette nouvelle transaction | `transactions/corrections.ts` ; les deux renvois : `transactions.service.ts`, `sign` |
| R5, 3° | Une note de crédit erronée : pareil | « Note de crédit corrigée » s'imprime si elle arrive de Food Hub ; pas offert à l'écran |
| R6 | Transmettre sans délai ; 48 heures quand la panne n'est pas la nôtre | File d'attente, alarme des 48 heures (`offline/`) |
| R8 | La facture contient les points 1°, 3°, 4°, 7°, 9°, 10°, 13°, 15° à 17°, 21° à 26°, 33° et 35° à 44° de l'annexe VI. Les points 21° à 26°, 33° et 35° à 43° sont **dans cet ordre**. Pour une note de crédit, 27° à 31° remplacent 22° à 26° | `receipts/receipt-renderer.ts` ; `test/receipt-layout.spec.ts` |
| R8 | 40° et 41° manquent parce que la transmission est impossible : la facture dit qu'il y a un problème de communication | « PROBLÈME DE COMMUNICATION » |
| R9 à R12 | Traiteur, et événement de groupe servi un autre jour que la signature. À la signature : transmettre tout de suite, avec des estimations s'il le faut. Au dernier versement, ou quand tout est payé : la facture. **Rien n'est exigé pour un acompte** | « + Contrat » ; une addition ou une estimation à la signature, puis son reçu. L'écran le dit (`components/ContractFields.tsx`) |
| R13, R14 | Un verre servi sans repas, dans un lieu avec permis d'alcool : facturé quand il est servi | Pas offert (profil « Bar ») |
| R15 | Une note de crédit remise par un intermédiaire | Sans objet |

## Annexe VI : ce que la facture contient

« Ligne » : où c'est sur la facture, ou dans le rapport.

| N° | Ce qui est exigé | Sur la facture | État |
|---|---|---|---|
| 1° | Le nom de l'établissement, comme au registre des entreprises | En haut | fait |
| 3° | Son adresse, sauf un camion | En haut | fait |
| 4° | Le moment de la transmission, à la seconde | « Date : » | fait |
| 5° | Le jour où la note de crédit est remise, s'il diffère | « Date de la remise : » | fait |
| 7° | Le numéro de la transaction | « Transaction : » | fait |
| 9°, 11° | Commandé par une plateforme numérique | La mention, dans le bloc | fait |
| 10° a), 12° a) | La description de chaque chose | Une ligne par article | fait |
| 10° b), 12° b) | Un contrat : son objet, son numéro ou le nom du client, la date réelle, le nombre de personnes, le jour du dernier versement s'il diffère | Le nom de l'article et ses lignes | fait |
| 10° c), 12° c) | Vendu pour un prix forfaitaire | « FORFAIT » | fait |
| 10° d), 12° d) | Un droit à des boissons : combien, et lesquelles | « Comprend 2 boissons » | fait |
| 10° e), 12° e) | Un rabais, en négatif | « Rabais 10 % » | fait |
| 10° f), 12° f) | Des frais de service | « Frais de service 15 % » | fait |
| 10° g), 12° g) | Des frais de livraison | Une ligne, envoyée par Food Hub | fait |
| 10° h), 12° h) | Le prix d'une boisson alcoolique comprend la taxe spécifique | « FPS » à côté de l'article, et « S : taxe spécifique comprise dans le prix » sous les articles ; sur une note de crédit, « S : comprend la taxe spécifique remboursée » | fait |
| 10° l), 12° k) | Sinon, le total de cette taxe | — | pas offert : le prix la comprend toujours, et le site le demande (D-45) |
| 10° i) | Une facture originale est annulée | « FACTURE ANNULÉE », « Annulation : » | fait |
| 10° j), 12° i) | La quantité | « 2 x » | fait |
| 10° k), 12° j) | Le montant de chaque chose, ou qu'elle est gratuite | « 15,00 $ », « Gratuit » | fait |
| 10° m), 12° l) | Les taxes qui s'appliquent | « FP », « F », « P », « NON » | fait |
| 13°, 14° | Le sous-total | « Sous-total » | fait |
| 15°, 16° | Les numéros de TPS et de TVQ | « No TPS », « No TVQ » | fait |
| 17°, 18° | Le mode de paiement ou de remboursement, ou aucun | « Paiement : » | fait |
| 19° | Ce que demande l'article 449R1, 3°, sur une note de crédit | « Crédité à : » | article pas encore lu |
| 21°, 43° | Une ligne de « = » avant et après le bloc | 42 signes | fait |
| 22° à 24°, 27° à 29° | TPS, TVQ, total | Le bloc | fait |
| 25°, 26°, 30°, 31° | Un ajustement, et le total après lui | « Montant ajusté », « Montant dû » | fait |
| 33° | C'est une reproduction, ou un duplicata | « REPRODUCTION », « ***COPIE DU COMMERÇANT*** », après les montants | fait |
| 34° | Un duplicata n'est pas pour le client | « NE PAS REMETTRE AU CLIENT », sous le bloc | fait |
| 35° | Ce qu'est le document | « FACTURE ORIGINALE », « FACTURE RÉVISÉE », « NOTE DE CRÉDIT », « PAIEMENT REÇU » | fait ; « porté au compte » : pas offert |
| 36° | Une facture révisée : combien elle en remplace | « Remplace 2 factures » | fait |
| 37° | Un reçu ou une note de crédit corrigés | « Facture corrigée » | fait |
| 38° | Imprimée et envoyée : la mention sur la copie électronique | « Copie électronique » | fait |
| 39° | Le code QR ; envoyé par un moyen technologique, son lien se touche | Le code, et « Consulter la transaction en ligne » | fait ; le chiffrement n'est pas publié |
| 40° | Le moment où le ministre traite la transaction ; « UTC-05:00 » si l'heure du système en diffère | Sous le code | fait |
| 41°, 42° | Le numéro que donne le ministre ; l'identifiant de l'appareil | Sous l'heure | fait |
| 44° | Une reproduction : ce que disait l'original, avec son propre code, son heure et son numéro | | fait |
| 45° à 49° | Le rapport de l'utilisateur : la personne, le dernier document, l'appareil, les dates | `reports/user-report-renderer.ts` | fait |
| 50° | Son code QR : ces données, la signature du rapport, l'empreinte du certificat | `receipts/qr-data.ts` | fait ; l'encodage n'est pas publié |

Les points 2°, 6°, 8° et 20° visent une autre personne que l'exploitant, et 32° et 47° sont abrogés. Ni le pourboire ni les versements n'y
sont : la facture peut en dire plus que ce qui est exigé.

Un buffet se nomme « buffet » ; « table d'hôte » et « menu du jour » suffisent quand le restaurant garde le menu qui les
décrit, avec son prix à chaque date (`docs/DECISIONS.md`, D-36). De même pour « consommation », « verre » ou « bouteille ».

### Le code QR d'une facture

Le lien commence par `https://qr.mev-web.ca?f=`. Les données suivent, l'une après l'autre, dans cet ordre (numéros de l'annexe V) :

85° empreinte du certificat · 72° moment de la transmission · 24° TPS · 25° TVQ · 26° total · 28° montant dû · 17° numéro de TPS ·
19° numéro de TVQ · 75° sorte de document · 80° mode · 86° signature · 89° signature précédente · 74° numéro de la transaction.

Pour une note de crédit, 34°, 35°, 36° et 38° remplacent 24°, 25°, 26° et 28°. Tout ce qui est signé s'y trouve : Revenu Québec
peut dire à un client que sa facture est authentique avant même de l'avoir reçue. Notre simulateur le fait
(`simulator/mev-simulator.service.ts`, `lookupQr`).

Le code est plus dense qu'avant : environ 97 carrés de côté. Il s'imprime donc sur 56 mm, ou sur toute la largeur d'un rouleau
étroit ; plus petit, un téléphone ne le lit pas.

## Annexe V : ce qui est transmis

| N° | Ce qui est exigé | Champ | État |
|---|---|---|---|
| 1° à 4° | Transaction ou document ; actuelle, ou en lot après une panne | `reqTrans`, `reqDoc`, `transActu`, `transLot` | fait |
| 5° | Le secteur | `sectActi.abrvt` | fait |
| 6°, 10° | Le nom de l'établissement, son numéro civique et son code postal, sauf un camion | `nomMandt`, `docAdr` | fait ; les noms des champs de l'adresse ne sont pas publiés (`SPEC_GAPS.md`, ligne 23) |
| 15°, 17°, 19° | Le numéro de dossier, les numéros de TPS et de TVQ | `noDossFO`, `noTPS`, `noTVQ` | fait |
| 21° | La sorte de service | `sectActi.typServ` | fait |
| 22°, 32°, 39° | Le détail, comme sur la facture (10° et 12°), et le sous-secteur de chaque chose | `items` | fait ; la taxe spécifique n'y est plus demandée ; les codes des sous-secteurs ne sont pas publiés (`SPEC_GAPS.md`, ligne 54) |
| 23° à 28°, 33° à 38°, 40° à 45° | Les montants | `mont` | fait |
| 29° | Le mode de paiement ou de remboursement, aucun, ou porté au compte | `modPai` | fait, sauf porté au compte |
| 30° | Payé de l'appareil du client, avec le logiciel du restaurant | `commerElectr` | fait |
| 61° à 69° | Le rapport : nombre de transactions, transactions de paiement, sommes | `sommVentes` | fait ; les noms ne sont pas publiés |
| 69.1° à 69.3° | Le rapport vise un appareil ou tous, une personne ou toutes | — | pas transmis : champ pas publié ; ici, un appareil et toutes les personnes |
| 72°, 73° | Le moment, et son heure universelle avec l'heure avancée ou normale | `datTrans`, `utc` | fait ; comment écrire l'heure avancée n'est pas publié (ligne 30) |
| 74° | Le numéro : 1 à 10 lettres, chiffres, traits d'union ou points, jamais deux fois le même jour | `noTrans` | fait |
| 75° | Reproduction, duplicata, annulée, client parti sans payer, ou facture | `modImpr` | fait |
| 76°, 76.1° | Facture originale, reçu ou note de crédit ; estimation, ou avant le paiement complet | `typTrans` | fait |
| 79° | Imprimé ou envoyé, ou ni l'un ni l'autre | `formImpr` | fait |
| 80° | Mode opérationnel | `modTrans` | fait |
| 81° à 101° | Les identifiants du SEV et de son concepteur, l'empreinte, les signatures | En-têtes, `signa` | fait |

## Pour aller plus loin

- L'article 449R1 (notes de crédit) et les articles des tiers dans un bar (350.60.7R, 350.60.8R) ne sont pas encore lus en détail.
- Le texte change : relire l'historique de l'article sur LégisQuébec avant la demande de certification.
