# #1114 — Consultation mixte V2
Les lots des artisans connus restent privés. Le Client ajoute explicitement un lot distinct à consulter, avec métier, périmètre et budget facultatif. Le dossier passe par la revue D.A.O. existante avant publication. Aucun lot privé n'est sélectionnable pour publication.
Le contrôle SQL protège aussi les appels directs. L’en-tête candidat masque le titre, la description, les dates et le budget du chantier privé. Les lots sélectionnés conservent leur périmètre propre. La file D.A.O. et le sélecteur utilisent la même règle d’éligibilité.
Les projets historiques conservent leur parcours. Les tests PGlite couvrent le refus de publication privée, l’absence de publication partielle, le choix explicite, l’idempotence et la visibilité candidat. Les tests JWT et navigateur restent soumis à la CI.

## Reprise des prototypes et recette de référence

Le scénario permanent V2 reprend trois lots chez un artisan (démolition 2 000, fondations 8 000 et maçonnerie 15 000 TND), puis une plomberie seule en consultation. Le modèle SQL jetable contrôle l’atomicité de la publication. La recette d’intégration réelle teste également les quatre acteurs et l’attribution des trois offres directes via le moteur canonique.

- #1116 : le calcul V2 du carnet est distinct du budget indicatif historique. La recette de référence est reprise et renforcée. Le regroupement générique de budgets du prototype n’est pas appelé par V2.
- #1119 : la garde de publication, la file et le choix explicite sont intégrés pour les chantiers V2. Le prototype prévoyait aussi une protection des lots directs historiques et un changement explicite de mode. Ces comportements ne sont pas repris pour les projets anciens ; leur extension nécessite un arbitrage sur A12, sans conversion automatique.
- #1120 : identification du compte exact, refus, expiration, révocation, réutilisation et cloisonnement des lots V2. Le prototype prévoyait également la revendication des anciennes invitations sans e-mail ; la migration finale n’étend pas ce comportement aux invitations historiques.
- Revue A11 : l’écran dédié réutilise le tableau groupé et son panneau de détail. L’onglet Travaux historique juxtapose encore la gestion des lots et des ouvrages ; la séparation de cette interface doit être coordonnée avec #1010.

La comparaison des captures avec les planches V2 met en évidence des écarts de présentation (pictogrammes de synthèse, actions du carnet, densité et liste de suivi). La confidentialité de l’invitation avant identification prime sur les détails visibles dans les planches. Le visa visuel et la fenêtre SQL sont obligatoires avant intégration.
