# Métré sur plan (#1010)

Depuis « Quantités & estimation », choisir un plan approuvé du dossier documentaire.
La page et la révision identifient le plan ; deux cotes indépendantes contrôlent
l’échelle. Une zone doit être délimitée si la page comporte plusieurs échelles.
Les coordonnées restent celles du plan, indépendamment du zoom et de la rotation.

Tracer les pièces, lignes et contours extérieurs des dalles. Les murs et plinthes
nécessitent la confirmation des ouvertures ; les murs demandent aussi la hauteur.
La dalle nécessite son épaisseur. Les résultats sélectionnés sont envoyés
explicitement au moteur de métrés existant, en brouillon. Une révision remplacée
ne recalcule jamais les quantités d’origine.

« Enregistrer / partager le fichier de travail » exporte un JSON portable avec les
tracés et les versions précédemment importées ou enregistrées. Conserver ce fichier
pour reprendre le travail sur un autre navigateur. Le plan original n’est pas inclus :
à la réouverture, le dossier et les droits du compte sont revérifiés. Le fichier contient
des informations du chantier ; le transmettre seulement aux personnes habilitées.
Il n’est pas synchronisé automatiquement sur le serveur et son historique n’est pas
un journal d’audit infalsifiable. Les métrés enregistrés restent la source de vérité.

« Imprimer ou enregistrer le plan annoté en PDF » ouvre l’impression du navigateur :
choisir « Enregistrer en PDF ». Le document inclut les tracés, quantités, formules et
hypothèses, sans modifier le plan source. La précision dépend du plan, des cotes
et du placement des points ; une photo oblique peut déformer les mesures.

La recette visuelle utilise aussi le relevé architectural HABS ME-53, Morse-Libby
House (1934), issu de la [Library of Congress](https://www.loc.gov/item/me0023/).
Le [fichier source](https://commons.wikimedia.org/wiki/File:Morse-Libby_House_floor_plan.png)
est dans le domaine public ; la copie de test est recadrée et aplatie sur fond blanc.
Les dimensions saisies dans le test sont des valeurs de recette, pas un relevé du bâtiment.
