# Takatak MEV (QCMEV)

> État vérifié et limites de déploiement : lire [`READINESS.md`](READINESS.md) avant toute mise en ligne.

Sales recording system (SEV, « système d'enregistrement des ventes ») for Québec restaurants, built to talk to Revenu
Québec's WEB-SRM (MEV-WEB) in mode SEV (it creates and signs its own transactions), and to receive the orders of TAKATAK Food Hub (Uber Eats, DoorDash,
SkipTheDishes, Too Good To Go, website, phone, storefront).

> **Status: NOT certified by Revenu Québec. Simulator / DEV (and ESSAI once Revenu Québec gives access) only.**
> Everything below works end to end against our **own local simulator**. Passing it proves nothing about conformity:
> only Revenu Québec's DEV and ESSAI environments, with the personalized SW-77 test cases, can. Production
> (`MEV_ENVIRONMENT=PROD`) refuses to start without a certification number. See [`SPEC_GAPS.md`](SPEC_GAPS.md) and
> [`CERTIFICATION.md`](CERTIFICATION.md).

This repository is public. Runtime credentials, private keys and authorization codes must remain outside Git. Administrative documents supplied by the owner are under `docs/revenu-quebec`.
Tests use obvious placeholders (`XXXX-XXXX`, `ER0000`, `0000000000TQ0001`).

## What it does

* **CRT** — ECDSA P-256 key pair + CSR per device, certificate from WEB-SRM, private key stored AES-256-GCM encrypted,
  IDAPPRL saved. The decrypted key is never cached. **Renewal** (`CertificateLifecycleService`): CRT `REM` with the
  `noSerie` of the current certificate, signed with its key, so the device keeps its IDAPPRL and chain; on demand and
  every night at 03:00 America/Montreal for certificates within `CERT_RENEWAL_DAYS` (SPEC: renewal rules in SW-73).
  The sales waiting to be sent go first, and none is signed meanwhile (`certificate-lock.ts`); if MEV-WEB does not take
  them, the renewal is put off (409 `waiting_transactions`) unless the certificate has under 25 hours left.
* **Operators and users** — public first-time setup `POST /api/operators/register` (operator + first admin in one
  insert, 409 on a duplicate NEQ or username; `QCMEV_PUBLIC_REGISTRATION=false` closes it), or `npm run seed:operator`.
  Request bodies are validated by class-validator DTOs (400 with the list of problems, unknown fields stripped).
* **UTL** — users registered (`AJO`, `SUP`, `VAL`) on every certified device, again on a device after each new
  certificate; `POST /api/operators/users/sync-mev` catches up the users not registered yet, and the removals not sent
  yet (also every night at 03:30); system user `FOODHUB-AUTO`.
* **Team** (dashboard « Équipe », « Mon compte ») — an admin adds people with a temporary password (changed at the first
  sign-in, nothing else opens before), changes a role, removes an access and gives it back; everyone changes their own
  password. A session ends with the password it was opened with, or with the access. Nobody changes their own role or
  access, so a business always keeps an admin. Someone who leaves is locked out at once; MEV-WEB is told (UTL `SUP`) as
  soon as their last sales have been sent. The only admin has lost their password: on the server,
  `node dist/cli/temporary-password.js <username>`.
* **Shared tablets** (« Qui sert ? ») — every transaction carries the name of the person who is signed in. A manager shares a
  browser (`auth/stations.ts`): its sign-in page shows the first names of the staff who chose a PIN; one touches one's own and
  types 4 to 8 digits. The PIN opens nothing anywhere else, five wrong ones in a row ask for the password, an admin has the
  rights of a manager with it, and the page goes back to the names when nobody has touched it for a while. A lost tablet is
  removed from any other screen: its sessions end.
