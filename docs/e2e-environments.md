# E2E environments

## Automated FULL E2E

The intended FULL Playwright target is the disposable Supabase CLI stack on a fresh GitHub-hosted runner. The job is configured to start PostgreSQL, Auth, Kong, PostgREST, and Storage; replay every migration in `dao-backend/supabase/migrations`; and load E2E-only territory rows from `dao-backend/supabase/seed.sql`. Storage object files live in the runner's local Storage container. The runner and its containers are discarded after the job, so Auth users, database rows, Storage metadata, and object files do not carry over to another campaign.

The app receives URL and keys read from that local stack at runtime. `verify-supabase-target.mjs` and the Playwright fixtures both require the exact endpoint `http://127.0.0.1:54321`; no credentials from the shared DEV environment are attached to the E2E job. Playwright runs the complete desktop and mobile projects with two workers by default; `PLAYWRIGHT_WORKERS` remains available for controlled comparisons. Worker state records resource IDs for leak accounting, while `cleanup-e2e.mjs` removes only those local tracking files. Submitted offers and immutable history remain intact until the disposable runner is discarded.

The first isolated run (#136) reached the fifth migration and failed in 58 seconds because the repository migration chain does not define `public.rls_auto_enable()`. It did not reach database reset verification or Playwright, so successful stack/reset/full-E2E timings are not yet available. As the before-isolation baseline, run #135's DEV Playwright step took 5m32s (the E2E job took 6m25s including setup and cleanup); that run failed during cleanup and must not be repeated against DEV.

## Environment choice

| Option | Time | Cost | Fidelity | Complexity | Security | Maintenance |
| --- | --- | --- | --- | --- | --- | --- |
| Supabase development branch | Branch creation and reset were not measured; branch was not created | The current estimate is USD 0.01344/hour (about USD 9.81 for 730 active hours), plus applicable storage/egress; no paid resource was created | Hosted Supabase services; the documented branch reset did not explicitly guarantee clearing Auth state and Storage object files | Low once provisioned, but reset semantics must be independently verified | Separate project reference and keys; persistent branch data requires a reliable reset boundary | A long-lived branch would accrue compute cost while active and require periodic migration upkeep |
| Supabase CLI on GitHub runner | First startup attempt took 58s and failed during migration 5; successful startup/reset/E2E times remain unmeasured | No persistent Supabase compute charge; GitHub Actions minutes and runner use apply | Uses the repo's Supabase CLI stack with real PostgreSQL, Auth, REST, Storage, and exact repository migrations; local-only geography seed supplies test reference data | Requires Docker, pinned CLI, and local configuration in CI | Fresh runner, local-only keys, exact endpoint guard, no shared-DEV secrets | CLI version and local seed/config need normal repository maintenance |

Option B is selected as the isolation target. A persistent branch was not created because it has a recurring compute charge and the available reset documentation did not establish the required Auth and Storage object reset guarantees. Its first CI run is currently blocked by the migration prerequisite described above; do not fabricate a local schema or use shared DEV to bypass it.

## Shared DEV E2E history

Read-only inventory on 2026-09-26 found 47 Auth accounts with the E2E email prefix `dao-e2e-…@logiclab.invalid`, 58 projects owned by those accounts, and 42 submitted bid versions attached to E2E contractor accounts. These are historical shared-DEV records. Submitted bid versions and their content are protected by `submitted_version_immutable` and `submitted_bid_content_immutable`; they were not deleted, and those protections remain unchanged.

No new FULL E2E run may target shared DEV. CI E2E uses the disposable local stack; the normal DEV deployment and manual functional checks continue to use the application DEV environment. Whether to retain or rebuild the historical DEV data is a separate maintenance decision.

## DEV migration state

Read-only Supabase checks found migration `20260926092748_enforce_draft_withdrawal_and_approved_publication` present exactly once. Both `publish_project` and `withdraw_project_request` are available on DEV, and catalog codes `general_contractor`, `plumbing`, and `electrical` are active. The migration was not reapplied during this E2E isolation work.


## 58-test concurrency correction (2026-10-14)

Main run #540 passed backend and frontend verification but the FULL E2E job failed twice with four workers. The first attempt produced unrelated loading/navigation timeouts across five scenarios; the targeted retry failed in two different scenarios, including a page left on `Chargement du DAO…`. The same 58-test revision had passed on PR #143. This changing failure surface identifies runner/application saturation rather than one deterministic product regression.

The CI default is therefore restored to two workers for the expanded 58-test desktop/mobile campaign. Test count, projects, assertions, disposable Supabase target, migration replay and deployment gate are unchanged. Four workers remain opt-in through `PLAYWRIGHT_WORKERS` for measured experiments.

## Recette DEV dans GitHub Actions

Décision d'Ahmed (03/11/2026) : la recette navigateur sur le DEV partagé tourne dans GitHub Actions,
pas dans la session d'un fil. Cela économise le quota Claude et évite l'invite « Autoriser une fois »
qui apparaît quand une session lance un script qui se connecte à DEV avec un mot de passe. Cette
recette ne remplace pas le FULL E2E jetable ci-dessus : elle vérifie l'application **déployée**.

**Doctrine commune du 04/11/2026** : Work, Codex, Claude, DEV, OPT,
Coordinateurs et PILOT utilisent GitHub Actions comme outil d'execution de tests
reproductibles. Les agents restent responsables du code, des analyses, corrections et
des preuves. Les 3 gates obligatoires sur Supabase **jetable** ne sont pas remplaces
par la recette navigateur du **DEV deploye**. Lancer des recettes utiles, pas
rejouer un passage deja PASS sans changement ni question de validation.

**Protection des comptes partages** : `dev-recette.yml` contient un job
`branch-main-check` **sans secret** qui bloque les branches autres que `main`
avant de demarrer le job utilisant l'environnement `dev`. La protection
de l'environnement GitHub doit en plus restreindre **Deployment branches and tags**
aux refs de confiance strictement necessaires (Settings > Environments > dev)
pour empecher une branche qui modifie son propre workflow de contourner le garde.
**Important : l'environnement `dev` est partage par d'autres workflows** :
`dev-real-email.yml` fonctionne notamment sur les evenements de publication
(`release`, refs de tags), tandis que la CI et les operations DEV passent par main.
Ne pas limiter aveuglement tout l'environnement a `main` si cela rend les tests
email de release inoperants. Revoir les refs autorisees et les regles de protection
des tags, ou isoler les secrets `DAO_RECETTE_*` dans un environnement GitHub
dedie si une protection specifique aux recettes est requise. **Le reglage
administratif n'est pas attestable par cette PR**.
La gestion des utilisateurs est limitee aux comptes de test DEV ; ne pas
ajouter de mention automatique d'un environnement inexistant aux bilans.

**Admission des campagnes manuelles (COPILOT 5)** : même depuis `main`,
une commande `workflow_dispatch` ou `workflow_call` doit retrouver une CI
`push/main` **SUCCESS sur le SHA courant**, avec le job `deploy-dev`
également **SUCCESS**. Tant que ce déploiement n'est pas attesté, la recette
refuse le lancement avant de charger des identifiants. Le `source_ci_run_id`
est conservé même pour la recette manuelle. Une requête manuelle pendant
un déploiement en cours ne vaut donc jamais preuve de la version actuelle.

**Contrôle anti-faux-PASS (COPILOT 5, 09/12/2026)** : le workflow inventorie
automatiquement avec `playwright test --list` le nombre exact de scénarios
sélectionnés, puis exige que le JSON contienne exactement ce nombre de
résultats. Le smoke automatique comporte **au minimum 20 tests**
(10 scénarios par appareil, dont les six rôles actuellement définis) ;
un raccourcissement accidentel n'est pas valide. Après les tests, la
vérification de `main` doit confirmer le SHA attendu : l'absence de
l'attestation `DAO_RECETTE_SHA_VERIFIED=1` rend aussi
`recette-verdict.json` rouge, même si les assertions Playwright ont réussi.
Un rapport manquant, partiel, FLAKY, UNTESTED ou un SHA non vérifié ne peut
pas être déclaré PASS.

**Ce qui existe**

- Workflow `.github/workflows/dev-recette.yml` (« DAO DEV recette navigateur »), lancement **automatique**
  après le `deploy-dev` réussi du workflow CI sur `main` (`workflow_run`), manuel
  (`workflow_dispatch`) ou appel depuis un autre workflow (`workflow_call` + `secrets: inherit`).
  Cible figée sur <https://dao-dev.logiclab.fr> ; la config refuse toute autre URL.
- Config `dao-frontend/playwright.recette.config.ts`, scénarios dans `dao-frontend/tests/dev-recette/`.
  Projets `desktop` (1440 px) et `mobile` (375 px), un worker, aucun retry silencieux.
- `smoke.spec.ts` : recette de base **en lecture seule** (tableau de bord des 5 rôles, accès Admin à
  Utilisateurs & rôles, refus d'administration pour Gestionnaire (« Administration réservée ») et Artisan (« Accès réservé au back-office »), API protégées en 401 pour
  un anonyme, débordement horizontal mobile).

**Comptes de test (secrets du dépôt)**

Ce sont des secrets de l'**environnement GitHub `dev`** (le job déclare `environment: dev`).
Réglages : <https://github.com/Khaey/Dao/settings/environments>, environnement `dev`. Un rôle sans secret est signalé
« non configuré » et ses scénarios échouent avec un message clair ; les autres rôles tournent.

| Rôle | Email | Mot de passe |
| --- | --- | --- |
| Admin | `DAO_RECETTE_ADMIN_EMAIL` | `DAO_RECETTE_ADMIN_PASSWORD` ou commun |
| Client A | `DAO_RECETTE_CLIENT_A_EMAIL` | `DAO_RECETTE_CLIENT_A_PASSWORD` ou commun |
| Client B (`client` seul depuis le 15/11/2026) | `DAO_RECETTE_CLIENT_B_EMAIL` | `DAO_RECETTE_CLIENT_B_PASSWORD` ou commun |
| Artisan A | `DAO_RECETTE_ARTISAN_A_EMAIL` | `DAO_RECETTE_ARTISAN_A_PASSWORD` ou commun |
| Artisan B | `DAO_RECETTE_ARTISAN_B_EMAIL` | `DAO_RECETTE_ARTISAN_B_PASSWORD` ou commun |
| Gestionnaire (`dao_reviewer`, facultatif) | `DAO_RECETTE_GESTIONNAIRE_EMAIL` | `DAO_RECETTE_GESTIONNAIRE_PASSWORD` ou commun |

Le mot de passe commun est `DAO_RECETTE_PASSWORD` ; un mot de passe par rôle le remplace. Les secrets
`DAO_TEST_CLIENT_*` / `DAO_TEST_CONTRACTOR_*` existants servent aux fixtures email (`dev-real-email.yml`)
et ne sont pas utilisés ici.

**Garde-fous**

- Les connexions se font une fois dans `global-setup.ts` ; les sessions sont gardées hors du dossier
  publié puis effacées. Les tests utilisent `as(role)` et ne voient jamais de mot de passe.
- Pas de trace ni de vidéo (une trace contient les cookies). Le dépôt est public : les artefacts sont
  téléchargeables par tout compte GitHub connecté pendant 14 jours. Ne jamais capturer un écran qui
  affiche un secret, un jeton ou une donnée réelle.
- Les listes de l'équipe (Admin, Gestionnaire) sont affichées sans adresse e-mail ni téléphone pendant une recette
  (`hideContacts`, `tests/dev-recette/support.ts`), sauf l'adresse des comptes de recette. Un nouvel écran qui montre des
  coordonnées ajoute son API à ce filtre.
- Le DEV est partagé : un scénario qui écrit doit créer sa propre fixture fictive, nommée
  `RECETTE jj/mm — … (test, ne pas traiter)`, et ne jamais supprimer ni réinitialiser des données. Pas de
  signature, paiement ou séquestre.
- Une seule recette à la fois (`concurrency: dao-dev-recette`).

**Méthode pour un fil**

1. Ajouter un scénario `dao-frontend/tests/dev-recette/<sujet>.spec.ts` dans sa PR, en important
   `test`, `expect`, `as`, `snap`, `waitForContent` depuis `./support` (exemple : `smoke.spec.ts`).
   Toujours attendre le contenu réel (`waitForContent` ou une assertion sur un texte) avant de
   conclure : `snap` refuse un écran encore en chargement (`aria-busy`). Les sélecteurs des
   specs `tests/e2e/` sont réutilisables.
2. Vérifier localement sans réseau : `cd dao-frontend && DAO_DEV_RECETTE=1 npx playwright test
   --config=playwright.recette.config.ts --list`.
3. Une fois la PR fusionnée et `deploy-dev` SUCCESS, déclencher le workflow **sur `main` uniquement**
   (onglet Actions, ou outil GitHub `actions_run_trigger` → `run_workflow`,
   `workflow_id: dev-recette.yml`, `ref: main`, inputs `specs`, `grep`, `appareils`).
   **Aucune recette authentifiée depuis une branche PR** : tester les specs par la CI isolée avant fusion.
4. Lire le résumé PASS / FAIL / FLAKY / UNTESTED du run (résumé du job ou fin des logs de l'étape
   « Résumé »), puis télécharger l'artefact `recette-dev-<run>-<tentative>` : `html/` (rapport
   Playwright), captures sur demande ou en échec, `resultats.json` et `recette-verdict.json`.
