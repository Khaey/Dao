# #634 — Réconciliation des quantités d'exécution par preuves, sans second moteur

**Correction #1124 (01/01/2027)** : dans le suivi natif, la projection Artisan
masque l’identifiant du profil. La déclaration d’une situation résout uniquement
le profil de l’utilisateur connecté quand un lot autorise la déclaration.
En cas d’échec, l’écran propose de réessayer ; les commandes restent contrôlées
par le serveur. Test de régression : `native-work-situations.spec.ts`.

La comparaison des offres conserve les offres d’un lot retiré, mais ne propose
plus de l’attribuer dans cette publication. Le report reste le motif de retrait
existant, suivi d’une nouvelle publication si nécessaire ; aucun état financier
ou contractuel n’est créé. Recette : `reliquats-1124.spec.ts`.

**BIS 3, 13/12/2026 — PR #647, migration unique `20261213120000_site_quantity_evidence_links_v1.sql`. Non fusionnée ni déployée sur DEV avant revue indépendante.**

## Sources d'autorité, immuables par nature

| Objet | Source existante | Signification et contrat |
|---|---|---|
| Ouvrage d'un chantier attribué | `project_work_items.id`, `request_id`, `award_items` | Occurrence stable, jamais le seul `btp_works.work_id`. Lot/versions d'attribution #577/#587. |
| Métré d'exécution validé | `btp_takeoffs(kind='execution')`, `btp_takeoff_revisions` | Mesure structurée, provenance/révision, **pas** quantité contractuelle ou facture. Métré prévisionnel séparé, jamais modifié. |
| Intervention déclarée | `site_log_events(event_kind='intervention')` | `executed_quantity_milli`, unité, date, award et éventuelle quote line. Événement append-only de l'Artisan, **non** une validation technique. |
| Situation de travaux | `site_work_situations.lines` et événements | Quantité présentée puis éventuellement `quantityValidatedMilli`, période et workflow existants. `sourceEventIds` peuvent être vides sans fraude présumée. |
| **Association attestée** | Nouvelle `site_quantity_evidence_links` | Journal append-only de liens `link/unlink` entre les 3 objets, **un gestionnaire habilité** et un motif. Ne remplace aucune source. |
| Lecture de rapprochement | `site_quantity_evidence_snapshot_v1` + `reconcileExecutionQuantities` | Statuts de preuve `linked/unlinked/ambiguous/mismatched`; l'état `linked` ne signifie pas automatiquement quantités identiques, `quantityComparison` le précise. |

Le DTO distingue maintenant deux comparaisons **indépendantes et uniquement informatives** : `quantityComparison` = métré validé vs quantité **déclarée/présentée**, et `validatedComparison` = métré validé vs quantité **techniquement validée dans la situation**, seulement lorsqu'elle existe. `not_comparable` ne devient jamais `equal` par défaut. Une divergence explicite produit `measurement_differs_from_reported` ou `measurement_differs_from_validated`, sans modifier le statut historique d'association, les millimes de la situation ni un paiement. Un lien `linked` prouve une provenance, **pas** l'égalité de ces trois grandeurs.

### Protection
- Lecture de **preuves et métré privé** réservée au Client propriétaire ou Gestionnaire autorisé, pas Artisan, Client B, ni simple membre ; fonction SQL défensive et RLS `read_authorized_situation_evidence`.
- Création/suppression logique (`link/unlink`) seulement Gestionnaire disposant de `manages_project` **dans une transaction JWT**, sans UPDATE/DELETE réel ; contrôle action, IDs, version de situation, événement explicitement référencé sur sa ligne, attribution, unité et métré validé de la **même occurrence**. Révocation contrôlée avant replay idempotent.
- La lecture expose seulement le résultat quantité et unité de la révision validée, **jamais** les `canonical_inputs`, justifications brutes, coûts, clés privées ni preuves documentaires non autorisées.
- Le **Gestionnaire uniquement** peut voir au maximum **100 candidats de rapprochement** préfiltrés (même lot attribué, unité, occurrence active et métré d'exécution réellement validé). Un candidat est une **possibilité à choisir et attester avec motif**, **jamais** une association automatique. Le Client propriétaire voit les preuves déjà attestées, pas les candidats. Un indicateur `candidatesTruncated` prévient si la liste est tronquée.
- Si l'attribution est retirée ou si la situation change de révision, l'attestation précédente reste historisée mais **cesse d'être une preuve active** (statuts d'écart ou non rapproché).
- Un événement réutilisé dans une autre période signale une ambiguïté ; il n'est pas automatiquement supprimé d'une situation.
- Anciennes situations sans association demeurent lisibles, état `unlinked`, aucun backfill par similarité de libellé/quantité ; les liens sont rattachés à une révision de situation et deviennent périmés en cas de nouvelle révision.
- Aucun prix, devis, contrat, budget prévisionnel, facture, paiement, séquestre ou OCE modifié.

