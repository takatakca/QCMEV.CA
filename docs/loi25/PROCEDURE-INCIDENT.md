# Incident de confidentialité — quoi faire, dans l'ordre

2027-01-01 — Claude (cloud, Fable 5.2), pour Taktak. Pour le responsable (Pierre Lévesque). À valider avant usage.

Un incident : accès, utilisation ou communication non autorisés par la loi, perte d'un renseignement personnel, ou
toute autre atteinte à sa protection. Un soupçon sérieux suffit pour commencer.

## Dans l'heure

1. **Noter l'heure** où l'entreprise en a pris connaissance. Elle compte pour le registre.
2. **Contenir** sans détruire la preuve : désactiver le compte touché (« Équipe » → « Retirer l'accès » : ses sessions
   ouvertes se ferment tout de suite), fermer l'inscription (`QCMEV_PUBLIC_REGISTRATION=false`), retirer l'accès en
   cause. Ne pas effacer les journaux.
3. **Prévenir** Matt et le responsable. Un agent qui découvre l'incident l'écrit à Taktak et s'arrête là : il ne
   change aucun secret et n'ouvre aucune session.

## Dans la journée

4. **Établir les faits** : quels renseignements (voir `INVENTAIRE.md`), combien de personnes, quelle période, comment.
   Sources : journal d'audit (`AuditLog`), journaux du serveur, sauvegardes.
5. **Évaluer le risque de préjudice sérieux** selon trois critères : sensibilité des renseignements, conséquences
   appréhendées de leur utilisation, probabilité d'un usage préjudiciable. Le responsable est consulté.
6. **Réduire le risque** : changer les secrets exposés (Matt seulement), forcer de nouveaux mots de passe (« Équipe » →
   « Mot de passe temporaire », voir `docs/EQUIPE-ET-ACCES.md`), corriger la faille.

## Si le risque de préjudice sérieux existe

7. **Aviser la Commission d'accès à l'information**, avec diligence, par le formulaire de la Commission.
8. **Aviser chaque personne concernée**, avec diligence : ce qui s'est passé, quels renseignements, ce que l'entreprise
   a fait, ce que la personne peut faire, à qui s'adresser. Contenu exact : Règlement sur les incidents de
   confidentialité.
9. Aviser aussi toute personne ou tout organisme capable de réduire le risque, en ne communiquant que le nécessaire.

## Dans tous les cas

10. **Inscrire l'incident au registre** (`REGISTRE-INCIDENTS.md`), même sans risque sérieux. Garder l'inscription
    5 ans après la prise de connaissance.
11. **Revoir** : cause, correctif, date, et ce qui change pour que cela ne se reproduise pas.

## À préparer avant le premier vrai marchand

- [ ] Le registre réel existe, dans un endroit privé (Q-7).
- [ ] Deux personnes savent où il est et qui appeler.
- [ ] La liste des accès administrateur au serveur est écrite.
- [ ] Une restauration de sauvegarde a été essayée sur le serveur réel (la CI l'essaie déjà sur la pile Compose).
