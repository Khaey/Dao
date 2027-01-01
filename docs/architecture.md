# D.A.O. — Architecture actuelle et conventions

Vue courte et à jour (25/10/2026) pour démarrer une session. Les détails historiques et les
invariants approfondis restent dans [ai-context/ARCHITECTURE.md](ai-context/ARCHITECTURE.md) ;
la vue C4/Structurizr vivante est dans [architecture/](architecture/README.md)
(`workspace.dsl`, inventaire [INVENTORY.md](architecture/INVENTORY.md)).

Code propriétaire, tous droits réservés : voir [LICENSE](../LICENSE). Les composants de tiers gardent leur licence.

## 1. Vue d'ensemble

```text
Navigateur ── Next.js 15 / React 19 (dao-frontend)
                 ├── pages /app/*            (espaces Client, Artisan, Gestionnaire, Admin)
                 └── Route Handlers /api/*   → adaptateur dao-backend/src/server/runtime.ts
                                               → services métier dao-backend/src/services
Supabase (Postgres + Auth + Storage) ── source de vérité ; RLS + RPC SECURITY DEFINER contrôlées
OCE (OpenConstructionERP) ── facultatif, via passerelle privée bornée ; jamais requis par le suivi natif
VPS DEV (dao-dev.logiclab.fr) ── Caddy + service dao-dev, déployé par GitHub Actions
```

- **Un seul runtime Next.js** : les Route Handlers importent l'adaptateur du backend ; les services
  ne sont pas recopiés ([DEV_DEPLOYMENT.md](../DEV_DEPLOYMENT.md)).
- Les opérations utilisateur s'exécutent avec le **JWT** reçu dans `Authorization` ; la clé secrète
  Supabase reste côté serveur (`DAO_SUPABASE_SECRET_KEY`) et n'est jamais exposée au navigateur.

## 2. Arborescence

| Chemin | Contenu |
| --- | --- |
| `dao-frontend/app/app/` | Pages applicatives : `projects`, `publications`, `artisan`, `awards`, `contracts`, `execution`, `native-execution` (Tableau/Gantt), `reviews`, `dao` (back-office/Admin), `settings`, `messages`, `notifications`, `invitations`, `profile`, `professionals` |
| `dao-frontend/app/api/` | Route Handlers (`awards`, `bids`, `contracts`, `projects`, `rfi`, `oce`, `documents`, …) |
| `dao-frontend/components/` | Composants par domaine (`client`, `artisan`, `precontract`, `contracts`, `execution-native`, `backoffice`, `rfi`, …) ; primitives et composants de gestion communs dans `ui/` |
| `dao-frontend/tests/` | Playwright desktop + mobile (configs `playwright*.config.ts`) |
| `dao-backend/src/services/` | Services métier (`AwardService`, `BidService`, `PrecontractAgreementService`, `Contract*Service`, …) |
| `dao-backend/src/server/` | Handlers HTTP partagés (suivi natif, sous-lots officiels, dates de lot, RFI, OCE, back-office…) et `runtime.ts` |
| `dao-backend/src/native-tracking/` | Contrat DTO du suivi natif, planning (CPM, cycles) et forecast |
| `dao-backend/src/settings/` | Catalogue typé des paramètres + synchronisation du miroir SQL |
| `dao-backend/src/oce/` | Client/orchestrateur de la passerelle OCE (facultatif) |
| `dao-backend/supabase/migrations/` | Migrations SQL horodatées `YYYYMMDDHHMMSS_nom.sql` ; `seed.sql`, `config.toml` |
| `dao-backend/tests/` | Tests unitaires, PGlite, intégration Supabase réelle |
| `ops/`, `scripts/`, `.github/workflows/` | Déploiement DEV, opérations contrôlées, CI, DAO Monitor |
| `docs/` | Documentation : ce fichier, [decisions.md](decisions.md), [agents.md](agents.md), [product/](product/README.md), `ai-context/` (historique) |

## 3. Modèle de données par domaine

