# QCMEV.CA — file des tâches

Mise à jour le 2026-12-31 à 10 h 40 HNE. Signé : Claude (cloud, Fable 5.2) pour Taktak. La marche à suivre courte est
dans `docs/MISE-EN-LIGNE.md`. Classée par ordre d'exécution ; cocher et
dater une tâche dès qu'elle est faite et prouvée.

## A. Matt : mise en ligne (bloquant)

1. [x] 2026-12 — PR #11 fusionnée ; `main` = `10def34` porte ce travail.
2. [ ] **Geste de Matt M-1.** Enregistrer `qcmev.ca` (libre au 2026-12-31 ; `mevqc.ca` en option). C'est un achat :
       Matt seulement, prix montré d'abord (un `.ca` : en général 10 $ à 20 $ CA par an).
3. [ ] Coolify : créer la ressource Docker Compose, les variables et le domaine, en suivant `docs/DEPLOYMENT.md`
       (§ 2 à 4).
4. [ ] Après le premier déploiement, lancer `node scripts/verify-live.mjs --url https://qcmev.ca --sha <commit>`
       (§ 5). Il doit répondre 15/15 en HTTPS.
5. [ ] Programmer la sauvegarde quotidienne et l'exercice de restauration mensuel (§ 6).
6. [ ] Si un rabais nouveau client existe pour QCMEV, fournir son texte exact (`NEXT_PUBLIC_NEW_CUSTOMER_OFFER`). Sans ce
       texte, le pop-up n'affiche aucun montant.
7. [ ] Confirmer le courriel de contact de la politique Loi 25. Par défaut c'est `takatak.ca@gmail.com` ;
       `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` permet de le changer.

## B. Matt et Revenu Québec : certification (bloquant pour PROD)

1. [ ] **Geste de Matt M-2.** SW-10 signé, résolution adoptée, puis dépôt sécurisé. Aucun envoi sans le oui de Matt pour cet envoi précis.
2. [ ] Identifiants développeur, URL DEV et ESSAI, documents SW-73 / A / B / D, cas SW-77 personnalisés.
3. [ ] **Geste de Matt M-3 (certification).** Fermer les 32 lignes de `SPEC_GAPS.md`, exécuter en DEV puis en ESSAI, faire la démonstration officielle et obtenir
       le numéro de certification.
4. [ ] Clés d'appareil dans Google Cloud KMS niveau HSM (`SEV_KEY_CUSTODY=gcp-kms`), testées contre le vrai KMS.
5. [ ] Clover : application, permissions et essais sur un appareil physique.

## C. Agent : sans Matt

1. [x] 2026-12-11 — Récupérer le travail perdu du 6 au 9 déc. (FR/EN/ES, Loi 25, pop-up, bulle d'aide, commit servi,
       sauvegardes) : commit `cbfeb9c`.
2. [x] 2026-12-11 — Le prouver : CI 6/6 (run 48724503870), `verify-live` 13/13 sur la pile Compose, Chromium 15/15 et 28/28,
       exercice de restauration.
3. [x] 2026-12-11 — Rédiger les notes : ce dossier `docs/`, PR #11, issue #8 et Drive.
4. [x] 2026-12-31 — Tout ce qui s'exécute sans Matt est revérifié à `10def34` ; preuves dans `docs/MISE-EN-LIGNE.md` § 4.
5. [ ] Après la mise en ligne par Matt : relancer `verify-live` sur `https://qcmev.ca` et noter le résultat (issue #8,
       Drive).
6. [ ] Seulement si Matt le demande : traduire aussi les écrans de travail (ventes, appareils, rapports) en anglais et
       en espagnol. Voir `docs/DECISIONS.md`, D-2.

## D. Interdit sans le oui de Matt

Fusion, déploiement, achat, paiement, signature, envoi externe et courriel de session (ordre du 11 déc.). Aucune
réinitialisation : ni `reset`, ni `down -v`, ni `migrate reset`, ni `migrate resolve`. Aucune fonction fiscale devinée
avant les documents officiels.

## Ajout du 2026-12-15

- [x] 2026-12-15 — Couche FR/EN/ES : langue du document, titres traduits, `noindex` connecté ; contrôle Chromium du
      formulaire espagnol et du menu connecté (41/41). Notes AVANT / PENDANT / APRÈS sur l'issue #8 et dans Drive.
- [ ] Toujours ouvert : C-4 (CI verte jusqu'à la fusion), C-5 (relancer `verify-live` sur `https://qcmev.ca` après la
      mise en ligne), C-6 (écrans de travail en EN/ES, seulement si Matt le demande).

## Ajout du 2026-12-31 — conformité Loi 25

- [x] 2026-12-31 — Accès, portabilité (JSON) et rectification du nom en libre-service : `GET /api/privacy/export`,
      `PUT /api/privacy/me`, carte dans Paramètres (FR/EN/ES). Preuves et reste : `docs/loi25/CONFORMITE.md`.
