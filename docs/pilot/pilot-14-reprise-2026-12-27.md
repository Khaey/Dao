# D.A.O. — Point de situation pour PILOT 14 (27/12/2026)

**À lire en premier pour reprendre le pilotage.** Instantané du 27/12/2026, 2 h 30 (Paris), relevé sur GitHub
(PR, issues, CI, déploiements). Il couvre surtout le travail livré du 22 au 26/12 par les fils Claude du projet.
Les faits changent : revérifier `main`, les PR ouvertes et la CI avant d'agir. Les passations précédentes
([04/11](pilot-14-handover.md), [06/11](pilot-14-final-2026-11-06.md)) restent des archives.

## 1. État actuel

| Sujet | État vérifié |
| --- | --- |
| `main` | [`1ec09ce`](https://github.com/Khaey/Dao/commit/1ec09ce587c17af49b629bd320d3e4626ff6684e), 196 migrations Git |
| CI et `deploy-dev` | SUCCESS sur ce SHA ([run 51948878683](https://github.com/Khaey/Dao/actions/runs/51948878683)) |
| Recette DEV | SUCCESS sur ce SHA ([automatique](https://github.com/Khaey/Dao/actions/runs/51950050510), [Excel du référentiel](https://github.com/Khaey/Dao/actions/runs/51950508009)) |
| dao.tn | Sert ce même SHA, derrière une page d'attente avec compte à rebours. Chaque version verte de `main` y est installée automatiquement après DEV (#898). Dernier état détaillé et calendrier : [#861](https://github.com/Khaey/Dao/issues/861), guide : [production.md](../production.md) |
| PR ouvertes | [#975](https://github.com/Khaey/Dao/pull/975) en brouillon et [#978](https://github.com/Khaey/Dao/pull/978), voir §3 |

La règle « aucun environnement de production » de `CLAUDE.md` (05/11) est antérieure à dao.tn : depuis #861,
dao.tn existe bien, séparé de DEV.

**Gel des fusions** : arrêt le 27/12 à 12 h (Paris) pour la vérification finale de dao.tn. Le fil
« CLAUDE Coordinateur » (#861) tient la file : passer par lui avant toute fusion, et ne pas ajouter de
migration sans son accord. L'ouverture au public est lancée par le propriétaire seul.

## 2. Livré du 22 au 26/12

Toutes ces PR sont fusionnées et leurs migrations rapprochées de DEV par une PR de parité. Le détail des
règles est dans [decisions.md](../decisions.md) ; ne pas refaire ces fonctions.

| Domaine | Issue | PR principales |
| --- | --- | --- |
| Versements déclarés et solde par lot | [#850](https://github.com/Khaey/Dao/issues/850) | #856, #859, #864 |
| Préparation et mise en service de dao.tn | [#848](https://github.com/Khaey/Dao/issues/848), [#861](https://github.com/Khaey/Dao/issues/861) | #852, #862, #870, #893, #898, #903, #972 |
| Retour des écrans Client et Artisan à la maquette 5 | [#619](https://github.com/Khaey/Dao/issues/619) | #886, #879, #897 |
| Demande de paiement par virement direct, notifications, situation du paiement | [#880](https://github.com/Khaey/Dao/issues/880) | #881, #883, #888 |
| Écran vide quand la base DEV est saturée | [#891](https://github.com/Khaey/Dao/issues/891) | #892 |
| Contrat facultatif, papier ou en ligne (essai sans valeur juridique) | [#900](https://github.com/Khaey/Dao/issues/900) | #902, #908, #933, #938 |
| Bandeau et retour sur tous les écrans | [#905](https://github.com/Khaey/Dao/issues/905) | #906 |
| PDF aux couleurs du thème | [#918](https://github.com/Khaey/Dao/issues/918) | #919, #930 |
| Avis clients, badge facultatif, pièces réglables | [#213](https://github.com/Khaey/Dao/issues/213) | #914 |
| Fiches publiques des professionnels, fin d'assurance | [#395](https://github.com/Khaey/Dao/issues/395) | #941 |
| Réception, garanties, solde final, clôture | [#911](https://github.com/Khaey/Dao/issues/911) | #913 |
| Détecteur de bugs, parcours simplifiés, aide à la localisation | [#915](https://github.com/Khaey/Dao/issues/915) | #916, #921, #924, #927, #937, #945, #954 |
| Interblocage à l'annulation d'un lot | [#929](https://github.com/Khaey/Dao/issues/929) | #960, #970 |
| Arabe tunisien, Client et Artisan | [#922](https://github.com/Khaey/Dao/issues/922) | #923, #935, #956, #959 |
| Carnet de chantier sur téléphone | [#926](https://github.com/Khaey/Dao/issues/926) | #932, #953 |
| Choix des matériaux par le Client | [#936](https://github.com/Khaey/Dao/issues/936) | #939 |
| Annuler une action | [#523](https://github.com/Khaey/Dao/issues/523) | #934, #952 |
| Prix estimés, liste unique, import et export Excel | [#836](https://github.com/Khaey/Dao/issues/836) | #912, #928, #958, #963, #966, #973, #976 |
| Échéancier corrigé | [#962](https://github.com/Khaey/Dao/issues/962) | #964 |
| Façons de payer un lot et réglages | [#967](https://github.com/Khaey/Dao/issues/967) | #968 |
| Licence « Tous droits réservés » | #861 | #947 |

## 3. En cours

| Responsable | Travail | Où |
| --- | --- | --- |
| CLAUDE Détecteur | Création d'un chantier par le Client sur un seul écran, position proposée d'abord. Écrans à montrer au propriétaire avant fusion. Ne pas modifier `dao-frontend/app/app/projects/new/` en parallèle. | [#978](https://github.com/Khaey/Dao/pull/978), suite de #915 |
| CLAUDE Coordinateur | Vérification finale de dao.tn, puis contrôle après l'ouverture | #861 |
| CLAUDE Abonnements | Abonnements par profil, développés et éteints par défaut. CI verte sur `875eede`. Ne pas fusionner ni appliquer la migration avant les décisions du §4. | [#974](https://github.com/Khaey/Dao/issues/974), [#975](https://github.com/Khaey/Dao/pull/975) |

Les autres fils Claude de décembre (Paiements, Réception, Avis, Arabe, Matériaux, Carnet, Annuler, Prix) ont
terminé leur livraison et n'ont pas de travail de code en cours.

## 4. Décisions réservées au propriétaire

- **Ouverture publique de dao.tn** et toute dépense.
- **Abonnement ou commission**, et les prix : ceux de #975 sont des propositions, pas des décisions.
- **Carte bancaire** : l'activer ou non dans Paramètres › Paiement. Éteinte par défaut.
- **Séquestre et escrow** (#507) : éteints tant qu'aucun prestataire agréé n'est relié. D.A.O. ne reçoit jamais l'argent.
- **Signature en ligne réelle** (#383) : fournisseur et avis d'un juriste.
- **Vrais prix du BTP** (#836) : l'architecte doit corriger les estimations, dans Admin › Référentiel › Ouvrages.
- **Vrais professionnels** (#395) : à inscrire et vérifier. Les profils de DEV sont fictifs, ne jamais les copier.
- **Kit commercial** (#148) : prêt mais non publié ; textes tunisiens à faire relire.

## 5. Issues ouvertes

| Issue | Lecture au 27/12 |
| --- | --- |
| #861, #974, #836, #395, #148, #507, #383 | Voir §3 et §4 |
| [#925](https://github.com/Khaey/Dao/issues/925) | Alerte du contrôle de santé, encore en échec le 26/12 au soir. Fausse alerte probable selon le diagnostic de l'issue ; à confirmer après l'ouverture. Si elle persiste alors, la traiter comme un vrai incident. |
| [#619](https://github.com/Khaey/Dao/issues/619), [#612](https://github.com/Khaey/Dao/issues/612) | Refonte et style livrés pour l'essentiel ; à relire puis fermer ou réduire à un reste précis |
| [#505](https://github.com/Khaey/Dao/issues/505), [#299](https://github.com/Khaey/Dao/issues/299) | Architecture des intégrations et registre d'idées, sans agent actif connu |
| [#511](https://github.com/Khaey/Dao/issues/511), [#93](https://github.com/Khaey/Dao/issues/93) | Anciens PILOT 13 et Monitor Telegram ; fermeture à arbitrer par PILOT 14 |

## 6. Non testé, à ne pas présenter comme PASS

- Paiement réel par un lien Konnect ou Flouci ; l'essai de signature Dropbox Sign est limité par l'abonnement actuel.
- Fiche publique avec un vrai professionnel ; carnet et arabe sur iPhone ; photo de matériau prise avec un vrai téléphone.
- Acceptation d'une réception, exemplaire signé et clôture sur DEV : couverts en CI seulement.
- « Annuler » après le retrait d'un lot, au navigateur sur DEV : couvert en CI seulement.
- Import des prix avec Microsoft Excel lui-même : essayé avec LibreOffice.
- Restauration d'une vraie sauvegarde de dao.tn : aucune preuve publiée dans #861.
- Appel réel de l'IA de l'assistant : aucune preuve publiée, une clé doit être saisie par l'Admin.

Suites possibles, non lancées : demande d'annulation acceptée par l'autre partie, même protection pour un
procès-verbal de réception accepté, e-mail de rappel d'échéance (aujourd'hui, notification dans D.A.O.).

## 7. Méthode attendue par le propriétaire

- **D.A.O. reste simple pour les utilisateurs simples.** Une nouveauté est facultative, discrète, sans étape ni
  champ obligatoire en plus. Une règle qui peut varier devient un réglage dès le départ.
- **Écrans** : la maquette 5 est la seule référence. Montrer au propriétaire les captures PC et mobile comparées à la
  maquette et attendre son accord avant de fusionner un changement visuel.
- **Listes** : l'action d'une ligne est un lien discret ; le bouton plein est réservé à l'action principale.
- **Textes Client et Artisan** : ajouter la traduction tunisienne (`npm run i18n:missing`). Modifier
  directement `ar-tn.json`, ne jamais le régénérer.
- **Migrations** : `deploy-dev` ne les applique pas. Après fusion : application sur DEV, comparaison avec Git,
  PR de parité. Ne pas en appliquer pendant la recette d'un autre fil.
- **Clôture** : fermer l'issue avec ses preuves dès que le travail est livré et vérifié.
- **Questions au propriétaire** : une seule à la fois, en termes simples.

## 8. Ce qui n'est pas dans le dépôt

- Les branches anciennes sans PR fusionnée (essais, PR remplacées) ne sont pas du travail en attente, sauf
  `claude/project-thread-e7pp58-grandes-photos`, un style écarté et gardé à part à la demande du propriétaire.
- Maquettes, captures, kit commercial et vidéos restent dans l'espace de travail du propriétaire : fichiers lourds,
  images de tiers. Les demander au propriétaire au besoin.
- Le dépôt est **public** : les sujets confidentiels se traitent directement avec le propriétaire, jamais dans une issue.