| Domaine | Tables / RPC principales |
| --- | --- |
| Chantier et participation | `projects`, `project_versions`, `project_members`, invitations, `profiles` (`last_workspace`) |
| Lots | `project_requests` (+ versions), `request_sub_lots` / `request_sub_lot_versions` (sous-lots officiels Client) |
| Offres | `bids`, `bid_items` (immuables une fois soumis), lignes de devis, `bid_sub_lots` / `bid_sub_lot_links`, contre-propositions, RFI |
| Attribution | `awards`, `award_items` (`active`, `agreed_millimes`), RPC `award_bid_item_atomic` |
| Conditions et échéances | `precontract_agreements`, `precontract_agreement_versions`, `precontract_installment_events`, `native_installment_scope_*` |
| Contrats | `project_contract_settings`, `contracts`, `contract_items`, versions/parties/événements/archives |
| Planning natif | `native_execution_activities` (+ revisions, proposals, acceptances, commands), dépendances natives ; historique OCE `oce_lot_plans`, `project_plan_*` |
| Exécution | `site_log_events` (avancement, interventions, quantités/métrés), `site_client_observations`, `site_log_evidence` ; RPC `site_execution_snapshot_v2`, `record_site_*` |
| Dossier documentaire | `documents`, `document_grants`, `document_families`, `document_revisions`, `document_family_lots`, `document_dossier_events` ; RPC `document_dossier_v1`, `document_dossier_command_v1`, `document_file_control_v1` |
| Réception technique | `site_technical_inspections`, `site_technical_reserves`, leurs `*_events`, `site_technical_evidence` |
| Settings | `dao_private.setting_definitions` (miroir généré), RPC `my_effective_settings`, `dao_private.resolve_setting` |

Inventaire exhaustif des tables : [dao-backend/TABLES.md](../dao-backend/TABLES.md) (vérifier contre les migrations).

## 4. Conventions

**Sécurité**
- RLS activée sur toute table métier ; tables sensibles **fermées** et exposées via RPC contrôlées
  qui revérifient `auth.uid()`, rôle, participation, award actif, suspension et archivage.
- Erreurs d'autorisation neutres (`42501`) sans révéler l'existence d'un objet.
- Toute modification d'Auth/RLS s'accompagne de tests JWT **négatifs** (Client A/B, Artisan A/B,
  Gestionnaire habilité/non, double rôle, tiers).

**Données**
- Montants `bigint` en millimes TND ; arrondi explicite au millime.
- Versions immuables + événements append-only ; commandes avec clé d'idempotence (`command_receipt`) ;
  concurrence optimiste (version/horodatage) sur les objets éditables.
- Migrations **additives et idempotentes**, un fichier par changement, jamais de réécriture d'une
  migration publiée. Paramètres : modifier `catalog.ts`, incrémenter `SETTINGS_CATALOG_VERSION`,
  nouvelle migration, `npm run settings:sync -- <migration>`.

**Frontend**
- Une action principale par écran/état ; options facultatives révélées par « Ajouter… » ; pas de
  mode Simple/Avancé.
- États chargement / erreur / droits refusés toujours visibles ; jamais de faux vide ; `null` ≠ 0.
- Mobile 375 px et desktop ; navigation clavier.
- Espaces staff : menu groupé par intention (Dossiers, Relations, Gouvernance / Traçabilité), Admin et
  Gestionnaire distincts ; voir [ux/admin-gestionnaire-ia.md](ux/admin-gestionnaire-ia.md).
- Libellés en français ; vocabulaire : chantier, lot, sous-lot, offre, attribution, conditions,
  échéance, suivi, réserve.