- [ ] Entreprise : tenir le registre des incidents (`docs/loi25/REGISTRE-INCIDENTS.md`, registre réel hors dépôt).
- [ ] Entreprise : dire où est le serveur Coolify ; hors Québec, faire l'évaluation des facteurs relatifs à la vie privée.
- [ ] Entreprise : fixer la durée de conservation des renseignements non fiscaux après la fermeture d'un compte.
- [ ] Après le déploiement : ajouter à `verify-live` « export refusé sans session (401) ».

## Ajout du 2027-01-01 — équipe et accès

- [x] 2027-01-01 — Page « Équipe », « Mon compte », mots de passe temporaires, rôles, accès retiré et rendu, connexion
      corrigée : `docs/EQUIPE-ET-ACCES.md`.
- [ ] Après SW-73 : vérifier ce que le MEV-WEB répond à un UTL `SUP` pour un nom déjà retiré d'un appareil.

## Ajout du 2027-01-01 — fermeture et conservation

- [x] 2027-01-01 — Fermeture d'un compte et du compte de l'entreprise, page « Journal d'activité », outil de conservation
      sans durée : `docs/FERMETURE-ET-CONSERVATION.md`.
- [ ] **Matt** — Répondre à Q-5 et Q-6 (`docs/loi25/QUESTIONS-PROPRIETAIRE.md`), puis un agent lance l'outil et met les durées
      dans la politique (§ 5), en FR/EN/ES.
- [ ] Renouveler un certificat pendant que des ventes signées attendent : dans le simulateur, elles sont ensuite refusées.
      Les envoyer d'abord (PR à part).

## Ajout du 2027-01-01 — retrouver une vente

- [x] 2027-01-01 — Page « Transactions » : recherche par numéro, article ou montant, période, document, état au MEV-WEB,
      personne ; pages de 50 ; totaux et fichier CSV pour un gérant ; cartes sur petit écran. Décision D-15.
      Mesuré sur 100 000 ventes par an pour un restaurant : une page en 0,1 à 0,3 s, une recherche par texte en 0,6 s,
      le fichier d'une année entière en 8 s.
- [ ] Quand plusieurs restaurants auront chacun une année de ventes : un index de texte (`pg_trgm`) sur les articles. La
      recherche par texte lit aujourd'hui les articles de toute la base.
- [x] 2027-01-01 — Facture imprimée seule (80 mm, 58 mm, feuille) et une seule fois ; menu et écrans de travail sur
      téléphone : `docs/IMPRESSION.md`, décision D-16.
- [x] 2027-01-01 — Une vente, une copie ou une note de crédit jamais émise deux fois quand la réponse se perd : décision D-18.
- [x] 2027-01-01 — Nom commercial et adresse complète sur la facture, par établissement, modifiables dans Paramètres et Appareils
      sans changer les factures déjà émises : décision D-20.
- [x] 2027-01-01 — Facture électronique remise en PDF, par courriel ou message texte, depuis l'appareil : décision D-21.
- [ ] Essayer l'impression sur une vraie imprimante de 80 mm et de 58 mm (Windows, Android).
- [x] 2027-01-01 — De l'addition au reçu de fermeture, client parti sans payer, saisie annulée : décision D-17.
- [x] 2027-01-01 — Modifier une addition déjà remise (« FACTURE RÉVISÉE », avec le nombre de documents remplacés) : décision D-19.
- [x] 2027-01-01 — Service aux tables selon le scénario de Revenu Québec, et une facture pour chaque vente payée : décision D-25.
- [ ] **Matt** — Joindre le guide IN-575.FO (2026-03) à la conversation : son site refuse les lecteurs automatiques. Il peut régler les
      lignes 37, 39 et 42 de `SPEC_GAPS.md`.
- [x] 2027-01-01 — Rembourser une partie d'une vente depuis le site, chaque article une seule fois, avec le nom du client sur la
      note de crédit : décision D-22.
- [x] 2027-01-01 — Mise à jour et retour arrière répétés en CI pendant qu'une caisse vend ; arrêt propre du backend ; mémoire du
      simulateur gardée d'une mise à jour à l'autre : décision D-23.
- [x] 2027-01-01 — « Facture corrigée » depuis le site : une erreur sur un reçu payé, corrigée par une note de crédit et le bon reçu,
      avec ce qu'il faut rendre au client : décision D-24.
- [x] 2027-01-02 — Menu du restaurant : page « Menu », liste collée depuis un tableur ou un texte, article épuisé ; une vente se fait
      en touchant les articles : décision D-26.
- [x] 2027-01-02 — Fermer la caisse à la fin du service : le tiroir compté, l'écart avec les ventes, le dépôt, un sommaire à
      imprimer ; la monnaie à rendre sur un paiement comptant : décision D-28.
