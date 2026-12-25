-- Suivi des travaux lent (#915) : environ 23 ms par appel sur DEV, presque tout en planification (jointures
-- réordonnées à chaque appel), et plusieurs appels par écran. Suivre l'ordre de jointure écrit, qui part du lot
-- attribué par sa clé primaire. Ni le corps, ni les droits, ni les résultats ne changent.
-- Retour arrière : alter function dao_private.site_contractor_award_item(uuid) reset join_collapse_limit;
alter function dao_private.site_contractor_award_item(uuid) set join_collapse_limit='1';
