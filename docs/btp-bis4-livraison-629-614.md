# Finalisation #629 / #614 — PILOT 14, 13/12/2026

## Données réelles constatées sur Supabase DEV (lecture seule)

- Catalogue publié TN-2026.3 : 29 ouvrages actifs. Le champ project_types décrit la nature (construction/rénovation/extension/réparation), et les source_ref sont des classifications éditoriales D.A.O. TN-2026.1 ou des règles de métré #561. Aucun de ces éléments ne prouve à lui seul l'applicabilité au type/périmètre Maison ou Appartement. Les 29 restent explicitement non documentés pour cet axe, sans exclusion ou obligation inventée.
- Registre canonique : deux prix work_unit vérifiés, deux sources test_fixture de nature fictitious_test, aucun tarif réel qualifié. Les 22 coûts legacy sont conservés, 0 coût public et 2 durées publiques. Les trois sources candidates examinées dans btp-price-canonical-migration-629.md ne justifient pas un import commercial de prix unitaires.
- Le retour « preview » de dao_private.btp_estimate_command_v1 précède toute écriture d'idempotence, estimation, révision ou événement ; btp_estimate_compute est STABLE. Le test ne crée ni devis, ni tarif, ni compte, ni chantier et ne sauvegarde aucun aperçu.

## Preuves et limites

Release d0a3ab33 : deploy-dev et PASS_PARITY 147/161 run 49138935683, smoke authentifié 26/26 run 49139798329 (dont 6 scénarios référentiel desktop/mobile), avec parité avant/après. Les tests jetables de convergence et d'historique déjà présents restent exigés. Ne pas confondre le smoke avec la recette ciblée.

Spec de recette supplémentaire `tests/dev-recette/bis4-convergence.spec.ts` : les quatre gabarits consultent le module exact du SHA testé à partir de la réponse réelle du catalogue DEV, nature aux trois niveaux, version/identité, source/unité, scope déclaré et absence de présélection. Le picker est vérifié sur l'écran réel ; aucun écran spécifique aux quatre gabarits n'est prétendu existant. Test HTTP anonyme de la projection tarifaire, aperçu authentifié non enregistré des deux chantiers de recette, aucun montant faute de prix réel, vérification arithmétique, historique inchangé. Deux viewports, 8 tests attendus. Les quantités/prix fictifs, droits de publication/révocation, PDF et reprise sont couverts par les tests existants sur pile jetable ; ne pas prétendre avoir envoyé de PDF réel ou effectué une mutation DEV dans cette recette.

Lancer exclusivement après fusion et déploiement attesté du SHA contenant la spec, via le workflow DEV existant avec specs=tests/dev-recette/bis4-convergence.spec.ts ; publier résultat exact et captures. Aucun PASS de cette nouvelle campagne n'est revendiqué avant exécution. Le manque de sources réelles est une limite de données à documenter, jamais un prétexte pour inventer les prix ou l'applicabilité. Les enrichissements éditoriaux réellement non justifiés restent bloqués sur preuve externe.

