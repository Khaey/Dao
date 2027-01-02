# #1124 — Repères du chantier privé

Le guidage des vues classiques et du carnet V2 projette les données existantes :
invitation, rattachement, proposition partagée, offre privée et attribution.
Le Client et l’Artisan ne voient pas la même prochaine action. Aucun guidage ne
publie, n’attribue, ne signe ni ne déclenche un paiement. Un état illisible
propose une nouvelle lecture plutôt qu’une étape supposée.

Le carnet V2 garde les notes personnelles privées ; le partage d’une proposition
reste explicite. Les autres travaux sélectionnés pour consultation restent
distincts des lots privés. Les données changées par un autre acteur sont relues
via « Actualiser ». Les RPC existantes restent seules responsables des droits.

Dans Travaux, le pourcentage déclaré du chantier reste distinct de la liste des
lots. Le détail des lots attribués se replie sans dupliquer les ouvrages.
L’absence de droits sur les situations ne doit pas être présentée comme une
absence de données ; une panne permet de réessayer sans perdre la saisie.

La recette sur DEV et le visa visuel doivent porter sur le SHA effectivement
servi. Les tests sur la pile jetable ne remplacent pas une recette connectée
Client, Artisan et Gestionnaire sur un même chantier fictif neuf.
