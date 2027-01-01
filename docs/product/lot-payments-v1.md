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

L'Artisan titulaire demande un paiement : montant, objet, échéance facultative, titulaire du compte et RIB (ou un lien de carte).
D.A.O. crée une référence `DAO-XXXXXXXX`. Le Client fait le virement **depuis sa banque**, puis déclare le versement,
qui reste lié à la demande ; l'Artisan le confirme par le circuit ci-dessus. Le Client peut aussi refuser avec un motif,
et l'Artisan retirer sa demande. Une demande n'est ni une facture, ni une dette, ni un montant exigible : elle ne change
ni le versé ni le solde.

- États calculés depuis les versements liés : à payer, partiellement payée, virement déclaré, réglée, refusée, retirée.
- Le total des demandes en cours ne dépasse jamais l'engagement du lot, ni une échéance son montant convenu.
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

## Façons de payer un lot (#967)

Décision d'Ahmed (26/12/2026) : le manuel reste toujours disponible, tout le reste s'active ou se désactive. Deux questions
séparées, posées dans les Versements ; rien n'est obligatoire et un lot sans façon de payer convenue fonctionne comme avant.

| Quand payer | Comment payer |
| --- | --- |
| Par lot, en une fois (toujours proposé) | Virement direct (toujours proposé) |
| Par étape, chaque mois, par sous-lot, dates et montants libres | Virement après vérification de l'étape par D.A.O. |
| Avance facultative, combinable avec tout le reste | Carte : lien Konnect ou Flouci de l'Artisan (éteint par défaut) |

- Le choix est une version des [conditions](precontract-agreement-v1.md) : une partie propose, l'autre accepte ou propose autre
  chose. La somme des échéances égale toujours le montant attribué ; les autres conditions sont reprises sans changement.
- L'Artisan demande une échéance en un clic. Une échéance n'a plus besoin d'être déclarée, vérifiée puis autorisée ; seule une
  échéance contestée bloque la demande.
- **Vérification D.A.O.** : si les deux parties l'ont choisie, chaque demande autre qu'une avance arrive dans « Étapes à vérifier »
  (Gestionnaire du chantier ou Admin, jamais une partie au lot). Avis : vérifiée, ou à corriger avec un motif ; l'Artisan corrige
  puis renvoie. C'est un avis technique, pas une garantie : le Client peut toujours payer sans attendre, et l'écran le lui dit
  quand le délai est dépassé. Historique append-only `lot_payment_checks`.
- **Photos** : l'équipe D.A.O. voit les photos du carnet de ce seul lot, pour une demande à vérifier. L'Artisan en est averti. Les
  droits de lecture des photos (RLS) ne changent pas : la base choisit les photos, le serveur signe des liens d'une heure.
- **Carte** : seul un lien `https` de `konnect.network` ou `flouci.com` est accepté. Le paiement se fait hors de D.A.O. ; le Client
  déclare ensuite son versement et l'Artisan le confirme.
- **Rappel** au Client et à l'Artisan avant une échéance datée et non payée, une seule fois par échéance.
- **Paramètres › Paiement** (Admin) : clés `payments.*`. Une limite ou un arrêt vaut pour les nouvelles propositions ; ce qui est
  déjà convenu reste valable.

RPC `lot_payment_check_command_v1` (`check_verify`, `check_fix`, `check_resubmit`), `lot_payment_checks_v1`,
`send_payment_reminders` ; lecture `GET /api/projects/payments?checks=all|<uuid>`.

## Argent confié à un intermédiaire (#986)

Décision d'Ahmed (27/12/2026) : le Client peut confier l'argent de chaque échéance à un intermédiaire, qui paie l'Artisan après
vérification de l'étape. Mode **facultatif, éteint par défaut**, réglé dans Paramètres › Paiement (`payments.held`) ; il remplace les
clés `payments.bank` et `payments.escrow`. Le virement direct reste toujours proposé.

- **Le logiciel ne déplace aucun argent.** Chaque virement se fait à la banque, puis la personne concernée le confirme : date et référence
  obligatoires pour l'équipe D.A.O. Aucun mouvement n'est déduit ni déclenché automatiquement.
- **Un seul intermédiaire actif** (D.A.O., banque ou prestataire) : nom, titulaire et RIB saisis par l'Admin. Un accord garde
  l'intermédiaire choisi à sa signature. Si D.A.O. garde l'argent, un agrément peut être exigé (loi 2016-48) : le réglage le rappelle.
- **Parcours d'une échéance** : à déposer → déclaré par le Client → reçu → étape terminée (l'Artisan donne son RIB) → vérifiée ou à
  corriger → Artisan payé. Une avance n'est pas vérifiée. Le versement est alors inscrit et l'Artisan le confirme comme les autres.
- **Retour au Client** : demandé avec un motif, seulement avec l'accord de l'Artisan, puis confirmé par l'équipe.
- Tant que de l'argent est confié, le mode de paiement du lot ne change plus et l'attribution ne s'annule pas ; les dates restent modifiables.
- RIB de l'intermédiaire montré au Client seul, RIB de l'Artisan à l'équipe seule. L'équipe est le Gestionnaire du chantier ou l'Admin,
  jamais une partie au lot. Historique append-only (`lot_held_deposits`, `lot_held_events`).

RPC `lot_held_command_v1` (`held_*`), `held_payments_v1`, `payment_holder_v1` ; lecture `GET /api/projects/payments?held=all|<uuid>` ;
écran équipe `/app/dao/held-payments`.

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

## Lecture dans le budget et le suivi

Le budget privé du chantier reste réservé au Client propriétaire et au gestionnaire affecté.
L’Artisan consulte uniquement les résumés financiers de ses attributions via la lecture des paiements.
Chaque lot conserve son montant attribué, ses modifications acceptées, son engagement révisé et ses versements par état.
Les versements en attente ou contestés ne réduisent pas le reste. Un historique incomplet laisse le payé et le solde
« À préciser ». Un solde maximal négatif indique toutefois un trop-versé certain sur ce lot.
Aucune compensation entre lots n’est effectuée.

Le lien vers les modifications des travaux utilise `?section=perimetre&lot=<awardItemId>`.
Le suivi sélectionne le lot autorisé demandé et se synchronise lorsque la query change.
Les droits restent déterminés par les lectures existantes.

Les quatre indicateurs du budget restent sur une rangée. Une explication sous le groupe précise
l’absence d’estimation ou d’attribution selon les données disponibles.
