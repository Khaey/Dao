# #635 — Convergence des intentions : création guidée vs proposition de description de lot

Statut : contrat BIS 3, 13/12/2026. **PR #648, migration unique `20261213110000_legacy_ai_lot_scope_guard_v1.sql` ; pas de déploiement DEV avant revue indépendante.** Ne pas confondre deux usages distincts.

| Parcours | Service actuel | Persistance et effet | Autorité |
|---|---|---|---|
| Client crée une maison/appartement avec assistant | `ProjectAssistantService` + `/api/projects/assistant`, #543/#620 | `project_assistant_drafts` versionnés, puis `create_project_from_assistant_draft_v1` | `project_work_items` pour ouvrages retenus, #577 |
| Client crée un chantier manuellement | `ProjectService`, lots/ouvrages manuels | `project_requests`, versions, `project_work_items` | `project_work_items` et version commerciale |
| Client demande une proposition sur **description d'un lot préexistant** | `AIService` + `/api/projects/ai` | `ai_runs` et `ai_proposals` historiques ; acceptation crée uniquement **une nouvelle `project_request_versions.scope`**, pas un ouvrage ou prix | Texte de périmètre du lot **en brouillon**, sans modifier `project_work_items` |
| Simulation publique avant connexion | #601, parcours de reprise vers l'assistant | Brouillon, pas une publication | Contrats de #601 et #543 |

## Verdict et décision conservatoire

Le flux `/api/projects/ai` est **un mock historique, pas le LLM Anthropic optionnel #620**. Son effet n'est ni une sélection de `btp_works`, ni un métré, ni une source de tarif : ce n'est **pas** un deuxième moteur BTP. Le conserver comme **« aide à rédiger la description d'un lot existant (ancien moteur, modèle mock) »** uniquement pendant la transition, avec libellé précis/permission explicite à faire valider par CLAUDE 2 #619. Ne pas le promouvoir comme assistant BTP équivalent.

La migration `20261213110000_legacy_ai_lot_scope_guard_v1.sql` :
- lie les nouvelles propositions à la version de lot exacte sur laquelle elles ont été produites ;
- exige un projet **et un lot en brouillon** à la génération et à l'acceptation ;
- bloque l'acceptation d'une proposition devenue périmée après édition (rejouer une proposition sur la version actuelle) ;
- verrouille les transactions concurrentes et préserve la version précédente, le statut accepté/rejeté et les historiques ;
- conserve les propositions anciennes `base_request_version_id IS NULL` en lecture/rejet, mais refuse leur acceptation sans régénération, **sans reconstruction arbitraire**.

**Aucune insertion ou suppression dans `project_work_items`** : accepter une description n'implique pas que les ouvrages du chantier soient modifiés. Toute sélection d'ouvrage nouveau utilise la commande canonique #577 et les contrôles de publication/attribution #587.

## Contrat API/DTO rétrocompatible

`AIService` expose désormais sur les réponses de **génération, lecture historique et rejet** les métadonnées en ajout **`proposalKind: "lot_scope_text"`** et **`contractVersion: 1`**. Le résultat de `accept_ai_proposal` reste inchangé : c'est **la vraie ligne `project_request_versions` créée**, pas un document BTP ni une estimation. La réponse historique inclut `base_request_version_id` pour identifier la version initiale ; `NULL` signifie proposition ancienne à régénérer avant acceptation. Les consommateurs ignorant ces champs continuent à fonctionner.

L'API n'ajoute aucun moteur ; le mock propose seulement une reformulation descriptive. **Ne pas représenter ce fournisseur comme un LLM réel**. L'assistant `ProjectAssistantService` #620 garde son contrat propre et ses modèles optionnels sans interférence.

**Test réel CI** : `dao-backend/tests/integration/legacy-ai-real.test.ts` exerce une session Auth/JWT Client A, Client B, anonyme sur Supabase **jetable** `127.0.0.1:54321` ; traite génération/acceptation/rejet, modification concurrente du lot, changement de version projet draft→review, immuabilité des versions et absence d'écriture `project_work_items`.

## Dépendances

- **CLAUDE 2 #619** : libellés/accès mobile/PC et distinction visuelle « description de lot » vs « assistant BTP » ; BIS 3 ne modifie pas les écrans.
- **BIS 2 #614/#629** : applicabilité catalogue et prix exclusivement ; le mock historique n'a aucun accès aux coûts ni suggestions sourcées.
- **BIS 1 #605** : rejouer la migration sur pile jetable puis contrôle Git↔DEV réel après merge, sans faux PASS.
- **PILOT 14** : valider indépendamment la décision de conserver une action de reformulation de texte sous son nom propre plutôt que de supprimer une API encore consommée par `projects/[id]`.

## Suite de tests à fournir après cette première tranche

- JWT Client propriétaire/Client B/staff, lot open/draft/published/attributed, proposition acceptée/refusée, rejouée, périmée après modification et concurrences.
- Aucun ouvrage ajouté/supprimé, aucune quantité/prix inventé, historique de `project_request_versions` et `ai_proposals` conservé, parcours manuel inchangé.
- Unité : tests `legacy-ai-scope.test.ts`. Intégration : schéma jetable + recette authentifiée sur DEV après fusion, pas avant.

Sans la recette SQL/DEV de ces cas, #635 reste **ouverte** et le présent document n'est pas une clôture.
