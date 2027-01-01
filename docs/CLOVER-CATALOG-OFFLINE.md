# Catalogue Clover fictif • contrôle avant aperçu

Depuis le répertoire backend après compilation, utiliser uniquement un export plat fictif complet. Aucun appel réseau, calcul de taxe ou encaissement. Ce format local ne représente pas une réponse officielle de Clover.

```sh
set -eu
cli=dist/cli/clover-catalog.js
cat > original.json <<'JSON'
{"currency":"CAD","scan":"TEST-B","quantity":"2","elements":[{"id":"a","sku":"TEST-A","name":"Essai A","priceType":"FIXED","price":125},{"id":"b","sku":"TEST-B","name":"Essai B","priceType":"FIXED","price":975}]}
JSON
pin=$(node "$cli" reference < original.json)
node "$cli" pack 1 < original.json > pages.json
node "$cli" verify "$pin" < pages.json
```

Résultat attendu pour B : aperçu seulement, 1 950 cents. En cas de refus, le programme termine avec le code 1 sans publier de prix sur la sortie standard. Vérifier le code de sortie avant de consommer une sortie redirigée.

- Conserver la référence de la source originale indépendamment des pages. Ne jamais accepter comme preuve la référence remise avec les pages à vérifier.
- Le découpage conserve les lignes et leur ordre. La référence porte sur les articles, y compris l’ordre des propriétés JSON, indépendamment du scan, de la quantité et de la taille des pages. La source doit comporter un scan valide et unique pour permettre le contrôle de l’aperçu.
- Un catalogue différent, même complet et cohérent, doit être refusé avec la référence initiale. Les données manquantes avant la création de la référence et le remplacement simultané de la référence de confiance restent indétectables. Aucun contrôle de provenance du fournisseur ni de fraîcheur.
- Utiliser la commande verify pour cette garantie. L’ancien aperçu demeure disponible pour les jeux de données sans référence externe.
