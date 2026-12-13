# Gabarits de consultation BTP — suite de #599

Le catalogue DEV `TN-2026.3` (lecture du 13/12/2026) contient 11 lots,
14 sous-lots, 29 ouvrages et 14 modèles. Les attributs `project_types`
décrivent la **nature des travaux** (construction, rénovation, extension,
réparation), pas le type de bâtiment. Aucune preuve publiée ne distingue
Maison et Appartement. Les 29 ouvrages restent à qualifier pour cet usage.

`guided-templates.ts` fournit quatre points d'entrée déterministes : maison
neuve, rénovation de maison, appartement neuf et rénovation d'appartement.
Ils réutilisent `suggestGuidedWorks` sur le snapshot versionné. Ce sont des
**gabarits de consultation**, sans travaux préchoisis : chaque candidat garde
son lot/sous-lot/ouvrage, son unité, sa source, ses modèles et règles, ainsi
que les mentions `to_confirm` et `usage=not_documented`. Le groupe renvoyé
pour Maison et Appartement est volontairement identique à nature égale.

Une future qualification métier devra fournir une source vérifiable pour
chaque affirmation propre à un bâtiment, puis créer une nouvelle version du
catalogue via le processus d'administration. Elle devra distinguer travaux
possibles, conditionnels, facultatifs, exclus, et étude professionnelle. Les
quatre contextes existants ne dispensent jamais d'une sélection explicite et
ne produisent aucune quantité, durée, prix ou décision de conformité.

Ce module est une API pure de préparation pour les consommateurs existants ;
il n'écrit pas en base, ne change pas la version publiée et n'affiche aucun
nouvel écran. Sa non-régression teste l'identité versionnée, les statuts de
pertinence et le refus des catalogues historiques ou absents.
