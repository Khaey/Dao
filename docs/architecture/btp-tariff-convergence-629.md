# #629 — contrat de convergence tarifaire à contre-valider

État : proposition DEV 5 au 13/12/2026, sur `main` 65ecf0c. Les compteurs DEV du diagnostic initial restent à contre-vérifier par OPT 4. Cette proposition ne constitue ni une migration approuvée ni une promesse de couverture de prix.

## Inventaire des chemins réels

| Parcours | Entrées et sélection | Prix et calcul | Sortie et persistance |
| --- | --- | --- | --- |
| Public `/simulateur` | `btp_catalog_snapshot` projeté par `btp_sim_catalog_v1`; règles et codes d'ouvrages dans `src/simulator/engine.ts` | `btp_sim_rates` / `btp_sim_rate_revisions` / `btp_sim_sources` ; `costs()` TypeScript : bâtiment au m², parts et forfaits | Rapport navigateur, recalcul serveur et PDF ; `dao_private.simulator_report_requests` conserve les réponses et le rapport seulement après consentement |
| Assistant BTP | Adaptateur `assistant/referential/daoReferential.ts` vers `btp_catalog_snapshot`; règles `assistant/engine.ts`, repérage de texte et IA filtrée | Aucun montant ; aucune quantité | `project_assistant_drafts` et ses révisions ; `create_project_from_assistant_draft_v1` crée le projet, lots, sous-lots et liens d'ouvrages |
| Référentiel guidé | Même snapshot, `guided-selection.ts` et `guided-templates.ts` | Propose les modèles de `btp_measurement_templates`, sans calculer de quantité | Consultation versionnée, choix explicite |
| Chantier / métré | Occurrences `project_work_items`, modèles du catalogue et `btp_takeoffs` | RPC de métré existantes ; `btp_estimate_compute` lit `btp_price_items`, leurs révisions et sources ; `btp_price_books` / `btp_work_prices` restent un troisième stockage | `btp_estimates` et révisions immuables, avec couverture partielle explicite |

## Écarts reproductibles dans le code actuel

1. `cost.construction.house.standard` est sourcé « économique / basique : 800–1 200 DT/m² », tandis que l'interface l'appelle « standard ». La valeur « confort » cite « standard clé en main ». Les libellés ne sont pas équivalents aux extraits stockés dans la migration du simulateur.
2. `costs()` prend une base maison au m², la répartit en parts et ajoute cuisine, études, permis, raccordements et extérieur selon les codes sélectionnés. Il manque un contrat indiquant pour chaque supplément s'il est déjà inclus dans la base. Pour 180 m², une cuisine demandée ajoute son forfait même si le benchmark choisi inclut la cuisine ; l'inclusion réelle est inconnue, donc ce total ne peut être qualifié de complet.
3. Le simulateur demande `sizes.surface` comme surface **habitable** ; une saisie « 180 m² construits » ne vérifie pas cette définition et déclenche néanmoins `surface × tarif/m²`. L'assistant n'a pas de champ de surface typé ; le texte de reprise ne transporte que « surface habitable déclarée ».
4. `claimSimulation()` recalcule le rapport depuis les réponses, écrit sa description puis aligne les seuls `selectedWorkIds`. Il ne conserve ni les révisions tarifaires, ni le coût, ni la gamme, ni la définition de surface et leurs sources dans le brouillon. `create_project_from_assistant_draft_v1` inscrit explicitement « aucun prix, quantité ni délai estimés » ; il ne transmet pas le rapport au chantier. Les rapports PDF existants restent des instantanés distincts.
5. L'assistant retient les ouvrages `usual/verify` de la construction ; le simulateur ajoute ses propres règles `CONSTRUCTION_ALWAYS`, `WISH_WORKS` et `ROOM_WORKS`. Le référentiel guidé ne présélectionne aucun ouvrage et ne dispose pas de pertinence Maison/Appartement attestée. Ces trois suggestions peuvent diverger même avec le même catalogue publié.
6. La façade `btp_sim_catalog_v1` vérifie uniquement `status='verified'` : ni fiscalité, ni validité, ni zone, ni inclusion explicite. L'estimation privée filtre ces dimensions. Un clic Admin « Vérifier » ne signifie donc pas la même chose dans les deux parcours.