- **Thème « Deck » (maquette 5, règle permanente d'Ahmed du 15/12/2026)** : tout écran, nouveau ou existant, le
  respecte sans qu'il ait à le redemander. Jetons dans `dao-frontend/tailwind.config.ts`, jamais de couleur
  ou de rayon en dur : couleurs `deck-card` (#fbf8f4, carte), `deck-line` (bordure), `deck-open` / `deck-closed`
  (ligne de lot ouverte / repliée), `deck-arc` (arc décoratif), `deck-amber` / `deck-green` (bandeaux de tuiles),
  `deck-brick` / `deck-bolt` / `deck-water` / `deck-paint` (icônes de lot par corps d'état) ; rayons `chip` (8 px,
  puces), `field` (10 px, champs et boutons), `pill` (7 px, pastilles d'état), `tile` (14 px, tuiles).
  Règles : fonds transparents sur la carte (champs, puces, boutons, lignes) ; tuiles à bandeau haut de 4 px
  et cercle décoratif ; lot ouvert pêche, lot replié beige, barre orange de 4 px ; icône de lot colorée par corps
  d'état ; barre de sélection sombre en pastille centrée avec liseré orange ; entrée de menu active orange pleine
  largeur avec ombre et point blanc ; logo « D.A.O. » avec point orange ; profil, invitations, messages,
  paramètres et déconnexion dans la fenêtre sous l'avatar ; arc décoratif contenu dans le bandeau
  (`ProjectHero`) ; texte 14 px, puces 12,5 px, lignes d'ouvrage 55 px ; montants « 3 230 TND ». Référence :
  `docs/ux/` et la maquette 5 de `dao-cinq-maquettes.html`. Pas de donnée inventée : « — » quand elle n'existe pas.
- **Cartes pour la synthèse, tableaux pour la gestion** (règle d'Ahmed, 10/12/2026), sur tous les écrans,
  Admin et mobile compris. Une seule implémentation, aux jetons de l'identité du deck (#612), dans
  `components/ui/` (#619 F1) : `DataTable` (recherche, tri, regroupement, clavier `grid`, virtualisation
  au-delà de 200 lignes, colonnes secondaires masquées sur mobile, aucun défilement horizontal de page),
  `FilterBar` et `ToolButton` (contrôles compacts, jamais pleine largeur), `SidePanel`, `StatusBadge`,
  `StatCard`, `PageHeader`. Aucun composant concurrent : un écran qui liste des objets à gérer utilise
  `DataTable`. Montants affichés par `lib/money.ts` uniquement (« 3 230 TND »).
- **Annuler une action** (#523) : tout passe par `components/ui/confirm.tsx`, jamais `window.confirm`. Trois formes :
  `UndoToast` (bouton « Annuler » juste après une action réversible, branché sur une vraie commande serveur inverse),
  `useConfirm` (question courte quand l'action ne se défait pas), `useUnsavedChanges` (saisie non enregistrée).
  Une attribution avec contrat signé ou versement ne s'annule pas : le verrou est en base (`guard_award_item_engagement`),
  l'écran ne fait que l'expliquer (`award_cancellation_preview_v1`).
- **Entrées du chantier** (#619 C1) : chaque entrée de `projects/[id]` est son propre composant dans
  `components/project-tabs/` (`TodayTab`, `DecisionsTab`, `WorksTab`, `PlanningTab`, `BudgetTab`, `ProofsTab`).
  Elles reçoivent `ctx` (type `ProjectDetailContext`, `context.ts`) et n'en lisent que ce dont elles ont
  besoin ; une entrée qui a besoin d'une nouvelle valeur l'ajoute à `ctx` dans `page.tsx`, seul point de contact.
  Les constantes et types partagés sont dans `shared.ts`.

**Git / PR**
- Branche par mission (`feat/…`, `fix/…`, `docs/…`, `chore/…`) ; corps de PR avec
  `Owner issue: #N` sur sa propre ligne ; petites PR cohérentes.

## 5. CI/CD et environnements

- Workflow `.github/workflows/ci.yml`. **Checks obligatoires** sur PR : `backend-verify`,
  `frontend-build`, `Fresh schema, real Supabase integration, and FULL E2E`.
- Le job FULL E2E démarre une pile Supabase locale **jetable**, applique toutes les migrations + seed,
  vérifie ledger et schéma, fait un reset/replay, puis intégration Auth/JWT/RLS/Storage réelle et
  Playwright desktop/mobile.
- Fast lane PR (`scripts/ci-fast-path.py`) : Markdown sous `docs/`, README/CHANGELOG, ou changement
  strictement cosmétique ; tout le reste (y compris `CLAUDE.md`/`AGENTS.md` racine) passe en `full`.
  Sur `main`, toujours `full`. Voir [ci-pr-fast-lanes.md](ci-pr-fast-lanes.md).
- `deploy-dev` : uniquement sur push `main` après succès des trois validations ; secrets dans
  l'environnement GitHub protégé `dev`.
- **DEV** : <https://dao-dev.logiclab.fr>, Supabase DEV `nmbpjdltirotoifwuzat`. Les migrations ne
  sont pas appliquées automatiquement par le merge : vérifier leur présence sur DEV.
- **Recette navigateur DEV** : workflow manuel `.github/workflows/dev-recette.yml` (Playwright sur
  <https://dao-dev.logiclab.fr>, comptes de test via secrets `DAO_RECETTE_*`, rapport et captures en
  artefact). Méthode : [e2e-environments.md](e2e-environments.md#recette-dev-dans-github-actions).
- Opérations VPS : [platform-operations.md](platform-operations.md), [ops-control.md](ops-control.md).
- **Site public dao.tn** (#861, #898) avec base distincte de DEV. La promotion est définie par `.github/workflows/prod-promote.yml`. Vérifier les exécutions et la version servie pour chaque livraison. [Guide](production.md).

## 6. Référentiel BTP avancé

Le catalogue BTP versionné (métiers, lots, sous-lots, ouvrages, unités, règles et dépendances) vit
dans Supabase et reste indépendant de tout assistant conversationnel. Sa lecture authentifiée passe
par un RPC `SECURITY INVOKER` et la route serveur `GET /api/btp/catalog`; les écritures restent
réservées aux migrations revues. Voir [product/btp-reference.md](product/btp-reference.md) pour le
contrat, les limites et la préparation des métrés et estimations.

## 7. Moteur de métrés BTP

Le domaine `btp-takeoff` calcule uniquement des métrés prévisionnels depuis les AST publiés du
référentiel. La route JWT `GET/POST /api/btp/takeoffs` orchestre un évaluateur TypeScript exact et
une seconde évaluation PostgreSQL avant persistance. Les révisions et événements sont immuables ;
RLS isole les chantiers et les écritures restent RPC-only. Ce domaine ne dépend pas d’OCE et ne
modifie ni métrés d’exécution, ni devis, prix, planning ou assistant. Voir
[product/btp-takeoffs.md](product/btp-takeoffs.md).

### Base de prix et estimation (#551)

Tarifs sourcés (`btp_price_sources`, `btp_price_items` + révisions/événements append-only) et
estimations (`btp_estimates` + révisions immuables) en lecture RLS, écrits seulement par
`btp_price_command_v1` / `btp_estimate_command_v1`. Le calcul autoritaire est en base
(`dao_private.btp_estimate_compute`), revérifié en BigInt par `dao-backend/src/btp-estimate/engine.ts`.
Routes `GET|POST /api/btp/prices` et `/api/btp/estimates`. Les métrés #548 sont lus par contrat
(`to_regclass('public.btp_takeoffs')`), sans dépendance de migration. Voir
[product/btp-estimates.md](product/btp-estimates.md).

### Délai maximal des requêtes et badge non lu (#891)

Une base saturée laisse les requêtes en attente. Côté navigateur, toute lecture passe par
`lib/timed-fetch.ts` (15 s en lecture, 30 s en écriture, sans limite pour les fichiers) : le client
Supabase l'utilise par défaut, les appels `/api` l'importent. L'erreur alimente les panneaux « Réessayer »
existants. Le compteur non lu est lu une seule fois par session dans `lib/unread-store.ts` ; ne pas ajouter
d'autre lecture périodique du même compteur.

### Version en arabe tunisien (#922)

Les écrans restent écrits en français, dans les composants. Quand l'utilisateur choisit « تونسي », la page charge
`lib/i18n/ar-tn.json` (français → tunisien) et `lib/i18n/dom.ts` remplace les textes affichés, y compris ceux qui
changent ensuite. En français, rien n'est téléchargé ni exécuté. Un texte absent du dictionnaire s'affiche en
français ; ce que saisissent les utilisateurs n'est jamais traduit.

- **Nouveau texte Client ou Artisan** : `npm run i18n:missing` liste les textes absents ; ajouter la clé française
  exacte et sa traduction. Une valeur variable s'écrit `{}` dans la clé, `{0}`, `{1}` dans la traduction, et
  `{0:un|3 à 10|11 et plus}` quand le mot s'accorde.
- **Droite à gauche** : écrire les classes habituelles (`left`, `pl-4`, `text-left`). `postcss-logical-sides.cjs` et
  `postcss-rtlcss` produisent le sens inverse. Pour une position calculée en `style`, utiliser `insetInlineStart`,
  jamais `left`.
- Contrôle : `tests/public/arabic.spec.ts`.

### Carnet de chantier sur téléphone (#926)

- **Écrans** : `/app/carnet/<chantier>` (`components/site-photos/`) et `/app/telephone`. Même carnet que
  `site_log_events` ; `site_photo_entry_v1` crée l'entrée, ses justificatifs et l'accès du Client en une transaction.
- **Photo** : réduite sur le téléphone (1 600 px, sans position GPS), déposée dans le bucket privé par URL signée, puis
  contrôlée par le serveur (`sitePhotosHandler.ts`) avant d'entrer dans le carnet.
- **Sans réseau** : chaque envoi est d'abord écrit dans IndexedDB (`lib/site-photos.ts`), avec une clé qui empêche le
  doublon, puis transmis. Il repart à l'ouverture de D.A.O. ou au retour du réseau, pas quand D.A.O. est fermé.
  `public/sw.js` garde l'écran du carnet et les photos déjà vues, jamais une réponse d'API. La déconnexion efface les
  photos et les carnets gardés ; un envoi en attente reste lié à son compte.
- **Alertes** : `services/webPush.ts` (RFC 8291/8292, `node:crypto`, adresses des seuls services connus). La paire de
  clés est créée par le serveur au premier usage, dans `dao_private.push_identity`. Une alerte manquée ne bloque rien.
- **Toute notification part en alerte (#1027)** : un déclencheur sur `notifications` (et sur `support_messages`) remplit
  `dao_private.push_queue` pour les comptes abonnés ; `PhoneAlertWorker` la vide toutes les 10 s (`push_claim_v1`), après avoir
  revérifié que le destinataire peut lire la notification. Un nouveau type de notification n'a donc rien à ajouter :
  titre et lien viennent de `notifications/contract.ts`, l'arabe du dictionnaire. Aucun envoi rejoué ; l'e-mail reste à part.
- **Choix, nuit, photos et rappel (#1027)** : `push_preferences` garde les familles coupées et le silence de nuit du compte ;
  sans ligne, tout part. `push_family` range un type inconnu dans « Suivi du chantier ». `push_due` reporte à la fin de la nuit
  (heure de Tunis, réglages `notifications.quiet_*`) ; plus de trois alertes de la nuit en font une. Les photos d'un chantier
  attendent deux minutes de calme (`group_key`). `send_answer_reminders`, appelé chaque heure, rappelle une seule fois
  (`notifications.reminded_at`) ce que `notification_awaits_answer` dit encore sans réponse après `notifications.answer_reminder_days`.
  `offerAlerts()` propose l'activation après une publication ou une offre (`AlertOffer`, téléphone seulement, une fois par mois).
- Contrôles : `tests/public/notifications-compact.spec.ts`, `tests/public/carnet.spec.ts`, `tests/site-photo-journal-cases.mjs`, `tests/site-photos-handler.test.ts`.


## Carnet Client existant V2 (#1114)

Le carnet utilise les projets, demandes et versions canoniques. Les groupes, notes, photos et réponses privées sont conservés dans `dao_private`. Les façades RPC contrôlent le compte actif, le propriétaire et le rattachement au lot. Le lien seul ne donne aucun accès. La confirmation d’identité par le Client précède l’acceptation de l’Artisan.

La consultation explicite est séparée des lots privés. Les gardes SQL et la file de publication ne retiennent que les lots choisis. Les propositions privées ne modifient pas les contrats ou le registre des paiements. Après attribution, les moteurs existants gèrent contrats, paiements, réception et avancement. Le tableau d’ouvrages existant reste groupé par lot.

La capacité de création est désactivée par défaut. Les projets antérieurs restent inchangés. Voir [le carnet et les transitions](product/existing-team-v2-foundation.md) et [les tests du suivi](product/existing-team-v2-reviews.md).
