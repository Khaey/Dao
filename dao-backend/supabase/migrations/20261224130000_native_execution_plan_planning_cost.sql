-- Lecture du suivi natif : environ 1 s par appel sur DEV, dont l'essentiel en planification (dizaines de
-- jointures réordonnées à chaque appel), 20 à 30 ms une fois le plan établi. Deux réglages propres à cette
-- fonction : suivre l'ordre de jointure écrit et réutiliser un plan générique. Ni le corps, ni les droits,
-- ni les résultats ne changent.
begin;
alter function dao_private.native_execution_plan_v1(uuid,uuid,integer) set join_collapse_limit='1';
alter function dao_private.native_execution_plan_v1(uuid,uuid,integer) set plan_cache_mode='force_generic_plan';
commit;
