# D.A.O. — Mise en production de dao.tn (#848)

Guide unique de la future PROD : ce qui existe, comment l'activer, l'exploiter et revenir en arrière.
**Tant qu'Ahmed n'a pas donné son accord, rien n'est public** : seul le projet Supabase gratuit DAO-PROD existe ; aucun DNS changé, aucune dépense.
Tout est répété sur des ressources jetables par `ops/prod/rehearsal.sh` (workflow « DAO répétition de mise en production »).

## 1. Inventaire (relevé le 22/12/2026)

| Élément | DEV aujourd'hui | dao.tn |
| --- | --- | --- |
| Application | `dao-dev.logiclab.fr`, VPS OVH 2 vCPU, 3,8 Go, service `dao-dev` port 3000, compte `dao` | même VPS au départ, service `dao-prod` port 3100, compte `dao-prod` |
| Base, comptes, fichiers | projet Supabase `nmbpjdltirotoifwuzat` (offre gratuite, Irlande) | projet DAO-PROD `rdmlyminyyddaggzgbsf` (offre gratuite, Paris), vide |
| DNS | zone `logiclab.fr` | zone `dao.tn` chez OVH (`dns1.tn.ovh.net`, `ns1.tn.ovh.net`), TTL 3600 ; `@` et `www` → page OVH « en construction » |
| E-mail | Resend, domaine de DEV | Resend, domaine `dao.tn` à vérifier |
| OCE | sur le VPS, facultatif | exclu de la PROD |

Une seule dépendance à DEV existe dans le code exécuté : l'origine par défaut de la fonction
`integration-secret`, remplacée en PROD par le secret `DAO_FRONTEND_ORIGIN=https://dao.tn`.
Le garde-fou `guard-target.mjs` refuse toute autre référence.

## 2. Choix du serveur : le VPS actuel suffit pour la bêta

