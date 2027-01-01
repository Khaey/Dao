# Métré sur plan (#1010)

Depuis « Quantités & estimation », choisir un plan approuvé du dossier documentaire
et le lot auquel rattacher le travail. La sauvegarde explicite dans D.A.O. persiste
le travail sur le serveur ; elle ne valide ni ne comptabilise de quantité.
La page et la révision identifient le plan ; deux cotes indépendantes contrôlent
l’échelle. Une zone doit être délimitée si la page comporte plusieurs échelles.
Les coordonnées restent celles du plan, indépendamment du zoom et de la rotation.

Tracer les pièces, lignes et contours extérieurs des dalles. Les murs et plinthes
nécessitent la confirmation des ouvertures ; les murs demandent aussi la hauteur.
La dalle nécessite son épaisseur. Les résultats sélectionnés sont envoyés
explicitement au moteur de métrés existant, en brouillon. Les quantités sont
recalculées côté serveur. Un même tracé et type de quantité conserve le même
métré ; une version ultérieure crée une révision du métré, sans addition automatique.
Les révisions validées restent la référence jusqu’à nouvelle validation.

Le travail central est identifié par chantier, lot, famille de document et page.
Chaque version immuable conserve la révision du document, les points, cotes,
hypothèses et l’auteur. À la réouverture, les droits sur le chantier et le document
sont revérifiés côté serveur. Un conflit de version impose de recharger avant
de sauvegarder. Sur un nouveau plan, le report des tracés est explicite et exige
une nouvelle calibration ; aucun ancien métré n’est réécrit automatiquement.
Les plans remplacés ne peuvent plus alimenter le moteur de métrés.

« Enregistrer / partager le fichier de travail » exporte un JSON portable facultatif avec les
tracés et les versions précédemment importées ou exportées. Le plan original n’est pas inclus :
à la réouverture, le dossier et les droits du compte sont revérifiés. Le fichier contient
des informations du chantier ; le transmettre seulement aux personnes habilitées.
Le fichier n’est pas une sauvegarde centrale et son historique n’est pas un journal
d’audit infalsifiable. L’import ne remplace jamais une version centrale sans action
explicite et contrôle de concurrence.

« Imprimer ou enregistrer le plan annoté en PDF » ouvre l’impression du navigateur :
choisir « Enregistrer en PDF ». Le document inclut les tracés, quantités, formules et
hypothèses, sans modifier le plan source. La précision dépend du plan, des cotes
et du placement des points ; une photo oblique peut déformer les mesures.

La recette visuelle utilise aussi le relevé architectural HABS ME-53, Morse-Libby
House (1934), issu de la [Library of Congress](https://www.loc.gov/item/me0023/).
Le [fichier source](https://commons.wikimedia.org/wiki/File:Morse-Libby_House_floor_plan.png)
est dans le domaine public ; la copie de test est recadrée et aplatie sur fond blanc.
Les dimensions saisies dans le test sont des valeurs de recette, pas un relevé du bâtiment.
