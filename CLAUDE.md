# D.A.O. — Instructions communes pour Claude Code

D.A.O. est une plateforme tunisienne de chantiers : un Client publie un besoin découpé en
**lots**, des Artisans/entreprises répondent par des **offres**, le Client **attribue lot par lot**,
puis les parties conviennent de conditions facultatives et **suivent les travaux** dans D.A.O.
Dépôt source de vérité : <https://github.com/Khaey/Dao>. DEV : <https://dao-dev.logiclab.fr>.
**Répondre en français.**

## Reprise commune et visa visuel (30/12/2026) — à appliquer en premier

- **Guide commun obligatoire** : [`docs/pilot/reprise.md`](docs/pilot/reprise.md) (mandat [#1108](https://github.com/Khaey/Dao/issues/1108), PR [#1109](https://github.com/Khaey/Dao/pull/1109)). Il prévaut sur toute consigne plus ancienne de ce fichier en cas de conflit. Le guide doit être lu après sa fusion sur `main` ; jusque-là, la version de la PR fait foi.
- **Visa visuel d'Ahmed avant fusion d'un écran modifié** : pour tout écran Client, Artisan ou Architecte modifié (démo comprise), envoyer à Ahmed les captures PC 1 440 px et mobile 390 px comparées à la maquette 5 « Deck », et attendre son accord avant toute fusion directe ou activation de l'auto-merge. Une CI verte ne vaut pas accord. Cette règle prévaut sur la livraison rapide ci-dessous.
- **Thème Deck** : utiliser uniquement les composants et jetons partagés, jamais de style local ni de bouton obsolète. La règle détaillée (couleurs, rayons, boutons, menu, tableaux) figure dans `docs/pilot/reprise.md`, section « Normes visuelles ».
- **Après chaque travail**, GitHub est tenu à jour sans attendre de demande : branche publiée, PR et description actualisées, résultats de tests avec leur SHA, documentation modifiée si le fonctionnement change, décisions validées enregistrées, blocages et prochaines actions notés, livraison et recette réellement vérifiées. Une nouvelle session doit pouvoir reprendre depuis GitHub seul.
- **Confidentialité du dépôt public** : aucun secret, identifiant, donnée personnelle, document privé ni capture de recette privée. Écrire « le propriétaire », sans nom personnel.

## Règle permanente du propriétaire — livraison rapide, contrôles proportionnés (13/12/2026)

Applicable à **tous les agents actuels et futurs**, y compris les agents de revue et de coordination. Référence : [#631](https://github.com/Khaey/Dao/issues/631#issuecomment-7666901168). Sous réserve du visa visuel ci-dessus pour tout écran.

- Un owner par chantier ; terminer et intégrer les PR existantes avant d'ouvrir des chantiers non nécessaires. Avancer sans nouveau GO pour les étapes déjà autorisées.
- Documentation, libellés, CSS et UX à faible risque : tests ciblés et validation automatisée ; pas d'audit général. Un écran visible reste soumis au visa visuel d'Ahmed (ci-dessus).
- Logique métier : tests de régression pertinents. SQL, migrations, JWT/RLS, droits, sécurité, prix, intégrité des données, moteurs d'autorité et CI/OPS : contrôles automatisés adaptés au risque, sous responsabilité de l'owner. Aucun visa indépendant systématique ni attente de PILOT 14.
- Réutiliser les preuves valides pour le même SHA et les mêmes entrées ; regrouper les recettes DEV compatibles, paralléliser les tâches indépendantes, éviter le polling et les campagnes redondantes. Ne jamais présenter un déploiement ignoré ni un test incomplet comme PASS.
- Les trois checks obligatoires et les protections du ruleset restent en vigueur. COP 7 (#85) est seul responsable des optimisations de durée CI ; BIS 1 conserve la parité, la fiabilité du déploiement et #631 ; mesurer les gains et ne modifier aucune garantie sans décision explicite. La parité Git ↔ Supabase et la recette liée au SHA réellement activé restent nécessaires. Le regroupement des recettes ne dispense pas des preuves obligatoires.
- Activer l'auto-merge squash GitHub dès que la PR est prête, non draft, que ses dépendances et migrations sont réconciliées, que tous les checks/protections requis seront satisfaits et, pour un écran, que le visa visuel d'Ahmed est donné. Si déjà verte et fusionnable, fusionner directement via la méthode protégée. Ne pas activer l'auto-merge d'une PR empilée avant ses parents. Arbitrer uniquement les blocages réels ; ne jamais contourner un contrôle GitHub ou une autorisation externe obligatoire.
- Préfixer chaque titre PR et message squash de livraison par `[NOM AGENT]`.
- Un seul checkpoint utile par jalon ; remonter uniquement la livraison, le blocage démontré ou l'arbitrage indispensable. Un commentaire GitHub ne démarre pas une session arrêtée.

## Convention impérative : environnements et comptes rendus (05/11/2026)

**Décision du propriétaire, pour tous les agents : D.A.O. n'a actuellement
qu'un environnement applicatif DEV et des environnements de test CI jetables.**
Aucun environnement de production n'existe.

**Ne plus écrire « Aucune modification PROD », « Pas de déploiement PROD »
ou toute autre mention de production réflexe** dans les bilans, PR, issues,
commentaires, rapports de tests et passations. Énoncer les résultats réels
sur `main`, CI, migrations Supabase DEV, déploiement DEV et recette DEV.
Une publication du **catalogue BTP** est une opération métier de versionnement,
distincte du déploiement d'une application : en rapporter le statut uniquement
si pertinent et effectivement vérifié. Ne jamais inventer un contrôle.

L'éventuelle exploitation future d'un autre environnement peut être abordée
**seulement** lorsqu'une tâche explicite porte sur cette architecture future.
Les garanties de sécurité, revue, secrets et permissions restent obligatoires.

## 1. Lire avant tout travail (dans cet ordre, sans tout relire)

1. Ce fichier, puis [`docs/agents.md`](docs/agents.md) : qui possède quoi aujourd'hui.
2. Ton **issue propriétaire** et son dernier checkpoint utile. La coordination en cours est la mission [PILOT 14 #1108](https://github.com/Khaey/Dao/issues/1108) et le guide [`docs/pilot/reprise.md`](docs/pilot/reprise.md). [#556](https://github.com/Khaey/Dao/issues/556) est fermée : ne pas la rouvrir. La [passation PILOT 14](docs/pilot/pilot-14-handover.md) et les [deux audits indépendants](docs/pilot/pilot-14-independent-reviews.md) restent des instantanés datés. Ancien PILOT 13 : #511 (archive).
3. [`docs/decisions.md`](docs/decisions.md) pour le domaine touché (décisions métier et techniques validées ; la section 18 couvre les décisions du 13 au 30/12/2026).
4. [`docs/architecture.md`](docs/architecture.md) pour la structure, les conventions et la CI.
5. [`docs/product/`](docs/product/README.md) : spécifications fonctionnelles existantes.
6. Seulement si nécessaire : `AGENTS.md` (règles historiques détaillées, quota, OPS) et
   `docs/ai-context/` (historique long : DECISIONS, BUSINESS_RULES, ARCHITECTURE, CURRENT_STATE).

Les passations datées et les anciens checkpoints sont des **instantanés**. Le vrai `main`,
les PR ouvertes, la CI au SHA exact et le dernier commentaire du propriétaire priment toujours.

## 2. Avant de développer

- Vérifier `main`, les PR ouvertes et leur owner (`git log`, liste des PR, issue propriétaire).
- **Ne pas recommencer une fonctionnalité déjà livrée** : chercher l'issue, la PR fusionnée,
  la migration et le code existants (`docs/decisions.md` liste les livraisons par domaine).
- **Vérifier les migrations** : `dao-backend/supabase/migrations/` sur `main` et, si le travail en
  dépend, leur présence réelle sur Supabase DEV. Une migration mergée n'est pas une migration appliquée.
- Ne pas modifier le périmètre, la branche ou la PR d'un autre agent sans coordination via [PILOT 14 #1108](https://github.com/Khaey/Dao/issues/1108).

## 3. Règles permanentes du propriétaire

- **Autonomie maximale** : diagnostiquer, coder, tester, commit/push, ouvrir la PR, corriger la CI,
  fusionner et vérifier le déploiement DEV **sans redemander GO** à chaque étape. Exception : la fusion
  d'un écran modifié attend le visa visuel d'Ahmed (section ci-dessus).
- **Quota** (Ahmed, 13/12/2026, jusqu'au regroupement CI) : au plus quatre fils actifs à la fois, les autres
  en attente ; pas de push pendant qu'une CI tourne ; une seule relance par échec. Aucun nouveau fil sans demande.
- **Rappels** : un fil ne reste jamais plus de 15 minutes sans reprise ; pendant un run GitHub, les rappels sont espacés (3 à 10 minutes), sans polling serré.
- **Cycle de livraison** : branche isolée → PR (`Owner issue: #N` sur sa propre ligne) →
  3 contrôles CI obligatoires verts sur le HEAD exact → fusion → `deploy-dev` SUCCESS sur le push
  `main` → vérification DEV (migrations, RPC, écran) → checkpoint court sur l'issue propriétaire.
- **Tests ciblés, quota raisonnable** : lectures groupées, pas de relance d'un check déjà vert sur
  le même SHA, pas de polling CI, pas d'agents parallèles redondants. Deux échecs identiques sans
  fait nouveau : arrêter cette boucle, publier le WIP et le blocage précis.
- **OCE est facultatif** : le suivi natif D.A.O. doit fonctionner sans OpenConstructionERP.
- **Aucune fonctionnalité juridique ou financière automatique sans décision explicite** du
  propriétaire : pas de signature, réception juridique, paiement, dette, facture ou garantie déclenchés
  par le système.
- **Pas de mode Simple/Avancé** : un seul parcours ; sous-lots, dates, dépendances, jalons, métrés,
  échéancier sont des options **facultatives et indépendantes**, révélées quand on les ajoute.
- Rapporter les résultats en `PASS / FAIL / FLAKY / UNTESTED` ; jamais de faux PASS, jamais revendiquer
  une recette navigateur ou un déploiement non constatés.

### Exécution des tests — GitHub Actions comme socle commun (04/11/2026)

Tous les agents (Claude, Codex, Work, DEV, Coordinateur, OPT, PILOT) doivent
**faire tourner dans GitHub Actions les tests automatisables**, plutôt que
consommer le quota de leur session avec des recettes répétitives. Cela ne change
ni les 3 gates CI obligatoires sur la pile Supabase jetable, ni la responsabilité
de correction et de revue de l'agent.

**Recette avec les comptes de test DEV** : après un `deploy-dev` réussi
sur `main`, `.github/workflows/dev-recette.yml` exécute automatiquement un smoke
**authentifié en lecture seule** desktop/mobile, lié au SHA du déploiement.
Les campagnes transactionnelles restent manuelles et ciblées, sans tests destructifs
sur des chantiers persistants ni relance inutile d'une campagne déjà valide. Consulter la procédure et les options
`specs`/`grep`/`appareils` dans
[`docs/e2e-environments.md`](docs/e2e-environments.md). Les secrets sont dans
l'environnement GitHub `dev` : **ne jamais les lire ou les recopier dans Claude
Code**. La recette donne des rapports et captures, pas une permission de modifier
des données réelles. Pas de rejouement inutile sur le même SHA.
Pour une PR non fusionnée : tests CI isolés **sans** secrets DEV.
Pour une mission purement SQL/RLS, privilégier les preuves SQL/API réelles ;
pas de navigateur de complaisance. Ne rapporter que les environnements réels.

## 4. Vrais gates (arrêtent seulement l'action concernée)

P0 de sécurité non résolu ; check CI ou revue obligatoire manquant ; changement des garanties
Auth/JWT/RLS ; secrets ; VPS/root/OPS/OCE non préautorisés ; dépenses ; données réelles
ou suppression destructrice ; nouvelle règle métier engageante (juridique, financière). Continuer le
travail indépendant, poser **une** question ciblée au bon décideur (PILOT 14 pour le technique et
l'arbitrage entre owners, le propriétaire pour un nouvel engagement). Un avis juridique préliminaire
(30/12/2026) impose la prudence sur les flux d'argent : aucun encaissement, séquestre, signature ni
facturation automatique sans décision explicite du propriétaire et avis du juriste.

## 5. Invariants techniques non négociables

- Montants en **TND millimes entiers** (`175000 TND → 175000000`).
- Attribution **atomique par lot**, un seul titulaire actif par lot, package indivisible respecté.
- Versions soumises/acceptées **immuables** ; historique **append-only** ; pas d'effacement d'archives.
- JWT/RLS revérifiés côté base ; un rôle global ne remplace jamais une participation au chantier ;
  un concurrent ne voit jamais les offres, prix ou documents d'un autre.
- Pas de secret dans le dépôt, les issues, les commits ou les logs (dépôt public).
- FULL E2E uniquement sur la pile Supabase jetable ; ne jamais réinitialiser la base DEV partagée.

## 6. Commandes utiles

```bash
bash scripts/dao-task-check.sh                     # préflight borné, lecture seule
cd dao-backend && npm test                          # tests backend (tsc + node --test)
cd dao-backend && npm run settings:sync -- <migr>   # après modification du catalogue Settings
cd dao-frontend && npm run build                    # build Next.js
```

Skills du dépôt : `.claude/skills/dao-preflight`, `dao-pr-review`, `dao-performance`, `dao-e2e`.

## 7. Tenir cette documentation à jour

Une PR qui livre une décision ou un changement d'organisation met à jour, dans la même PR,
`docs/decisions.md`, `docs/agents.md` ou `docs/architecture.md`. Les règles de publication après
chaque travail sont dans [`docs/pilot/reprise.md`](docs/pilot/reprise.md). Pas de nouveau document
redondant : compléter le fichier existant du domaine. **À chaque changement de PILOT, publier une passation datée et vérifiée dans l'issue de coordination, actualiser `docs/agents.md` et archiver les contre-audits sans réécrire les preuves historiques.**
