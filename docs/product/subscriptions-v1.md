# Abonnements par profil (v1)

Statut : développé, **éteint par défaut**. Le choix entre abonnement et commission, et les prix, restent à valider par le
propriétaire (#974). Migration `20270101010000_subscriptions_v1`.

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
| Client | 1 chantier en cours | Suivi plus 29 TND : illimité |
| Architecte, bureau d'études, contrôleur | 2 missions en même temps | Pro 59 TND : illimité |
| Entreprise (99 TND), Fournisseur (49 TND) | | Visibles de l'Admin seul, non vendables : fonctions à construire |

Durées : 1, 3 ou 12 mois (12 mois au prix de 10). Sous-traitant et représentant local : toujours gratuits.

## Ce qui compte dans une limite

- **Client** : chantiers en préparation ou ouverts dont il est propriétaire. Un chantier archivé ou clôturé libère la place. Un
  chantier ouvert pour lui par quelqu'un d'autre n'est jamais refusé.
- **Artisan** : première offre envoyée sur une publication publique, par mois civil (heure de Tunis). Ni les révisions, ni les réponses à une invitation.
- **Technique** : missions actives, hors représentant local. Seule l'acceptation d'une mission de plus est refusée.

Contrôle en base par déclencheurs (`subscription_guard_*`, code `P0001`, indice `subscription_limit`).

## Accès

- `/app/abonnement`, `GET/POST /api/subscriptions` : `subscription_mine_v1`, `subscription_command_v1`.
- `/app/dao/subscriptions`, `GET/POST /api/dao/subscriptions`, Admin seul : `subscription_admin_v1`, `subscription_admin_command_v1`.
- Tables dans `dao_private`, fermées ; historique `subscription_events` en ajout seul. Montants en millimes entiers.
- Activation impossible sans titulaire et RIB valides. Rappel : `send_subscription_reminders`, dans `ReminderWorker`.

## À trancher avant la première activation

Modèle et prix ; facturation (à vérifier avec un comptable) ; mention dans les conditions d'utilisation.

## Commission par chantier (écrans seuls, 28/12/2026)

Décisions du propriétaire (28/12/2026) : **le Client n'a pas d'abonnement, il paie une commission** ; l'Artisan et l'entreprise ont un
abonnement. D.A.O. négocie avec le Client puis l'Admin choisit, **chantier par chantier** : un pourcentage de chaque paiement à l'Artisan,
un montant fixe à la signature du contrat, ou aucune commission. L'abonnement Client décrit plus haut et sa limite d'un chantier sont donc à retirer.

- Le Client accepte avant que la commission s'applique ; un changement ne touche pas les paiements déjà faits. L'Artisan ne la voit pas.
- L'argent des travaux ne passe pas par D.A.O. : deux virements séparés, ou un partage fait par le prestataire de paiement (à confirmer avec Flouci).
- Écrans : `components/commission/`, simulés par `tests/public/commission.spec.ts`. **Base et API à construire** après accord sur les écrans.
