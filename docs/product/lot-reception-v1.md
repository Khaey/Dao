# Réception des lots et clôture du chantier — V1 (#911)

Décision d'Ahmed (25/12/2026) : le procès-verbal est **paramétrable**. S'il est coché, il est demandé ; sinon, il n'y en a pas.

## Choix du Client, chantier par chantier
| Choix | Effet |
| --- | --- |
| Rien de coché (défaut) | Aucun procès-verbal, aucune étape, aucun rappel |
| Procès-verbal obligatoire | Chaque lot attribué doit avoir un procès-verbal accepté par le Client et l'Artisan avant la clôture |
| + Exemplaire signé obligatoire | En plus, le PDF signé doit être ajouté |

Le choix peut changer à tout moment ; un procès-verbal existant reste lisible et peut être terminé.

## Petit chantier : rien à remplir
Règle d'Ahmed (25/12/2026) : un utilisateur simple garde toujours une utilisation simple. Sans procès-verbal demandé, réserve ouverte ni
versement en attente, le Client clôture en un clic, sans explication. Un solde inconnu (versements non suivis dans D.A.O.) n'est jamais un
point à régler. L'écran est le même pour tous les chantiers : Ahmed a préféré cet écran à une version réduite au seul bouton.

## Procès-verbal d'un lot
- Le Client ou l'Artisan titulaire le prépare, l'autre l'accepte ou le conteste avec un motif. Un silence ne vaut jamais accord.
- Contenu figé avec son empreinte : date (au plus tard aujourd'hui), réserves non levées, garanties convenues, remarques, montant, versements confirmés et solde. Une nouvelle version remplace l'ancienne, qui reste dans l'historique.
- Une réserve ajoutée après la préparation bloque l'acceptation : il faut une nouvelle version qui la reprend.
- Les réserves suivent leur circuit existant (#425), avant comme après la réception. L'écran montre leur état actuel.
- Garanties : cinq au plus, durée en mois saisie par les parties et comptée depuis la date écrite. Aucune durée légale n'est proposée.
- Un procès-verbal accepté ne se modifie plus.
- L'exemplaire signé est privé, contrôlé par le serveur (taille et vrai type du fichier), puis ouvert à l'autre partie.

## Clôture
Le Client seul clôture et peut rouvrir. L'écran liste les procès-verbaux, réserves, versements et soldes encore ouverts : un procès-verbal
demandé et manquant bloque, une réserve, un versement en attente ou un solde connu différent de zéro demande une explication. `project_stage` passe à `completed`, puis à `in_progress` à la réouverture.
Rien n'est verrouillé : réserves, versements et garanties restent utilisables.

## Limites
D.A.O. n'est pas partie et ne certifie rien. Aucun paiement, montant exigible, dette ou retenue. Un Artisan ne voit que ses lots ; un
Gestionnaire affecté lit, sans répondre ni ouvrir les exemplaires signés.

## Technique
Tables append-only `lot_receptions`, `lot_reception_events`, `project_closure_events`, `project_reception_rules` ; RPC `lot_receptions_v1`,
`lot_reception_command_v1`, `lot_reception_document_v1` (JWT) et `lot_reception_document_check_v1` (serveur). API
`GET|POST /api/projects/reception` ; écran `/app/native-execution/[id]?section=reception`. Notifications `reception_to_answer`, `reception_answered`.

## Reste ouvert
- Relecture du modèle et des durées légales de garantie par un juriste tunisien (#383).
- Retenue de garantie, correction d'un procès-verbal déjà accepté, signature en ligne et texte arabe dans le PDF.
- La boîte Décisions ne liste pas encore les procès-verbaux ; la notification mène à l'écran.
