-- #1098 : les lignes « valeur-factice-dao » (bâtiment, autre construction, durées) passent en « à vérifier »
-- (status pending) sans changer de montant. Le catalogue public les publie encore, et elles seules,
-- avec le statut « à vérifier » ; toute autre ligne en attente reste exclue.
-- Affichage côté utilisateur : « Estimation indicative » (source estimation-dao) ; « valeur factice » reste interne.
do $$
declare d text; n int;
begin
  -- 1. Statut : seules les lignes factices, avec leur dernière révision vérifiée, passent en « à vérifier ».
  update public.btp_sim_rates r set status='pending', updated_at=now()
   where r.status='verified' and (r.measure='duration' or r.project_kind in ('building','other'))
     and exists(select 1 from public.btp_sim_rate_revisions v join public.btp_sim_sources s on s.id=v.source_id
                where v.rate_id=r.id and v.revision=r.verified_revision and s.code='valeur-factice-dao');
  get diagnostics n = row_count;
  if n <> 38 then raise exception using errcode='22023', message=format('expected 38 factice rates to become pending, got %s', n); end if;

  -- 2. Catalogue public : lire « à vérifier » uniquement pour les lignes factices.
  select pg_get_functiondef('public.btp_sim_catalog_v1()'::regprocedure) into d;
  if (length(d) - length(replace(d, $a$r.status='verified' and (r.measure='duration' or r.project_kind in ('building','other'))$a$, ''))) / length($a$r.status='verified' and (r.measure='duration' or r.project_kind in ('building','other'))$a$) <> 2 then
    raise exception using errcode='22023', message='btp_sim_catalog_v1: expected 2 verified filters';
  end if;
  d := replace(d, $a$r.status='verified' and (r.measure='duration' or r.project_kind in ('building','other'))$a$,
    $b$(r.status='verified' or (r.status='pending' and exists(select 1 from public.btp_sim_rate_revisions fv join public.btp_sim_sources fs on fs.id=fv.source_id
        where fv.rate_id=r.id and fv.revision=r.verified_revision and fs.code='valeur-factice-dao'))) and (r.measure='duration' or r.project_kind in ('building','other'))$b$);
  execute d;
end $$;
