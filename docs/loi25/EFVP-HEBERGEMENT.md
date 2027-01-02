# Évaluation des facteurs relatifs à la vie privée — hébergement hors Québec (gabarit prérempli)

2027-01-01 — préparé par Claude (cloud, Fable 5.2), pour Taktak. **Non signé, non valide tant que le responsable ne
l'a pas complété et signé.** Les cases « À compléter » ne se devinent pas.

## Pourquoi ce document

L'article 17 de la loi demande une évaluation **avant** de communiquer un renseignement personnel hors Québec, ou de
confier à quelqu'un hors Québec le soin de le conserver. Héberger la base de données sur un serveur situé hors Québec
entre dans ce cas. La communication n'est permise que si l'évaluation conclut à une protection adéquate, et elle fait
l'objet d'une entente écrite.

## 1. Le projet

| Élément | Constat | Source |
|---|---|---|
| Ce qui est hébergé | API, tableau de bord et PostgreSQL de QCMEV | `docker-compose.yml` |
| Fournisseur apparent | Contabo Inc., St. Louis, Missouri, États-Unis | ARIN, bloc `209.145.48.0`–`209.145.63.255`, lu le 2027-01-01 |
| Adresse | `209.145.49.63` (`coolify.takatak.ca`) | dns.google, 2027-01-01 08:29 HNE |
| Centre de données exact | **À compléter** (panneau Contabo) | Matt |
| Contrat et conditions du fournisseur | **À compléter** (lien vers les conditions acceptées, entente de traitement des données si elle existe) | Matt |
| État actuel | Rien n'est servi ; aucun vrai marchand ; simulateur seulement | issue #8 |

## 2. Les quatre facteurs de l'article 17

| Facteur | Constat préparé | Jugement du responsable |
|---|---|---|
| Sensibilité | Identité et coordonnées d'exploitants et d'employés ; identifiants fiscaux ; ventes. Des clients, seulement le début du courriel ou la fin du téléphone à qui part une facture électronique (4 caractères), et le nom écrit sur une note de crédit. Rien de médical, de biométrique ou de financier personnel. Voir `INVENTAIRE.md`. | **À compléter** |
| Fin de l'utilisation | Conservation et traitement pour le service seulement ; le fournisseur n'utilise pas les données pour lui-même. | **À compléter** après lecture du contrat |
| Mesures de protection | HTTPS ; PostgreSQL et API non publiés ; mots de passe hachés ; clés et codes chiffrés ; sauvegarde et restauration vérifiées en CI ; journal d'audit. Chiffrement du disque du serveur : **inconnu**. Accès administrateur au serveur : **à lister**. | **À compléter** |
| Régime juridique de l'État | États-Unis (Missouri). Principes de protection applicables, accès possible par les autorités : **à évaluer**, au besoin avec un conseiller. | **À compléter** |

## 3. Mesures d'atténuation possibles, sans coût

- Garder le serveur en mode simulateur, données fictives seulement, jusqu'à la signature.
- Fermer l'inscription publique (`QCMEV_PUBLIC_REGISTRATION=false`) jusqu'à la signature.
- Chiffrer les sauvegardes avant tout transfert.
- Limiter l'accès administrateur au serveur à des personnes nommées.

## 4. Conclusion

- [ ] Protection adéquate : l'hébergement est permis. Entente écrite : __________
- [ ] Protection insuffisante : pas de vrai marchand sur ce serveur. Autre hébergement à décider (décision et coût : Matt).

Signé : ____________________ (responsable)   Date : __________

## 5. À revoir

À chaque changement de fournisseur, de centre de données ou de type de renseignement hébergé.
