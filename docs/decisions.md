# D.A.O. — Décisions métier et techniques validées

Registre **consolidé par domaine** des décisions en vigueur au 25 octobre 2026, reconstitué depuis
les issues GitHub, les PR fusionnées, les migrations et la documentation du dépôt. Il ne remplace pas
les sources : chaque ligne renvoie à l'issue ou au document qui fait foi. L'historique numéroté
(D-001 → D-046) et les décisions d'organisation passées restent dans
[ai-context/DECISIONS.md](ai-context/DECISIONS.md) ; les règles métier détaillées dans
[ai-context/BUSINESS_RULES.md](ai-context/BUSINESS_RULES.md).

**Règle de priorité** : décision explicite et récente du propriétaire > ce registre > documents
historiques. Une décision nouvelle s'ajoute ici dans la PR qui l'implémente (ou la documente),
avec sa source.

Légende : **Livré** = fusionné sur `main` ; **Cadré** = décidé, pas (entièrement) implémenté ;
**Hors GO** = interdit sans nouvelle décision du propriétaire.

---

## 0. Principes transverses

| Décision | État | Source |
| --- | --- | --- |
| **Livraison rapide et contrôles proportionnés au risque, pour tous les agents actuels et futurs** : tests ciblés, preuves réutilisées, priorité aux PR existantes, auto-fusion protégée sans visa indépendant systématique ; les trois gates et garanties de sécurité, parité et recette SHA restent obligatoires. | Permanent (13/12/2026) | [#631 décision PILOT 14](https://github.com/Khaey/Dao/issues/631#issuecomment-7666901168), AGENTS.md, CLAUDE.md |
| GitHub `Khaey/Dao` est la source durable du contexte ; les passations sont des instantanés. | Livré | D-001, [#436](https://github.com/Khaey/Dao/issues/436) |
| **Un seul parcours progressif, pas de mode Simple/Avancé.** Sous-lots, dates, dépendances, jalons, métrés et échéancier sont des options indépendantes révélées par « Ajouter… » ; leur absence n'impose ni étape ni écran vide. Un grand chantier peut rester simple, un petit être détaillé. | Livré (UX P10) | [#408 arbitrage 24/10](https://github.com/Khaey/Dao/issues/408#issuecomment-6387947204), [#410](ux/410-tableau-natif.md) — supersède la notion « Simple/Avancé » de [#387](https://github.com/Khaey/Dao/issues/387) |
| **Option de saisie ≠ paramètre métier** : le choix contrat ON/OFF et les autorisations globales restent des réglages explicites et sécurisés. | Livré | #408, [#387](https://github.com/Khaey/Dao/issues/387) |
| **Aucun effet juridique ou financier automatique** sans décision explicite : ni signature, réception juridique, garantie, facture, dette, paiement ni mouvement d'argent déclenchés par le système. | Permanent | #61, #125, #345, #425 |
| **OCE est facultatif** : D.A.O. reste la source de vérité ; le suivi natif fonctionne sans OpenConstructionERP. OCE reste opérationnel en comparaison pendant la transition, sans suppression brutale ni nouvelle tâche OCE automatique. | Livré (P10) | [#408](https://github.com/Khaey/Dao/issues/408), D-019, D-041, [#58](https://github.com/Khaey/Dao/issues/58) |
| Montants en **TND millimes entiers** ; pas de taxe, devise ou somme déduite implicitement. | Permanent | D-014 |
| Versions soumises/acceptées **immuables**, historiques **append-only**, commandes **idempotentes**, pas de suppression d'archives. | Permanent | BUSINESS_RULES §16 |
| Les états déclaratifs ne se confondent jamais : avancement déclaré ≠ vérification Client ≠ réception ≠ échéance autorisée ≠ argent versé. | Permanent | [#408 spec gelée §8](https://github.com/Khaey/Dao/issues/408#issuecomment-6388003011) |
| **Statuts vrais, nommés et par lot** : `client_review` = « En attente de validation D.A.O. » (jamais « Validation client ») ; l'état des conditions est lu par attribution (« Conditions convenues / à convenir ») et les liens nomment le lot (« Conditions — Plomberie ») ; « À faire » ne liste que les actions de l'utilisateur, les attentes sont séparées ; la complétude du dossier ne compte que l'obligatoire (budget et documents affichés comme facultatifs). | Livré (phase 1 UX) | [#387](https://github.com/Khaey/Dao/issues/387), [#483](https://github.com/Khaey/Dao/issues/483) |
| Erreurs visibles : un échec de lecture n'affiche jamais « aucun chantier / aucune offre » ; `null` (non renseigné) ≠ `0 %`. | Livré | #405, #408 |

## 1. Chantier, rôles et espaces

| Décision | État | Source |
| --- | --- | --- |
| Rôles globaux : `client`, `contractor` (Artisan/entreprise), `dao_reviewer` (Gestionnaire), `dao_admin`. Un rôle admin ne s'auto-attribue pas. | Livré | ARCHITECTURE §4, BUSINESS_RULES §17 |
| Compte **double rôle** : agit dans l'espace explicitement sélectionné (`profiles.last_workspace`), jamais l'union des droits. | Livré | D-043, #289, #428 |
| **Un seul modèle de chantier** ; participation (« Mes chantiers ») et marketplace (« DAO disponibles ») sont séparées. Un rôle global ne remplace jamais une participation au chantier. | Livré | D-029, BUSINESS_RULES §21 |
| Client avec **équipe existante** : 1 Artisan invité = 1 lot principal réel ; aucune publication ni appel d'offres imposé ; l'acceptation crée la participation, pas d'award ni de contrat. | Livré | BUSINESS_RULES §23 |
| **Circuit court des interventions privées** (décision d'Ahmed, 10/12/2026 ; enrichit le parcours privé ci-dessus, aucun circuit concurrent) : le professionnel connu, membre Contractor accepté et rattaché au lot (`project_requests.contractor_member_id`), dépose une **offre directe** (`submit_direct_offer_v1`, idempotente) sans publication ni revue D.A.O. ; c'est une offre ordinaire (`bids.direct_request_id`, versions immuables, retrait existant) et le Client l'accepte avec `award_bid_item_atomic` : attribution normale, atomique, un seul titulaire actif, package indivisible inchangé. Seul le Client du chantier attribue (garde `direct_offer_award_guard`). Aucun tiers ne voit l'offre : concurrent, autre Client, Gestionnaire non affecté (le rôle staff global ne suffit plus, `manages_project`), anon. Un lot déjà dans une publication vivante reste dans le circuit publié (revue et protections inchangées). Aucune signature, aucun paiement, aucun contrat ni effet juridique automatique. | En PR | [#619](https://github.com/Khaey/Dao/issues/619) C9 |
| Invitations : jeton aléatoire stocké haché, expirant, révocable, usage unique ; l'email transporte la même invitation (aucun détail privé). | Livré | BUSINESS_RULES §21–22 |
| Isolation : un Artisan ne voit jamais les offres, prix, groupes ou documents d'un concurrent ; connaître un ID ne contourne pas l'autorisation. | Permanent | BUSINESS_RULES §17–18 |
| Gestionnaire (`dao_reviewer`) : back-office sur le périmètre staff/chantiers affectés ; peut **préparer ou proposer** (avec auteur, motif, version), jamais accepter à la place du Client ou de l'Artisan ni modifier un accord accepté. | Livré / P10 | D-038, D-042, #408 §5 |
| Espaces staff distincts : **Admin** = pilotage plateforme (gouvernance, paramètres, délégations, audit) ; **Gestionnaire** = suivi opérationnel. « Suivi terrain » ne liste que les chantiers où l'utilisateur staff est **affecté** (`review_assignments`) ; l'Admin non affecté n'a pas de suivi natif, il garde le back-office global. | Livré | #441 (#442, #444, #447, #452), #501 |
| Messagerie privée liée aux memberships actifs, append-only, sans accès staff automatique. | Livré | D-044, #116 |
| **Téléphone international** : profils (`profile_contacts.phone_e164`) et contact privé du chantier (`project_private_details.contact_phone`) acceptent tout numéro **E.164** (`+` indicatif, 7 à 15 chiffres), comme le profil professionnel. **+216 reste le défaut** : 8 chiffres saisis → `+216…`, `00…` → `+…` (`dao-backend/src/lib/phone.ts`) ; validation commune `dao_private.is_valid_phone_e164`. | Livré | #617 |

## 2. Projet, lots et sous-lots officiels

| Décision | État | Source |
| --- | --- | --- |
| `project` = chantier global ; `project_request` = **lot**, unité publiable, offrable et attribuable. Ne pas fusionner ces concepts. | Permanent | BUSINESS_RULES §1 |
| Au moins **un lot réel** avant revue ; pas de lot implicite/virtuel « Projet complet ». | Livré | D-025, BUSINESS_RULES §12 |
| Workflow : brouillon → soumission → **revue D.A.O.** → approuvé/rejeté ; une version rejetée reste historique, correction = nouvelle version. Publication sur les snapshots approuvés. | Livré | BUSINESS_RULES §4–6 |
| Modes de publication : publique, ciblée, sur invitation ; révocation immédiate. | Livré | BUSINESS_RULES §18 |
| Budgets **indicatifs** ; un écart budget global / somme des lots avertit sans bloquer. | Livré | BUSINESS_RULES §13 |
| **Sous-lots officiels du Client** (`request_sub_lots` + versions) créés **avant publication** ; chaque remplacement crée une nouvelle version de lot ; l'Artisan ne les modifie pas. Dates prévues du lot facultatives. | Livré | PR #418/#421, migration `20261025100000_client_official_sub_lot_api` |
| **Usage et échelle du chantier** (#619 S2, 13/12/2026) : trois réglages sans mode, nature (`project_type`), **usage** (11 valeurs : logement individuel/collectif, santé, enseignement, industrie, commerce, bureaux, logistique, hôtellerie, infrastructure, autre) et **échelle** (petite intervention, logement, bâtiment, programme multi-bâtiments), plus « non précisé » (valeur de l'existant). Codes stables en ajout seulement, contrat unique `dao-backend/src/project-profile/contract.ts` partagé avec les gabarits (#614/S4), contrôlé en base par CHECK. Colonnes sur projets, versions, publications et brouillons d'assistant ; modifiable en brouillon (`set_project_profile_v1`), figé dans la version soumise et la publication. Ni présélection d'ouvrage, ni quantité/prix/durée, ni masquage de fonction, ni changement de droit. Saisie à la création, dans l'assistant ; la reprise du simulateur recopie un profil logement déduit des réponses. | Livré (PR S2) | #619 |
| **Boîte Décisions du chantier** (#619 C3, 13/12/2026) : `project_decisions_v1(p_project_id, p_limit)` agrège en lecture seule ce qui attend une décision (modifications de périmètre, métrés soumis, situations de travaux, réserves). Aucune table ni effet juridique ou financier ; chaque ligne n'est visible que si l'appelant voit déjà l'objet source, et `mine` reprend la règle de la commande source (le compteur du badge = `mineCount`). Incidences prix (#657) et offres directes à brancher ensuite. | #619 C3 | Acté |

## 3. Offres (devis)

| Décision | État | Source |
| --- | --- | --- |
| Une offre peut couvrir plusieurs lots ; **package indivisible** possible (tout ou rien). | Livré | BUSINESS_RULES §2, D-040 |
| Devis structuré par lignes de prix (arrondi au millime) ; offre soumise **immuable**, modification = nouvelle version. | Livré | migration `bid_quotes_v1`, #367 |
| Export **PDF du devis** privé, jamais présenté comme attribution, contrat, signature ou paiement. | Livré | [product/quote-pdf.md](product/quote-pdf.md), #367 |
| **Sous-lots techniques proposés par l'Artisan** dans son offre (`bid_sub_lots` + liens FS) : facultatifs, référencent les sous-lots officiels sans les modifier, somme des budgets ≤ prix proposé, aucun award par sous-lot. | Livré | #325, migration `bid_sub_lots` |
| Questions techniques (RFI) pendant la consultation, avec accès aux documents en attente contrôlé. | Livré | migrations `technical_rfi`, `rfi_pending_document_access` |
| **Négociation par lot** : contre-proposition de montant opt-in ; les `bid_items` soumis ne sont jamais réécrits ; seul le montant convenu de l'award reflète une proposition acceptée. | Livré | #406 (#175), migration `bid_counter_proposals` |
| Notifications : Client notifié à la soumission d'une offre ; résultats et décisions notifiés par lot. | Livré | #403, #404 |

## 4. Attribution

| Décision | État | Source |
| --- | --- | --- |
| Attribution **atomique par lot** via RPC serveur (`award_bid_item_atomic`) ; **un seul award actif par lot** (`one_active_award_per_request`). | Livré | [product/post-award-state.md](product/post-award-state.md) |
| Un Artisan peut gagner plusieurs lots d'un chantier ; plusieurs Artisans sur un même chantier ; lots suivis en parallèle (ouverts, en négociation, en exécution, en réception). | Livré | #381, #408 |
| Lot attribué fermé aux nouvelles offres ; concurrents « Non retenus » (`not_selected`), jamais « rejetés ». | Livré | D-040, #44 |
| Annulation motivée et auditée, réouverture du lot, réattribution par nouvelles identités ; bloquée si un contrat existe. | Livré | D-040 |
| L'award **ne fait pas** de l'Artisan un membre du chantier : ses droits sont **par lot gagné actif**. | Livré | [product/contractor-multilot-dossier-381.md](product/contractor-multilot-dossier-381.md) |
| Vue de regroupement chantier × Artisan en **lecture** seule. | Livré | #381 |

## 5. Conditions précontractuelles et échéances (paiements)

| Décision | État | Source |
| --- | --- | --- |
| **Accord Client–Artisan facultatif** après attribution, avant contrat : versions immuables hachées, contre-propositions, acceptation des deux parties sur la même version. Non engageant (`non_engaging=true`, `legal_effect_enabled=false`, `contract_signed=false`). | Livré | D-045, [#345](https://github.com/Khaey/Dao/issues/345), [product/precontract-agreement-v1.md](product/precontract-agreement-v1.md) |
| Modes d'échéancier : `none, daily, weekly, monthly, milestone, sub_lot, lot_end, project_end` ; somme des échéances chiffrées = prix attribué. | Livré | #345, #408 |
| **Suivi informatif des échéances** (A3) : Artisan déclare « à présenter », Client vérifie/conteste/autorise ; `informational_only`, `money_moved=false`, `payment_recorded=false`, `debt_created=false`. Ordre d'événements déterministe. | Livré | [product/precontract-installment-tracking-v1.md](product/precontract-installment-tracking-v1.md), #377, #397 |
| **Rattachement d'une échéance** à un lot/sous-lot/jalon/période via un avenant versionné accepté (`native_installment_scope_*`) ; ne change jamais l'état de paiement. | Livré | #409 N4 |
| Statut de paiement global du chantier (`payment_status`) **déclaratif** ; aucun séquestre, ledger ou paiement réel. Jalon, tranche, financement et décaissement restent des concepts séparés (futur ledger en partie double). | Livré / Hors GO | BUSINESS_RULES §15, §21 |

## 6. Contrats

| Décision | État | Source |
| --- | --- | --- |
| **1 contrat technique = 1 award** (plusieurs lots du même Artisan possibles) ; tripartite Client / Artisan / D.A.O. (LogicLab Tunisie) ; versions canoniques hachées SHA-256, append-only. | Livré | D1–D10 [#61](https://github.com/Khaey/Dao/issues/61), [#125](https://github.com/Khaey/Dao/issues/125), [product/contract-v1-design.md](product/contract-v1-design.md) |
| Contrat **OFF par défaut**, activé par le Client propriétaire par chantier avant la première attribution ; si ON, brouillon non engageant préparé dans la transaction de l'award. Représentant D.A.O. explicitement désigné, jamais déduit. | Livré | D-046, #390, #391 |
| Validation D.A.O. uniquement jusqu'à `ready` ; avenants simples non engageants ; consultation privée. | Livré | #174, #178, D-042 |
| **Signature électronique** : checklist en lecture seule (E1) uniquement ; fournisseur, preuves et revue juridique tunisienne non acquis. Aucun état `signed`. | Hors GO | [#383](https://github.com/Khaey/Dao/issues/383), [product/contract-electronic-signature-v1.md](product/contract-electronic-signature-v1.md) |

## 7. Planning (dates, dépendances, Gantt)

| Décision | État | Source |
| --- | --- | --- |
| Hiérarchie : **Projet → Lot → Sous-lot (retenu ou officiel, facultatif) → Activité d'exécution (facultative, post-award)**. Seuls les sous-lots de l'offre retenue deviennent base de travail ; `bid_sub_lots` restent immuables. | Livré | [#408 spec](https://github.com/Khaey/Dao/issues/408#issuecomment-6388003011), #409 |
| Activités d'exécution post-award versionnées, propositions acceptées par les parties (`native_execution_activit*`). | Livré | #409 N2, #410, #416 |
| Dates par provenance : devis proposé, **baseline convenue** (accord), prévision révisable, réel ; une prévision ne réécrit jamais une date acceptée. Activité sans date visible au Tableau, absente du Gantt. | Livré | #408 §7 |
| Dépendances **Fin→Début, latence 0** en V1 ; graphe acyclique validé serveur ; liens inter-lots confirmés par le Client ; CPM natif (chemin critique, prévision, retard) sans OCE. Liens mixtes lot↔activité ne dégradent pas le forecast. | Livré | #413/#415/#422/#427, #433 |
| **Une seule entrée « Suivi du chantier »** (`/app/native-execution/[id]`) : sections Lots et planning (Tableau/Gantt, dates, sous-lots, dépendances, jalons, contrôles, situations), Carnet de chantier (avancement, interventions), Documents, Conditions ; chaque section n'apparaît que si les droits serveur répondent. `/app/execution/[id]` redirige vers le Carnet. Le planning global/OCE est replié comme option dans l'onglet « Suivi du chantier » de la fiche. Aucun module supprimé. | Livré (phase 2 UX) | [#387](https://github.com/Khaey/Dao/issues/387) |
| Tableau et Gantt lisent **une seule source** ; Gantt de lecture accessible depuis « Mes chantiers ». | Livré | #414, #420, #427 |
| Au Tableau, la **référence d'un lot reste les dates convenues** (puis plan enregistré, puis devis) ; les dates **constatées** au carnet s'affichent dessous avec l'écart de démarrage, jamais à la place (décision propriétaire 03/11/2026). Aucun effet juridique ou financier. | Livré | [#175](https://github.com/Khaey/Dao/issues/175) |
| Planning global OCE (`project_plan_*`) : historique/comparaison, jamais affiché comme calcul natif. | Livré | #325, #408 audit |
| **Aucun appel OCE quand l'intégration est éteinte** : le bloc « Planning global » replié ne charge rien avant ouverture ; `GET /api/oce/status` (un booléen, sans donnée) décide d'afficher le chemin critique et les dates OCE par lot ; sinon seul le graphe de dépendances D.A.O. reste, sans badge ni relance OCE, et les plannings par lot ne sont demandés qu'après lecture autorisée du planning du projet (plus de 403 répétés en console). Notifications d'assistance Gestionnaire : mise à jour automatique silencieuse (30 s, retour sur l'onglet, lecture d'un fil), plus de bouton « Actualiser ». | Livré | fil « Fluidifier l'expérience Gestionnaire et notifications » (14/11/2026) |
| **Carnet de chantier en lecture seule pour le Gestionnaire affecté** : staff actif affecté (`review_assignments`, même règle que le suivi natif P13) lit avancement, interventions, jalons et observations des lots attribués actifs d'un chantier confirmé ; aucune écriture ni observation, justificatifs privés réservés aux membres du chantier. Staff ou Admin non affecté, concurrent et tiers restent refusés : le bloc se masque au lieu d'afficher une erreur, et aucun message technique en anglais n'est montré. | Livré | fil « Corriger le carnet de chantier indisponible » (15/11/2026) |

## 8. Exécution, métrés et avancement

| Décision | État | Source |
| --- | --- | --- |
| Carnet d'exécution **par award item actif** : avancement 0–100 motivé, interventions, jalons, **quantités/métrés** déclarés par l'Artisan ; Client prend connaissance ou conteste. Append-only, horodaté serveur. | Livré | P2.3 [#289](https://github.com/Khaey/Dao/issues/289), [site-execution-design.md](site-execution-design.md) |
| Justificatifs = références vers des `documents` approuvés partagés au chantier ; un document `owner_only` n'est jamais exposé. | Livré | #289 |
| **100 % déclaré, jalon terminé ou prise de connaissance ≠ réception, paiement ou modification du contrat.** | Permanent | #289, #408, #425 |
| `project_stage` global déclaratif distinct du carnet par lot. | Livré | BUSINESS_RULES §21, §24 |
| **Situations de travaux techniques (P12)** : quantités par période et par Artisan, lignes multi-lots du même Artisan ; Artisan crée / modifie / soumet / retire, Client démarre la revue, demande une correction, **valide techniquement** (0 admis) ou conteste ; Gestionnaire affecté ne fait que suggérer. Quantités en milli-unités physiques (≠ millimes TND). Aucune facture, dette ni paiement. Panneau « Situations de travaux » du suivi natif. Une intervention du carnet **ne crée pas** de situation ; l’Artisan peut rattacher explicitement à une ligne ses interventions de la période (même lot et unité, quantité = somme exacte, revérifiée par le serveur) et ses justificatifs approuvés partagés. | Livré (backend #443, UI P14) | [#440](https://github.com/Khaey/Dao/issues/440), [#455](https://github.com/Khaey/Dao/issues/455) |

## 9. Réception technique et réserves (P11)

| Décision | État | Source |
| --- | --- | --- |
| Inspections et **réserves techniques par lot attribué actif** (`site_technical_inspections`, `site_technical_reserves`, événements et preuves privées) ; indépendantes du contrat ON/OFF ; historique append-only, concurrence optimiste, pagination. | Livré (backend #434, UI en cours #438) | [#425](https://github.com/Khaey/Dao/issues/425) |
| Lecture des contrôles et réserves par l'**Artisan attributaire actif** sans participation `project_members` (les attributions de la place de marché n'en créent pas) : même règle que le suivi natif (`site_contractor_award_item`), participation révoquée toujours refusée. | Livré | [#516](https://github.com/Khaey/Dao/issues/516) |
| États de réserve : `open`, `correction_declared`, `recheck_requested`, `resolved_confirmed`, `reopened`, `withdrawn`. Client signale → Artisan corrige avec preuve → Client confirme ou rouvre. Aucun silence ne vaut accord. | Livré | #425 |
| **Réception technique ≠ réception juridique** : pas de PV juridique, transfert de risques, retenue ou départ de garantie, paiement à réception. Garantie V0 = liens informatifs seulement. | Hors GO | #425 |

## 9 bis. Dossier documentaire (P15)

| Décision | État | Source |
| --- | --- | --- |
| Familles de documents **versionnées** (V1, V2…) au-dessus des fichiers privés existants ; une seule version courante, les autres « Remplacé » ; révisions et historique append-only ; documents existants ni requalifiés ni partagés. | Livré | [#456](https://github.com/Khaey/Dao/issues/456), [product/document-dossier-v2.md](product/document-dossier-v2.md) |
| Partage **par lot** : visibilité `lots` = Client + titulaire **actif** de chaque lot rattaché (award actif ou membre affecté) ; filtrage serveur ; révocation/suspension immédiate. | Livré | #456 |
| **Contrôle du fichier** (quarantaine → validé/refusé) par le Gestionnaire affecté ou l'Admin uniquement ; aucune auto-approbation. | Livré | #456 |
| **Revue documentaire technique** (À consulter, En revue, Observations émises, Revu techniquement, Remplacé) par le Client ou le Gestionnaire affecté, jamais l'auteur ; une nouvelle version ne réutilise jamais un visa ancien ; **aucun effet juridique, contractuel ou financier**. | Livré | #456 |
| Plans **DWG** acceptés pour les documents de chantier uniquement (devis, RFI, profils inchangés) : stockage privé, téléchargement par URL signée en pièce jointe, **aucun aperçu ni interprétation du contenu** ; plafond = `uploads.max_file_mb` (1–20 Mo), au-delà de 20 Mo non autorisé sans étude stockage/transport. | En PR | [#464](https://github.com/Khaey/Dao/issues/464) |

## 10. Paramètres (Settings)

| Décision | État | Source |
| --- | --- | --- |
| Trois portées distinctes : plateforme (Admin), chantier, utilisateur (préférences personnelles existantes #165 réutilisées). | Cadré | [#387](https://github.com/Khaey/Dao/issues/387), [#165](https://github.com/Khaey/Dao/issues/165) |
| Catalogue **typé en code** (`dao-backend/src/settings/catalog.ts`) avec miroir SQL généré ; familles : capacité, valeur bornée, référentiel, choix fédéré. Le moteur **ne peut que restreindre**, jamais accorder un droit refusé par JWT/RLS. | Livré (S1 #428) | [product/settings-engine.md](product/settings-engine.md) |
| Non paramétrables : RLS, suspension, signature, devise TND/millimes, fiscalité, secrets. | Permanent | #423 S0 |
| Première tranche de 23 réglages ; 92 modules futurs `implemented=false` invisibles. | Cadré | [#423 recoupement](https://github.com/Khaey/Dao/issues/423#issuecomment-6392555206) |
| **Arbitrages A1–A10 validés** (25/10) : « supprimer » = restreindre les nouvelles actions (l'existant reste lisible et terminable) ; effet prospectif ; bornes (soumission 7–90 j/30, invitation 1–30 j/7, rappel 1–72 h/24, messages 5–60/min/20, avis 0–90 j/30) ; exception positive Admin seul avec motif et échéance ; restrictions Gestionnaire ≤ 90 j ; Gestionnaire seulement par **mandat explicite** en S4, `dao_reviewer` seul n'a aucun droit Settings ; segments reportés ; message neutre à l'utilisateur. | Validé | [#426](https://github.com/Khaey/Dao/issues/426), [spécification S0](https://github.com/Khaey/Dao/issues/423#issuecomment-6392554996) |
| Ordre S1 → S2 (Admin) / S3 (gating Client/Artisan) → S4 (mandats Gestionnaire). **S5 non autorisé** ; pas d'activation OCE/BIM/HSE/Achats par toggle. | En cours (#435, #437) | [#423](https://github.com/Khaey/Dao/issues/423), #436 |
| Plafond de téléversement : 20 Mo dans le code vs 50 MiB dans `config.toml` ; à aligner dans un correctif séparé après vérification, sans hausse aveugle. | Cadré | A6, #436 |
| **Référentiel métiers** (#465) : table `trades` unique ; référentiel initial élargi (clés `trade_*`) ; l'Admin ajoute/renomme (id et code conservés, motif, journal `setting_events`) et active/désactive ; Client/Artisan peuvent **proposer** un métier absent (texte privé, 5/jour), jamais publié sans décision Admin (rattachement à un métier existant ou création). | En PR | [#465](https://github.com/Khaey/Dao/issues/465) |
| **Modération paramétrable par catégorie** (#463), catalogue v2 : `moderation.portfolio_edit_review` (global, Admin, défaut ON = revue actuelle). OFF : la modification d'une réalisation **déjà publiée** reste en ligne si consentement, vérification, fiche approuvée et compte actif. Jamais paramétrables : nouvelle réalisation, identité publique, données légales/vérification, fichiers/photos, suspension, RLS. Effet prospectif. Les modifications éditoriales et de coordonnées restent publiées sans revue depuis #307. | En PR | [#463](https://github.com/Khaey/Dao/issues/463) |

## 11. Technique, qualité et livraison

| Décision | État | Source |
| --- | --- | --- |
| Correction à la cause racine, pas de hack de test ; ne jamais désactiver/sauter un test pour obtenir du vert. | Permanent | D-003, D-004, D-023 |
| **3 checks obligatoires** : `backend-verify`, `frontend-build`, `Fresh schema, real Supabase integration, and FULL E2E` ; fast lane docs/cosmétique sans contournement ; `deploy-dev` seulement sur push `main` après succès. | Livré | [ci-pr-fast-lanes.md](ci-pr-fast-lanes.md), D-026/D-027 |
| FULL E2E sur pile Supabase **jetable** ; la base DEV partagée n'est jamais réinitialisée ; pas de comptes factices créés en DEV partagé sans autorisation. | Permanent | D-026, #436 |
| Migrations **additives et idempotentes** ; vérifier le ledger DEV avant application ; une migration mergée n'est pas attestée appliquée. | Permanent | #409, #436 |
| Performance : mesurer avant/après ; lints Supabase = pistes à qualifier, pas d'index en masse ; préférer un RPC de projection consolidé à des appels N+1. | Cadré | [#408 perf](https://github.com/Khaey/Dao/issues/408#issuecomment-6388919006), D-028 |
| **Design cible « Chantier net »** (validé le 2026-10-26) : Inter + chiffres tabulaires, encre/sable/teal (argile = marque seulement), trois arrondis `control`/`card`/`panel`, bordures plutôt qu'ombres, statuts via `Badge` de `components/ui.tsx`. Apports B (Admin/Gestionnaire : tableaux denses) et C (Client/Artisan : mobile d'abord). Mise en œuvre écran par écran, un seul parcours. Livré : actions principales en teal (`Button` et boutons codés, `hover:bg-tealdark`; états sélectionnés et avatars restent sombres), menu Admin sombre, barre du haut desktop (`TopBar` : Aide + cloche; pas de recherche globale faute d'API), tableau des publications Admin dense. | En cours (#387 phase 4) | `dao-frontend/tailwind.config.ts`, `components/ui.tsx` |
| **Recette navigateur DEV dans GitHub Actions** (décision d'Ahmed, 03/11/2026) : les fils ne lancent plus Playwright avec mot de passe depuis leur session ; ils déclenchent `dev-recette.yml`, qui lit les comptes de test dans les secrets `DAO_RECETTE_*` et publie rapport + captures en artefact. Aucun mot de passe dans le dépôt ; preuves centrées sur DEV et la CI jetable. | Livré | [e2e-environments.md](e2e-environments.md#recette-dev-dans-github-actions) |
| Pas de modification WireGuard pour du travail applicatif ; opérations VPS via workflows contrôlés. | Permanent | D-018, [ops-control.md](ops-control.md) |

## 12. Assistant BTP (création de chantier)

| Décision | État | Source |
| --- | --- | --- |
| Parcours unique **description libre → proposition immédiate → corrections → création**, au plus **une** question utile ; entrée « Décrire mon projet à l'assistant » sur Nouveau chantier, parcours existants conservés. | Livré | [#543](https://github.com/Khaey/Dao/issues/543), décision PILOT 14 |
| Owners séparés : **référentiel = DEV 5 (#541)**, puis **administration du référentiel = Coordinateur Mission 2 (#547)** ; **assistant = Coordinateur Mission 1 (#543)**. Interface = contrat v1 [assistant-btp.md](product/assistant-btp.md) ; l'assistant lit le catalogue publié `TN-2026.1` (#542) via un adaptateur, affiché « en cours de constitution ». | Livré | #541, #543 |
| L'assistant ne propose **que des éléments du référentiel** (ids canoniques) ; aucun prix, quantité, durée, conformité ou constructibilité inventés ; unités affichées seulement pour préparer les métrés. Choix du client prioritaires et conservés à chaque correction. | Livré | #543 |
| Moteur **par règles déterministes**, annoncé comme tel (« sans IA générative ») ; brancher un LLM exige une décision du propriétaire (fournisseur, coût, hébergement des clés via #515). | Remplacé par #620 | #543 |
| **IA facultative paramétrable** (décision du propriétaire, 12/12/2026) : réglage Admin `assistant.ai_model` (« Règles & délais » → Assistant BTP) = `rules`, `claude-haiku-5-5` (**défaut, le moins cher**) ou `claude-sonnet-5-5`, effet immédiat et historisé. Clé Anthropic saisie dans **Intégrations & API** (catégorie « Intelligence artificielle », connecteur `anthropic_claude`, sandbox/DEV), conservée dans Supabase Vault et lue **côté serveur uniquement** (`assistant_ai_runtime_v1`, service_role). L'IA ne fait que **repérer** des ids du référentiel publié et le type de projet (effort `low`, sortie JSON stricte, aucun outil) ; le moteur à règles construit la proposition, une exclusion l'emporte, les choix du Client priment. E-mails, téléphones et liens retirés avant l'appel. Sans clé, réglage `rules` ou erreur : **repli silencieux sur les règles**. Mode tracé `engine.mode = llm_validated` et modèle dans le brouillon. | Livré | [#620](https://github.com/Khaey/Dao/issues/620) |
| Brouillon Client persistant et repris, révisions **append-only**, création **atomique et idempotente** (chantier brouillon + lots + sous-lots officiels, budgets nuls), liens `project_assistant_scope_links` vers le référentiel pour les phases métrés/estimation. | Livré | #543 |

## 12 bis. Référentiel BTP — administration (#547)

| Décision | État | Source |
| --- | --- | --- |
| **Une seule entrée « Référentiel »** dans le menu Admin (groupe Gouvernance), page `/app/dao/referential` à six onglets : Métiers, Lots & sous-lots, Ouvrages, Unités & métrés, Règles & dépendances, Versions. L'ancien onglet « Référentiels » de Paramètres est supprimé ; `/app/dao/settings?tab=catalog` (et `#catalog`, `metiers`, `referentiels`) redirige vers l'onglet Métiers. | Livré | [#547](https://github.com/Khaey/Dao/issues/547), décision PILOT 14 |
| Gestion des métiers **déplacée sans duplication** (`components/referential/TradesPanel.tsx`, mêmes RPC `admin_save_trade`/`admin_set_trade_active`/propositions, même journal `setting_events`). Les métiers et les unités sont transversaux (non versionnés). | Livré | #547, #465 |
| Une version publiée n'est **jamais modifiée** : l'Admin prépare un **brouillon** (copie intégrale de la version publiée, **mêmes ids canoniques**), le modifie avec motif, le valide côté serveur puis le **publie atomiquement** (l'ancienne passe `retired`, ses lignes sont conservées). Un seul brouillon et une seule version publiée par pays. Codes canoniques définitifs, jamais réutilisés. Garde-fous par triggers en base (`btp_guard_version_rows`, `btp_guard_versions`) et journal append-only `dao_private.btp_catalog_events`. | Livré | #547 |
| Périmètre éditable : lots, sous-lots et ouvrages (libellé, description, pertinence, types de chantier, source, activation, ajout ; ouvrage : unité, synonymes, note de métré ; lot : métier) ; règles (sévérité, explication, activation — condition/effet non éditables à l'écran) ; dépendances (ajout sans cycle, modification, retrait) ; modèles de métré (activation seulement). Pas de déplacement d'un élément sous un autre parent. Aucun prix, quantité, durée ni réglementation créés. | Livré | #547 |
| Droits : **Admin D.A.O. seul** (`settings_require_admin`) ; `catalog.trades.active` reste `delegable=false`, donc aucun Gestionnaire, Client ou Artisan n'administre le référentiel. Une délégation Gestionnaire exigerait une nouvelle décision. | Livré | #547 |
| Contrat de l'assistant préservé : `btp_catalog_snapshot` garde la même forme, filtre explicitement la version publiée et les éléments actifs ; un élément désactivé disparaît du catalogue publié (ids d'un brouillon assistant devenus inconnus refusés comme avant). | Livré | #547, #543 |

## 12 ter. Base de prix et estimation budgétaire (#551)

| Décision | État | Source |
| --- | --- | --- |
| Modèle de **tarifs sourcés** propre à #551 (`btp_price_*`) relié aux ids canoniques du référentiel ; les tables vides `btp_price_books`/`btp_work_prices` de #541 ne sont pas utilisées. Aucun prix livré : sans source réelle vérifiée, l'estimation est « indisponible ». | Livré | [#551](https://github.com/Khaey/Dao/issues/551), [btp-estimates.md](product/btp-estimates.md) |
| Prix observé (barème vérifié), hypothèse privée du chantier et prix d'offre **jamais mélangés** : les offres ne sont pas lues ; les hypothèses privées exigent un choix explicite et ne sont jamais « vérifiées ». | Livré | #551 |
| Un tarif observé n'est utilisable qu'après **vérification par un Admin différent de son auteur** ; révisions et événements append-only ; données de test `fictitious_test` utilisables seulement en mode simulation. | Livré | #551 |
| Moteur déterministe en base (`estimate-rules-v1`), revérifié en TypeScript : unité identique, période valide, TND sans conversion, gouvernorat > national, TVA seulement explicite, arrondi au millime ; état `complete / partial / unavailable`, jamais de total complet trompeur. | Livré | #551 |
| Estimation **non contractuelle** ; « retenir comme référence » fige une révision sans effet juridique ou financier ; un recalcul ne la modifie jamais. Accès Client propriétaire, Gestionnaire affecté, Admin ; jamais un Artisan. | Livré | #551 |
| Quantités : métré validé #548 (lu par contrat) ou quantité déclarée signalée non validée ; aucun second moteur de métrés. | Livré (raccordement réel après #550) | #548, #551 |

## 12 quater. Parcours métrés et estimation (#560)

| Décision | État | Source |
| --- | --- | --- |
| Entrée unique **« Quantités & estimation »** sur la fiche chantier : « Saisir les métrés » (`/app/projects/<id>/metres`) puis « Ouvrir le budget prévisionnel » (`/estimate`, inchangé). Pas de nouveau menu global, pas de second assistant ni référentiel. | Livré | [#560](https://github.com/Khaey/Dao/issues/560) |
| L'écran ne calcule rien : formulaires **générés depuis le modèle de métré publié** (`required`/`properties`, titre si publié), calcul, révisions et droits par l'API #548, budget par l'aperçu #551 (mode référence). Module de présentation pur `dao-backend/src/btp-takeoff-ui/presentation.ts`, testé contre le moteur #548. Aucune migration. | Livré | #560, #548, #551 |
| Dimension vide = **manquante** (révision « données insuffisantes », question ciblée) ; dimension commencée sans valeur, unité compatible, provenance ou référence = erreur à corriger. Aucune valeur par défaut, aucune perte, aucune quantité générée. Provenances : mesure manuelle, plan/document, relevé, référence BIM (non lue). | Livré | #560 |
| **Validation sans Gestionnaire affecté** (règle par défaut ; #556 §5.1 tranchée : paramétrable, voir ligne suivante) : option la plus prudente, sans nouvelle autorisation. Le Client calcule et soumet ; l'état reste « en attente de validation technique » ; seuls un Gestionnaire affecté (`review_assignments`) ou un Admin D.A.O. valident, selon `manages_project` existant. L'écran est **plus strict que la base** : le Client propriétaire ne valide jamais son propre métré, même s'il est aussi staff. Le budget n'utilise que les métrés validés. | Livré (en attente d'arbitrage) | #560, #556 |
| **Validation des métrés paramétrable** (décision d'Ahmed, #556 §5.1, 05/11/2026) : réglage Settings `takeoffs.client_validation` (Paramètres D.A.O. → Fonctions → « Métrés et estimation »). **Défaut désactivé = règle actuelle** (Gestionnaire affecté ou Admin). Activé pour la plateforme, ou ouvert par exception sur un chantier (avec échéance), le **Client propriétaire** peut aussi valider les métrés soumis de son chantier. Contrôle **côté base** dans `btp_takeoff_command_v1` (réglage résolu au moment de la validation), motif et historique Settings obligatoires, chaque événement `validated` enregistre sa base (`validation_basis` = `manager` | `client_setting`, null avant #556). Effet prospectif : aucun métré validé n'est réécrit. | Livré | #556, migration `20261105000000_btp_takeoff_client_validation_setting` |
| Accès à l'écran calé sur les droits réels de l'estimation (Client propriétaire, Gestionnaire affecté, Admin) ; Artisan et staff non affecté voient « Accès réservé ». Écart signalé à DEV 5 : la lecture brute `GET /api/btp/takeoffs` suit `can_view_project` (membres du chantier et tout le staff), plus large que l'estimation. | Livré / signalé | #560, #548 |

## 12 quinquies. Parcours chantier cohérent multi-rôles (#568)

| Décision | État | Source |
| --- | --- | --- |
| **Projection partagée** de la situation et de la prochaine action : module pur `dao-backend/src/project-journey/presentation.ts` (testé). Il lit les états existants (projet, dernière version, lots publiés, attributions actives **par lot**, avancement) et ne crée **aucun statut stocké** ni migration. Un chantier publié ne s'affiche plus jamais « Prêt à publier » ; l'attribution n'est affirmée que si elle est lue. | Livré | [#568](https://github.com/Khaey/Dao/issues/568) |
| **Prochaine action honnête par rôle** : le Client n'est jamais invité à « préparer la publication » (seul le staff publie : `dao_private.publish_project`) ; le staff non affecté voit l'action en lecture seule ; un participant non Client reçoit une explication, jamais une action qu'il ne possède pas. | Livré | #568 |
| **Back-office Chantiers et dossier staff** : situation réelle des chantiers publiés (« Publié », « 1 lot sur 2 attribué », « Tous les lots attribués », « Travaux en cours ») lue avec les droits RLS staff existants ; filtres « Publié » et « Publication clôturée » ajoutés ; « Préparer une publication » seulement s'il reste des lots approuvés ni publiés ni attribués. Lecture en échec : aucune attribution affichée, CTA masqué. | Livré | #568 |
| Libellé unique d'attribution partielle (« 1 lot sur 2 attribué ») partagé par « Mes chantiers », tableau de bord Client, fiche chantier et back-office. | Livré | #568 |

## 12 sexies. Ouvrages du chantier et parcours Client (#577)

| Décision | État | Source |
| --- | --- | --- |
| **Source commune versionnée** `project_work_items` : une occurrence = un ouvrage dans un lot réel du chantier (sous-lot officiel facultatif), UUID stable, ouvrage du référentiel (`catalog_version_id` + `work_id`, version figée) ou libellé hors référentiel (jamais chiffré), origine `assistant / manual / import`, statut « à confirmer » possible. **Pas d'unicité (chantier, ouvrage)** : le même ouvrage peut figurer dans deux lots. Retrait tracé (jamais supprimé), événements append-only `project_work_item_events`. Tables RPC-only ; API JWT `GET/POST /api/projects/work-items`. | Livré | [#577](https://github.com/Khaey/Dao/issues/577) |
| **Droits** : seul le Client propriétaire modifie ; lecture Client propriétaire, Gestionnaire affecté, Admin (`btp_estimate_access`) ; jamais un Artisan ni un tiers. Modifiable seulement comme les sous-lots officiels : chantier et version en brouillon, lot ouvert, jamais publié, non attribué ; sinon refus `work_items_locked:<raison>`. | Livré | #577 |
| **Publication** : les ouvrages font partie de la version publiée du lot (`publication_requests.works_scope`, instantané immuable : intitulé, unité, sous-lot, « à confirmer », hors référentiel). **Dimensions, métrés et estimation restent privés.** | Livré (décision tranchée avec le fil référentiel/métrés) | #577 |
| **Métrés** rattachés à l'occurrence (`btp_takeoffs.project_work_item_id`, obligatoire pour un nouveau métré) ; plusieurs métrés par occurrence (unicité occurrence + périmètre). Métrés antérieurs : rattachés seulement si une seule occurrence correspond, sinon « à rattacher » (journal `project_work_item_migration_log`) et rattachement manuel. Lecture des métrés alignée sur l'estimation (plus `can_view_project`). | Livré | #577, #548 |
| **Revue contractuelle #578 intégrée** : le choix des ouvrages consomme le contrat de consultation guidée (`GET /api/btp/catalog/guided`, `buildGuidedCatalog` attesté côté serveur + `suggestGuidedWorks` côté écran) : version, chemin, unité, modèles, règles et limites visibles (pertinence à confirmer, sans modèle, étude ou confirmation professionnelle). Le même ouvrage peut être ajouté plusieurs fois **dans le même lot ou sous-lot** (une occurrence par pièce). « Dimensions » n'apparaît que si un modèle actif existe dans la **version exacte** de l'occurrence et qu'elle est publiée ; sinon « modèle historique indisponible », garde serveur sur `btp_takeoffs` (aucun remapping vers une autre version). | Livré | #577, #578 |
| **Métrés après attribution** (décision du propriétaire, 07/11/2026) : les ouvrages d'un lot publié sont figés et les **métrés prévisionnels ne changent plus après attribution** (création, recalcul, soumission, validation refusés par la base, `takeoff_frozen_after_award` ; le rattachement d'un ancien métré reste permis). Les quantités mesurées sur le chantier se saisissent dans les **métrés d'exécution** du suivi (ligne suivante), distincts des situations de travaux. Un nouvel ouvrage après attribution passe par une **modification de périmètre validée**, jamais par un ouvrage privé qui contourne le contrat. | Livré (garde + écran) | #577 |
| **Métrés d'exécution** (décision du propriétaire, 07/11/2026) : section « Métrés d'exécution » du Suivi du chantier. Même moteur déterministe que le prévisionnel (dimensions avec provenance, révisions immuables, soumission et validation tracées), `btp_takeoffs.kind = 'execution'` immuable, point d'entrée `btp_execution_takeoff_command_v1`. Uniquement sur une occurrence d'un **lot attribué** ; jamais lus par l'estimation ni le budget prévisionnel ; aucune facture, situation ni paiement. Un lot est reconnu attribué par l'indicateur `awarded` du lot (attribution active), jamais par le motif de verrou, qui vaut `project_not_draft` dès que le chantier sort de préparation. Un chantier attribué avant les ouvrages par lot n'a pas d'occurrence : rien à mesurer tant qu'une modification de périmètre validée (#587) n'a pas été acceptée. | Livré | #577 |
| **Modification de périmètre validée** (décision du propriétaire, 07/11/2026) : section « Modifications de périmètre » du Suivi du chantier. Le Client propriétaire **ou** l'Artisan titulaire propose un ou plusieurs ouvrages (référentiel publié ou hors référentiel, sous-lot facultatif, motif obligatoire) ; **l'autre partie** accepte ou refuse (motif) ; l'auteur peut retirer. Une seule proposition en attente par lot attribué. L'acceptation crée une **nouvelle version append-only du périmètre du lot attribué** (`lot_scope_versions` : v1 = `works_scope` publié de la version offerte, vN+1 = vN + ouvrages acceptés) et des occurrences `origin = 'scope_change'` mesurables en **métrés d'exécution**. La version publiée, `project_request_versions` et l'attribution restent inchangées. Gestionnaire affecté et Admin en lecture seule ; un concurrent ne voit rien. **Aucun montant** (`price_effect = 'none'`) : ni prix attribué, ni contrat, ni paiement modifiés ; **décision du propriétaire (07/11/2026) : périmètre seul, sans prix** — ni montant indicatif, ni avenant contractuel. Tables RPC-only, API JWT `GET/POST /api/projects/scope-changes`. | Livré (sans prix, décision du 07/11) | [#587](https://github.com/Khaey/Dao/issues/587) |
| **Incidence prix d'une modification de périmètre** (décision du propriétaire, 10/12/2026, complète celle du 07/11 « périmètre seul ») : sur une modification de périmètre en attente ou acceptée, une partie au lot propose une incidence prix **facultative** (plus-value ou moins-value, montant entier en millimes), l'autre partie l'accepte, la refuse (motif), la contre-propose ou l'auteur la retire. Montant **proposé** et montant **accepté** distincts (le second est une copie figée du premier), décision du prix séparée de celle du périmètre ; le prix accepté ne compte (`price.counted`) que si le périmètre est accepté. Historique append-only `lot_scope_change_price_events`, RPC `lot_scope_change_price_command_v1` (actions `price_*`, même API `POST /api/projects/scope-changes`) ; la lecture `lot_scope_changes_snapshot_v1` gagne la clé additive `price`. **Purement informatif** : `price_effect` reste `none`, aucun changement du montant attribué, du contrat, de l'échéancier, d'un paiement ou d'une facture. Lu par le budget consolidé (C6). | En cours | [#619](https://github.com/Khaey/Dao/issues/619) C7 |
| **Budget consolidé** (#619 C6) : lecture agrégée `project_budget_v1` (API `GET /api/projects/budget`, composant `ProjectBudget` : StatCard + DataTable). Prévu = dernière estimation privée (#551, approuvée sinon calculée, fourchette TTC), attribué = montants des offres attribuées, modifications nettes acceptées = prix accepté (C7) sur périmètre accepté, attribué révisé = attribué + modifications, situations = comptage par statut (quantités seulement, aucun montant), couverture de l'estimation par lot (ouvrages actifs dont l'ouvrage canonique est chiffré). Accessible avant attribution ; réservé au Client propriétaire et au gestionnaire affecté (l'estimation est privée ; un Artisan ou un concurrent ne voit rien). Aucune écriture ni effet contractuel, financier ou d'échéancier. | En cours | [#619](https://github.com/Khaey/Dao/issues/619) C6 |
| **Estimation** (`estimate-rules-v2`) : une ligne par occurrence (ou par métré validé), regroupée par **lot réel** puis sous-lot officiel avec sous-totaux en montants seulement ; jamais de somme d'unités différentes ; un ouvrage sans métré validé ou hors référentiel reste « manquant », aucun prix inventé. | Livré | #577, #551 |
| **Assistant** : la création transcrit atomiquement les ouvrages retenus en occurrences (idempotent, sans doublon au rejeu) ; reprise idempotente des chantiers déjà créés par l'assistant. Entrée guidée : type de lieu, nature des travaux, surface facultative (information, jamais une quantité), une question à la fois avec « Passer » / « Je ne sais pas », ou « Décrire directement ». | Livré | #577, #543 |
| **Deux entrées explicites** sur « Nouveau chantier » : « Avec l'assistant » et « Créer manuellement » (toujours disponible). Capacité Settings `client.project_assistant` (défaut activée, global/rôle/compte) : masque l'entrée et la base refuse un nouveau brouillon d'assistant. | Livré | #577, #423 |
| **Commandes groupées sur les ouvrages (#619 E2)** : `project_work_item_bulk_v1` (`add_many`, `move_many`, `remove_many`, `duplicate`, 1 à 500 lignes) au-dessus de la commande unitaire conservée. Tout ou rien, rejouable par clé d'idempotence (même table de reçus), mêmes droits et mêmes verrous (Client propriétaire ; jamais publié ni attribué), un événement append-only par ligne ; unités inconnues refusées avant écriture avec le numéro de ligne ; import tracé (`origin='import'`, source `paste`/`csv`). Un déplacement vers un autre lot retire et recrée l'occurrence (identité lot/ouvrage immuable) ; refusé si des métrés existent. Réponse : lignes modifiées et compteurs des lots touchés, jamais l'instantané. 500 lignes ≈ 80–150 ms sur 20 000 ouvrages. | Livré | [#619](https://github.com/Khaey/Dao/issues/619) |
| **Écran « Ouvrages et quantités » (#619 E1)** : `/app/projects/[id]/ouvrages`, tableau groupé par lot (DataTable F1) alimenté par les lectures paginées F2 (`GET /api/projects/work-items?view=summary|page`, curseur opaque, 200 lignes par page), filtres lot/sous-lot/état, recherche serveur, barre de sélection (déplacer, dupliquer, retirer par les commandes groupées E2) et panneau latéral par ouvrage. Onglet « Métrés et budget » = moteur `btp_takeoffs` existant, inchangé ; l'ancienne route `/metres` est conservée jusqu'au branchement de la navigation (C1) et à la mise à jour des recettes, puis elle redirigera. Lots publiés ou attribués : actions désactivées, nouvel ouvrage par modification de périmètre (#587). Aucune règle dupliquée côté écran. | Livré | [#619](https://github.com/Khaey/Dao/issues/619) |
| **Import tableur des ouvrages (#619 E4)** : collage depuis un tableur ou fichier CSV (module pur `work-import/parse`, colonnes Ouvrage, Unité et Sous-lot facultatives, aucune quantité ni prix), aperçu ligne par ligne, tout refusé tant qu'une ligne est invalide (unité ou sous-lot inconnu, 500 lignes maximum), puis envoi par `add_many` avec `origin='import'` et la source (collage ou nom du CSV) tracée dans l'historique. Lien depuis l'onglet Travaux vers l'écran Ouvrages et quantités. | Livré | [#619](https://github.com/Khaey/Dao/issues/619) |
| **Quantité saisie directement (#619 E3)** : pour un ouvrage du référentiel sans métré, la quantité se saisit sans dimensions (valeur + unité de l'ouvrage + référence facultative) par `btp_takeoff_enter_quantity_v1`, qui écrit dans le moteur de métrés existant (`btp_takeoffs`/révisions, provenance « saisie », modèle publié retenu) : mêmes droits, gel après attribution, soumission et validation que les autres métrés. Unité différente, ouvrage libre ou lot attribué : refusés. Aucun prix n'est créé. | Livré | [#619](https://github.com/Khaey/Dao/issues/619) |
| **Sous-lots dans l'arbre (#619 E7)** : création, renommage et ordre en place depuis « Ouvrages et quantités » (`SubLotsQuickEdit`), au-dessus de `replace_client_request_sub_lots_v1` conservée (liste complète + version attendue du lot ; description et budget existants inchangés, un nouveau sous-lot reprend son nom comme périmètre). Retrait et description restent dans l'éditeur du lot ; refus serveur après publication ou attribution. | Livré | [#619](https://github.com/Khaey/Dao/issues/619) |

## 12 septies. Simulateur public sans compte (#601)

| Décision | État | Source |
| --- | --- | --- |
| **Parcours public** `/simulateur` (bouton « Simuler mon projet » de l'accueil, même thème) : clients seulement, construction et rénovation ; une question par écran, réponses au clic avec **photos (pas de pictogrammes)** ; rapport à l'écran (coût par poste et gamme standard/confort/premium, complexité, durée par phase, lots, points à vérifier). Coût toujours « estimation indicative, non contractuelle ». | Livré | #601 |
| **Barème du simulateur** distinct de la base de prix par ouvrage (#551) : valeurs par m², par unité, par part du total (points de base) ou par projet, pour le coût et la durée. Chaque valeur cite une source (URL + extrait). **Seules les valeurs vérifiées par un Admin** sont publiées par la façade publique `btp_sim_catalog_v1` (anon, lecture seule) ; révisions et événements append-only, aucune suppression (retrait tracé). Écran Admin « Barème simulateur » `/app/dao/simulator`. | Livré | #601 |
| **Source des prix** (décision du propriétaire, 09/12/2026) : barème pré-rempli depuis des guides tunisiens publiés (limmobilier.tn 13/11/2025, medina-construction.tn), importé **« à vérifier »** ; rien n'apparaît au public avant le clic « Vérifier » d'Ahmed. Aucune source fiable de durées : elles sont saisies et vérifiées par l'Admin (source « Règles D.A.O. »). Sans valeur vérifiée : « Bientôt disponible », jamais un montant inventé. | Livré | #601 |
| **Données personnelles** : rien n'est écrit en base pendant la simulation (calcul dans le navigateur, revérifié côté serveur). Seule la demande de PDF, avec **consentement explicite** versionné, enregistre nom, prénom, e-mail, téléphone, réponses et empreinte du rapport (`dao_private.simulator_report_requests`, service_role seulement, limites 3/h par e-mail et 10/h par client). PDF envoyé par e-mail (Resend) ; WhatsApp hors périmètre (payant). | Livré | #601 |
| **Reprise en compte** : après inscription ou connexion, la simulation (navigateur, ou référence du lien e-mail si l'e-mail confirmé du compte est celui de la demande) devient un **brouillon de l'assistant BTP** avec les mêmes ouvrages ; le Client relit puis crée son chantier. | Livré | #601, #543 |

## 12 nonies. Emplacements du chantier — axe « Où » (#619 S1)

- Décision d'Ahmed (10/12/2026) : axe **facultatif**, hiérarchie générique **sans limite de niveaux** (garde technique à 100), invisible pour une petite intervention. Il ne remplace pas les sous-lots : l'emplacement dit *où*, le lot et le sous-lot disent *qui*.
- `project_locations` (chemin matérialisé en tableau d'uuid, index GIN : un sous-arbre = `path @> array[id]`), `project_location_levels` (nom des niveaux renommable par chantier), `project_location_events` (historique **append-only**). Retrait tracé, jamais d'effacement ; un déplacement réécrit le sous-arbre en une transaction.
- `project_work_items.location_id` facultatif, modifiable tant que le lot n'est ni publié ni attribué (même verrou que les ouvrages). À la publication, seuls les **noms** du chemin sont figés dans `works_scope` (clé `location`, absente pour un ouvrage non classé).
- **Aucune extension de droits** (PILOT 14 S1) : lecture de l'arbre = Client propriétaire, gestionnaire affecté, Admin ; écriture de l'arbre = Client propriétaire et gestionnaire affecté ; classement des ouvrages = Client propriétaire seul. L'Artisan ne lit jamais l'arbre : il voit les noms figés dans les ouvrages de la version publiée qu'il lit déjà.
- Lecture : `project_locations_v1` (un niveau, cumul de sous-arbre en une passe), `project_location_history_v1`, commandes `project_location_command_v1` ; `project_work_items_page_v1` accepte la clé facultative `locationId` (rétrocompatible).

## 12 octies. Chantier en six entrées (#619 C1)

- Décision d'Ahmed (10/12/2026) : la fiche chantier s'ouvre sur six entrées, une question chacune : **Aujourd'hui, Décisions, Travaux, Planning, Budget, Preuves**. **Équipe, Documents, Historique et Consultation** (ex-onglet « DAO ») sont dans le menu secondaire « Plus ». Aucun objet technique supprimé.
- **Budget est accessible avant attribution** (montants indicatifs, sans engagement ni paiement).
- Les anciens liens `?tab=` restent valides : `overview`→Aujourd'hui, `lots`→Travaux, `tracking`→Planning, `dao`→Consultation, `team`, `documents`, `history` inchangés. Table et tests dans `dao-backend/src/project-journey/navigation.ts`.
- Le carnet de chantier (déclaré, avec justificatifs) vit dans **Preuves**. La boîte Décisions complète (C3), la vue Aujourd'hui en cartes (C2) et les niveaux de preuve (C4) suivent dans des PR isolées.

## Questions ouvertes (ne pas trancher sans le propriétaire)

- Signature électronique : fournisseur, niveau de signature, preuves, revue juridique tunisienne (#383).
- Réception juridique, garanties légales, retenues, paiement à réception (#425 non-objectifs).
- Paiements réels, séquestre, ledger financier, fiscalité.
- Écran de réception/réserves au-delà de #438 : affectation explicite requise.
- Idées non arbitrées : registre central [#299](https://github.com/Khaey/Dao/issues/299), à ne pas transformer en tickets exécutables sans arbitrage.