### API privée

`GET /api/projects/native-execution/quantity-evidence?project_id=<uuid>&situation_id=<uuid>`
: Renvoie une synthèse par ligne (statuts d'interventions/métrés, quantités milli, raisons, IDs documentés). Réponse privée `Cache-Control: private, no-store`.

`POST /api/projects/native-execution/quantity-evidence`
: `action='link'|'unlink'`, `project_id`, `situation_id`, `situation_revision`, `line_id`, `event_id`, `takeoff_id`, `takeoff_revision`, `work_item_id`, `reason`, `idempotency_key`. Pas d'autre champ. Transaction SQL enregistre l'action et son acteur. Le gestionnaire n'invente aucune correspondance.

### Composant UX prêt à intégrer avec CLAUDE 2 (#619)

`dao-frontend/components/execution-native/QuantityEvidencePanel.tsx` est une carte métier **isolée** : lectures privées avec JWT, état de preuve par ligne, sélection manuelle d'une paire intervention/métré compatible, motif obligatoire et annulation logique. Elle n'est **pas montée** dans `NativeWorkSituations.tsx` tant que CLAUDE 2 n'a pas terminé son raccordement dans le nouveau détail de situation (l'espace Artisan ne doit pas voir l'interface ni les candidats). Sans raccordement + recette navigateur, l'application DEV ne peut pas être déclarée fonctionnellement livrée, même avec trois gates CI verts.

### Recettes réelles

- `dao-backend/tests/integration/site-quantity-evidence-real.test.ts` : Auth **JWT réelle** sur Supabase jetable (`127.0.0.1:54321` strict), comparaison entre Client A, Client B, Artisan, Gestionnaire affecté, anonyme ; origine métré d'exécution, intervention et situation ; attestation et rejeu idempotent ; annulation traçable, révocation de rôle, réemploi de l'intervention dans deux périodes, intégrité de `award_items.agreed_millimes`. Jeux **synthétiques uniquement**.
- `dao-backend/tests/site-quantity-evidence-cases.mjs` : SQL PGlite sur migrations, permissions et chaîne métier.
- `dao-backend/tests/quantity-evidence.test.ts` : comparaison exacte BigInt, absence de double comptage, unités et granularité occurrence.

### Limites assumées
- Il ne s'agit **pas** d'une génération automatique de situations depuis les métrés. L'Artisan enregistre ses interventions via les APIs existantes ; sa situation demeure séparée. Le lien doit être **attesté explicitement**.
- Une mesure peut être réutilisée par plusieurs interventions liées : le moteur déduplique `takeoff.id` avant comparaison et ne la somme pas aveuglément. Un cas de partage de métrés avec surface partielle exigera une règle métier supplémentaire, **pas** une répartition proportionnelle fabriquée.
- L'association des zones/pièces de #619 S1/S3 est facultative et ne doit pas bloquer les historiques sans localisation.
- Les contrôles de permission SQL sont la source, pas le front. Les vues de détail futures du suivi #619 ne doivent utiliser que les nouveaux DTOs.
- **Preuves nécessaires avant fermeture :** tests PGlite JWT simulé, trois gates CI sur PR HEAD, revue indépendante PILOT 14, fusion, migration DEV effective + vérification des objets, recette DEV authentifiée Client/Gestionnaire/Artisan autre lot. Pas de PROD.

### Back-out
Migration additive uniquement ; rollback de la fonctionnalité = désactiver son endpoint tout en conservant `site_quantity_evidence_links` et ses événements. Ne jamais purger l'historique pour faire « disparaître » un rapprochement.
