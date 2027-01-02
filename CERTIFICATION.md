# Certification map — Takatak MEV (restaurant sector)

Takatak MEV is **not certified**. This file maps what the code does to the names Revenu Québec uses in its public list
of certified SEVs for restaurants ("Fonctionnalités certifiées"), so the owner can fill the certification request
honestly. Status: **built** = implemented and tested against our local simulator; **partial** = partly built;
**not built** = not offered. Nothing here has been tested in Revenu Québec's DEV or ESSAI environment yet.

## Modes and services

| Revenu Québec name | Status | Notes |
|---|---|---|
| Mode d'opération: mode SEV (SW-76 §4.1.2) | built | `APPRLINIT=SEV`: QCMEV creates, numbers and signs every transaction and sends it to MEV-WEB itself; one SEV device per establishment. Food Hub is a terminal of this SEV |
| Mode d'opération: mode serveur (serveur distant) | not built | a remote server may only forward transactions made by a SEV, with its own server certificate (SW-76 §4.1.2, §4.2.1); QCMEV is not one. Do **not** declare this mode |
| SEV autonome | not built | |
| Service au comptoir | built | `typServ CMP` (phone, website and storefront pickup: SPEC) |
| Livraison par l'exploitant | built | `typServ LVR`, delivery fee line |
| Commande par une plateforme numérique | built | `typServ LVT`, mention « COMMANDE PAR UNE PLATEFORME NUMÉRIQUE » |
| Service aux tables / Indiquer le numéro de table / Indiquer le nombre de clients | partial | `TBL`, `noTabl`, `nbClint` sent; as in the published scenario, the order is recorded and sent when it is taken, again with each extra item, then printed as the addition (SPEC_GAPS #42); the dashboard lists the open additions with their table, and says which ones the customer does not have yet; no floor plan, no transfer of items between tables |
| Produire une addition (comptoir, tables, livraison, plateforme) | partial | `ADDI`, then its closing receipt, which references it (`POST /transactions/:id/close`); revised before the payment (`POST /transactions/:id/revise`, « FACTURE RÉVISÉE », SPEC_GAPS #39); same for an estimate or a quote; Food Hub sends closing receipts only |
| Camion de restauration, Bar | partial | said once for each register (page Appareils): all that it sells is in that sub-sector, meals included (`acti BAR`, `CDR`; codes: SPEC_GAPS #54); a food truck has no address on its invoices. Not built: a drink served without food, invoiced before it is paid (`INC`) |

## Transactions and documents

| Revenu Québec name | Status | Notes |
|---|---|---|
| Produire un reçu de fermeture | built | `typTrans RFER`, « PAIEMENT REÇU »; always for the customer, unless they have the addition and it only adds the payment mode |
| Produire une note de crédit | built | `RFER` with negative amounts and a reference, « NOTE DE CRÉDIT », « Crédité à : » and « Date de la remise : » lines to fill by hand |
| Corriger un reçu de fermeture | built | `POST /transactions/:id/correct` (« Corriger » on the site): credit note + new receipt, which refers to the wrong one and to the credit note (Règlement, 350.60.4R5), printed with « Facture corrigée » (« Note de crédit corrigée » for a corrected credit note) |
| Reproduire une facture | built | `modImpr RPR`, « REPRODUCTION », transmitted; the dashboard prints an original once, and a further copy is a reproduction (`docs/IMPRESSION.md`) |
| Produire un duplicata | built | `modImpr DUP`, « ***COPIE DU COMMERÇANT*** » + « NE PAS REMETTRE AU CLIENT », transmitted |
| Annuler une transaction | built | credit note after the invoice, for the whole sale or some of its items (`transactions/refunds.ts`); an addition or an estimate opened by mistake is cancelled by a manager, « FACTURE ANNULÉE » or « ESTIMATION ANNULÉE » with the reason (SPEC_GAPS #46); before it, `modImpr ANN` sends what was entered (`POST /transactions/without-payment`) and closes a refused estimate (SPEC_GAPS #36) |
| Indiquer qu'un client est parti sans payer | built | `modImpr PSP`, « Aucun paiement », nothing for the customer, merchant copy « PAIEMENT NON REÇU »; from an addition or at the counter; the activity log says who |
| Produire des factures en mode Hors ligne | built | signed locally, queued, sent in `transLot`; 48-hour watchdog, and the limit shown on the dashboard; also sent when a user signs out; after a batch, a reminder to look for its errors in « Mon dossier pour les entreprises »; what MEV-WEB refused is done again in one gesture, and never blindly when an answer was lost (SPEC_GAPS #44); processing time and MEV-WEB number each replaced by « PROBLÈME DE COMMUNICATION » |
| Utiliser le mode formation | built | `modTrans FOR`, « ***DOCUMENT DE FORMATION*** » |
| Inscrire le pourboire | built | `mont.pourb`, never inside `apresTax` |
| Inscrire les frais de service | built | « Frais de service 15 % », a percentage of the subtotal after the discounts, taxable (`transactions/descriptions.ts`); a service-fee line for Food Hub |
| Produire une facture pour un forfait | built | « FORFAIT », then what it includes; the line takes back their price (SPEC_GAPS #45) |
| Descriptions uniformes (« Rabais », « Annulation »…) | built | a discount on an item or on the whole invoice, in % or in dollars, the taxes on the reduced price; « divers » refused on a sale and in the menu |
| Garder les menus (« menu du jour n° 1 ») | built | every version of each item of the menu, with what it includes, its price and its dates; the menu of any day, and a CSV file (`menu/menu-history.ts`, SPEC_GAPS #47) |
| Conclure un contrat (traiteur, événement de groupe) | built | « Contrat », its reference, the date of the supply, the number of people and what it is for: all required; the day of the last instalment when it is not the day of the agreement; the customer's name in place of the number when it is verbal (`transactions/item-details.ts`, SPEC_GAPS #49). An addition or an estimate at the signature, its receipt at the last instalment; the Règlement asks for nothing at a deposit |
| Ajouter des précisions pour un item | built | details typed under an item, and the drinks that it includes, sent as "+" lines at $0 (SPEC), like the modifiers of Food Hub; they follow the item on every document |
| Afficher le prix unitaire | built | `unitr` per item |
| Indiquer une vente en commerce électronique | built | `commerElectr O`; cash and cheque refused |
| Déterminer le montant dû | built | cash, to the nearest five cents: « Montant ajusté » (`ajus`) and « Montant dû » (`mtdu`), sent and printed under the total (`transactions/trans-builder.ts`, SPEC_GAPS #50); no coupon after the taxes |
| Gérer les paiements par versements | not built | `versActu`, `versAnt`, `sold` not sent: the public page does not say which transaction carries them, and the Règlement does not ask for them (SPEC_GAPS #50) |
| Transférer, répartir ou grouper des items et des factures | built | an addition split between customers who pay apart (`transactions/split.ts`), additions grouped into one, items moved from one to another (`transactions/group.ts`): all the documents of one gesture, or none. Revenu Québec publishes no rule for it: only documents that it describes are issued (SPEC_GAPS #37). Receipts already paid are corrected, not moved |
| Produire une facture contenant une taxe supplémentaire | built | the specific tax on alcoholic drinks, always included in the price: « FPS » next to the item, and « S : taxe spécifique comprise dans le prix »; a credit note says that it is in the refund (`transactions/item-details.ts`, SPEC_GAPS #53). A price that does not include it is not offered |
| Numériser un code QR | built | the code of an invoice opens its transaction: the camera of the tablet or the phone, a photo, or a code reader that types like a keyboard (`transactions/sales.ts`, `frontend/src/lib/scan.ts`). Revenu Québec publishes no rule for it (SPEC_GAPS #48); not tried yet on a real tablet, nor with a real reader |

## Taxes and payments

| Revenu Québec name | Status | Notes |
|---|---|---|
| TPS et TVQ combinées / TPS seulement / TVQ seulement / Aucune | built | `FP`, `F`, `P`, `NON`; each tax rounded half-up separately |
| Fourniture non visée par les mesures | built | an item of the menu says that it is neither a meal nor a drink; its sales are sent as `acti NON` (SPEC_GAPS #54) |
| Argent comptant, Carte de crédit, Carte de débit, Chèque, Certificat-cadeau, Paiement mixte, Autre, Aucun paiement | built | `ARG`, `CRE`, `DEB`, `CHQ`, `CPR`, `MIX`, `AUT`, `AUC` |
| Coupon, Programme de fidélisation, Porté au compte | not built | codes to confirm (SPEC_GAPS #17) |

## Administration

| Revenu Québec name | Status | Notes |
|---|---|---|
| Gérer les certificats numériques du SEV | partial | CRT `AJO` (ECDSA P-256 CSR) built; both certificates of the answer kept (ours, and MEV-WEB's, which encrypts the QR link data); renewal built as CRT `REM` with the `noSerie` of the current certificate, signed with its key, on demand and by a nightly job (03:00, `CERT_RENEWAL_DAYS`), tested against our simulator only (SPEC: SW-73 renewal rules); the sales waiting to be sent go first, and no sale is signed while the certificate is being replaced (SPEC_GAPS #9); revocation (`SUP`) is local only. An expired certificate blocks every invoice (423 `certReady`) and every transmission signed with it until it is renewed (PROVEN rule): no TRX (the queue waits), no DOC (the user report is displayed only), no UTL (that device is skipped and audited CRITICAL, and registers every active user right after its renewal). The only request still signed with it is the renewal itself (CRT `REM`); whether MEV-WEB accepts a `REM` signed with an already expired certificate is unknown (SPEC_GAPS #9). The CSR carries the address UTC (L=-05:00, or -04:00 for Îles-de-la-Madeleine and Basse-Côte-Nord). SW-76 §4.2.1 asks a SEV for a non-exportable private key: `SEV_KEY_CUSTODY=gcp-kms` creates each device key inside Google Cloud KMS (EC_SIGN_P256_SHA256, HSM) and has it sign the CSR and every signature; only its name is stored; `MEV_ENVIRONMENT=PROD` loads only with it (HSM level) and refuses a device still on a software key. Tested against a local fake KMS, not yet against Google Cloud KMS (docs/revenu-quebec/KEY_CUSTODY.md) |
| Gérer les comptes utilisateurs / Gérer plusieurs employés | built | UTL `AJO` / `SUP` / `VAL`; every user registered again on a device after its certificate; dashboard « Équipe » (add, role, temporary password, access removed and given back: `docs/EQUIPE-ET-ACCES.md`); `SUP` only once every sale signed under that name has been sent; `POST /operators/users/sync-mev` catches up the users not registered or not removed yet (also every night); `FOODHUB-AUTO` system user, created and registered when a Food Hub kitchen is linked to a device (dashboard « Cuisines Food Hub » or `PUT /operators/foodhub-locations`); never sent through a device whose certificate has expired |
| Gérer plusieurs appareils | built | one chain and one numbering per device |
| Produire ou transmettre le rapport de l'utilisateur | partial | displayed / printable for the logged-in user with the contents listed in « Production du rapport de l'utilisateur » (business name, TPS / TVQ, user, address, last document of the device with its masked recipient, device id, SEV id and version, login and production times, QR code); the sales summary (transactions, payment transactions, amounts, TPS, TVQ, adjusted amount, amount due) is transmitted as DOC `RUT` every time, never displayed. Gaps: field names and layout (SPEC_GAPS #11, #31); sending the report by e-mail or text message is not built |
| Supports d'impression — Papier / Électronique | built | `formImpr PAP`, `ELE`, `PEL`, `NON`; on `PEL` the electronic copy carries « Copie électronique »; on an electronic invoice the link « Consulter la transaction en ligne » sits right under the QR; the dashboard gives the PDF to send by e-mail or text message, once (`receipts/receipt-pdf.ts`) |
| Mise en page de la facture | built | the order that the Règlement prescribes (350.60.4R8, annexe VI; compared item by item in `docs/REGLEMENT.md`): two `=` lines framing TPS, TVQ, total, adjusted amount, amount due, tip, mention of a copy, what the document is, « Copie électronique », QR (its thirteen data in the prescribed order), processing time (« UTC-05:00 » in summer), MEV-WEB number, device id; « NE PAS REMETTRE AU CLIENT » under them. At the top, the trade name and the complete address of the establishment (none for a food truck), by device; each document keeps those it was issued with |
| Systèmes d'exploitation | — | server: Linux container (Coolify); dashboard: any browser |

## What only Revenu Québec can give

1. Partner registration (product designer) and the developer identifiers (`IDPARTN`, `IDSEV`, `IDVERSI`), typed by the
   owner into the environment, never into git.
2. SW-73, SW-73.A, SW-73.B, SW-73.D and the personalized SW-77 test cases, to close every item of `SPEC_GAPS.md`.
3. Runs in DEV, then ESSAI (`CASESSAI`), then the certification number (`QCMEV_CERTIFICATION_NUMBER`) and the production
   authorization code of the SEV (mode SEV, from the « Configuration du SEV » service, not the server form FO-350.SD), and a
   device keys in Google Cloud KMS at HSM level (`SEV_KEY_CUSTODY=gcp-kms`, built) — only then can `MEV_ENVIRONMENT=PROD` start.
4. A written answer on how a Food Hub-type order intake (a terminal of the SEV) must be declared in the certified scope.
