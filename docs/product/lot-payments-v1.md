# Versements d'un lot : du devis au solde (#850)

Suivi **déclaratif** des versements faits hors de D.A.O. Aucun mouvement d'argent, séquestre, quittance, facture,
dette ni montant exigible. Complète [le suivi des échéances](precontract-installment-tracking-v1.md) sans le modifier.

## Ce qui compte, et ce qui ne compte pas

| Notion | Source | Effet sur le versé |
| --- | --- | --- |
| Devis attribué | `award_items.agreed_millimes` | aucun |
| Avenant accepté | modification de périmètre **et** prix acceptés (#587, #619 C7) | aucun ; change l'engagement révisé |
| Échéance autorisée | `precontract_installment_events` | aucun : une autorisation n'est pas un versement |
| Travaux constatés | situations validées (P12) × prix unitaires du devis | aucun : valeur indicative |
| Versement déclaré ou contesté | `lot_payments` | aucun : affiché à part |
| **Versement confirmé** | confirmé par le bénéficiaire | **compte une fois** |

`engagement révisé = devis attribué + avenants acceptés` ; `solde = engagement révisé − versements confirmés`.
Une avance est un versement comme un autre : elle n'est jamais ajoutée une seconde fois au règlement.

**Inconnu n'est pas zéro.** `paidMillimes` et `balanceMillimes` restent `null` tant que l'historique du lot n'est pas
attesté complet par une partie et confirmé par l'autre. `confirmedMillimes` et `maxBalanceMillimes` (solde au plus)
restent disponibles. Au niveau du chantier, il faut que chaque lot attribué soit complet.

**Solde contractuel ≠ exigible.** D.A.O. ne calcule aucun montant exigible : la règle n'est pas décidée.

## Qui fait quoi

| Action | Client | Artisan titulaire | Gestionnaire affecté |
| --- | --- | --- | --- |
| Déclarer, corriger, retirer, joindre un justificatif | oui | non | non |
| Confirmer ou contester (motif) | non | oui | non |
| Demander l'annulation d'un versement confirmé | oui | oui | non |
| Répondre à la demande de l'autre partie | oui | oui | non |
| Lire | ses lots | ses lots | oui |

Un autre Artisan ou un autre Client ne voit rien. Une correction crée une nouvelle déclaration liée à l'ancienne.
Un justificatif est un document privé du chantier ; seul le titulaire du lot reçoit un accès, après le contrôle du
fichier. Les versements d'une attribution annulée restent lisibles, hors engagement et hors solde. Le rapport partagé
par lien ne contient aucun versement.

## Situations : pas de double comptage

Chaque ligne du devis est cumulée sur les situations validées puis plafonnée à sa quantité prévue ; une intervention
déjà comptée dans une situation antérieure est écartée ; une ligne sans prix au devis est signalée, jamais estimée.

## API

`GET /api/projects/payments?project_id=<uuid>` et `POST /api/projects/payments` avec `action`, `idempotencyKey` et les
champs de l'action : `declare`, `correct`, `attach`, `withdraw`, `confirm`, `dispute`, `cancel_request`,
`cancel_accept`, `cancel_refuse`, `history_state`, `history_confirm`, `history_reject`. RPC `lot_payments_snapshot_v1`
et `lot_payment_command_v1`. Le lot attribué est verrouillé à chaque commande ; un rejeu n'écrit rien.
`project_budget_v1` gagne `payments`, `paidMillimes`, `balanceMillimes` et `lots[].payments`.
