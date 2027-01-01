-- #1098 : les lignes « valeur-factice-dao » (bâtiment, autre construction, durées) passent en « à vérifier »
-- (status pending) sans changer de montant. Le catalogue public les publie encore, et elles seules,
-- avec le statut « à vérifier » ; toute autre ligne en attente reste exclue.
-- Affichage côté utilisateur : « Estimation indicative » (source estimation-dao) ; « valeur factice » reste interne.
do $$
declare d text; n int; n_cost int; n_dur int;
begin
  -- 1. Statut : seules les lignes factices, avec leur dernière révision vérifiée, passent en « à vérifier ».
  -- Composition attendue : 30 coûts et 8 durées (le total seul ne suffit pas).
  select count(*) filter (where r.measure='cost'), count(*) filter (where r.measure='duration') into n_cost, n_dur
    from public.btp_sim_rates r
   where r.status='verified' and (r.measure='duration' or r.project_kind in ('building','other'))
     and exists(select 1 from public.btp_sim_rate_revisions v join public.btp_sim_sources s on s.id=v.source_id
                where v.rate_id=r.id and v.revision=r.verified_revision and s.code='valeur-factice-dao');
  -- La révision publiée ne doit pas changer : la révision vérifiée doit être la révision courante.
  if exists(select 1 from public.btp_sim_rates r where r.status='verified' and (r.measure='duration' or r.project_kind in ('building','other'))
     and exists(select 1 from public.btp_sim_rate_revisions v join public.btp_sim_sources s on s.id=v.source_id
                where v.rate_id=r.id and v.revision=r.verified_revision and s.code='valeur-factice-dao')
     and r.verified_revision is distinct from r.current_revision) then
    raise exception using errcode='22023', message='factice rate verified revision differs from current revision: refused';
  end if;
  if n_cost<>30 or n_dur<>8 then
    raise exception using errcode='22023', message=format('expected 30 cost and 8 duration factice rates, got %s and %s', n_cost, n_dur);
  end if;
  update public.btp_sim_rates r set status='pending', verified_revision=null, verified_at=null, updated_at=now()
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
        where fv.rate_id=r.id and fv.revision=coalesce(r.verified_revision,r.current_revision) and fs.code='valeur-factice-dao'))) and (r.measure='duration' or r.project_kind in ('building','other'))$b$);
  -- 3. Révision publiée : pour une ligne « à vérifier », la révision courante (celle qui a été vérifiée avant).
  if (length(d) - length(replace(d, 'dao_private.btp_sim_rate_json(r,r.verified_revision) order by r.measure', ''))) = 0
     or (length(d) - length(replace(d, 'v.revision=r.verified_revision', ''))) = 0 then
    raise exception using errcode='22023', message='btp_sim_catalog_v1: revision anchors not found';
  end if;
  d := replace(d, 'dao_private.btp_sim_rate_json(r,r.verified_revision) order by r.measure', 'dao_private.btp_sim_rate_json(r,coalesce(r.verified_revision,r.current_revision)) order by r.measure');
  d := replace(d, 'v.revision=r.verified_revision', 'v.revision=coalesce(r.verified_revision,r.current_revision)');
  execute d;
end $$;