Mesure du 22/12/2026 (`perf-snapshot`, lecture seule) : processeur 2,4 %, charge 0,05, mémoire disponible 2,1 Go sur 3,8 Go
(plus 6 Go d'échange), disque libre 14,4 Go. L'instance PROD mesurée en répétition occupe environ 180 Mo de mémoire et 640 Mo par version (trois gardées).

- **Retenu pour la bêta privée** : `bootstrap-prod.sh --with-dev`. Compte, dossiers, service, port, journaux et limites distincts
  (900 Mo au plus) ; DEV n'est ni modifié ni redémarré, sauf une relance de Caddy (environ une seconde) à l'installation.
- **Limites assumées** : même noyau, même disque, même adresse. Une panne ou une compromission *root* du VPS touche les deux.
- **Passer à un serveur dédié** avant l'ouverture publique, ou dès que l'un de ces seuils est atteint : mémoire disponible < 700 Mo,
  disque libre < 5 Go, processeur > 60 % pendant 15 minutes, plus de 100 utilisateurs actifs par jour. Même script, sans `--with-dev`, puis changement DNS.

**Limites en cas d'affluence** (relevé du 26/12/2026, sans test de charge sur PROD) : la base DEV, sur la même offre gratuite, a saturé
après trois minutes à 500 à 900 requêtes par minute (délais dépassés à 8 s), puis est revenue seule à la normale en deux minutes.
La première limite rencontrée sera celle des e-mails : 100 par jour chez Resend (remise à zéro à minuit UTC, inscriptions, mots de passe,
rapports et invitations confondus) et 30 par heure pour Supabase Auth (`rate_limit_email_sent`). Accueil, inscription, connexion et
démonstration ne lisent pas la base ; le référentiel du simulateur est lu au plus une fois toutes les 10 secondes pour tous les visiteurs
(`sharedCatalog`, `simulatorHandler.ts`), la demande de rapport relit toujours la base.

## 3. Coûts (à confirmer sur le devis au moment d'activer)

| Poste | Bêta | Ouverture publique |
| --- | --- | --- |
| VPS OVH | 0 € de plus (actuel) | environ 8 à 10 €/mois pour un serveur dédié |
| Supabase | 0 $ (offre gratuite : pas de sauvegarde Supabase, mise en pause après 7 jours sans activité) ou 25 $/mois (Pro) | 25 $/mois dans une organisation séparée ; 35 $/mois si DEV rejoint la même organisation Pro |
| Resend | 0 $ (3 000 e-mails/mois, 100/jour) | 0 $, puis 20 $/mois au-delà |
| GitHub Actions | 0 $ (dépôt public) | 0 $ |

Nos sauvegardes quotidiennes chiffrées couvrent la base **et** les fichiers quelle que soit l'offre.
Avec l'offre gratuite, la supervision toutes les 30 minutes évite la mise en pause, sans garantie de Supabase.
**Décision d'Ahmed (22/12/2026) : rester dans le gratuit.** L'offre gratuite Supabase compte deux projets (DEV et PROD), 500 Mo de base et 1 Go de fichiers par projet.

## 4. Démarches légales : à lancer en premier

La loi organique n° 2004-63 ([texte](https://legislation-securite.tn/wp-content/uploads/sites/5/2023/11/Loi-n°-2004-63-du-27-Juillet-2004-Fr.pdf)) impose, **même pour une bêta avec de vraies personnes** :

- une **déclaration préalable à l'INPDP** (art. 7) ; l'absence d'opposition pendant un mois vaut acceptation ;
- une **autorisation de transfert à l'étranger** (art. 52), car Supabase, OVH et Resend sont hors de Tunisie ; réponse sous un mois ;
- un responsable de nationalité tunisienne, résident en Tunisie et sans antécédents (art. 22) ;
- l'information des personnes (art. 31) : page `/confidentialite`. L'article prévoit une notification **un mois avant** le traitement : à faire confirmer par un juriste pour une inscription en ligne.

La loi n° 2000-83 (art. 25) impose d'afficher identité, adresse et téléphone du prestataire : page `/mentions-legales`.
Les trois pages sont complètes ; leurs valeurs sont dans `dao-frontend/lib/legal.ts`, à mettre à jour dès qu'une démarche INPDP avance. **L'ouverture publique est refusée tant qu'elles sont incomplètes** ; aucun tiers ne doit être invité avant.
Ces textes sont des projets : relecture par un juriste tunisien recommandée. Je n'ai pas trouvé de preuve qu'une réforme de la loi de 2004 soit promulguée ; à revérifier au moment du dépôt.

## 5. Activation, dans l'ordre

Chaque étape marquée **[Ahmed]** lui est réservée. Rien n'est public avant l'étape 7.

1. **Fait le 22/12/2026** : projet Supabase DAO-PROD créé (offre gratuite, Paris), référence dans `ops/prod/target.json`. Il est vide jusqu'à l'étape 3.
2. **[Ahmed]** Resend : ajouter le domaine `dao.tn` (l'offre gratuite en accepte trois), publier les enregistrements affichés dans la zone OVH (§ 6), puis créer une clé d'envoi. Supabase : créer un jeton d'accès temporaire (*Account → Access Tokens*).
3. **[Ahmed]** VPS, en root, une seule commande :
   `git clone --depth 1 https://github.com/Khaey/Dao.git /root/dao-install && bash /root/dao-install/ops/prod/mise-en-service.sh`
   Elle demande quatre réponses, prépare le serveur à côté de DEV, règle Supabase (mot de passe de base, connexion, e-mails), applique les migrations, charge territoires et prix, crée le premier Admin. Elle affiche une seule fois ce qu'il faut conserver. Relançable après une coupure. **Supprimer ensuite le jeton Supabase.**
4. **[Ahmed]** GitHub : environnement `production` limité à la branche `main`, sans relecteur obligatoire depuis le 24/12/2026 ; secrets `PROD_SSH_KEY` et `PROD_SSH_HOST_FINGERPRINT` affichés à l'étape 3 ; variable de dépôt `DAO_PROD_ENABLED=true`. Pour la supervision : secret `DAO_PROD_BETA_CODE`.
5. **[Ahmed]** « DAO promotion vers dao.tn » en `plan`, puis `deploy`.
6. **[Ahmed]** DNS (§ 6), puis `bash /root/dao-install/ops/prod/acces.sh certificat`. Page d'attente avec compte à rebours : `ops/prod/attente/` ; après une modification, `git -C /root/dao-install pull` puis `acces.sh page`. À zéro, rien ne s'ouvre seul. Le site affiche « Bientôt en ligne » ; seul le lien d'essai l'ouvre.
7. **[Ahmed]** Compléter `lib/legal.ts` et les démarches du § 4 **avant d'inviter toute autre personne**. Ouverture : `acces.sh public`, refusée tant que les pages légales sont incomplètes. **Ouverture limitée** : `acces.sh vitrine` montre l'accueil, le simulateur, la démonstration et les pages légales en lecture seule ; comptes, envois et application répondent « bientôt », et le lien d'invitation garde l'accès complet. Refusée sans éditeur dans les mentions légales. À lancer par Ahmed seulement, après `acces.sh page`.

Limite connue du serveur partagé : pendant une migration ou une sauvegarde, l'adresse de la base figure dans la liste des processus, lisible par les autres comptes du VPS, dont celui de DEV. Un serveur dédié la supprime.

## 6. DNS et e-mail

Avant bascule, noter la zone et baisser le TTL à 300 au moins une heure avant. Changer **uniquement** :

| Nom | Type | Avant | Après |
| --- | --- | --- | --- |
| `@` | A | 51.91.236.255 | adresse du VPS |
| `@` | AAAA | 2001:41d0:301::29 | adresse IPv6 du VPS, ou supprimer |
| `www` | A / AAAA / CNAME | OVH | identique à `@` |
| `@` | TXT `1\|www.dao.tn` | redirection OVH | supprimer |

**Ne pas toucher** `MX` (mx1, mx2, mx3.mail.ovh.net) ni le SPF `v=spf1 include:mx.ovh.com -all`.
Resend utilise un sous-domaine d'envoi (`send`) pour son SPF et son MX : copier exactement les valeurs affichées par Resend. Ajouter `_dmarc` : `v=DMARC1; p=none; rua=mailto:…`, à durcir après deux semaines sans rejet.
Après la bascule, `acces.sh certificat` vérifie que le nom vise ce serveur, puis demande le certificat public. **Retour arrière DNS** : remettre les valeurs « Avant » (effet en 5 minutes avec TTL 300).

## 7. Promotion et retour arrière

- **Automatique** (Ahmed, 24/12/2026) : chaque version de `main` part vers dao.tn dès que `deploy-dev` est vert, sans formulaire ni approbation. Pause : variable `DAO_PROD_ENABLED` à `false`. Le lancement manuel reste réservé à Ahmed (`plan`, `deploy` d'un SHA précis, `rollback`). Après un `rollback`, mettre en pause, sinon la prochaine fusion redéploie. La configuration web (Caddyfile, page d'attente) et le mode d'accès ne suivent pas : `acces.sh`, en root.
- Dans les deux cas, `admit-sha.sh` exige les trois contrôles CI **et** `deploy-dev` verts pour le SHA.
- Le paquet est construit avec les variables PROD, puis contrôlé (aucune référence DEV, aucune clé secrète).
- Sur le serveur, `promote.sh` : contrôle → plan des migrations → sauvegarde vérifiée si la base existe → migrations → mise en ligne → contrôle HTTP. **Échec : l'ancienne version est remise automatiquement.**
- **Retour arrière applicatif** : opération `rollback`, moins d'une minute, sans toucher à la base.
- **Pages déjà ouvertes** : chaque mise en ligne (DEV et PROD) garde trois jours les fichiers `_next/static` des versions précédentes. Sans eux, un onglet ouvert avant la mise en ligne affiche « Application error ».
- **Retour arrière SQL** : les migrations doivent rester compatibles avec la version précédente. Une migration en erreur est annulée en entier. En cas de donnée abîmée : correctif par une nouvelle migration, ou restauration.

## 8. Sauvegarde, restauration, supervision

- `dao-prod-backup.timer` : chaque jour à 01 h 30 UTC, base + comptes + fichiers, chiffrés, relus avant d'être déclarés valides. 14 jours gardés. Perte maximale : 24 heures.
- La base est chez Supabase et les sauvegardes sur le VPS : deux lieux distincts. Copier une sauvegarde par semaine hors du VPS.
- Exclus : sessions et coffre des intégrations (secrets à ressaisir dans l'Admin).
- **Restaurer** : créer un projet, appliquer les migrations au même niveau, pointer `target.json` et `dao-prod.env` dessus, `restore.sh <sauvegarde>`. `--replace-existing-data` **efface** la cible : accord d'Ahmed obligatoire. Les mots de passe sont conservés, les sessions non.
- **Essai de restauration** : `sudo -u dao-prod bash /opt/dao-prod/current/ops/prod/essai-restauration.sh` recharge la dernière sauvegarde dans une base jetable du serveur, avec le vrai `restore.sh`, puis compare chaque table à la PROD, qui n'est que lue. N'affiche que des compteurs et efface tout. À refaire chaque mois et avant une opération risquée. Ne couvre pas la création d'un nouveau projet Supabase, jouée par la répétition.
- « DAO supervision dao.tn » contrôle toutes les 30 minutes pages, base, HTTPS, redirection et âge de sauvegarde (< 36 h). Deux échecs ouvrent une issue assignée à Ahmed, fermée au retour à la normale.

- Caddy se relance seul après un démarrage manqué (`caddy-dropin.conf`, installé par `bootstrap-prod.sh` et `acces.sh page`).

- **Remplacer les clés** : `renouveler-cles.sh`, en root (clé de déploiement, clé des sauvegardes, lien d'essai). Coller ensuite `PROD_SSH_KEY` et `DAO_PROD_BETA_CODE` dans l'environnement GitHub `production`. L'ancienne clé des sauvegardes reste sur le serveur (`backup.passphrase.<date>`) pour relire les anciennes.
- **Mettre à jour les e-mails de compte** : `appliquer-emails.sh`, en root, après une modification de `dao-backend/supabase/templates/` et une fois l'application à jour. Demande un jeton Supabase temporaire, à supprimer ensuite. La mise en ligne automatique ne les applique pas.

### Incident
1. Lire l'issue d'alerte. 2. `systemctl status dao-prod`, puis `journalctl -u dao-prod -n 100`. 3. Régression après mise en ligne : `rollback`. 4. Base injoignable : état Supabase. 5. Fuite suspectée : `DAO_ACCESS=beta` et nouveau `DAO_BETA_CODE`, rotation des clés, sauvegarde conservée. 6. Restauration seulement si les données sont atteintes.

## 9. Bêta privée puis ouverture

- `DAO_ACCESS=beta` (défaut) : tout visiteur voit « Bientôt en ligne ». `https://dao.tn/beta/<code>` ouvre le site pendant 90 jours sur ce navigateur. Envoyer ce lien **avant** toute invitation de chantier ou rapport partagé.
- Changer `DAO_BETA_CODE` retire tous les accès. `acces.sh public` ouvre le site, `acces.sh beta` le referme.
- Déroulé conseillé : 5 à 10 personnes pendant deux semaines, puis ouverture si aucun incident de données, aucune restauration imprévue et tous les e-mails reçus.

## 10. DAO-DEV

Renommer le projet Supabase DAO en **DAO-DEV** : *Project Settings → General → Project name*. Le nom ne change ni la référence, ni l'adresse, ni les clés, ni les données. Opération réservée à Ahmed. Ne jamais copier cette base vers la PROD.
