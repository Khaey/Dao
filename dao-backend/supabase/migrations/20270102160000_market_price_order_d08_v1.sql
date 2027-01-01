-- #1123 D08 : prix comparable gardé quel que soit l'ordre d'insertion des lignes d'un même devis.
-- Dédoublonnage par Artisan, chantier et ouvrage : à version égale, la ligne comparable passe avant la pose seule (tri déterministe).
-- Patch par texte sur la définition en vigueur (comme 20270102060000_offer_analysis_v1) : la fonction porte déjà des correctifs ultérieurs.
do $$
declare d text; old text := 'order by cp.user_id, bv.project_id, l.work_code, l.unit_code, bv.submitted_at desc, bv.id';
  new text := old || $n$,
      (l.price_tax is not null and l.supply is not distinct from 'included' and l.delivery is distinct from 'extra') desc, l.position, l.id$n$;
begin
  d := pg_get_functiondef('dao_private.market_price_quotes_v1()'::regprocedure);
  if (length(d) - length(replace(d, old, ''))) / length(old) <> 1 then
    raise exception using errcode='22023', message='market_price_quotes_v1: expected exactly one dedup order clause';
  end if;
  execute replace(d, old, new);
end $$;
