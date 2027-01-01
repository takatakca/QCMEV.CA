# QCMEV #10 — revue préalable à la certification

31 décembre 2026 · Codex 812db71c · Base ae39e911efa4a5379d0c56ecc2f8a28a6ea598e4.

## Décision proposée à Taktak

Revoir la branche. Maintenir la production fiscale désactivée. Cette branche ne modifie ni le schéma, ni les transactions fiscales, ni les flux de paiement. Elle ne délivre aucune certification.

## Obligations et preuves à réunir

Pour la restauration assujettie, vérifier le périmètre et les exceptions de chaque exploitant. Les guides SW sont des spécifications et des procédures de Revenu Québec. Les articles ci-dessous encadrent les opérations sous-jacentes.

| Source | Contrôle à réaliser | Preuve encore requise |
| --- | --- | --- |
| [Loi sur la taxe de vente du Québec, RLRQ c. T-0.1](https://www.legisquebec.gouv.qc.ca/fr/document/lc/T-0.1), art. 350.60.4, al. 1, 2 et 4 | Distinguer les fournitures, les corrections et les remboursements. Vérifier transmission et facture ou note de crédit selon le cas. | Démontrer les parcours applicables dans le profil enregistré. |
| [Règlement, T-0.1, r. 2](https://www.legisquebec.gouv.qc.ca/fr/pdf/rc/T-0.1%2C%20R.%202.pdf#page=69), art. 350.60.4R3, R6, R7, R8 et annexes V et VI | Vérifier les données transmises, le moment de transmission, la production par SEV et les mentions sur le document. La règle de 48 heures de R6, al. 2 dépend de R8, al. 4. Ne pas en faire une tolérance générale. | Captures expurgées, cas de panne et reprise sans doublon, rapprochement avec les exemples SW-73.B. |
| [Loi sur la taxe d’accise, L.R.C. 1985, ch. E-15, art. 223(1)](https://laws-lois.justice.gc.ca/fra/lois/E-15/section-223.html) | Pour une fourniture taxable non détaxée, vérifier la présentation de la taxe ou la mention de taxe incluse selon la méthode applicable. | Modèles de factures et crédits validés pour chaque scénario. |
| [Même loi, art. 286(1), (3) et (3.1)](https://laws-lois.justice.gc.ca/fra/lois/E-15/section-286.html) | Conserver les pièces justificatives et la lisibilité électronique. Durée générale de six ans après la fin de l’année concernée, sous réserve des exceptions et prolongations. | Politique documentée, export lisible et essai de restauration. |

## SW-76 et protection des clés

Le [SW-76, version 2025-06](https://www.revenuquebec.ca/fr/partenaires/documents-pour-nos-partenaires/documents/details-courant/part/sw-76/), section 4.2.1, p. 12, prévoit une clé privée non exportable pour le SEV et distingue le cas du serveur distant. QCMEV impose un HSM en production par choix de sécurité. Faire confirmer par Revenu Québec la qualification de l’architecture retenue. Aucune approbation du fournisseur ou du déploiement infonuagique n’est présumée.

À la création et à la première ouverture d’une version, vérifier le nom, l’algorithme, le niveau de protection et l’état retournés par [Cloud KMS](https://cloud.google.com/kms/docs/reference/rest/v1/projects.locations.keyRings.cryptoKeys.cryptoKeyVersions/get). Une version logicielle préexistante doit échouer en configuration HSM. Vérifier en préproduction avec une ressource autorisée et une identité ayant les droits minimaux. En cas de refus, suspendre la bascule et examiner la version avec le responsable. Ne pas abaisser la politique de protection.

## Clover et contrôle hors ligne

Dans backend, après npm ci, npm run prisma:generate et npm run build, exécuter sur un extrait de catalogue fictif.

```sh
printf '%s' '{"currency":"CAD","scan":"abc-1","quantity":"3","elements":[{"id":"demo","name":"Essai","sku":"ABC-1","price":125,"priceType":"FIXED"}]}' | node dist/cli/clover-preview.js
```

Résultat attendu de 375 cents avant taxes, previewOnly vrai. Les champs [code et sku de Clover](https://docs.clover.com/dev/reference/inventorycreateitem) restent des chaînes distinctes. Export canadien en cents, articles à prix fixe, unités entières uniquement. Le programme refuse un résultat ambigu dans les éléments fournis. Il ne valide pas l’exhaustivité du catalogue, les taxes, modificateurs, rabais, pourboires ou paiements. Ne jamais utiliser cet aperçu comme facture. Les essais sur appareil Clover, la correspondance des commandes et les cas officiels restent nécessaires.

## Dossier du représentant autorisé

1. Vérifier le titulaire et la disponibilité au registre avant achat. NXDOMAIN ne suffit pas. [DOMAINScanada](https://www.domainscanada.ca/domain-name-pricing.php) affiche 35,00 CAD pour un an de .ca. Confirmer le total au panier, les taxes et le renouvellement avant décision. Aucun achat.
2. Le [SW-10 actuel](https://www.revenuquebec.ca/fr/partenaires/documents-pour-nos-partenaires/documents/details-courant/part/sw-10/) est daté 2026-06. La copie A-SIGNER du dépôt est datée 2025-01. Utiliser la version actualisée remise en privé. Vérifier le NEQ, le numéro d’identification, l’inscription TVQ et le dossier. Ne laisser les identifiants fiscaux vides que si les instructions le permettent. Vérifier le signataire au registre des entreprises et joindre la résolution requise pour une société représentée ainsi que l’annexe, même vide. Les signatures et dates doivent venir des personnes autorisées. Aucun tarif de signature ou de certification confirmé dans les sources consultées. Faire confirmer les frais applicables dans Mon dossier avant d’engager des frais.
3. Suivre la [procédure officielle](https://www.revenuquebec.ca/fr/partenaires/concepteurs-de-produits/domaines-dactivite/concepteurs-facturation-obligatoire-solution-infonuagique/certification-des-sev-concus-pour-communiquer-avec-le-mev-web/). Après inscription partenaire, lire SW-79, enregistrer les contacts et le profil du produit, obtenir SW-73 et ses compléments et les cas personnalisés SW-77. Réaliser les cas DEV avec la déclaration SW-78 puis ESSAI. Déposer la demande, corriger et démontrer le produit à Revenu Québec. Archiver la décision et son périmètre. Les tests locaux de préparation ne remplacent aucune de ces étapes.

## Livraison et retour arrière

Après feu vert Taktak, vérifier les contrôles requis sur la tête exacte. Identifier la ressource et sauvegarder la base, valider une restauration isolée avant bascule. Suivre MISE-EN-LIGNE.md pour les volumes. Une seule livraison à la fois. Comparer le SHA complet de /api/release avec le nouveau main puis /api/health et /api/health/ready. Si le service échoue, reprendre l’image précédente vérifiée ou arrêter la première instance sans supprimer les volumes. Aucune réinitialisation. Ne pas réactiver la facturation si le contrôle HSM n’est pas établi.

## Suite du 31 décembre 2026 — preuves et limites

| Référence | Vérification reproductible | Condition restante |
| --- | --- | --- |
| SW-73 et SW-73.B, Règlement 350.60.4R8, al. 2 à 4 | Examiner `receipt-layout.spec.ts` et la reprise hors ligne SW77-12 dans `sw77-preparation.spec.ts`. Le simulateur vérifie la mention de communication et la reprise en lot. | Comparer l’ordre des mentions de la facture et de la note de crédit séparément aux al. 2 et 3 et aux modèles officiels du profil. Mesurer le délai réel en cas de panne selon 350.60.4R6. |
| SW-76 § 4.2.1 | `key-custody.spec.ts` refuse la réouverture après désactivation, même avec une clé publique en cache. Vérifier les identités retournées par KMS à la création, à la lecture de la clé publique et à la signature. | Tester la garde, la rotation et la désactivation sur un HSM approuvé pour le projet. Le double KMS local ne prouve aucune attestation matérielle. |
| SW-77 et SW-78 | Sous PostgreSQL migré réservé aux essais, lancer `QCMEV_DB_TESTS=1 npm test -- --runInBand` avec DATABASE_URL dirigée vers cette base. Les identifiants SW77 locaux désignent des simulations. | Obtenir la liste personnalisée, rapprocher chaque cas avec le profil, conserver les preuves DEV puis ESSAI et la décision de Revenu Québec. |
| Clover | `clover-preview.spec.ts` refuse les indicateurs de disponibilité ou de suppression mal typés, les caractères de contrôle et les identifiants avec espaces périphériques. | Confirmer les données sur un appareil réel et rapprocher le montant de chaque ligne. Aucun calcul fiscal ni débit par cet aperçu. |

La vérification de l’état à chaque réouverture ajoute une requête de métadonnées KMS, même avec la clé publique déjà en mémoire. Mesurer ce coût en environnement autorisé avant production. En cas d’indisponibilité, refuser l’ouverture sans revenir à une clé logicielle.

## Catalogue multipage fictif — 1er janvier 2027

Utiliser le programme compilé depuis `backend`. Le format suivant est propre au test local QCMEV. Il n’implique aucun accès à Clover et ne représente pas une réponse officielle de son API.

```sh
node dist/cli/clover-preview.js <<'JSON'
{
  "currency": "CAD", "scan": "TEST-B", "quantity": "2", "total": 2,
  "snapshotId": "3d9ae4778b9c88bdfc6dbd0fc6a2ac6476bc27974ed900e562d8d3a3f2df0355",
  "pages": [
    {"snapshotId":"3d9ae4778b9c88bdfc6dbd0fc6a2ac6476bc27974ed900e562d8d3a3f2df0355","offset": 0, "elements": [{"id":"a","name":"Essai A","sku":"TEST-A","priceType":"FIXED","price":125}]},
    {"snapshotId":"3d9ae4778b9c88bdfc6dbd0fc6a2ac6476bc27974ed900e562d8d3a3f2df0355","offset": 1, "elements": [{"id":"b","name":"Essai B","sku":"TEST-B","priceType":"FIXED","price":975}]}
  ]
}
JSON
```

L’aperçu retourne `itemId=b`, `subtotalCents=1950` et `previewOnly=true`. Changer le prix de la première fiche de 125 à 500 sans modifier les empreintes doit donner un refus, code de sortie 1, sans prix sur la sortie standard.

- Fournir un seul catalogue fictif en CAD. Le champ `total` compte les articles, et chaque `offset` compte les articles des pages précédentes à partir de zéro. Les pages peuvent être de tailles différentes.
- Le programme exige des pages non vides et contiguës, le total annoncé et des identifiants uniques. Il vérifie toutes les pages avant de choisir un article. Les collisions SKU et UPC/EAN sont recherchées dans le catalogue entier.
- Le format plat conserve `elements` à la racine, avec `currency`, `scan` et éventuellement `quantity`. Les champs supplémentaires à la racine ou dans l’enveloppe de page sont refusés pour éviter d’ignorer une continuation. Ne pas retirer les indications de pagination pour faire accepter une page isolée.
- Le contrôle ne peut pas détecter un total source erroné qui correspond au nombre de lignes fourni. Il ne prouve ni l’exhaustivité d’un export réel ni la stabilité du catalogue entre deux lectures. Aucun appel réseau, achat, encaissement ou document fiscal.

### Empreinte d’une version fictive

Dès deux pages, la racine et chaque page doivent porter le même `snapshotId`. Les anciens exemples multipages sans empreinte sont refusés. Le format plat et la page unique sans empreinte restent utilisables. Une page unique avec empreinte doit passer les mêmes vérifications.

1. Partir du tableau complet `rows` de fiches fictives d’une seule version, **avant** de le découper. Calculer en Node.js `require('node:crypto').createHash('sha256').update(JSON.stringify(rows), 'utf8').digest('hex')`. Conserver cette référence avec la version source.
2. Copier les 64 caractères hexadécimaux minuscules à la racine et sur chaque page lors du découpage. Ne jamais recalculer la référence à partir de pages reçues séparément. Le nombre de pages, le code scanné et la quantité ne font pas partie de l’empreinte.
3. Le lecteur vérifie les étiquettes et recalcule l’empreinte du tableau reconstitué avant de chercher un article. Préserver l’ordre des lignes et des propriétés JSON de chaque fiche. Un réordonnancement des propriétés peut entraîner un refus conservateur.
4. Un changement de prix sur une autre page suffit à invalider le lot. Cette vérification locale ne garantit pas la provenance du catalogue si la référence elle-même est remplacée. Deux versions au contenu identique ont la même empreinte.
