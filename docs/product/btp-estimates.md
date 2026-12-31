# Base de prix BTP sourcés et estimation budgétaire (#551)

Owner : **Coordinateur Mission 1** ([#551](https://github.com/Khaey/Dao/issues/551)). Réutilise le référentiel
de DEV 5 ([#541](https://github.com/Khaey/Dao/issues/541)) et consomme les métrés de DEV 5
([#548](https://github.com/Khaey/Dao/issues/548)) par contrat, sans second moteur de quantités.
L'administration du référentiel reste au Coordinateur Mission 2 ([#547](https://github.com/Khaey/Dao/issues/547)).

**Aucun prix n'est livré par cette mission.** Tant qu'aucune source réelle autorisée n'est saisie et
vérifiée, toute estimation en mode « référence » est **indisponible** et liste les informations à fournir.

## Audit anti-doublon (main@52dc370)

| Existant | Décision |
| --- | --- |
| `btp_price_books` / `btp_work_prices` (#541) : vides, sans type de prix, HT/TTC, TVA, licence, statut ni révisions | Non utilisés par le moteur ; laissés intacts (propriété #541/#547). |
| `btp_works`, `btp_units` : ids canoniques stables entre versions | Réutilisés : un tarif référence `(work_id, catalog_version_id, unit_code)`. |
| `project_assistant_scope_links` (#543) | Réutilisés comme périmètre (lignes « quantité inconnue »). |
| Métrés `btp_takeoffs` (#548) | Lus par contrat (révision **validée** seulement) si la table existe ; valeur envoyée par le client ignorée. |
| Offres/devis (`bid_items`, `bid_quote_lines`) | **Jamais** lus par le moteur ni utilisés comme barème (prix négociés et confidentiels). Seule exception, décidée par un Admin prix par prix : [Prix du marché](#prix-du-marché-1012). |
| Budgets indicatifs saisis par le Client | Inchangés, non mélangés. |
| OCE | Aucune base de coûts exploitable ; OCE reste facultatif. |

## Modèle

- `btp_price_sources` (immuable) : code, éditeur, type (`official_publication`, `professional_body`,
  `supplier_catalog`, `market_survey`, `human_entry`, `test_fixture`), nature `real` ou
  `fictitious_test` (liée à `test_fixture`), URL HTTPS obligatoire hors saisie humaine/test, licence.
- `btp_price_items` : ouvrage canonique + unité **de l'ouvrage**, composante (`composite`, `material`,
  `labour`, `equipment`), pays, gouvernorat (vide = national), type `observed` ou `private_assumption`
  (hypothèse d'un chantier), statut `pending → verified | rejected`, `declared`, `retired`.
- `btp_price_item_revisions` (append-only) : montant ou fourchette en millimes, devise, base `HT`/`TTC`,
  taux de TVA explicite facultatif, inclusions déclarées (transport, marge… seulement si fournies),
  date d'observation, période de validité, localisation dans la source, conditions, auteur.
- `btp_price_events` : journal append-only (saisie, révision, vérification, rejet, retrait).
- `btp_estimates`, `btp_estimate_revisions` (append-only, empreintes SHA-256 des entrées et du
  résultat), `btp_estimate_events` (calcul, référence retenue, référence dépassée).

Cycle d'un tarif observé : un membre du staff D.A.O. (Admin ou relecteur) saisit ; **un Admin
différent de l'auteur** vérifie ou rejette (motif obligatoire). Une nouvelle révision repasse
`pending` ; la dernière révision vérifiée reste seule utilisée. Une hypothèse privée est saisie par
le Client propriétaire ou le Gestionnaire affecté, n'est jamais « vérifiée » et n'est utilisée que
sur demande explicite.

## Moteur (`dao_private.btp_estimate_compute`, règles `estimate-rules-v1`)

Lignes : ajoutées explicitement, métrés validés du chantier, ouvrages retenus par l'assistant.
Quantité : métré validé (#548) ou quantité **déclarée** avec référence (signalée non validée), dans
l'unité de l'ouvrage (aucune conversion). Sélection du tarif :

1. même ouvrage et même unité ; tarif vérifié non retiré ou hypothèse privée demandée ;
2. période de validité couvrant la date de référence ; devise TND (pas de taux de change sourcé) ;
3. priorité hypothèse privée demandée > gouvernorat du chantier > national ; jamais un autre gouvernorat ;
4. prix global prioritaire, sinon somme des composantes publiées (ligne signalée partielle) ;
5. observation la plus récente ; sources ex aequo = fourchette min–max ;
6. mode `simulation` : uniquement des données `fictitious_test` ; mode `reference` : uniquement `real`.

Montant de ligne = quantité × prix unitaire, arrondi au millime (demi supérieur) en arithmétique
entière ; HT et TTC séparés, conversion seulement avec le taux du tarif. État `complete` (toutes les
lignes chiffrées par un prix global), `partial` (le total est libellé « sous-total des seules lignes
chiffrées ») ou `unavailable` (aucun montant). Codes manquants : `quantity_missing`,
`quantity_not_validated`, `quantity_unit_mismatch`, `price_missing`, `price_out_of_validity_period`,
`price_currency_without_sourced_rate`, `price_unit_differs_from_work_unit`, `work_not_in_catalog`.
Aucune fourchette ni niveau de confiance arbitraire.

Le service TypeScript (`src/btp-estimate/engine.ts`) **revérifie** chaque montant et total en BigInt
et l'honnêteté de l'état ; l'écran affiche « Calcul revérifié » ou « Écart de calcul détecté ».

Une révision retenue comme référence (`approve`, refusée si l'estimation est indisponible) n'est
jamais modifiée : un recalcul crée une révision suivante, repasse le dossier en brouillon et
conserve la référence précédente (`approval_superseded`). Ce n'est **ni un devis, ni un engagement**.

## API (JWT obligatoire, `private, no-store`)

| Route | Effet |
| --- | --- |
| `GET /api/btp/prices[?project_id=]` | Sources + tarifs visibles (staff : tout ; autres : révisions vérifiées ; hypothèses privées du chantier si accès) |
| `POST /api/btp/prices` | `action` = `register_source` (Admin), `record` (staff, ou hypothèse privée), `verify` / `reject` (Admin ≠ auteur), `retire` ; `idempotencyKey` requise |
| `GET /api/btp/estimates?project_id=` | Estimations du chantier, historique, événements, métrés disponibles, contrôle arithmétique |
| `POST /api/btp/estimates` | `preview` (sans enregistrement, contrat utilisable par l'assistant #543), `calculate` et `approve` (clé idempotente, `expectedRevision`) |

Droits : Client propriétaire, Gestionnaire affecté (`manages_project`) et Admin. Les Artisans,
membres du chantier compris, et les autres Clients n'ont aucun accès. Tables en lecture RLS, aucune
écriture directe ; RPC `SECURITY DEFINER` derrière des façades `SECURITY INVOKER`. Erreurs : 400,
401, 403, 404, 409 (révision obsolète), 503.

## Écran

Fiche chantier → carte « Budget prévisionnel » → `/app/projects/<id>/estimate` : avertissement non
contractuel, ouvrages et quantités, mode référence ou simulation (badge « données fictives »),
hypothèses privées, totaux HT/TTC ou état indisponible, informations manquantes, sous-totaux par lot,
justification de chaque ligne (source, licence, date, zone, période, version du référentiel),
règles de calcul et historique des révisions.

## Hors périmètre / suites

Pas d'écran d'administration des tarifs (API seulement, point d'intégration pour #547), pas
d'import automatique, pas de taux de change, pas de prix issus des offres. Le raccordement aux
métrés #548 est contractuel ; sa recette réelle dépend de la fusion de #550.

## Recherche de prix réels et plans architecturaux (#836, contrôle du 25/12/2026)

Aucune source publique trouvée ne permet de publier un prix par ouvrage. **Aucun prix
vérifié n'est ajouté** au registre par ouvrage.

| Source publique | Constat | Décision |
| --- | --- | --- |
| [Résultats des marchés publics (HAICOP)](https://www.marchespublics.gov.tn/fr/resultats) | Montants officiels réellement attribués, mais par marché entier. Les deux bordereaux par ouvrage dépouillés (Ben Arous 11/2025, FTF 11/2026) ne portent que des quantités. Certains montants sont symboliques (1 TND, 0,01 USD). | Repère de contexte, jamais converti en prix unitaire. |
| [Magasin SONEDE à Kantaoui](https://www.marchespublics.gov.tn/fr/resultats/Award-186853) (04/10/2024) | 619 949 TND TTC pour 190 m² couverts, génie civil, VRD et électricité compris. Seul bâtiment attribué avec surface et montant trouvé par une recherche ciblée depuis 2022, non exhaustive. | Un seul marché, très spécifique : ne fonde pas un prix au m². |
| [Ordre des ingénieurs, décision 83/2022](https://managers.tn/2026/02/25/lordre-des-ingenieurs-rappelle-ses-tarifs-minimums/) (rappel de presse, 02/2026) | Études techniques : minimum 3 % du coût des travaux par lot, plus 400 à 1 500 TND HT. Ne vise pas les architectes. | Non applicable aux plans architecturaux ; texte d'origine à obtenir avant tout autre usage. |
| Guides commerciaux (Medina Construction, ProTunisie, limmobilier.tn) | Fourchettes divergentes, taxe et périmètre non précisés, reproduction interdite sans accord écrit chez [Medina Construction](https://www.medina-construction.tn/mentions-legales/) et [ProTunisie](https://protunisie.com/mentions-legales/). | Non éligibles au registre `btp_price_*` (conforme à #629 T8). |

**Plans architecturaux (`btp_work_architectural_plans`)** : le prix reste **indisponible**. L'unité actuelle
`package` (forfait) ne se chiffre pas avec un tarif national unique : les guides expriment les honoraires en
pourcentage des travaux, et les marchés publics relevés, études et suivi confondus, vont de
[96 175,800 TND TTC](https://www.marchespublics.gov.tn/fr/resultats/Award-185463) (STEG El Omrane, 2024) à
[178 500 TND TTC](https://www.marchespublics.gov.tn/fr/resultats/Award-205794) (lycée sportif El Menzah, 2026)
pour des ouvrages non comparables à une maison. Le texte du décret 78-71 et un éventuel barème de l'Ordre
des architectes n'ont pas été trouvés en ligne. Un forfait ne sera saisi que pour un périmètre décrit (type et
surface de maison, permis compris ou non, suivi compris ou non).

### Estimations indicatives D.A.O. (décision d'Ahmed, 25/12/2026)

En attendant l'architecte, le simulateur garde des prix d'estimation, « les plus réels possible », que l'architecte
ajustera. Ils sont **calculés** par `scripts/btp_indicative_estimates.py` (prix unitaire moyen posé × quantité par m²,
chantier et imprévus 7 %, TVA 19 %, fourchette de ±15 % en général) et portés par la migration
`20261225060000_btp_sim_dao_estimates_v1` : 30 coûts « bâtiment » et « autre construction », 10 repères « maison » et
« rénovation ». Les montants des guides commerciaux ne sont plus publiés ; leurs lignes historiques restent en base.

- **Indices publics utilisés** : [La Presse, 2026](https://www.lapresse.tn/?p=4309132) (sac de ciment à plus de 16 DT, barre
  d'acier proche de 35 DT, ouvrier spécialisé autour de 80 DT par jour, déclarations d'un représentant des promoteurs).
- **Hypothèses D.A.O.** : quantités par m², autres prix unitaires, écarts entre gammes, marges et fourchettes.
- **Statut** : jamais « prix vérifié ». Les écrans disent « indicative, non contractuelle » et précisent que les montants
  ne sont pas encore relus par un professionnel ou qu'ils sont de démonstration.
- **Compléments** : `dao-backend/src/simulator/dao-estimates.ts` précise les repères D.A.O. selon les réponses : « rafraîchir »
  ou « tout refaire » et surface pour chaque pièce, modèle et options d'une maison neuve, bâtiment de 7 niveaux et plus,
  usage mixte. Il ne modifie jamais un prix sourcé et vérifié. Décocher un travail retire son poste du prix ;
  un travail ajouté et non chiffré est annoncé « à préciser sur devis ».
  Le module ne contient que des quantités : les prix viennent de la liste unique ci-dessous.
- **Hors registre** : aucune de ces valeurs n'entre dans `btp_price_*`.

### Prix estimés par ouvrage (demande d'Ahmed, 26/12/2026)

`scripts/btp_work_estimates.py` estime 24 des 29 ouvrages du référentiel et 22 ouvrages courants à ajouter avec sa
prochaine version. Méthode : relever une fourchette au Maroc et en France, mesurer l'écart de prix sur 8 ouvrages que D.A.O.
estime déjà en Tunisie, puis appliquer cet écart aux autres. Écart médian : 0,79 fois le Maroc et 0,17 fois la France ; 1,02 et 0,27
quand la fourniture domine. Les prix tunisiens de comparaison sont eux-mêmes des calculs D.A.O., pas des relevés.
Les fondations, l'ossature, les réseaux, la terrasse, le jardin, le garage, la cuisine, les plans, l'étude de sol et la dépose
restent des hypothèses D.A.O. sans comparaison entre pays. Restent sans prix : dépose sélective et
raccordement à l'existant (périmètre indéfini), et trois ouvrages souvent saisis comme « 1 » pour tout un logement (tableau et
circuits, équipements sanitaires, menuiseries extérieures), dont les équivalents dénombrés ont un prix.

- **Baisse générale de 30 %** (27/12/2026, choix d'Ahmed : « les prix sont très chers ») : migration `20270101030000`, une révision
  de plus par prix, l'ancienne reste dans l'historique. Tarifs vérifiés, devis, offres et estimations enregistrées ne changent pas.
  Seul repère tunisien trouvé pour une maison : 700 à 1 000 TND/m² sur un forum sans date (expat.com). À confirmer par l'architecte.
- **Prix relevés d'après des devis tunisiens** (28/12/2026, accord d'Ahmed) : trois devis et des listes de main-d'œuvre et de matériaux de
  novembre et décembre 2026, documents privés gardés hors du dépôt. Migration `20270101040000`, HT, main-d'œuvre et matériaux : maçonnerie 45,
  enduit intérieur 19, enduit de façade 26, carrelage 60, chape 18, démolition 18, terrasse 110 TND/m². Structure, fondations et étanchéité
  recoupent déjà ces documents. Sable, carrelage et colle restent des hypothèses ; fenêtres, portes, plomberie et électricité n'y figurent pas.
- **Clôtures** (28/12/2026) : la moitié de prix demandée le 27/12 plaçait le mur complet au niveau de la seule main-d'œuvre. Main-d'œuvre
  relevée : 130 à 160 TND/m (un des devis précise 2,20 m), 150 à 180 pour 2,50 m, HT. Mur enduit de 2 m : 235 à 320 TND/m, décoré :
  330 à 445 TND/m, TTC, hors portail et fondations neuves (`FENCE_WALL`) ; le parement décoratif reste une hypothèse. Le grillage de 2 m
  (60 à 80 TND/m) recoupe les 60 à 90 TND/m posés annoncés par Fabre Metal (fabre-metal.com, consulté le 27/12/2026).
- **« Divers » détaillé** (28/12/2026, accord d'Ahmed, migration `20270101160000`) : huit prix nommés (charpente métallique, fermeture d'un
  hangar en béton, grillage, habillage de clôture, ascenseur et parties communes, équipement de bureaux, sous-sol en deux prix) reprennent
  la part qu'ils avaient dans « Divers », sans changer les totaux. « Divers » ne garde que les petits travaux.
- **Tableau électrique et escalier en béton** (même date) : 450 au lieu de 900 TND HT, d'après des prix affichés par des sites tunisiens
  (de 150 à 500 TND le plus souvent, un guide va de 600 à 2 800) ; 2 400 au lieu de 2 850 TND HT, entre deux listes de main-d'œuvre
  (1 200 à 1 500 et 2 000 à 2 500 TND, matériaux en plus). Les autres prix du gros œuvre recoupent la seconde liste à 10 % près.
- **Durées** (27/12/2026, à la demande d'Ahmed) : hypothèses D.A.O. sans source de marché, à ajuster par l'architecte. Une part fixe plus
  une part qui suit la racine carrée de la taille (`paced`, `dao-estimates.ts`). La durée du barème (Admin › Simulateur) vaut pour la
  taille de référence : maison 150 m², bâtiment 3 000 m², extension 60 m², piscine 32 m², hangar 800 m², clôture 100 m. Les durées de
  rénovation, absentes du barème, sont dans `RENOVATION_DAYS` ; une durée de rénovation saisie dans le barème les remplace, sans adaptation.
- **Classement** : un hangar devient un chantier « Bâtiment » dès 100 m², une extension « Logement » dès 60 m² construits.
- **Transmission au dossier** (audit du 27/12/2026) : le texte remis à l'assistant garde matériau, hauteur, gamme, pièces et
  niveau de travaux ; les réponses d'origine sont jointes au brouillon (`simulationOrigin.answers`). Deux prix différents ne
  donnent jamais le même texte (test). Un poste non chiffré est écrit à côté du montant (« Hors isolation extérieure »).
- **Travaux cochés en plus** (simulateur) : chacun est chiffré avec la liste, pour une quantité indicative écrite à côté du
  montant (`addedEstimates`, `dao-estimates.ts`). Un ouvrage qui en remplace un déjà compté (parquet au lieu du carrelage)
  n'ajoute que la différence ; s'il coûte autant ou moins, il est annoncé « sans supplément ». Sans prix dans la liste ou sans
  surface déclarée, il reste « à préciser sur devis ».
- **Neuf ouvrages tirés de devis tunisiens** (28/12/2026, accord d'Ahmed), en prix complet HT : mur de clôture enduit de 2 m 230 TND/m, mur
  extérieur double 59 TND/m², escalier en béton 2 850 TND, marche en marbre 115, seuil en marbre 100, enduit monocouche 36 TND/m², forme de
  pente 30 TND/m², étanchéité liquide 25 TND/m², trottoir 70 TND/m. Main-d'œuvre relevée ; marbre, monocouche et produit d'étanchéité sont des
  hypothèses. Quantités du simulateur dans `ADDED` ; ajout par Admin › Référentiel (import Excel), pas par migration.
- **Devis d'un chantier réel** (29/12/2026, accord d'Ahmed, migration `20270102020000`), HT : carrelage 60 → 80 TND/m² (devis : 85, 124, 130),
  marche en marbre 115 → 150 (150, 300, 500), mur de clôture enduit 230 → 310 TND/m (303 à 423), porte intérieure 455 → 650 (500, 1 000, 1 150).
  `FENCE_WALL` suit la clôture ; l'habillage décoratif garde son ancienne part. Ouvrages ajoutés dans une nouvelle version publiée, seulement si
  l'Admin a déjà importé les ouvrages tirés de devis et n'a pas de brouillon. Un seul chantier, souvent un seul devis par ouvrage,
  et matériaux estimés pour le gravietto et le mastic : à ajuster par l'architecte.
- **Liste unique** : Admin › Référentiel › Ouvrages (28 prix : 24 ouvrages et 4 fournitures propres au simulateur). `btp_sim_rates`,
  mesure `work_price` ; écriture par `btp_dao_price_admin_v1` seul (Admin, révision attendue, auteur, motif facultatif, anciens
  prix conservés), effet immédiat, sans nouvelle version du catalogue. Aucun montant dans le code.
- **Excel** : même écran, « Exporter en Excel » puis « Importer un fichier Excel » (500 lignes au plus, aperçu avant d'enregistrer, tout ou
  rien, `btp_admin_import_works`). Les prix changent aussitôt ; les ouvrages ajoutés ou renommés vont dans le brouillon du référentiel,
  créé au besoin, et attendent sa publication. Une ligne absente du fichier ne supprime rien ; l'unité et le sous-lot d'un ouvrage ne changent pas.
  Recette DEV manuelle : `tests/dev-recette/referentiel-excel-836.spec.ts` (un seul prix changé par Excel, vérifié, puis remis à l'origine).
- **Lecteurs** : `btp_estimate_compute` (fourchette) et `btp_sim_catalog_v1` (`workPrices`, prix moyen), par
  `dao_private.btp_dao_price_list_v1()`. L'estimation ne la lit que si la demande contient `includeDaoEstimates: true` (coché par
  défaut à l'écran, absent par défaut dans l'API), en mode `reference`, sans tarif vérifié ni hypothèse privée applicable.
- **Simulateur** : prix moyen x quantités de `dao-estimates.ts`. Un prix sourcé et vérifié dans le barème reste prioritaire. Les montants
  de repères encore présents dans le barème sont ignorés. Contrôle du 26/12/2026 : 25 472 simulations identiques avant et après.
- **Honnêteté** : candidat `dao_estimate` sans source, avertissements `dao_estimate_price` et `dao_estimates_used`, et
  `totals.daoEstimatedLines` repris par l'historique, la référence retenue et le budget. Un tarif vérifié écarté garde son motif. La revérification TypeScript refuse un prix estimé qui ne serait pas signalé. Il n'entre jamais dans `btp_price_*`.
- **Fin de vie** : un prix de l'architecte saisi et vérifié dans le registre remplace l'estimation, ouvrage par ouvrage.

**Suite** : l'architecte corrige une liste de 32 prix préremplie, avec autorisation écrite d'utilisation. Ses corrections
se saisissent dans Admin › Référentiel › Ouvrages. Pour le registre par ouvrage, chaque relevé devient une source
`real` (`human_entry`) datée et localisée, vérifiée par **deux Admins différents** ; cette saisie n'existe que par l'API.

## Prix du marché (#1012)

Admin › Référentiel › « Prix du marché » compare chaque prix D.A.O. aux devis par ouvrage des Artisans. Règle du propriétaire (28/12/2026) :
effet **paramétrable** et **validation humaine** avant tout changement. Migration `market_prices_v1`, RPC `market_price_admin_v1` (Admin seul).

- **Éteint par défaut** : sans date dans « Utiliser les devis envoyés à partir du », aucun devis n'est lu. La date ne peut pas être passée. À ne
  choisir qu'après l'avoir annoncée dans les Conditions (article 5), la Confidentialité et la carte de Paramètres : 29 décembre 2026, décision du
  propriétaire après l'avis du juriste.
- **Refus** : Paramètres, « Prix indicatifs de D.A.O. » (accepté par défaut). Le refus écarte tous les devis du professionnel, anciens et futurs, du
  prochain calcul ; un prix déjà validé par un Admin ne change pas.
- **Devis retenus** : dernière version envoyée, non retirée, par Artisan, chantier et ouvrage ; matériaux compris, HT ou TTC précisé (TTC ramené
  en HT au taux réglé), livraison non facturée en plus. Les forfaits et les postes sans ouvrage ne sont jamais comparés.
- **Calcul** : médiane pondérée ; un Artisan compte une fois, quel que soit son nombre de devis. Poids double pour les devis de la moitié récente
  de la période, retenus par un Client, puis réceptionnés avec un versement confirmé (réglable). Un prix à plus de 1,5 fois le milieu, ou à moins des deux tiers, est écarté et compté.
- **Comptes liés** : même téléphone, matricule fiscal ou registre = un seul Artisan ; un compte lié au Client du chantier est ignoré.
- **Seuils réglables** : 5 Artisans (3 au minimum, pour ne révéler aucun prix), 3 chantiers, 12 mois, écart de 10 %, changement de 20 % au plus en une fois.
- **Confiance** : « bonne » seulement si une source indépendante récente (tarif vérifié ou devis papier) concorde et sans mouvement brusque ; sinon « moyenne ».
- **Décision** : « Accepter ce prix » écrit une révision de la liste unique (auteur, ancien prix conservé) ; les mêmes devis ne peuvent pas pousser le prix
  une seconde fois. « Garder » ne repropose que si les devis bougent encore. Réglages et décisions sont en historique ajout seul.
- Région et gamme : prix séparés affichés dans la fiche avec le minimum d'Artisans ; la liste D.A.O. garde un seul prix national.
- **Après l'analyse Client** : un devis revu après la première analyse montrée au Client ne compte plus ; le devis d'avant reste retenu. La première offre d'un
  Artisan arrivé ensuite compte.

## Analyse des devis pour le Client (#1012)

Bloc « Analyse D.A.O. » sous la comparaison des offres, pour le Client propriétaire seulement. Migration `offer_analysis_v1`, calcul dans `dao-frontend/lib/offer-analysis.ts`.

- **Ouverte le 29/12/2026** par la migration `offer_analysis_open_v1`, après l'accord de l'architecte sur les prix, rapporté par le propriétaire. Un Admin peut la refermer dans
  Référentiel › Prix du marché › Réglages, « Montrer l'analyse aux Clients ».
- **Commission** : proposée et jamais acceptée, le Client l'accepte d'abord, sans rien payer ce jour-là. Un chantier sans commission voit l'analyse directement.
- **Comparé** : prix HT (TTC ramené en HT au taux réglé), matériaux compris, livraison non facturée en plus, même ouvrage et même unité. Sinon l'écran dit pourquoi le prix n'est pas comparé.
- **Oublis** : quantité = médiane des autres offres. Sans quantité, sans prix D.A.O. ou sans HT/TTC précisé, aucune estimation n'est donnée.
- **Mots** : « Dans la fourchette », « Au-dessus », « En dessous », confiance la plus basse des ouvrages, jamais un jugement ni un Artisan conseillé. Les questions préparées ne citent
  ni le prix D.A.O. ni une autre offre ; elles partent dans la messagerie si l'Artisan y est joignable, sinon le Client les copie.

## Réglages d'une maison dans le simulateur (29/12/2026)

Le parcours ne pose aucune question de plus. Le rapport propose des tailles et des nombres, et le visiteur les change dans « Ajustez votre projet » :
le total suit aussitôt. Règles dans `dao-backend/src/simulator/dao-estimates.ts` (`sitePlan`, `usualRooms`), à relire par un architecte.

- **Tailles proposées** : garage de 20 m² par logement jusqu'à 150 m², puis progression régulière jusqu'à 40 m² à 350 m² (20 m² par voiture choisie), terrasse 15 % de la surface (15 à 150 m²),
  jardin deux tiers de la surface (50 à 600 m²), bassin de 32 m² pour toutes les maisons, une cuisine par logement (10 m de meubles, quelle que soit la maison).
- **Terrain facultatif** : s'il est donné, terrasse, bassin et jardin proposés se partagent la place libre au sol, moins 10 % du terrain gardés pour les accès
  (hypothèse ; reculs à vérifier avec la commune). Sur un grand terrain, le jardin proposé vaut un tiers de la place libre, 600 m² au plus. Une taille fixée par le visiteur
  est toujours respectée ; si tout ne tient pas, le rapport le signale. Emprise de la maison : la surface de plain-pied, la moitié avec un étage.
- **Cuisine** : environ 20 000 TND TTC pour 10 m en confort (repère du propriétaire), moitié en standard, 1,75 fois en premium (hypothèses).
  « Tout refaire » une cuisine en rénovation compte les mêmes 10 m de meubles, en plus des travaux.
- **Rénovation moyenne** (accord du propriétaire, 29/12/2026) : niveau entre « Rafraîchir » et « Tout refaire ». Quantités : 44 % du chemin entre les
  deux niveaux, mêmes prix de la liste, donc aucun repère à saisir. Part calée sur un seul budget d'architecte : à relire par un professionnel.
- **Pas de double comptage** : le prix au m² D.A.O. ne contient ni les options, ni les meubles de cuisine (test dédié). Les prix « clés en main » publiés
  peuvent les contenir : avant de relever le prix au m² d'après eux, retirer la cuisine ou l'option. Les chambres et salles de bain habituelles sont
  comprises ; seul l'écart avec elles change le prix, à surface égale.
- **Bâtiment** : le nombre exact de niveaux (1 à 30) se règle dans le rapport ; les réponses « 5 à 6 » et « 7 et plus » partent de 6 et 8.
- Prix au m² inchangés, en attente de l'architecte.
