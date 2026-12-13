# #629 — Matrice d'équivalence des sources tarifaires et migration contrôlée

Révision : 2026-12-13. Domaine : **D.A.O. DEV seulement**. Ce document décrit l'état vérifié et les contrats à préserver ; il n'annonce aucune publication de prix non sourcés.

## Source d'autorité

Le registre d'édition et d'historique est **`btp_price_items` / `btp_price_item_revisions` / `btp_price_sources` / `btp_price_events`**, avec un discriminant `tariff_type`. La classe `work_unit` pointe sur un ouvrage de version de catalogue et une unité exacte ; `project_benchmark` décrit une base de projet au m² et une **définition de surface** ; `allowance` est une prestation supplémentaire ou autonome ; `breakdown_share` est une **part incluse dans un benchmark parent**, exprimée en points de base, jamais un deuxième montant monétaire. Les durées conservent une source distincte de durée (pas de prix). Un prix d'offre Artisan appartient à la version contractuelle du devis, pas au registre de références.

La requête public/anonyme ne doit consommer que des **projections vérifiées et éligibles** ; aucun droit SELECT anonyme sur les tables tarifaires. Une absence de prix probant se traduit par `unavailable`, pas une hypothèse chiffrée.

## Etat des stocks historique DEV (lecture seule 13/12/2026)

| Stock | Total observé | Décision |
| --- | ---: | --- |
| `btp_price_books` / `btp_work_prices` | 0 / 0 | Conserver les structures/historiques, **ne pas les remplir** et supprimer les lectures actives progressivement. |
| `btp_price_items` | 2 `work_unit` | Conserver IDs, révisions et évènements ; sources associées `fictitious_test`, donc **inexploitables pour prix réels**. |
| `btp_sim_rates` | 22 coûts, 2 durées | Maintenir les données sources pour audit, **ne pas importer les 22 coûts automatiquement** ; la façade publique T1 ne diffuse que les durées. |
| Registre typé T2 | 0 benchmark, 0 allowance, 0 share | Aucune source réelle créée par le changement de schéma ; édition typée T3b encore à valider. |

Les migrations versionnées T1/T2 ont été appliquées à Supabase DEV via versions de ledger remappées ; ne pas réexécuter leur DDL au seul motif que la chaîne numérique Git diffère. Pour T3a/T3b, aucun déploiement DEV n'est revendiqué tant que les PR ne sont pas fusionnées et contre-validées.

## Règles d'équivalence pour une éventuelle reprise de données

1. **Correspondance exacte de la classe** : un benchmark projet au m² n'est jamais un `work_unit` en m². Un forfait de cuisine n'est pas le tarif de chacun des ouvrages composant la cuisine.
2. **Identité stable** : pays, région, projet (construction/rénovation), usage bâtiment, périmètre, variante, assiette de surface, source, devise, base fiscale, dates, inclusions, version et acteur sont obligatoires pour toute interprétation commerciale.
3. **Provenance** : les barèmes internes `market_survey` non licenciés ou sans pièces vérifiables ne deviennent jamais `real`. Une source `fictitious_test` n'est pas vérifiable par le nouveau circuit.
4. **Parts** : chaque `breakdown_share` incluse possède un parent `project_benchmark` vérifié, compatible par pays, zone, nature, usage, variante et surface. Des parts vérifiées `inside_base` ne dépassent jamais **10 000 points de base**. Une ventilation présentée comme exhaustive ne peut être rendue complète qu'à **10 000** ; les suppléments doivent être classés `outside_base` et justifiés.
5. **Méthode d'import** : rapport d'équivalences **ligne par ligne**, avec `old_source → new_item_id/revision`, checksum et justification. Relevés incompatibles restent historiques. Une migration ne réécrit jamais une révision déjà utilisée dans un PDF ou un devis.
6. **Publication** : les prix réels éligibles sont publiables après contrôle de licence, source, date, TVA, unité, inclusions, droits et séparation auteur/vérificateur. Toute modification crée une nouvelle révision, sans rétroactivité sur les rapports existants.

