# #1124 — DEV 21 — offres privées

## Périmètre

Points 6, 7, 10, 11 et 12. #1138 reste responsable du guidage et du rafraîchissement du carnet. D02 #1139 reste en attente de #1138. Le contrat `revision` du panneau est conservé. La réconciliation de ce fichier devra retenir les deux modifications.

## Reproduction et résultat attendu

La base de lecture `ee9b20a22d66aa7b8911c0e199162238ac76d1f0` affiche l'action « Accepter et attribuer » dans le panneau direct. Les champs ont des libellés accessibles mais leurs indications visibles reposent sur les placeholders. Le retrait disparaît de la liste courante du Client.

Le candidat ajoute la négociation des conditions via les contre-propositions existantes, la demande de modification et le refus. L'acceptation de l'Artisan crée une nouvelle version d'offre. L'attribution reste une commande distincte. Les versions retirées ou remplacées et leurs réponses restent consultables. Un lot éligible accepte une nouvelle offre. Une version obsolète, refusée ou en négociation ne peut pas être attribuée.

Les formulaires de l'offre directe et de sa contre-proposition affichent prix, délai et prestations avec leurs unités. La liste Artisan des contre-propositions affiche toutes les conditions. L'inventaire du devis publié confirme les libellés de prix, délai et prestations sur le formulaire de lot. Le prix par ouvrage reçoit son libellé TND sur mobile, y compris après saisie. Les formulaires du carnet partagés avec #1138 et les lots D02 de #1139 restent dans leurs périmètres respectifs.

## Capacité et limites

La lecture Supabase DEV du 01/01/2027 indique `client.existing_team_notebook` implémenté et indisponible par défaut, sans surcharge active observée. Le code suit le chemin classique lorsque la capacité V2 est indisponible. Le carnet privé V2 permet de partager une note et de recueillir une réponse sans créer d'offre formelle, publication ou attribution. Ces opérations sont testées sur un acteur synthétique et une base jetable. Aucun réglage partagé n'a été changé.

Le chemin réellement servi à un compte DEV et le SHA de cette session restent à vérifier après autorisation de livraison. Les captures de la présente tranche sont synthétiques sur application isolée. Elles ne constituent pas une recette DEV ou un visa.

## Contrôles

- `npm run test:local` rejoue les migrations et le modèle ciblé sur PostgreSQL jetable.
- Le test d'intégration Supabase exerce les commandes sous JWT distincts sur la pile locale.
- `tests/public/direct-offer-negotiation.spec.ts` vérifie les interactions et joint les captures FR et ar-TN RTL pour les deux rôles et les deux formats.
- Les trois gates et le SHA candidat sont publiés dans la PR. Aucun déploiement, envoi réel, changement de réglage partagé ou action financière réelle n'est autorisé par cette tranche.

## Reprise SQL

La migration de négociation inédite porte `20270102170100`. Le contrat de schéma suit cette version. Les réservations concurrentes `20270102170000` de #1031 et #1146 restent à leurs responsables. Le rejeu sur pile jetable et les gates du SHA candidat sont requis avant toute intégration. Le libellé de délai du panneau est « Délai (jours) ».
