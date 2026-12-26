# Versements d'un lot : du devis au solde (#850)

Suivi **déclaratif** des versements faits hors de D.A.O. Aucun mouvement d'argent, séquestre, quittance, facture,
dette ni montant exigible. Complète [le suivi des échéances](precontract-installment-tracking-v1.md) sans le modifier.

## Ce qui compte, et ce qui ne compte pas

| Notion | Source | Effet sur le versé |
| --- | --- | --- |
| Devis attribué | `award_items.agreed_millimes` | aucun |
| Avenant accepté | modification des travaux **et** prix acceptés (#587, #619 C7) | aucun ; change l'engagement révisé |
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

Le montant confirmé d'une échéance ne compte que les versements liés à la **version convenue** des conditions (#962) : après une
nouvelle version, un ancien versement reste dans le payé du lot sans être attribué à une autre échéance.

## Demande de paiement (#880)

L'Artisan titulaire demande un paiement : montant, objet, échéance autorisée facultative, titulaire du compte et RIB.
D.A.O. crée une référence `DAO-XXXXXXXX`. Le Client fait le virement **depuis sa banque**, puis déclare le versement,
qui reste lié à la demande ; l'Artisan le confirme par le circuit ci-dessus. Le Client peut aussi refuser avec un motif,
et l'Artisan retirer sa demande. Une demande n'est ni une facture, ni une dette, ni un montant exigible : elle ne change
ni le versé ni le solde.

- États calculés depuis les versements liés : à payer, partiellement payée, virement déclaré, réglée, refusée, retirée.
- Le total des demandes en cours ne dépasse jamais l'engagement du lot, ni une échéance son montant autorisé.
- Le RIB (20 chiffres, clé vérifiée) est lisible par les deux parties tant que la demande est en cours ; ensuite, seuls
  les 4 derniers chiffres restent affichés. Un Gestionnaire ne voit aucun compte.
- Un RIB différent de celui de la demande précédente est signalé au Client avant son virement.
- « Lot validé » ou « Lot pas encore validé » s'affiche avec la demande : dernier contrôle technique terminé et aucune
  réserve ouverte. C'est un repère : il ne bloque rien et ne vaut pas réception juridique.
- Le Client est notifié de la demande, l'Artisan d'un refus.

Les étapes qui mènent au paiement préviennent l'autre partie : conditions proposées, acceptées ou refusées ; échéance
déclarée, autorisée ou contestée ; situation de travaux soumise, validée, à corriger ou contestée.

Actions `request`, `request_withdraw`, `request_refuse` de `POST /api/projects/payments` (RPC
`lot_payment_request_command_v1`) ; `declare` accepte `requestId`.

## Situation du paiement du chantier (#880)

Décision d'Ahmed (24/12/2026) : elle est **automatique** dès qu'un versement est déclaré sur un lot attribué.
« Non payé » : aucun versement confirmé ; « Payé » : chaque lot attribué est couvert par ses versements confirmés,
avenants compris ; « Partiellement payé » : le reste. Le trop-versé d'un lot n'en compense pas un autre. Sans versement
en cours, la valeur choisie à la main s'applique. Le Client et le Gestionnaire affecté lisent le statut ; un Artisan est renvoyé
vers ses versements. Calcul à la lecture (`project_payment_status_v1`), sans effet juridique ni financier.

## Situations : pas de double comptage

Chaque ligne du devis est cumulée sur les situations validées puis plafonnée à sa quantité prévue ; une intervention
déjà comptée dans une situation antérieure est écartée ; une ligne sans prix au devis est signalée, jamais estimée.

## API

`GET /api/projects/payments?project_id=<uuid>` et `POST /api/projects/payments` avec `action`, `idempotencyKey` et les
champs de l'action : `declare`, `correct`, `attach`, `withdraw`, `confirm`, `dispute`, `cancel_request`,
`cancel_accept`, `cancel_refuse`, `history_state`, `history_confirm`, `history_reject`. RPC `lot_payments_snapshot_v1`
et `lot_payment_command_v1`. Le lot attribué est verrouillé à chaque commande ; un rejeu n'écrit rien.
`project_budget_v1` gagne `payments`, `paidMillimes`, `balanceMillimes` et `lots[].payments`.

## Écrans

- **Suivi du chantier › Versements** (`?section=versements`) : montants par lot, rapprochement devis → solde, déclaration,
  réponse, justificatifs, échéances convenues et liens vers conditions, périmètre et documents. Chaque rôle lit en une
  phrase ce qu'il peut faire ; seules les actions autorisées par la base sont affichées.
- **Budget** et **Synthèse** (« Argent du chantier ») reprennent les mêmes montants. « À préciser » remplace un montant inconnu.
- **Décisions** liste les versements, annulations et historiques qui attendent une réponse.
- **Bilan technique de réception** (`/app/native-execution/<id>/reception`) : contrôles, réserves, corrections et levées par
  lot, imprimable en PDF. Lecture des contrôles existants (#434) ; aucun montant, aucun effet juridique.

## Arbitrages à rendre avant tout effet financier ou juridique

Rien de ce qui suit n'est développé. Chaque point demande une décision du propriétaire, après avis juridique tunisien.

| Sujet | Question | Proposition |
| --- | --- | --- |
| Montant exigible | Quand une somme devient-elle due : échéance autorisée, situation validée, ou les deux ? | Garder le seul solde du contrat ; plus tard, afficher « échéances autorisées non versées » à titre indicatif |
| Réception juridique | Procès-verbal entre les parties : décidé et décrit dans [lot-reception-v1.md](lot-reception-v1.md) (#911). Quelle valeur juridique ? | Relecture par un juriste tunisien, avec #383 |
| Retenue de garantie | Un taux est-il convenu, sur quelle base, et quand est-elle libérée ? | La saisir d'abord comme condition convenue entre les parties, sans calcul automatique |
| Délais de garantie | Les durées convenues sont saisies au procès-verbal (#911). Quelles durées légales afficher ? | Aucune durée légale tant qu'un juriste ne l'a pas confirmée ; aucun départ depuis une levée de réserve ou un bilan technique |
| Trop-versé | Faut-il un remboursement ou un avoir ? | L'afficher seulement ; les parties règlent hors de D.A.O. |