* **TRX** — closing receipts and credit notes (`typTrans RFER`), additions / estimates / quotes (`ADDI`, `ESTM`, `SOUM`),
  reproductions (`RPR`) and merchant copies (`DUP`) — each transmitted, with:
  * numbering per device per civil day in America/Montreal, `datTrans` in local time plus `utc` (-04:00 / -05:00);
  * ECDSA signature of 88 characters, chained with `signa.preced` (88 « = » for the first), plus an internal SHA-256
    audit chain that is never transmitted;
  * money in integer cents, TPS 5 % and TVQ 9.975 % rounded half-up separately, `apresTax = avantTax + TPS + TVQ`
    exactly, tip (`pourb`) never inside `apresTax`;
  * WEB-SRM error classes: `codRetour` ending in 0, 1 or 5 → resent with the next batch; others → rejected;
  * a rejected transaction stays on the dashboard until it is settled (`transactions/refused.ts`): done again in one gesture
    (same content, new number, a reference to what MEV-WEB has of the same sale), all of them at once after an outage, or
    settled by a manager. When an earlier sending got no answer, a manager looks in « Mon dossier pour les entreprises »
    first: Revenu Québec may have it already. Only the new one counts in the totals and in the reports;
  * offline mode (SW-76 §4.7): a network failure never rejects a sale; it is signed locally, queued and sent as a
    `transLot` in chain order until the queue is empty (without an outage, each sale is sent alone: the errors of a batch are
    shown only in « Mon dossier pour les entreprises »); the MEV-WEB answer is written back to each transaction; the device
    goes back online only once its queue is empty (audit `OFFLINE_MODE_ACTIVATED` → `BATCH_SUBMITTED` →
    `OFFLINE_MODE_DEACTIVATED`); 48-hour watchdog (warning at 6 h, critical at 24 h and 48 h), and the dashboard shows the
    waiting sales with their limit, on every page once critical (`operators/mev-status.ts`); signing out sends them too;
  * every stored transaction is checked at run time before it is sent (`mev-web/payload-validator.ts`): a malformed or
    tampered record is never sent (REJECTED, CRITICAL audit).
* **Changes after invoicing** always create real, referenced transactions (credit note and / or new receipt). A reference
  (`refs`: `noTrans`, `datTrans`, `avantTax`) is the original's own, fixed when it was signed: an original still in the
  offline queue can be credited (the credit note is queued behind it); an original REJECTED by MEV-WEB cannot be
  referenced (400). « Facture corrigée »: `POST /transactions` with the `relatedTransactionId` of a credited receipt.
* **DOC RUT** — the user report is displayed for the logged-in user with the contents Revenu Québec lists (business, user,
  address, last document of the device, device / SEV ids and version, login and production times, QR), and its sales
  summary (never displayed) is transmitted every time it is produced.
