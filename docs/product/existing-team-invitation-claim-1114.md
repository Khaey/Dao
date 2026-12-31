# #1114 A05 — Rattachement sans e-mail : prototype de sécurité (WIP)
 
Aucune invitation existante n'est modifiée sur DEV. Ce prototype est testé dans une transaction PGlite annulée, hors migrations.
 
Le lien sans e-mail ne constitue pas une preuve d'identité. Le compte Artisan authentifié, actif et disposant d'un vrai profil peut déclarer une candidature sur une invitation non expirée. Cette action ne crée ni membre, ni rattachement, ni droit de lecture des lots, coordonnées, prix ou budget. Le Client propriétaire lit uniquement l'identifiant et les noms affichés du candidat ; il confirme ce compte exact ou révoque l'invitation. Une candidature ne peut pas être remplacée sous le même lien.
 
Après confirmation, l'Artisan consomme le lien dans le RPC de réponse canonique. Le nouveau contrôle sur la transition d'état rejette toute acceptation directe non approuvée, annulant atomiquement les éventuelles écritures de membre et de lot de l'ancien RPC. Pas d'usurpation d'identité ni de moteur de participation parallèle. Un e-mail déjà lié à un compte confirmé conserve le parcours existant. Refus, révocation, expiration et réutilisation gardent leurs garanties. Le suivi personnel sans compte (A04) reste distinct et n'est pas implémenté par ce prototype.
 
**À confirmer avec la V2** : la confirmation Client autorise ici la consommation finale par l'Artisan (l'owner ne signe pas à sa place). Le parcours UI, l'approbation et la reprise de session, les notifications internes et la préparation multi-lots ne sont pas encore reliés. Un lien partagé sur WhatsApp reste un transport manuel, pas une identification. Aucun envoi payant ni donnée privée dans les DTO.
 
Avant migration : générer le fichier canonique avec la CLI, tester JWT/PostgREST, rôles, accès inter-chantiers et courses concurrentes, puis associer les écrans V2/FR-ar-TN, obtenir les visas et respecter la fenêtre SQL et l'interdiction d'activation PROD. La CLI n'est pas disponible dans l'environnement de travail ; aucun SQL n'a été exécuté sur Supabase partagé.
