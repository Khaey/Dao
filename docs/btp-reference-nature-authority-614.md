# #614 — Autorité canonique des suggestions BTP par nature de chantier

**Version de contrat : 1, relevé du 13 décembre 2026.**

## Source d'autorité

Les faits de nature de travaux proviennent exclusivement du snapshot `btp_catalog_snapshot` de la version publiée :
`btp_catalog_versions → btp_lots → btp_sub_lots → btp_works`.
Le contrat partagé `publishedNatureCovered` applique **l'intersection des trois niveaux** ; un ouvrage ne peut jamais devenir applicable à une nature absente de son lot ou sous-lot.

Les parcours assistant, référentiel guidé et simulateur gardent leurs **intentions et interfaces différentes**, mais réutilisent cette règle d'applicabilité. Ils ne créent pas un deuxième catalogue d'ouvrages ni de prix. La sélection du Client reste explicite, révocable et conservée dans `project_work_items` par les commandes du chantier, non dans ce module.

## Couverture vérifiée en lecture seule sur Supabase DEV

Version publiée : `TN-2026.3`. Ouvrages actifs ayant source et nature documentée aux trois niveaux :

| Nature de projet | Ouvrages satisfaisant l'intersection (13/12/2026) |
| --- | ---: |
| Construction | 26 |
| Rénovation | 22 |
| Extension | 29 |
| Réparation | 9 |
| Autre | 0 |

Ce sont des **candidats référencés**, pas des ouvrages recommandés/obligatoires ou un projet prêt à publier. Ce relevé est daté et ne doit pas devenir une liste de codes en dur.

## Gabarits d'usage

Quatre consultations préexistantes : Maison neuve, Rénovation de maison, Appartement neuf, Rénovation d'appartement. Le snapshot documente la **nature du chantier**, **pas** la destination Maison/Appartement, ni le périmètre bâtiment entier / logement existant. Les quatre gabarits restent des portes d'entrée **non prescriptives** : `usage='not_documented'`, sélection et dimensions à confirmer.

Aucun nouvel usage (commerce, bureau, immeuble, etc.) n'est déclaré sourcé sans preuve et version du catalogue. On peut continuer à rechercher manuellement dans le catalogue et à définir des ouvrages personnalisés ; on n'invente aucune quantité, prix, durée ou modèle technique.

## Frontières entre moteurs

- Référentiel guidé : recherche/filtres et affichage des modèles publiés ; aucune prédiction de dimensions.
- Assistant : compréhension de description et intentions/exclusions Client ; les travaux non applicables ne deviennent pas applicables par simple mention. Toute exception demandée par le Client doit rester identifiée comme exceptionnelle et confirmée.
- Simulateur : souhaits/pièces/stade, sélection non contractuelle ; ses anciennes constantes éditoriales d'ouvrages doivent être traitées comme **indices de parcours**, jamais comme faits d'applicabilité, et migrées progressivement vers des règles sourcées lors d'une révision de catalogue étayée. La tarification reste exclusivement #629.

## Tests indispensables

1. Un ouvrage présent au niveau Work mais absent du sous-lot pour une nature doit être exclu de tous les résultats de nature « couverte ».
2. Les gabarits Maison/Appartement **n'infèrent pas** de pertinence fondée sur le type du bâtiment.
3. Rénovation salle de bains, villa et réparation restent stables pour le snapshot épinglé, y compris les exclusions explicites.
4. Aucun changement de source, de provenance, d'unité ou d'identifiant d'ouvrage existant ; aucun doublon de méthode de métré ni de tarif.
5. Le catalogue publié, les versions retirées et les anciennes sélections demeurent consultables suivant les permissions existantes.

**Limite** : le contrat ne prétend pas résoudre les règles de pertinence heuristiques au-delà des faits de nature. Toute suppression de règles métier ou toute nouvelle priorité « toujours sélectionner » doit être décidée à partir de règles publiées et de contre-exemples réels, pas d'une liste arbitraire.