- [x] 2027-01-02 — Site public : page d'accueil en trois langues avec une caisse à essayer, pages 404 et 500, icône, écran d'accueil
      d'une tablette, `robots.txt`, plan du site, image de partage ; inscriptions fermées et erreurs d'inscription en clair :
      décision D-29.
- [x] 2027-01-02 — Séparer l'addition d'une table entre les clients qui paient à part : un article partagé au cent près, toutes
      les additions ou aucune, imprimées d'un coup : décision D-30.
- [x] 2027-01-02 — Grouper des additions ouvertes, déplacer des articles de l'une à l'autre, recoller une addition séparée :
      décision D-34.
- [x] 2027-01-02 — Plusieurs personnes sur une tablette : « Qui sert ? », un NIP, le retour automatique, la tablette perdue ; les
      limites de demandes par personne ; une vente qui n'a pas pu être lue n'est plus « introuvable » : décision D-35.
- [x] 2027-01-02 — Numériser le code QR d'une facture pour ouvrir sa transaction : caméra, photo, lecteur de codes : décision D-37.
- [x] 2027-01-02 — Rapport des ventes pour le propriétaire : par jour, heure, article, personne et mode de paiement, comparé à la
      semaine d'avant, en fichier et sur papier : décision D-38.
- [x] 2027-01-02 — Premiers pas d'un restaurant au tableau de bord ; aide en trois langues, dans la bulle de chaque page et sur la sienne :
      décision D-41.
- [x] 2027-01-02 — Une page ouverte sans connexion, ou pendant une mise à jour : quoi faire, et elle revient d'elle-même :
      décision D-42.
- [ ] Faire relire l'aide en anglais et en espagnol par une personne dont c'est la langue, et qui travaille dans un restaurant.
- [ ] Essayer la numérisation sur une vraie facture de papier thermique, avec une vraie tablette et un vrai lecteur de codes.
- [ ] Essayer la tablette partagée en plein service, avec de vraies personnes : la taille des prénoms, le délai de 5 minutes.
- [x] 2027-01-02 — Écrans de travail accessibles, sur ordinateur, sur téléphone et au clavier, vérifiés à chaque PR : décision D-33.
- [ ] Essayer le site avec un lecteur d'écran (NVDA, VoiceOver), par une personne qui s'en sert.
- [ ] Quand Matt rouvrira Food Hub : trois champs sans nom dans `FoodHubLocations.tsx` (page Appareils), exclus du contrôle D-33.
- [x] 2027-01-02 — Ventes refusées par le MEV-WEB : refaites d'un geste, une seule fois, jamais à l'aveugle quand une réponse s'est
      perdue, et comptées une fois ; rappel de vérifier les envois en lot ; la déconnexion envoie ce qui attend : décision D-27.
- [x] 2027-01-02 — Les descriptions exigées par Revenu Québec : rabais, frais de service, forfait, « divers » refusé, une addition
      annulée avec sa raison : décisions D-31 et D-32.
- [x] 2027-01-02 — « Contrat » (traiteur, événement de groupe), avec tout ce que la page publique demande : décision D-39. La
      structure transmise attend SW-73 ; les acomptes ne sont pas offerts.
- [x] 2027-01-02 — Garder les menus : ce que comprend chaque article, son prix et ses dates, le menu de n'importe quel jour, un
      fichier pour une période : décision D-36.
- [x] 2027-01-02 — Le livre des ventes pour le comptable : les lignes 101, 103 et 203 de la déclaration de taxes, une ligne par jour,
      un fichier, le papier (décision D-49). Le pourboire d'une facture corrigée n'est plus compté deux fois.
- [x] 2027-01-02 — Le bon de cuisine : ce que la cuisine n'a pas encore, sans prix, et tout seul si on le veut (décision D-47). Le
      document complémentaire d'une facture de 500 $ ou plus, pour une entreprise (décision D-46).
- [x] 2027-01-02 — La vérification en deux étapes à la connexion, au choix de chacun : une application d'authentification, dix codes
      de secours, un appareil de confiance pendant 30 jours (décision D-43).
- [ ] Matt : l'imposer ou non aux administrateurs. Aujourd'hui elle leur est seulement conseillée.
- [x] 2027-01-02 — Une entrée, ou tout autre article, qui donne droit à des boissons : la facture dit combien, et décrit chacune.
      Des précisions sous un article : « Sans oignon » (décision D-39).
- [x] 2027-01-02 — Le montant ajusté et le montant dû d'un paiement comptant, demandés par « Montants à transmettre » : décision D-40.
- [ ] Les versements (un acompte, puis le solde) : la page publique dit quoi transmettre, pas dans quel type de transaction ni avec
      quel sous-total (`SPEC_GAPS.md`, ligne 50). Attend SW-73 ou une réponse de Revenu Québec.
- [ ] Poser à Revenu Québec les questions de la ligne 44 de `SPEC_GAPS.md` : comment refaire une transaction refusée, et ce que le
      MEV-WEB répond à une transaction qu'il a déjà.