* **ASCII requests** — every MEV-WEB request is ASCII text (SW-76 §4.2): accents travel as JSON `\uXXXX` escapes.
* **Expired certificate** — no invoice (423 `certReady`) and nothing sent with it (TRX, DOC, UTL) until it is renewed;
  the queue waits. The renewal request (CRT `REM`) is the one request still signed with it (SPEC_GAPS #9).
* **Receipts** — exact 80 mm text (42 columns), HTML fragment, QR code (SVG + PNG), Revenu Québec's public mentions
  (« PAIEMENT REÇU », « NOTE DE CRÉDIT », « REPRODUCTION », « ***COPIE DU COMMERÇANT*** », « NE PAS REMETTRE AU CLIENT »,
  « ***DOCUMENT DE FORMATION*** », « COMMANDE PAR UNE PLATEFORME NUMÉRIQUE », « Copie électronique ») and `renderHash`.
* **Food Hub integration** — `/api/v1/integrations/foodhub`, HMAC-signed like Food Hub's `signContract`, idempotent
  (same key + same payload → replay; different payload → 409), replay guard, 422 field lists, 423 when a location is not
  ready. Contract: [`backend/src/integrations/foodhub/CONTRACT.md`](backend/src/integrations/foodhub/CONTRACT.md).
* **Local simulator** (SIMULATOR / DEV only) — checks headers, the ECDSA signatures of the request and of every
  transaction, the chain, amounts, duplicate numbers and the e-commerce payment rule; issues real X.509 certificates from a
  throwaway local CA; switches for tests (`POST /api/mev-simulator/_control`): `mevDown`, `notSentNext`, `lostAnswers`, `refuseNext`. Its QR codes point to itself, never to a Revenu Québec domain.

Field names follow Revenu Québec's public documents. Exact JSON nesting, formats and the mandatory/optional matrix need
SW-73: every such place is marked `SPEC` (or `S1` for the 2022 sample code) in the code and listed in `SPEC_GAPS.md`.

## Layout

```
backend/                 NestJS 11 + Prisma 5 + PostgreSQL 16
  prisma/                schema.prisma + init and subsequent migrations; db:preflight refuses an incompatible legacy init
  src/config/            validated configuration (refuses weak / missing secrets, PROD without certification)
  src/crypto/            AES-256-GCM key vault, ECDSA P-256, CSR, QR encryption
  src/certificates/      CRT AJO / REM, certificate lifecycle + nightly renewal
  src/operators/         registration, settings, users, UTL (+ dto/)
  src/devices/           devices + certificate routes (+ dto/)
  src/mev-web/           WEB-SRM client, message types (official field names), runtime payload check
  src/transactions/      issuance, chain, credit notes, reprints, post-invoice changes
  src/receipts/          80 mm text / HTML / QR renderer
  src/offline/           batch flush + 48-hour watchdog
  src/integrations/foodhub/  Food Hub contract (CONTRACT.md), HMAC guard, idempotency
  src/simulator/         local WEB-SRM test double (never mounted in ESSAI / PROD)
  src/cli/seed-operator.ts   first operator, devices, users, location mappings from a file outside git
  test/                  Jest unit tests; test/sw77/ = SW-77 preparation suite (database, QCMEV_DB_TESTS=1)
frontend/                Next.js 15.5 dashboard (staff routes only)
scripts/run-test-cases.ts      12 internal scenarios (NOT SW-77)
scripts/verify-foodhub-e2e.ts  Food Hub → QCMEV end-to-end checks
tools/local-run/         Docker-free local run: embedded PostgreSQL + backend + simulator + all checks
```

## Run it locally without Docker (Windows, macOS, Linux; Node 20+)

```bash
cd backend && npm ci && cd ..
cd tools/local-run && npm install
node run-local.mjs            # add --keep to keep the temp folder, --skip-unit to skip Jest
```

It creates a temporary folder outside the repository with an embedded PostgreSQL 16 (UTF-8), random secrets and
placeholder identities, then: build → `prisma migrate deploy` → migration drift check (database = `schema.prisma`) →
SW-77 preparation suite (`npm run test:integration`: the whole API in-process + simulator, 18 checks) → `seed:operator` →
backend (SIMULATOR, Food Hub enabled) → CRT + UTL for two devices → Jest → `scripts/run-test-cases.ts` →
`scripts/verify-foodhub-e2e.ts` → backend restart → replay checks → login rate limit (11th attempt → 429) → teardown.
Last result (2026-10-24, Windows, Node 22): **ALL GREEN** — 18/18 SW-77 preparation checks, 94 unit tests, 13/13 internal
scenarios, 38/38 + 2/2 end-to-end checks (every signature verifies against the stored certificate, the chain and the
hash chain recompute, no identity value or secret in the logs). Our simulator only: this proves nothing about conformity.

## Run it with Docker (Coolify)

```bash
cp backend/.env.example .env    # preserve existing .env; for a new install only. Fill it: openssl rand -hex 32 for each secret; never commit it
docker compose up -d --build    # backend runs prisma migrate deploy then node dist/main.js
# development (hot reload, SIMULATOR): docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
docker compose exec qcmev-backend sh -c 'SEED_FILE=/run/secrets/seed.json node dist/cli/seed-operator.js'
```

The backend port is not published: Food Hub reaches `http://qcmev-backend:3001` on the internal network. Only the
dashboard (port 3000) is public, and it forwards staff routes only.

## Configuration

All variables are documented in [`backend/.env.example`](backend/.env.example). Highlights:

| Variable | Rule |
|---|---|
| `JWT_SECRET`, `PRIVATE_KEY_ENCRYPTION_KEY` | required, random, 32 bytes; the server refuses to start otherwise |
| `MEV_ENVIRONMENT` | `SIMULATOR` (default) / `DEV` / `ESSAI` / `PROD`; it alone chooses the endpoint |
| `MEV_WEB_BASE_URL`, `MEV_QR_BASE_URL`, `MEV_IDSEV`, `MEV_IDVERSI`, `MEV_CODCERTIF`, `MEV_IDPARTN`, `MEV_VERSI`, `MEV_VERSIPARN` | required outside the simulator; given by Revenu Québec, typed by the owner |
| `QCMEV_CERTIFICATION_NUMBER` | without it, `PROD` is refused |
| `QCMEV_FOODHUB_ENABLED`, `QCMEV_FOODHUB_SECRET`, `QCMEV_FOODHUB_SECRET_PREVIOUS` | Food Hub integration, off by default |
| `CERT_RENEWAL_DAYS` (30), `SIMULATOR_CERT_VALIDITY_DAYS` (730) | nightly renewal window; simulator certificate validity |
| `QCMEV_PUBLIC_REGISTRATION` (true) | public `POST /operators/register` |
| `QCMEV_RATE_LIMIT_PER_SECOND` (10), `QCMEV_RATE_LIMIT_PER_MINUTE` (100) | global rate limit on each route, per person once signed in, per IP before (per tenant on the Food Hub routes) |

## API (prefix `/api`)

Staff routes use a JWT (`POST /api/auth/login`); every `:id` route is limited to the caller's operator, and roles are
checked (ADMIN, MANAGER, CASHIER).

| Route | Role | Purpose |
|---|---|---|
| `GET /health` | public | liveness (no data); `release` = the served commit, also in `X-QCMEV-Release` |
| `GET /health/ready` | public | database readiness, 503 if unavailable |
| `POST /auth/login` (`username`, `password`, `trusted`) | public | JWT (10 attempts / minute for a username from an IP, 60 from an IP); or `twoSteps` and a `ticket` of 5 minutes, which opens nothing by itself |
| `POST /auth/login/code` (`ticket`, `code`, `remember`) | public | the second step: a code of the authenticator application, or a recovery code → JWT, and with `remember` what this browser gives instead of a code for 30 days (401 `code_wrong`, `recovery_wrong`, `code_expired`; 403 `code_blocked` after 5 wrong codes: one try every 15 minutes) |
| `GET /auth/me`, `PUT /auth/password` | staff | who is signed in; one's own password (the current one is asked, 10 attempts / minute). The only two routes open with a temporary password: the others answer 403 `password_change_required` |
| `PUT /auth/pin` (`currentPassword`, `pin`), `DELETE /auth/pin` | staff | one's own PIN for the shared tablets, 4 to 8 digits (400 `pin_obvious`); a new one ends the sessions opened with the one before |
| `GET /auth/two-steps`, `POST /auth/two-steps` (`currentPassword`), `PUT /auth/two-steps` (`ticket`, `code`), `POST /auth/two-steps/off`, `POST /auth/two-steps/codes` (`currentPassword`) | staff | one's own two-step sign-in: since when, and how many recovery codes are left; a secret to read (`secret`, `qr`), turned on by a first code → 10 recovery codes, shown once; turned off; new recovery codes |
| `GET /stations/here`, `POST /stations/sign-in` (`userId`, `pin`) | header `X-Qcmev-Station` | on a shared tablet: the first names of those who have a PIN, and a JWT for one of them (401 `pin_wrong` with the tries `left`, 403 `pin_blocked`, 404 `station_unknown`) |
| `GET /stations`, `POST /stations` (`name`, `lockMinutes`), `PUT /stations/:id`, `DELETE /stations/:id` | manager | the shared tablets. `POST` answers the `secret` of this browser, once; `DELETE` ends the sessions opened there with a PIN |
| `GET /operators/register` | public | whether sign-up is open here (`open`): the public pages ask before they offer an account |
| `POST /operators/register` | public | first-time setup: operator + first admin (5 / minute; can be turned off; 409 `neq_taken`, `username_taken`) |
| `GET /operators/me`, `GET /operators/mev-status` | staff | operator (no identity numbers); whether each device can invoice, and what needs someone |
| `POST /operators/mev-status/batches-checked` (`at`) | manager | the errors of the batches sent up to then were looked for in « Mon dossier pour les entreprises » |
| `PUT /operators/me` | manager | whitelisted fields: trade name and address (on the next invoices), phone, email…; environment change: admin + confirmation |
| `GET /operators/users` | manager | the people of the business (never a password or its hash) |
| `POST /operators/users`, `PUT /operators/users/:id/role`, `PUT /operators/users/:id/password`, `POST /operators/users/:id/remove-access`, `POST /operators/users/:id/give-access` | admin | add someone, change a role, give a temporary password, remove an access and give it back; never on oneself (409 `own_account`) |
| `POST /operators/users/:id/register` | admin | UTL by hand: `AJO` / `VAL`; `SUP` is `remove-access` |
| `POST /operators/users/sync-mev` | manager | UTL `AJO` for every user not registered yet, UTL `SUP` still due for those who left |
| `GET/PUT /operators/foodhub-locations`, `DELETE /operators/foodhub-locations/:id` | manager | Food Hub kitchen → SEV device (also creates and registers `FOODHUB-AUTO`); same as the « Cuisines Food Hub » card of the Appareils page |
| `GET /devices`, `POST /devices`, `GET /devices/:id`, `PUT /devices/:id`, `GET /devices/:id/offline-status`, `POST /devices/:id/flush-queue` | staff / manager | devices (file number and authorization code write-only, frozen once certified) and offline queue |
| `POST /devices/flush-queue` | staff | sends what waits on every device of the business: the site calls it when someone signs out |
| `PUT /devices/:id` `establishment` (`place`: `BUSINESS`, `OWN`, `TRUCK`; `name`; with `OWN`, `address`, `city`, `postalCode`) | manager | the trade name and the address on the invoices of this device; each document keeps those it was issued with |
| `POST /devices/:id/certificate`, `POST /certificates/request` | manager | CRT (`AJO` first, `REM` after), then UTL for every user on that device |
| `GET /certificates`, `GET /certificates/active`, `GET /certificates/expiring`, `POST /certificates/renew`, `POST /certificates/:id/revoke` | manager | certificates, renewal now (CRT `REM`) |
| `GET/POST /transactions`, `GET /transactions/daily-summary`, `GET /transactions/:id`, `GET /transactions/:id/receipt`, `GET /transactions/:id/receipt/text` | staff | sales, corrected receipts, receipts (80 mm text for a thermal printer) |
| on `POST /transactions`, `revise`, `correct`, `without-payment`: `items[].discount` and `discount` (`percent` or `cents`), `servicePercent`, `items[].inPackage` | staff | what changes the price, as a line of its own: « Rabais », « Frais de service », « FORFAIT »; the server writes the description and computes the amount (422 when it cannot be, or for « divers ») |
| `adjustCents`, `amountDueCents` in the answers | | a cash payment to the nearest five cents: « Montant ajusté » and « Montant dû », written by the server; null when there is nothing to round |
| same bodies: `items[].details` (a text, one line each), `items[].drinks`, `items[].contract` (`reference`, `about`, `suppliedOn`, `people`, `payableOn`) | staff | what the invoice says under the item: details, how many drinks it includes (then `details` describes them), the terms of a contract, which writes the description itself. All of it follows the item on the next documents |
| `GET /transactions/:id/receipt.pdf`, `POST /transactions/:id/sent` (`to`, `again`) | staff | the electronic document (`ELE`, `PEL`) as a PDF, and the note that it has left for the customer: once (409 `already_sent`), then `again`; only the mask of the address is kept |
| `GET /transactions/open` (`table`), `GET /transactions/:id/settlement`, `POST /transactions/:id/close` (`outcome` `PAID` / `UNPAID` / `REFUSED` / `CANCELLED`, `paymentMode`, `tipCents`, `printFormat`, `reason`) | staff | additions and estimates that wait for their closing receipt, and the receipt that closes one; `CANCELLED` is for a manager, with the `reason` (409 `bill_closed` if another screen did it) |
| `POST /transactions/:id/revise` (`items`, `serviceType`, `tableNumber`, `numberOfCovers`, `printFormat`) | staff | a new version of an addition, an estimate or a quote that is not closed: it replaces the one before it (409 `bill_replaced` for an older version); without `items`, an order that was only recorded (`printFormat` `NON`) is issued as it is, this time for the customer; a lower total is written in the activity log |
| `POST /transactions/:id/split` (`customers`, `items`: `id` and `to`, `printFormat`) | staff | an addition shared between customers who pay apart: it is revised for the first one, and each of the others gets an addition; all of them are issued, or none (409 `bill_closed`, `bill_replaced`). `to` names, for each unit of the item, the customers who take it, from 1. Answers the first one; `GET /transactions/:id/settlement` has them all, in `split`. `POST /transactions/:id/split/printed` (`again`) notes and answers, in one request, those that go to the printer |
| `POST /transactions/:id/group` (`with`: other open additions, `printFormat`) | staff | one addition for all: this one is revised with the items of the others, refers to the initial transaction of each and replaces them (409 `bill_closed`, `bill_replaced`, `bill_grouped`). Without `printFormat`, a document for the customer as soon as one of them was given to a customer. `GET /transactions/:id/others` lists the open additions that it can take |
| `POST /transactions/:id/move` (`to`, `items`: `id` and `units`) | staff | items that go to another open addition, on the same register or not: both are revised, or none. Answers this one, and `bills`, the two of them. Something must be left: otherwise, group them |
| `POST /transactions/without-payment` (`outcome` `UNPAID` / `ABANDONED`) | staff | a customer who leaves the counter without paying; an entry given up, which Revenu Québec wants too |
| `GET /transactions/search` (`from`, `to`, `q`, `kind`, `state`, `userId`, `deviceId`, `page`, `pageSize`) | staff | finding a sale by period, number, item or amount; totals, seller and the person filter for a manager only |
| `POST /transactions/scanned` (`content`) | staff | the document whose QR code was read, by a camera or a code reader: `id`, or 404 `scan_elsewhere` (another business), `scan_not_invoice` |
| `GET /transactions/export` (same filters, period required, a year at most) | manager | the same sales as a CSV file for the accountant; audited (`SalesExport`), 6 a minute |
| `POST /transactions/:id/credit-note` (`items`: `id` and `quantity`, or `itemIds`, or `full`; `paymentMode`, `printFormat`, `customerName`, `reason`), `POST /transactions/:id/cancel` (full) | manager | credit note for the whole sale or some of its items, each one once (409 `already_refunded`); `GET /transactions/:id` gives what is `left` and the `creditNotes` |
| `POST /transactions/:id/correct` (`items`, `paymentMode`, `tipCents`, `serviceType`, `tableNumber`, `numberOfCovers`, `printFormat`, `customerName`) | manager | a mistake on a paid receipt: a credit note for what is left of it, then « Facture corrigée » (409 `already_corrected`, `credit_note_refused`); answers the receipt, and its `creditNote` |
| `POST /transactions/:id/redo` (`notReceived`), `POST /transactions/redo-refused` (`after`) | staff / manager | a transaction that MEV-WEB refused is done again as it was, once (409 `already_settled`, `bill_closed`, `bill_replaced`, `redo_first`…); 409 `maybe_received` until a manager has looked in « Mon dossier »; the second one does all of them, 20 at a time |
| `POST /transactions/:id/settle` (`how` `RECEIVED` / `REENTERED` / `NOTHING_TO_SEND`) | manager | what became of a refused transaction; `RECEIVED`: Revenu Québec has it, and it is an accepted one again |
| `POST /transactions/:id/reprint` (`RPR` / `DUP`, `printFormat` of the copy) | staff | transmitted copies |
| `Idempotency-Key` header (16 to 64 letters, digits, `-`, `_`) | | on `POST /transactions`, `without-payment`, `close`, `revise`, `credit-note`, `cancel`, `correct`, `reprint`, `redo`: the same request sent again gets the transaction it has already issued; another content under the same key, 409 `already_issued` with that transaction |
| `POST /transactions/:id/kitchen` (`again`) | staff | the slip of the kitchen: what it does not have yet of this addition, or of this sale at the counter, and what it must not make any more; noted as given (409 `kitchen_has_it`, `no_kitchen`). `again`: the last slip. What there is to tell is `kitchen` in `GET /transactions/:id` |
| `POST /transactions/:id/printed` (`again`) | staff | before the dashboard prints a document: once (409 `already_printed`), then copies are reproductions |
| `POST /transactions/:id/items`, `.../items/:itemId/remove`, `.../items/:itemId/price` | manager | post-invoice changes (new referenced transactions) |
| `GET /menu`, `PUT /menu/:id/available` (`available`) | staff | what the restaurant sells, in its order; an item sold out, or back |
| `POST /menu` (`items`: `name`, `unitPriceCents`, `tax`, `category`, `contents`, `drinks`), `PUT /menu/:id`, `DELETE /menu/:id`, `PUT /menu/order` (`ids`) | manager | one item or a whole list (an item already there, by its name, is updated), its changes, its order (409 `item_taken`, `menu_changed`, `menu_full`). Every answer is the whole menu; no invoice ever changes |
| `GET /menu/history?on=AAAA-MM-JJ`, `GET /menu/history/export?from=&to=` (CSV) | manager | the menu as it was that day, with the time of a change made in it, and every version over a period: what each item included, its price, its dates |
| `GET /closings/current?deviceId=`, `POST /closings` (`deviceId`, `from`, `upTo`, `floatCents`, `countedCents`, `paidOutCents`, `leftCents`, `note`) | staff | the shift of a register since its last closing, then its drawer counted. A cashier counts before being told what should be there (409 `closed_meanwhile`). `refused`: what MEV-WEB refused in this shift and is not settled yet; a sale done again counts once, in the shift where its money moved |
| `GET /closings?page=&deviceId=`, `GET /closings/:id`, `PUT /closings/:id` | staff | the closings (their own for a cashier), one of them with its page to print, and the last one counted again (409 `not_last`). Nothing of it goes to MEV-WEB |
| `GET /operators/first-steps` | manager | how far a new restaurant has come (address, menu, team, practice sale); `done` from its first real transaction on |
| `GET /reports/sales?from=&to=&deviceId=` | manager | what the restaurant sold over a year at most, for its owner: totals, by day, hour, item, kind of payment, person, service, register; for a week at most, the same days of the week before. Nothing of it goes to MEV-WEB |
| `GET /reports/sales/items?from=&to=&deviceId=` (CSV) | manager | the items of that report, with the discounts and the service charges: the same total |
| `GET /reports/book?from=&to=&deviceId=` | manager | the sales book of the accountant, over a year at most, a line a day: sales, credit notes, sales by tax, GST, QST, tips, rounding of the cash, what came in by kind of payment, deposit and difference of the closings. Each line balances |
| `GET /reports/book/csv?from=&to=&deviceId=` (CSV) | manager | the same lines and their total, for a spreadsheet |
| `GET /reports`, `POST /reports/user-report` | manager | DOC RUT |
| `/v1/integrations/foodhub/*` | HMAC | see CONTRACT.md |
| `/mev-simulator/*` | SIMULATOR / DEV only | local test double |

## Checks

```bash
cd backend  && npm ci && npx prisma generate && npm run typecheck && npm run lint && npm test && npm run build
cd frontend && npm ci && npm run typecheck && npm run lint && npm run build
cd tools/local-run && npm install && node run-local.mjs   # includes npm run test:integration on an embedded PostgreSQL
```

GitHub Actions (`.github/workflows/ci.yml`) runs the same, with no secret, then on the real Compose stack: merchant
onboarding, the site directives and the team in Chromium (`tools/demo-video/check-signup.mjs`, `check-site.mjs`,
`check-team.mjs`), finding a sale (`check-sales.mjs`), what comes out of the printer (`check-print.mjs`), the signed-in pages on a phone
(`check-phone.mjs`),
`node scripts/verify-live.mjs --url … --sha …` (served commit, security headers, Loi 25 page, closed routes) and the
PostgreSQL restore drill (`scripts/db-backup.sh`, `scripts/db-restore-check.sh`). Coolify runbook: `docs/DEPLOYMENT.md`.

## For the Next Agent

**2026-12-11 — start with [`docs/AGENT_HANDOFF.md`](docs/AGENT_HANDOFF.md)** (status, task queue, Coolify runbook,
decisions). Recent work: PR #11, not merged (merging is the owner's). Not online: `qcmev.ca` does not resolve yet.

**Two lines merged (branch `feature/official-protocol-foodhub`, replaces PR #2):** the core line (origin/main: offline
semantics, device identity fields, runtime payload validation, operator registration + DTOs, UTL sync, certificate
lifecycle + nightly renewal, JWT `sub`, tenant isolation, original references, rate limiting, SW-77 suite, Docker,
`HANDOFF.md`) now runs on the official layer below. Details and conflicts: `HANDOFF.md`.

**Done (official layer, from `fix/functional-mev`):** dependencies + lockfiles, first Prisma migration, build and startup fixed,
the missing routes, UTL wired, the Food Hub receiving endpoints (HMAC, idempotency, replay guard), Revenu Québec's public
field names and codes, ECDSA P-256 signatures and chain, offline queue with batch resend and 48-hour watchdog, receipt
renderer with the public mentions, DOC RUT, security fixes (no default secrets, AES-256-GCM keys, redacted logs,
roles and owner checks, rate limits, simulator never mounted in ESSAI / PROD), Jest unit tests, internal scenarios,
Food Hub end-to-end checks, a Docker-free local run, production Dockerfiles, Next.js 14.2.35, CI.

**Still needs Revenu Québec (cannot be done from code):**

1. Partner (product designer) registration and the developer identifiers → typed by the owner into the environment.
2. SW-73 / SW-73.A / SW-73.B / SW-73.D → close every row of `SPEC_GAPS.md` (URLs, nesting, formats, signed string, QR,
   receipt layout, CSR subject).
3. The personalized SW-77 test cases → import them, run in `DEV`, then `ESSAI` (`MEV_CASESSAI`), keep the logs.
4. Certification number, the production authorization code of the SEV, and the device keys in Google Cloud KMS at HSM
   level (SW-76 §4.2.1 non-exportable key: `SEV_KEY_CUSTODY=gcp-kms`, built, docs/revenu-quebec/KEY_CUSTODY.md; the owner
   creates the KMS key ring and service account) → only then `PROD`.

**Still to build (no Revenu Québec dependency):** Food Hub side of the contract (foodhubca branch
`feature/mev-qcmev-integration`, PR takatakca/foodhubca#99); certificate revocation (CRT `SUP` with `noSerie`);
instalments; the dashboard pages for users and the RUT report
need polish; LICENSE (owner's choice).

**Owner decisions pending:** the license (no LICENSE file yet: until the owner adds one, no license is granted);
whether public operator self-registration stays open outside the simulator (`QCMEV_PUBLIC_REGISTRATION`).

## References (public)

* Revenu Québec — Facturation obligatoire, « Transmission des renseignements exigés » (modes de transaction, types de
  transactions, montants, taxes, modes de paiement, références, modes d'impression) and the list of certified SEVs for
  restaurants.
* SW-73, SW-73.A, SW-73.B, SW-73.D, SW-76, SW-77 — partner documents (not public; required for certification).