## Contrat cible proposé

Le propriétaire unique des observations tarifaires réelles et fictives est **l'extension du modèle `btp_price_*` existant**, avec type explicite : `work_unit`, `project_benchmark`, `allowance`, `breakdown_share`. `work_unit` garde les références `(catalog_version_id, work_id, unit_code)` et l'algorithme de l'estimation actuelle. Les autres types portent une identité de projet/usage, une base de surface précisément définie, un territoire, une période, une monnaie et une base fiscale ; les parts référencent le benchmark parent et déclarent si elles répartissent sa base ou s'y ajoutent. Les durées restent dans un domaine sans montant, hors registre de prix. Les hypothèses privées et les offres contractuelles conservent leurs frontières d'accès.

Un tarif possède une identité stable, des révisions append-only et une source/provenance non éditable. Le passage à l'état publiable exige une donnée `real`, une licence/provenance exploitable, une zone et une date compatibles, l'unité et la fiscalité explicites, les inclusions/exclusions qualifiées et un vérificateur Admin distinct de l'auteur. Les données `fictitious_test` ne passent jamais dans la projection anonyme. Une seule commande d'administration écrit les nouvelles révisions ; les anciennes commandes deviennent lecture historique après migration prouvée. Aucun double write et aucune copie indépendante de montant.

La façade publique projette les benchmarks, parts et forfaits qualifiés depuis leurs **révisions canoniques**, sans exposer de tables privées. L'estimation détaillée continue de consommer les prix unitaires compatibles et le métré existant. Les méthodes globale et détaillée affichent leur méthode, leurs exclusions et leur taux de couverture ; elles n'ont aucune obligation d'afficher le même chiffre. Chaque ligne de rapport référence `tariff_id`, `revision`, source, formule et hypothèses. Un rapport déjà émis garde son instantané ; un recalcul produit une nouvelle version, jamais une réécriture silencieuse.

La reprise de simulation lie un instantané non contractuel au brouillon : réponses validées, version du catalogue, IDs des ouvrages retenus, méthode/version, prix et révisions sources, définition de surface, zone, exclusions et couverture. La création du chantier crée ses occurrences sans métré ou budget inventé. Un écart de version/ouvrage impose comparaison et confirmation explicite ; l'estimation chantier est ensuite recalculée seulement avec métrés validés et prix `work_unit` réels compatibles. Aucun montant de simulation ne devient budget de lot, prix d'offre ou contrat.

## Ordre et critères de bascule

1. T1 : filtrer temporairement les coûts publics non qualifiés. Les 22 barèmes historiques restent lisibles en Admin et les rapports déjà enregistrés restent inchangés. Les durées vérifiées restent visibles. Réexamen source par source avant réouverture.
2. T2/T3 : contre-validation OPT 4 du schéma, contraintes, index, droits et commande unique ; valider les énumérations, le sens des inclusions et la politique de publication.
3. T4/T8 : migration additive d'équivalences **documentées** ; seules des observations réellement vérifiables entrent comme `real`. Ne pas promouvoir les deux prix fictifs. Laisser les valeurs indémontrables historiques sans projection publique.
4. T5/T6/T7 : projections et intégration des trois parcours ; comparaison de la sélection, de la version et du périmètre, sans nouveau moteur de métré ni écriture parallèle des montants.
5. T9/T10 : pile jetable puis DEV ciblé (villa 180 m² à Sousse avec surface construite ambiguë, salle de bains, tarif expiré/révoqué, unité et zone incompatibles, fixture, quantité inconnue, poste déjà inclus, couverture partielle et reprise). Vérifier SQL/Auth/RLS, écran/API/PDF/histoire, les trois gates sur HEAD, la migration DEV et la recette sur SHA servi. Neutraliser les anciennes écritures seulement quand la parité et l'historique sont attestés.

Décisions à trancher avec la revue indépendante avant bascule : classification des inclusions de chaque benchmark, définition précise de la surface tarifée, politique de fiscalité lorsqu'une source ne la mentionne pas, équivalence réelle des gammes et source/licence des forfaits. Si ces éléments manquent, le montant reste indisponible.
