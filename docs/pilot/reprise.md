# D.A.O. — Reprise commune des équipes

Référence commune Codex et Claude, établie le 30 décembre 2026 pour [#1108](https://github.com/Khaey/Dao/issues/1108). Chaque agent met à jour les éléments qui changent dans son périmètre. Aucun compte de chat n’est une source de vérité partagée.

## Livraison des corrections validées

Décision d’Ahmed du 30 décembre 2026 pour toutes les équipes D.A.O., Codex et Claude compris. Pour les corrections validées, conserver la promotion automatique de main vers dao.tn après réussite de la CI et du déploiement DEV. L’ancienne consigne générale « aucun changement en production » ne bloque plus ces fusions. Ne pas modifier DAO_PROD_ENABLED. Respecter les contrôles, les visas Deck et les restrictions propres à chaque mission. Cette autorisation ne couvre ni les interventions directes en production, ni l’activation de fonctions sensibles, ni la publication de tarifs. Vérifier séparément les résultats DEV et dao.tn et consigner les SHA dans le ticket.

[Décision commune du 30 décembre](https://github.com/Khaey/Dao/issues/1108#issuecomment-8233179072).

## Au début ou après une interruption

1. Vérifier le dépôt Khaey/Dao, le vrai SHA de main et la branche de travail. Préserver les modifications locales et celles des autres agents. Utiliser une branche isolée.
2. Lire l’issue de mission, le dernier point utile, les PR liées et leurs contrôles. Vérifier le responsable avant de coder. Après une longue absence, confirmer en lecture seule l’identité et les droits des connexions nécessaires. Une lecture réussie ne prouve pas le droit de publier une PR.
3. Distinguer une décision validée, une proposition et un constat daté. Les dernières décisions explicites d’Ahmed priment sur les anciennes passations. Une PR ouverte ne décrit pas le code de main. Un changement fusionné ne prouve ni le déploiement ni l’activation.
4. Si une étape attend une validation, poursuivre les travaux indépendants autorisés. Corriger les erreurs d’outil récupérables et éviter les relances identiques. Ne jamais modifier les droits ou contourner une protection pour se débloquer.

## Développer et corriger sans attendre entre chaque ajustement

Consigne commune du 2 janvier 2027 ([#1108](https://github.com/Khaey/Dao/issues/1108), [application à #1124](https://github.com/Khaey/Dao/issues/1124#issuecomment-8298441458)). Elle s’applique aux nouvelles fonctionnalités comme aux corrections.

1. Un responsable part du dernier résultat utile. Identifier le cas à faire passer et le cas voisin que le changement risque de casser. Les vérifier ensemble dans l’environnement local isolé. S’il manque, préparer un changement cohérent pour la CI et signaler les vérifications locales indisponibles.
2. **Un envoi par étape cohérente.** Regrouper les commits de code, tests, traductions et documentation associés. Sur une PR même en brouillon, un envoi peut annuler le précédent et relancer plusieurs suites sur le diff cumulé. Déposer les bilans et liens d’artefacts en commentaire. Maintenir les [sauvegardes de reprise](../ai-context/WORK_CHECKPOINTS.md) avant contrôle long, pause ou limite de quota.
3. Pendant la CI, préparer le raccord local, les données fictives et les contrôles complémentaires en parallèle. Un seul intégrateur assemble les branches. Réutiliser les preuves du même SHA avec les mêmes entrées. Dès qu’une dépendance est satisfaite, poursuivre les étapes déjà autorisées.
4. Avant livraison, vérifier la base et le candidat intégré sous les trois contrôles obligatoires et les validations applicables (public, droits, SQL, finances, visa visuel). Conserver la parité et la recette du SHA activé. Les contrôles ciblés de développement ne remplacent aucun contrôle de livraison.

### Choisir le premier contrôle utile

Exemples avec les dépendances installées, en local sans secrets DEV ou production. Adapter la sélection au changement.

- **Interface et traductions** — Réutiliser le serveur local. Vérifier la vue touchée sur PC/mobile et dans les langues concernées. Pour les types, dans `dao-frontend`, utiliser `npx --no-install tsc --noEmit --incremental`.
- **API et métier** — Dans `dao-backend`, après compilation à jour avec `npm run build`, cibler le fichier concerné, par exemple `node --test dist/tests/site-photos-handler.test.js`.
- **SQL, droits, paiements** — Cibler sur base jetable le contrat et le scénario d’intégration concernés, y compris les refus, l’historique et les montants selon le risque.

Exemple du menu partagé de #1154, depuis `dao-frontend`. Vérifier les deux parcours sur PC et mobile, chacun avec son propre serveur local. Pour le Client avec les données simulées de la suite publique, utiliser les paramètres fictifs de [la validation publique](../../.github/workflows/public-homepage-validation.yml).

```sh
PLAYWRIGHT_WEB_SERVER_COMMAND='npm run dev' npx --no-install playwright test -c playwright.public.config.ts tests/public/simple-client.spec.ts -g 'Synthèse d.un chantier neuf'
```

Pour le Gestionnaire, utiliser uniquement [la pile Supabase jetable configurée](../e2e-environments.md) et le serveur applicatif qui lui correspond. Arrêter tout serveur d’une autre cible avant ce contrôle.

```sh
node tests/e2e/verify-supabase-target.mjs && npx --no-install playwright test tests/e2e/workspace-navigation.spec.ts -g 'Gestionnaire .*navigation mobile'
```

## Où publier après chaque travail

| Ce qui a changé | Mise à jour à effectuer par le responsable |
|---|---|
| Code, tests ou documentation | Publier les changements utiles et non sensibles sur sa branche. Maintenir la description de la PR à jour avec son périmètre, le lien vers l’issue, les limites et les preuves du dernier SHA. Brouillon pour le travail incomplet. |
| Diagnostic, audit, résultat ou blocage | Un point daté dans l’issue de mission à chaque jalon, y compris à la fin ou avant une interruption prévisible. Pour une analyse seule, ce point suffit. Si publication interdite, respecter le canal autorisé. |
| Décision durable validée par Ahmed | Ajouter la date, la décision, son champ et sa source partageable dans [decisions.md](../decisions.md) et signaler ce qu’elle remplace. Une proposition reste dans l’issue. |
| Architecture, données, procédure ou parcours | Actualiser la documentation concernée dans la même PR, dont [architecture.md](../architecture.md) si nécessaire. Pour un parcours décrire acteurs, droits, état d’activation et test de référence. |
| Affectation, transfert ou fin de mandat | Modifier l’issue et, si la responsabilité durable change, [agents.md](../agents.md). Un responsable unique par chantier. |
| Fusion et déploiement | Ajouter les preuves après fusion dans l’issue, distinguer DEV et dao.tn. Ne clôturer que le périmètre prouvé. Lier les écarts restants à leur suivi. |

Ne pas recopier tous les tickets dans les fichiers ni créer une PR vide pour une mise à jour de statut. Si l’écriture est impossible, conserver le travail, fournir les changements exportables en privé et signaler précisément la publication manquante. Voir la [procédure de reprise](../ai-context/WORK_CHECKPOINTS.md).

### Modèle de fin de travail

- Date, agent, issue, périmètre réalisé et limites.
- Branche, PR et SHA effectivement publié, ou analyse seule.
- Tests et liens des exécutions, avec PASS, FAIL, PENDING ou UNTESTED. Accord visuel si applicable, sans publier les captures privées.
- Documentation modifiée ou aucun changement durable. Fusion, version déployée et recette par environnement si concerné.
- Reste à faire, responsable, prochaine action et éventuel blocage prouvé.

Le dépôt est à traiter comme public. Aucun identifiant de connexion, secret, donnée personnelle, document privé, capture de recette privée ou information confidentielle. Un commentaire GitHub ne réveille pas un agent arrêté.

## Environnements et parcours à repérer

- Application Next.js et TypeScript, backend et Supabase avec Auth, PostgreSQL, RLS et Storage. [Architecture](../architecture.md) et [recettes](../e2e-environments.md). CI jetable pour les scénarios destructifs. DEV partagé sur dao-dev.logiclab.fr, site public dao.tn séparé. Vérifier la cible effective avant toute opération. Ne jamais déduire une autorisation d’un accès technique.
- Client et Artisan : simulation et prix (#629, #1098), création, publication, offres, attribution et suivi (#915, #979), démo (#853). Conserver le référentiel commun, ne pas inventer de tarif. Distinguer prix de test et prix publiables.
- Devis et missions Architecte (#1012, #1014), métrés (#1010), matériaux (#936), carnet (#926), alertes (#1027), paramètres (#1091). Vérifier mandat, confidentialité, quantités et cohérence des montants entre profils.
- Contrat et avenants (#900, #1007, #1083), échéancier et paiements (#967, #850), réception (#911). Distinguer déclaré, confirmé et contesté. Ne jamais assimiler une recette à un paiement réel.
- Fournisseur et location (#1088), commission et abonnements (#974), intermédiaire (#986). Vérifier séparément les réglages et l’accès effectif de chaque profil. Aucun droit d’activation financière accordé par ce guide.

Ces références orientent la recherche. Vérifier les [PR ouvertes](https://github.com/Khaey/Dao/pulls) et les [exécutions](https://github.com/Khaey/Dao/actions) avant de reprendre une mission.

## Normes visuelles D.A.O. — toutes les équipes (30 décembre 2026)

La maquette 5 « Deck » est l’unique référence pour tous les écrans Client, Artisan et Architecte. Ces règles s’appliquent à toute personne qui modifie ou vérifie ces écrans, démo comprise. Les règles transversales ci-dessous couvrent aussi les autres profils indiqués.

**Avant toute fusion d’un écran modifié**, comparer les captures PC à 1 440 px et mobile à 390 px à la maquette, puis transmettre les deux en privé. PILOT peut valider les corrections conformes à Deck par délégation d’Ahmed. Ahmed valide les autres changements visuels. Attendre ce visa avant toute fusion directe ou activation de la fusion automatique, même si la CI est verte. Cette règle prévaut sur les consignes générales de livraison rapide. Les contrôles techniques obligatoires restent en vigueur.

### Thème et composants

- Utiliser exclusivement les composants et jetons partagés. Aucun style local.
- Palette sable, encre et orange. Cartes sable `#fbf8f4`. Fonds transparents pour les champs, puces, boutons et lignes, sauf les états pleins définis ci-dessous.
- Rayons de 8 px pour les puces, 10 px pour les champs et boutons, 7 px pour les pastilles d’état et 14 px pour les tuiles.
- Bandeau supérieur des tuiles de 4 px en orange `#F26B1D`, encre `#14211F`, ambre `#E8A317` ou vert `#2E9E6B`.
- Texte de 14 px, puces de 12,5 px et lignes d’ouvrage de 55 px de haut.

### Boutons et actions

- Un seul bouton plein orange par écran, réservé à l’action principale. Bouton principal et onglet actif en orange vif, jamais bruns ou noirs.
- Dans les listes, utiliser un lien orange discret comme « Ajouter → » par ligne. Aucun gros bouton plein ni pastille répétant le lien.
- Aucun bouton flottant sur les tableaux PC. Aucune bulle ne doit recouvrir les boutons.
- Dans une barre fixe en bas, placer le bouton en pleine largeur et supprimer son doublon dans la page.

### Menu

- Réserver le menu noir au Gestionnaire et à l’Admin. Utiliser le menu clair Deck pour le Client, l’Artisan et l’Architecte, démo comprise.
- Chaque entrée tient sur une ligne avec un libellé court et une icône dédiée. L’entrée active occupe toute la largeur sur fond orange avec ombre et point blanc.
- Regrouper profil, messages, paramètres et déconnexion dans la fenêtre sous l’avatar. Ancrer la carte du chantier en bas du menu.

### Tableaux, listes et chiffres

- Sur tous les écrans, y compris mobile et Admin, réserver les cartes à la synthèse et les tableaux à la gestion.
- Afficher le tableau dès l’ouverture, en pleine largeur, groupé par lot. Regrouper filtres et actions sur une seule ligne. Ouvrir la fiche détaillée dans un panneau latéral.
- Vérifier le rendu avec des titres longs à 1 280, 1 440 et 1 520 px.
- Aligner quatre tuiles identiques par ligne, sans carrés noirs. Sur mobile, conserver les quatre sur une seule ligne, sans icône ni explication.

### Bandeau, mobile, PDF et langues

- Conserver le bandeau et y intégrer la flèche de retour. Supprimer toute ligne de retour séparée au-dessus et tout espace vide ajouté sur mobile.
- Pour les PDF, utiliser les mêmes couleurs exclusivement via le thème PDF partagé. Aucun bloc noir.
- Fournir la version en arabe tunisien de tout nouveau texte Client ou Artisan.

Source — Mémoire du projet et décisions d’Ahmed des 15, 22, 24, 25 et 29 décembre 2026.

## Reprise DEV 21 — #1114 (31 décembre 2026)

- Visa visuel Ahmed acquis après corrections Deck, captures PC/mobile privées ; CI [53008821475](https://github.com/Khaey/Dao/actions/runs/53008821475) verte et [#1121](https://github.com/Khaey/Dao/pull/1121) fusionnée (`28539bccccdfeaeba7f860e2b370f9b4b9841c6e`).
- L’owner DEV 21 tient la fenêtre SQL exclusive [#1114](https://github.com/Khaey/Dao/issues/1114#issuecomment-8264614639). Cinq migrations appliquées une seule fois à Supabase DEV depuis les blobs fusionnés, ledger réel 272 lignes / 236 fichiers Git, huit tables privées V2 RLS activée et sans SELECT direct anon/authenticated. Les tuples exacts sont dans le manifeste cumulatif.
- Attestation cumulative à fusionner sous les trois gates ; ne pas relancer le SHA intermédiaire sans manifeste complet. Avant libération : vérifier les preuves pré/post-activation, le SHA DEV effectif et la recette fonctionnelle. Capacité désactivée par défaut ; aucune activation PROD. #1119/#1120 restent distinctes pour leur historique à arbitrer.