5. Rapporter sur l'issue propriétaire le lien du run et les verdicts, sans identifiant.

## COPILOT 5 — Industrialisation et surveillance des recettes (09/12/2026)

**Deux niveaux distincts après chaque livraison :**

1. La CI obligatoire `backend-verify`, `frontend-build`, `full-e2e` s'exécute sur PR et sur `main` ; après fusion, `deploy-dev` attend leurs résultats et déploie l'artefact vérifié. Le FULL E2E vérifie 192 tests sur la pile Supabase jetable sur le `main` de référence (voir [run 48377339686](https://github.com/Khaey/Dao/actions/runs/48377339686)).
2. Lorsqu'un run `DAO CI and DEV deploy` **termine avec succès à la suite d'un push sur main**, `dev-recette.yml` est déclenché par `workflow_run`. Un job **sans secrets** contrôle : l'événement source `push`, la conclusion `success`, la branche et le dépôt, le **SHA source identique au main actuel**, puis le job `deploy-dev` réellement `success` dans le run source. Si une nouvelle livraison a avancé `main`, la recette obsolète est signalée SKIP, jamais PASS. Le job authentifié n'existe dans la suite qu'après cette admission et checkout **l'exact SHA validé**. Le job authentifié revérifie le SHA de main juste avant **et après** les tests : une livraison concurrente rend le verdict non attribuable et provoque un échec plutôt qu'un faux PASS.
3. En mode automatique, lancer uniquement `tests/dev-recette/smoke.spec.ts` sur desktop/mobile avec les comptes de recette présents dans GitHub Environment `dev`. Ce parcours est **en lecture seule** et la CI teste qu'il ne contient pas d'opérations d'écriture. Les captures systématiques du mode manuel sont désactivées en automatique ; Playwright conserve les captures des échecs et le rapport HTML/JSON. `concurrency: dao-dev-recette` sérialise l'accès aux comptes.
4. Le statut GitHub Actions de la recette est indépendant de la CI qui a déjà déployé. Un échec de recette doit rester **rouge et visible**, jamais transmué en succès du déploiement. `recette-verdict.json` associe `source_sha`, `source_ci_run_id`, `recipe_run_id`, `mode`, scénarios, rôles/appareils et compteurs. Le parseur refuse tout faux PASS : rapport manquant/vide/mal formé, FAIL, FLAKY ou UNTESTED ne donnent pas `PASS`. Les détails de diagnostic sont nettoyés pour masquer les emails et les jetons connus.
5. Les campagnes manuelles ciblées conservent les paramètres `specs`, `grep`, `appareils`, pour les recettes d'écriture ou de validation métier. **Ne pas déclencher automatiquement la suite transactionnelle entière** contre des chantiers DEV persistants : certains tests (#577/#587) dépendent d'IDs de projets fixes, d'états du chantier et de données créées par un test précédent. Ce reliquat relève d'une future migration vers fixtures autonomes/versionnées et ne doit pas provoquer de réinitialisation du DEV partagé. Les écarts métier #577 restent chez le Coordinateur Mission 2.
6. `dao-ci-health.yml` classe les runs non verts de la CI, de la recette et de Projects Sync à partir de leurs métadonnées GitHub, **sans charger de secret et sans prétendre diagnostiquer la cause racine** : `INFRA_BEFORE_JOB`, `DEPLOY_DEV`, `RECETTE_DEV`, `CI_GATE`, `WORKFLOW_JOB`, `INDETERMINE`. Les succès et annulations ne consomment pas de runner de diagnostic. Une annotation GitHub avertit sur les échecs ; aucun ticket/alerte externe n'est créé automatiquement sans politique de déduplication approuvée.
7. Le préflight des fixtures professionnelles (ticket [#396](https://github.com/Khaey/Dao/issues/396)) est exécuté **hors réseau**, sous mock de `globalThis.fetch`, après sélection du chemin CI mais **avant la pile Supabase lourde**, et couvre l'interdiction des mauvaises cibles, HTTP 401/403/409, refus de duplication des identités, réutilisation d'un compte existant et RPC propriétaire. Ces tests préventifs ne prouvent pas à eux seuls les droits RLS réels : le FULL E2E sur base jetable reste obligatoire.

### Coûts, redondances et mesures — #85 / #186

- Référence mesurée : [CI main 48377339686](https://github.com/Khaey/Dao/actions/runs/48377339686) : **192/192 Playwright PASS, 48 fichiers, deux workers, 11,9 minutes de navigateur**. La CI doit continuer à préserver ces 192 tests sur la pile jetable. Les performances historiques des 48 tests de #85 ne doivent pas être comparées directement à 192 tests sans normalisation.
- Durées de jobs GitHub observées (pas une promesse SLA) : sur [main 48377339686](https://github.com/Khaey/Dao/actions/runs/48377339686), backend **58 s**, frontend **56 s**, FULL E2E **970 s** et deploy-dev **30 s** ; sur [recette verte 43764308889](https://github.com/Khaey/Dao/actions/runs/43764308889), recette navigateur **77 s** ; sur [recette rouge 48380994512](https://github.com/Khaey/Dao/actions/runs/48380994512), recette **404 s** et **8 PASS/4 FAIL/4 UNTESTED**. Les recettes rouges peuvent durer plus longtemps à cause des timeouts. L'impact réel sur les minutes et le stockage d'artefacts de l'automatisation sera mesuré après premier déclenchement réussi.
- La validation mobile isolée et la validation de la page publique ont un chevauchement avec le FULL E2E ; elles peuvent fournir un signal ciblé plus tôt. **Aucune suppression** tant que les gains et la couverture ajoutée n'ont pas été mesurés. Le rapport automatique évite les captures systématiques de tous les passages verts, réduisant artefacts et risques de divulgation.
- Les erreurs `DAO Projects Sync` `startup_failure` du [09/12](https://github.com/Khaey/Dao/actions/runs/48382088055) se produisent **avant tout job** : le classificateur les signale comme `INFRA_BEFORE_JOB`, pas comme bug métier. La cause exacte (facturation, refus GitHub, permissions, réglages d'environnement) reste non démontrée tant que les journaux ou réglages d'administration ne l'expliquent pas.
- Les mises à jour de la configuration de l'environnement GitHub `dev` et la rotation des comptes nécessitent un administrateur autorisé. Les secrets ne sont ni copiés dans les sessions IA ni contenus dans les artefacts. Cet environnement est également utilisé par les workflows de courrier : **ne pas restreindre ses branches/tags aveuglément**.

### Livrables par run

**Recette automatique PASS** : URL du run, SHA source, CI déployante, nombre de scénarios desktop/mobile, `recette-verdict.json`, rapport HTML. **Recette FAIL/INCOMPLETE/FLAKY** : même traçabilité, captures d'échec, catégorie de diagnostic, corrective affectée à l'owner du domaine concerné. Sans aucune intervention manuelle, seuls les checks peuvent attester le résultat ; les corrections applicatives nécessitent toujours un responsable identifié.

### DEV migration ledger parity (#605 / #555 / #631)

**Fail-closed contract, revised after independent SQL inspection on 2026-12-13.** The DEV ledger is historically **not numerically identical** to the Git filenames: at baseline `main@067556a2d30bbe3a084cb44a349e4a553b95cfa0` it has **135 rows** for **123 Git migrations**, including four split replay families, remapped timestamps and three separately documented Vault/connector reconciliation entries. Comparing numbers alone is a **false FAIL**; removing a missing version from the list to force a PASS is equally unsafe.

`docs/architecture/dev-migration-equivalences.json` pins **each of the 123 Git paths and its Git blob hash** to **exact DEV ledger version/name pairs** (132 rows) plus 3 approved DEV-only historical entries traced to [#555](https://github.com/Khaey/Dao/issues/555#issuecomment-6648080461). This mapping is an **audit of ledger provenance**, not proof that arbitrary SQL with the same name was applied. Historical ambiguities (contractor reviews and Dropbox Sign test) were reviewed against actual DEV tables, functions and grants; Vault-only records retain their explicitly documented provenance limitation. The baseline cannot be extended by fuzzy filename matching.

`scripts/dev-migration-parity.mjs`, invoked **after deploy-dev** and **before and after authenticated browser recipe**, fails unless:
- exact SHA checkout and exact intended DAO DEV Supabase reference match;
- the read-only PostgreSQL session can establish TLS **verify-full** with a restricted project-specific login;
- every pinned Git migration file still matches its baseline Git blob; all expected DEV version/name pairs exist with no unexpected rows;
- no new Git migration is missing an independently reviewed mapping amendment;
- SQL invariants for the current T1/T2 tariff containment hold: public simulator RPC returns **no cost** but still durations, `anon` has RPC execution but **no direct SELECT** of tariff tables, and T2 typed columns/foreign keys/constraints/parent triggers are present.

`PASS_PARITY` is possible only when both the mapping **and** SQL object contract pass. A known missing mapped version produces `DEPLOY_INCOMPLETE`; an unexpected ledger entry, unapproved new migration or modified pinned Git blob produces `DRIFT_UNMAPPED`; an incorrect T1/T2 SQL invariant produces `CONTRACT_MISMATCH`. All three exit nonzero and **cannot** yield recipe PASS. Missing secrets, SQL permissions, wrong SHA or connection give **UNTESTED/error**. Neither can produce a recipe PASS. When a later, independently approved #629 tranche reintroduces **qualified** public costs, the explicit tariff-publication contract must be updated and independently reviewed first. New migrations need an explicit manifest amendment; do **not** rewrite historical SQL or Supabase migration versions.

**Secret prerequisite, not created or viewed by CI implementation:** provision an **Environment `dev` secret** `DAO_DEV_PARITY_DATABASE_URL` using a dedicated read-only PostgreSQL credential with CONNECT, USAGE and SELECT only on `supabase_migrations.schema_migrations`, plus permission to execute the intentionally public simulator RPC. No superuser, no CREATEDB/CREATEROLE/REPLICATION/BYPASSRLS, no service-role API key, no Vault permissions and no DDL/DML. The CI probe verifies the effective transaction is read-only and the connected role has none of these administrative privileges and no tariff-table write permissions. Use the DAO DEV project only; `sslmode=verify-full` and trusted CA are required. The value is not displayed in logs or in GitHub artifacts. `DAO_SUPABASE_URL` must point to the same DEV project. **If credentials are not provisioned or a runner cannot reach Supabase, deploy/recette is blocked; do not bypass the check.** The repository's GitHub connector cannot inspect or provision these secrets.

Test contracts: `node --test scripts/tests/dev-migration-parity.test.mjs` (real baseline 123↔135 plus negative coverage); `node --test scripts/tests/architecture-authority-guard.test.mjs` (static authority-map #631 / rejected new duplicate business tables). Both execute inside the existing `backend-verify` gate; fresh Supabase/FULL E2E and frontend-build are still mandatory. The architecture-map is a reviewable source-authority *manifest*, not a new business-configuration engine.

**Limits:** the parity guard cannot independently certify the currently served Next.js runtime SHA, an existing browser tab's cache, historical semantic equality of every SQL function, authenticated per-role permissions, or real transaction fixture isolation. These need separate observed evidence, not an optimistic PASS from the ledger alone.

### Transactional DEV recipe independence — #605 T3

The manually selected `btp-takeoffs.spec.ts`, `perimetre-587.spec.ts` and `metres-execution-gestionnaire.spec.ts` now discover their **pre-provisioned Client A fixtures through their exact test titles**, not historical embedded UUIDs. The shared `transaction-fixtures.ts` creates a unique `RECETTE … (test, ne pas traiter)` label for each write. There are no cross-test handoff files and no `serial` dependency: manager validation creates and validates **its own** fresh takeoff, instead of relying on the preceding Client test. Reusing an old pending scope proposal is forbidden; that is no longer an acceptable substitute for executing the current campaign. The `backend-verify` offline contract rejects reintroduced static UUIDs, serial handoffs and unsafe automated scheduling of these tests.

**Important limitation:** the two project fixtures and their test participants are still **pre-existing synthetic projects** on shared DEV. The tests do not reset or delete immutable revisions and do not claim clean-room disposable data isolation. An absent, reassigned or renamed test project fails visibly. For a complete T3 acceptance, perform two *separate* manually selected campaigns under the same known Client A / Artisan / Gestionnaire test identities after a verified deploy; compare both JSON verdicts, roles/devices, unique generated labels and bounded writes. No shared production data, no forced clean-up of attributed lots. Before the two campaigns complete, T3 is **IMPLEMENTED IN CODE / NOT YET VALIDATED ON DEV**.


### Vérification publique sans compte (ARCH-07)

Le contrôle post-déploiement et les contrôles avant/après recette ne se limitent pas à la présence de migrations et au résultat de la fonction SQL sous le compte de contrôle : ils interrogent **sans jeton** la route HTTPS réellement servie `https://dao-dev.logiclab.fr/api/public/simulator` (sans suivre de redirection et avec cache interdit). Le contrat actuel, épinglé par `dev-migration-equivalences.json.publicCostPolicy = "t1_duration_only"`, exige des durées sourcées et **aucun prix public non qualifié**. Toute réponse indisponible, redirection, contenu cacheable, source manquante ou tarif de coût provoque un échec du déploiement/de la recette. Ce contrôle ne révèle aucun secret et ne publie aucune réponse utilisateur.

**Transition T5 sous revue indépendante :** le registre tarifaire #629 pourra ultérieurement exposer des coûts **réels, vérifiés et éligibles**, mais uniquement après une PR coordonnée avec BIS 2 remplaçant *explicitement* cette politique versionnée et prouvant la provenance/licence, la couverture/inclusion, les champs publics et les droits. Le contrôle `0 coût` ne doit **jamais** être supprimé ou contourné sans contrat de remplacement et tests positifs/négatifs sur le même SHA. Le chemin Git ↔ DEV et le contrôle HTTP sont complémentaires ; aucun des deux ne démontre à lui seul la parité complète du schéma ni l'absence de cache sur les anciens onglets déjà ouverts.

### Détecteur de bugs (25/12/2026)

`tests/dev-recette/detecteur.spec.ts` parcourt, pour chaque compte de test, les écrans atteignables par les liens
(45 au plus, deux exemplaires par modèle d'adresse) et relève erreurs JavaScript, réponses HTTP en échec, écrans
vides ou figés, débordements, alertes, valeurs techniques visibles, images cassées et boutons sans nom.
Il ne remplit ni n'envoie aucun formulaire et ouvre une page à la fois. Lancement manuel, un rôle à la fois pour
ménager la base partagée : `specs=tests/dev-recette/detecteur.spec.ts`, `grep="Détecteur Client A"`.
Les anomalies sont dans le journal, lignes `DETECTEUR` ; seules les graves font échouer la recette. Une anomalie
relevée reste à vérifier avant d'être déclarée comme bug.
