# Abonnements et commission (v1)

Statut : développé, **éteint par défaut**. L'Artisan et l'entreprise ont un abonnement, le Client paie une
commission (propriétaire, 28/12/2026). Les prix restent à valider (#974). Migrations `20270101070000_subscriptions_v1` et
`20270101080000_project_commission_v1`.

## Principes

- Tant que l'Admin n'active rien, aucune limite ne s'applique et l'entrée « Mon abonnement » n'apparaît pas.
- Paiement par virement bancaire, hors de D.A.O. L'abonné signale son virement, l'Admin confirme après l'avoir vu sur le compte.
  Aucun prélèvement, aucun renouvellement automatique, aucune facture émise par D.A.O.
- Une échéance dépassée est signalée. La formule reste ouverte jusqu'à ce que l'Admin prolonge ou repasse en gratuit. Cela vaut aussi pour l'essai.
- Une limite ne touche qu'une **nouvelle** action. Chantiers, offres, documents, messages et contrats existants restent accessibles.

## Formules proposées (réglables dans Admin › Abonnements)

| Profil | Gratuit | Payant, par mois |
| --- | --- | --- |
| Artisan et entreprise | 3 offres par mois sur les DAO publics ; invitations illimitées | Pro 39 TND : illimité |
| Architecte, bureau d'études, contrôleur | 2 missions en même temps | Pro 59 TND : illimité |
| Entreprise (99 TND), Fournisseur (49 TND) | | Visibles de l'Admin seul, non vendables : fonctions à construire |

Durées : 1, 3 ou 12 mois (12 mois au prix de 10). Sous-traitant et représentant local : toujours gratuits.

## Ce qui compte dans une limite

- **Artisan** : première offre envoyée sur une publication publique, par mois civil (heure de Tunis). Ni les révisions, ni les réponses à une invitation.
- **Technique** : missions actives, hors représentant local. Seule l'acceptation d'une mission de plus est refusée.

Contrôle en base par déclencheurs (`subscription_guard_*`, code `P0001`, indice `subscription_limit`).

## Accès

- `/app/abonnement`, `GET/POST /api/subscriptions` : `subscription_mine_v1`, `subscription_command_v1`.
- `/app/dao/subscriptions`, `GET/POST /api/dao/subscriptions`, Admin seul : `subscription_admin_v1`, `subscription_admin_command_v1`.
- Tables dans `dao_private`, fermées ; historique `subscription_events` en ajout seul. Montants en millimes entiers.
- Activation impossible sans titulaire et RIB valides. Rappel : `send_subscription_reminders`, dans `ReminderWorker`.

## À trancher avant la première activation

Prix ; facturation (à vérifier avec un comptable) ; mention dans les conditions d'utilisation.

## Commission par chantier (Client)

Décisions du propriétaire (28/12/2026) : le Client n'a pas d'abonnement, il paie une commission. D.A.O. négocie, puis l'Admin choisit
**chantier par chantier** : un pourcentage de chaque paiement à l'Artisan, un montant fixe à la signature du contrat, ou rien. Écrans validés le même jour.
Pas de formule Client Pro : la commission seule donne tout. Le Client l'accepte avant de voir
l'analyse des devis ([règles](btp-estimates.md#analyse-des-devis-pour-le-client-1012)). L'écran dit « Rien à payer aujourd'hui », jamais « 0 TND » (propriétaire, 29/12/2026).

- **Éteinte par défaut** : un chantier sans réglage n'a pas de commission, et l'Admin ne peut rien fixer avant d'avoir enregistré le RIB de D.A.O. (Abonnements, Formules et réglages).
- **Accord du Client** : la proposition ne s'applique qu'une fois acceptée ; l'ancienne reste en vigueur en attendant. « Sans commission » s'applique tout de suite.
- **Pourcentage** : chaque versement déclaré garde le taux accepté ce jour-là. Une correction garde le taux d'origine ; un versement retiré, remplacé ou
  annulé ne compte plus. Un versement daté d'avant l'accord n'est pas concerné.
- **Montant fixe** : dû une fois, quand un contrat du chantier est signé par le Client et l'Artisan ; le Client est alors prévenu. Sans contrat signé, rien n'est dû. Une fois viré, la commission du chantier ne change plus. Dans un contrat à trois signatures, D.A.O. ne
  signe qu'une fois ce virement confirmé (refus `contract_commission_due`) ; elle peut toujours demander une correction.
- **Deux virements séparés** : l'argent des travaux va à l'Artisan, la commission à D.A.O. (référence `COM-…`, propre au chantier). Le Client signale, l'Admin confirme
  ou refuse avec un motif. Un paiement par carte ne règle que l'Artisan. Le paiement unique partagé attend la réponse de Flouci.
- Une commission due ne bloque aucun paiement. L'Artisan ne la voit jamais : lecture réservée au Client propriétaire et à l'Admin.
- TVA 19 % ajoutée, figée avec chaque proposition ; à valider avec un comptable avant le premier encaissement, comme la responsabilité de D.A.O. avec un juriste.
- API `GET/POST /api/projects/commission` : `commission_v1`, `commission_command_v1`, `commission_admin_v1`. Tables fermées dans `dao_private`, historique en ajout seul.