## T8 — sources réelles et droits de réutilisation (contrôle du 13/12/2026)

**Aucune insertion ni autorisation de prix public n'en résulte.** Une information de marché consultable n'est pas automatiquement licenciée pour alimenter la base commerciale D.A.O.

| Source candidate | Vérification | Décision publication |
| --- | --- | --- |
| [Medina Construction — coût rénovation appartement](https://www.medina-construction.tn/wiki/cout-renovation-appartement/) | Tableau public de fourchettes indicatives (article mis à jour le 13/03/2025 malgré des intitulés ultérieurs « 2026 »), sources secondaires évoquées et pied de page « tous droits réservés ». Pas de permission explicite trouvée de réutilisation des barèmes dans D.A.O. | **NON ÉLIGIBLE** sans autorisation de réutilisation et validation du périmètre, de la date, de la fiscalité et de l'unité d'ouvrage. |
| [Limmobilier.tn — prix construction 2025](https://v3.limmobilier.tn/article/24/estimation-du-cout-de-construction-d-une-maison-en-tunisie-en-2025-prix-au-m2-electricite-plomberie-et-finitions.html) | Publication datée du 13/11/2025 ; les [mentions de confidentialité](https://v3.limmobilier.tn/confidentialites) limitent la reproduction à l'usage privé. Des parts de budget global ne sont pas des prix unitaires d'ouvrages. | **NON ÉLIGIBLE** à un import commercial sans autorisation expresse ; aucune ventilation additive. |
| [INS Tunisie — indice IPVI matériaux](https://www.ins.tn/statistiques/89) | Indice statistique institutionnel mis à jour le 30/11/2026, par branche (matériaux, céramique, verre), sans prix d'ouvrage, pose, surface, TVA ni inclusions. | **INDICE DE CONTEXTE SEULEMENT** ; ne jamais convertir directement en tarif unitaire ou benchmark. |

Un candidat ne devient **`real` publiable** qu'avec : accord/licence archivé et vérifié, date de consultation, zone, montant en millimes et unité compatible, surface définie, TVA, éléments inclus/exclus, révision canonique, auteur distinct du vérificateur et approbation spécifique à la version publiée du catalogue. Sinon garder `unavailable`. Les sources existantes `fictitious_test` restent exclusivement des fixtures non publiables. Aucun URL consultable n'autorise à lui seul une republication ou un scraping commercial.

## Chemin de convergence

- **T1–T2** : confinement public et registre typé, déjà sur `main` ; base DEV contrôlée.
- **T3a–T3b** : compatibilité lecture JSON work-unit/historique, commande typée en utilisant le registre existant, même endpoint authentifié et commandes d'historisation (PR #633 et #639).
- **T4** : aucun transfert aveugle ; préparer une table de correspondance d'audit uniquement si une source économique réelle recevable est fournie.
- **T5–T7** : projections publiques/privées typées et contrainte anti-double comptage, reprise assistant, lecture estimateur uniquement du `work_unit` compatible, quantité métré validée ; indisponibilité explicite sinon.
- **T8–T10** : validation de sources réelles, tests de parcours et retrait des **anciennes écritures de coûts** après confirmation du nouveau parcours, sans suppression destructive.

## Contrôles de sortie

Trois gates CI au HEAD exact, tests d'intégrité SQL/RLS et concurrence, recettes Admin/Client/Artisan, parcours villa Sousse 180 m² et rénovation SDB, conformité zone/TVA/inclusions/données manquantes, déploiement DEV avec preuve de SHA et fonctions actives. PILOT 14 bis fait la revue indépendante ; PILOT 14 arbitre les changements de sens commercial.

**Source économique manquante ≠ échec logiciel** : la plateforme doit rester sans montant injustifié, y compris si aucun prix réel n'est disponible après convergence.
