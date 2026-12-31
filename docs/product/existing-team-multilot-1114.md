# #1114 — J’ai déjà mon artisan : contrat de transition (WIP)
 
Mandat du 31/12/2026, DEV 21 responsable A01–A12. [Issue canonique](https://github.com/Khaey/Dao/issues/1114). Ce document décrit le code existant et la cible du mandat, **pas une fonctionnalité activée ni une validation des écrans V2**.
 
## Réutilisation du socle
- Chantier `projects`, lot `project_requests` et version `project_request_versions` restent les unités canoniques. `create_client_existing_team_project` est transactionnel, et `p_project_id` protège contre un doublon de création (#1057). Aujourd'hui un artisan implique un e-mail et une invitation sur le lot principal ; d'autres lots peuvent être rattachés au membre après acceptation.
- `project_invitations` et `project_members` : token hashé, échéance, révocation, rôle, adhésion. Le parcours actuel attache automatiquement le lot principal après réponse ; le parcours sans identité préétablie doit interposer la confirmation explicite du Client avant tout rattachement.
- `submit_direct_offer_v1` et `direct_offers_v1` sont le circuit court existant. `award_bid_item_atomic` reste l'autorité d'attribution ; pas de deuxième offre, attribution, contrat, échéancier ou moteur de prix. Les offres directes sont privées et excluent une publication vivante sur le même lot.
- `publish_project` utilise les snapshots de la version approuvée ; une publication possède des `publication_requests`. Le formulaire Gestionnaire présélectionne des lots sans membre et permet également de sélectionner des lots rattachés. Le contrôle doit devenir un contrôle de l'intention *par lot*, côté base, et non une inférence depuis un statut ou une invitation.
- `project_budget_v1`, carnet d'exécution par award, paiements et réception : moteurs existants. Un budget indicatif ou un paiement personnel noté ne constitue pas un prix convenu, une confirmation ou un versement effectué par D.A.O.
 
## Transitions cibles et tests
 
| État/commande | Client propriétaire | Artisan authentifié | Gestionnaire | Candidat externe / Architecte |
| --- | --- | --- | --- | --- |
| Préparer lot, artisan et budget indicatif | Ajoute/modifie/retire avant confirmation | Aucun droit implicite | Pas de choix commercial | Aucun droit implicite |
| Suivi personnel sans compte | Notes privées « Noté par vous » | Aucun accès | Aucun partage implicite | Aucun accès |
| Invitation émise | Choisit transport, révocation, expiration ; identifiant de lot stable | Aperçu limité, accepte/refuse la demande | Pas d'accord ni attribution | Aucun accès aux données d'invitation |
| Identification et rattachement | Confirme explicitement le compte identifié ; refuse/révoque | Attend la confirmation, pas de prix/coordonnées privées avant identification | Aucun rattachement forcé | Aucun accès |
| Participation acceptée | Gère le périmètre | Ses lots et droits explicites | Revue selon affectation | Aucun accès commercial via participation |
| Consultation lot par lot | Choisit explicitement de consulter | Peut répondre si publication et droits | Publie seulement les lots consentis et approuvés | Candidat : snapshots des lots publiés ; Architecte : mandat existant seulement |
| Offre / contre-proposition / accord | Consulte et choisit, conteste | Propose/modifie/refuse son propre scope/prix | Revue indépendante | Pas de prix concurrents |
| Attribution | Action explicite, invariant unique par lot | Titulaire du lot | Droits d'assistance existants sans extension | Aucun accès implicite |
| Contrat/avenant | Moteur existant et versions immuables | Même version, consentements propres | Contrôles existants | Aucun droit contractuel implicite |
| Réalisation / paiement / réception | Note, confirme/conteste, décision finale | Déclare sur ses lots | Contrôles applicables | Architecte : seulement le mandat technique |
 
Une acceptation d'invitation ne vaut ni accord sur le prix, ni attribution, ni signature, ni exécution. Une approbation Gestionnaire ne vaut pas instruction de publication. Aucun champ de prix n'est une identité. Un lien ou un téléphone n'est pas une preuve suffisante d'identité.
 
## Tranches, compatibilité et validation
 
1. A07–A09/A12 : consentement explicite de consultation par lot, compatibilité des anciens dossiers (aucune conversion automatique), exclusion des lots directs de la file et garde SQL sur les insertions de publications ; protéger les snapshots existants et les offres historiques. Prévoir le retour au comportement historique **sans annuler les publications ni effacer les événements historiques**. Pas de migration appliquée à ce stade.
2. A01/A02/A11 : identité stable d'un artisan même sans compte, préparation de plusieurs vrais lots, métier et budget indicatif par lot ; sous-totaux via le module `project-journey/budget.ts` (état complet/partiel/absent/zéro). Aucun regroupement par nom ni double compte. Le composant ouvrages doit conserver les commandes et filtres actuels ; coordination #1010, pas de modification du moteur métré.
3. A03–A05 : transport optionnel et confirmation d'identité ; invalidation lors des refus/expirations/révocations ; autorisations serveur, absence de données privées avant rattachement. Pas de SMS/WhatsApp automatique.
4. A06/A10 : réutiliser les offres directes, préaccord/contrat, trace des versions et le suivi par lot ; maintenir le suivi personnel privé distinct des confirmations bilatérales.
 
Le test synthétique de référence est ajouté à `private-direct-offers-real.test.ts` en utilisant les RPC déjà existantes : trois lots privés (2 000, 8 000, 15 000 TND), même membre au total de 25 000 TND, plomberie seule sélectionnée en publication. Il vérifie la séparation acceptation/attribution, revue/publication, accès concurrent, total attribué sans contrat automatique. Il ne prouve **pas** encore la préparation des trois lots avant confirmation, le nouveau blocage serveur de la publication, la confidentialité d'un rattachement téléphone/lien ni la V2.
 
La fonction de regroupement budgétaire réutilise `summarizeLotBudgets`. Les IDs stables dédupliquent une jointure identique et les versions contradictoires sont refusées ; le budget inconnu reste inconnu. Elle attend son intégration dans le parcours V2.
 
Avant tout nouvel écran hors V2, soumettre en privé à Ahmed ; V2 précise non disponible dans le dépôt au préflight. Captures Deck 1440/390 et FR/ar-TN sur le SHA de l'implémentation. CI jetable, guides MCO/PILOT ; réserver la fenêtre SQL et vérifier la parité DEV avant tout déploiement. Aucun changement de configuration, données réelles ou activation PROD.
