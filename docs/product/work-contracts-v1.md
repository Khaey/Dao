# Contrat de travaux facultatif — V1 (#900)

Décision d'Ahmed (25/12/2026) : D.A.O. sert les petits chantiers sans contrat et les grands avec contrat. Le contrat s'ajoute
attribution par attribution, signé **sur papier ou en ligne**. Sans contrat : aucune étape, aucun rappel, aucun blocage.

## Règles
- Le Client ou l'Artisan titulaire prépare le contrat d'une attribution active. Son contenu (parties, lots, montant avec
  modifications acceptées, dernières conditions acceptées par les deux, conditions particulières) est figé avec son empreinte.
  Modifier crée une nouvelle version ; l'ancienne reste dans l'historique.
- **Papier** : une partie dépose le document signé (son contrat suffit : l'Artisan retenu sur offre n'a pas à être membre du chantier), l'autre le confirme ou le conteste avec un motif.
  Au dépôt, le serveur vérifie seul la taille et le vrai type du fichier (`work_contract_document_check_v1`, réservé au serveur), sans attendre un Gestionnaire. Ce n'est ni un antivirus ni une vérification des signatures : celle-ci revient à l'autre partie.
- **En ligne** : proposé seulement si la connexion Dropbox Sign d'essai (#509) existe et que son dernier contrôle a réussi.
  Artisan puis Client, trois essais par jour et par attribution. L'état final est `esign_tested`, jamais « signé » ; le papier reste ouvert.
- D.A.O. n'est ni partie ni garante. Aucun effet sur l'attribution, les versements, le suivi ou `contracts` (dossier tripartite).
- Données réservées aux deux parties. Le CIN et l'adresse ne sont pas demandés : ils se remplissent à la main sur le PDF.

## Technique
- Tables append-only `work_contracts` et `work_contract_events` ; l'état est celui du dernier événement.
- RPC `work_contracts_v1(award)` et `work_contract_command_v1` (JWT) ; `work_contract_esign_context_v1` et
  `work_contract_esign_record_v1` réservées au serveur : clé et adresses ne reviennent jamais au navigateur.
- API `GET|POST /api/contracts/work` (`format=pdf` pour le PDF) ; écrans `/app/contracts` et `/app/awards/[id]/contrat`.

## Reste ouvert
- Vraie signature en ligne : prestataire, budget et essai NGSign à décider par Ahmed ; relecture du modèle par un juriste tunisien (#383).
- Le PDF n'écrit pas encore l'arabe : un nom arabe devient une ligne à remplir, une condition en arabe est refusée avec une explication.
- Remplacer un contrat déjà confirmé (avenant) n'est pas prévu en V1.
