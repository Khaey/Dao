# #1114 — Carnet privé V2

Référence produit privée V2, planches 2 à 6. Une seule entrée Client lorsque la capacité `client.existing_team_notebook` est disponible. La capacité est désactivée par défaut. Les anciens projets ne sont pas convertis.

La création accepte lieu, nom de l’artisan et lots groupés, avec téléphone, e-mail, métier et prix facultatifs. Les identifiants de formulaire rendent la création rejouable. Les requêtes et versions sont celles du moteur de collaboration existant. Les coordonnées, photos et notes du carnet restent privées. Un métier inconnu est affiché « À préciser ».

## Transitions par rôle

| Action | Client | Artisan | Gestionnaire / candidat |
|---|---|---|---|
| Création | Carnet privé, prix notés facultatifs | Aucun accès | Aucun lot privé publié |
| Invitation | Prépare un lien, confirme le compte ou refuse | Revendique puis accepte après confirmation | Aucun accès au carnet |
| Proposition | Choisit périmètre, prix ou versement à partager | Confirme ou conteste le lot attribué à son compte | Aucun accès aux notes |
| Offre directe | Accepte et attribue via le moteur existant | Envoie une offre sur ses lots | Aucune publication |
| Consultation mixte | Sélectionne des lots distincts et les soumet à revue | Candidat voit les seuls lots publiés | Revue puis publication explicite |
| Exécution | Choisit les conditions, paiements et réceptions selon ses droits | Accède aux lots attribués selon ses droits | Validations techniques existantes |

Une invitation acceptée ne crée ni accord de prix, ni contrat, ni paiement. La revue du dossier reste distincte de l’avancement déclaré par lot.

## Reprise et retour arrière

Migrations additives 140100 à 140500. Désactiver la capacité pour arrêter les nouvelles créations sans supprimer les groupes, versions ou historiques. Une correction SQL ultérieure conserve les données. Réserver la fenêtre SQL et vérifier la parité Git/ledger avant activation DEV. Aucun réglage PROD modifié.

Les tests PGlite couvrent les transitions et droits, les tests JWT et Playwright PC/mobile s’exécutent sur la pile Supabase jetable en CI.
