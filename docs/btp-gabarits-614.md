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

Le périmètre d'un projet Appartement doit être renseigné séparément :
`whole_building` (bâtiment entier), `unit_in_existing_building` (logement dans
un immeuble existant), ou `unspecified` en l'absence de réponse. Cette valeur
est déclarée par l'appelant (`caller_reported`) et n'est jamais déduite du
nom du gabarit. Maison accepte le bâtiment entier ou l'absence de réponse.
Le périmètre seul ne fournit aucune preuve d'applicabilité : les ouvrages
restent identiques et `usage=not_documented` dans les trois cas. En particulier,
un appartement neuf peut désigner la construction d'un immeuble ou seulement
l'aménagement d'un logement. Avant d'exclure ou de recommander terrassement,
fondations, ossature, façades et réseaux, il faut une qualification éditoriale
vérifiable ouvrage par ouvrage et une nouvelle version contrôlée du catalogue.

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

## S4 — convergence avec le profil de chantier #619 S2 (13/12/2026)

Le fichier `dao-backend/src/project-profile/contract.ts` (**owner CLAUDE 2, #619 S2**) est la **seule source des codes `usage_code` / `scale_code`**. Aucun deuxième dictionnaire d'usages, aucune table de gabarits et aucun moteur de classement n'ont été ajoutés dans #614.

`guidedProfileProposal` dans le module de consultation des gabarits constitue l'**unique adaptateur** de l'ancien `GuidedUsage` vers les codes `ProjectUsage` : Maison propose *logement individuel*, Commerce propose *commerce*, Bureau propose *bureaux*, Autre propose *autre*. Appartement reste **non précisé** : le seul mot « appartement » ne prouve pas l'usage collectif d'un bâtiment. `free` reste également non précisé. Pour les quatre gabarits, le profil effectivement proposé à la **saisie** vaut `usageCode=scaleCode=unspecified`, avec une suggestion *consultative* distincte et `explicit_client_required`. L'utilisateur doit confirmer son usage et son échelle avant que S2 les conserve.

La **nature** du chantier (construction/rénovation/etc.) et les ouvrages candidats proviennent exclusivement du snapshot publié et de `publishedNatureCovered` déjà fusionnée dans #640. Les quatre gabarits héritent du même identifiant de version de catalogue : **ils ne choisissent ni ne filtrent un ouvrage en fonction de l'usage bâti non documenté**, et ne donnent aucun prix, montant, durée ou quantité.

Dépendance de livraison : S4 (BIS 4) **après fusion de #658 S2 (CLAUDE 2)**, puis trois gates exact SHA et contre-revue PILOT 14 ; recette DEV des quatre gabarits, historiques et exclusions. Il ne faut pas fusionner cet adaptateur avant la source de types S2 ni dupliquer le modèle d'échelle.
