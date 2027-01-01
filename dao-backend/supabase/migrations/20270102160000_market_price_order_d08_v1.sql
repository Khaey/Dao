-- #1123 D08 : ordre d'insertion sans effet sur le prix comparable, et exclusions traçables.
-- Dédoublonnage par Artisan, chantier, ouvrage et comparabilité : à version égale, une ligne comparable et une ligne non
-- comparable sont gardées séparément ; la comparable sert au prix, la non comparable reste comptée dans « other ».
-- Tri déterministe (position, id). Patch par texte sur la définition en vigueur (comme 20270102060000_offer_analysis_v1).
do $$
declare d text;
  comp text := '(l.price_tax is not null and l.supply is not distinct from ''included'' and l.delivery is distinct from ''extra'')';
  old_distinct text := 'select distinct on (cp.user_id, bv.project_id, l.work_code, l.unit_code)';
  new_distinct text := 'select distinct on (cp.user_id, bv.project_id, l.work_code, l.unit_code, ' || comp || ')';
  old_order text := 'order by cp.user_id, bv.project_id, l.work_code, l.unit_code, bv.submitted_at desc, bv.id';
  new_order text := 'order by cp.user_id, bv.project_id, l.work_code, l.unit_code, ' || comp || ', bv.submitted_at desc, bv.id, l.position, l.id';
begin
  d := pg_get_functiondef('dao_private.market_price_quotes_v1()'::regprocedure);
  if (length(d) - length(replace(d, old_distinct, ''))) / length(old_distinct) <> 1
     or (length(d) - length(replace(d, old_order, ''))) / length(old_order) <> 1 then
    raise exception using errcode='22023', message='market_price_quotes_v1: expected exactly one dedup clause and one order clause';
  end if;
  d := replace(d, old_distinct, new_distinct);
  d := replace(d, old_order, new_order);
  execute d;
end $$;
