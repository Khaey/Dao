-- #836 : estimations indicatives D.A.O. recalculées (scripts/btp_indicative_estimates.py), en millimes TTC.
-- Ce ne sont ni des prix vérifiés ni un relevé de marché : la source « valeur-factice-dao » reste signalée à l'écran.
-- Une valeur déjà remplacée par l'Admin (autre source ou révision en attente) n'est pas touchée.
do $$
declare x record; n integer:=0;
begin
  for x in
    select r.id,r.current_revision+1 rev,v.source_id,e.lo,e.hi
    from (values
      ('cost.building.housing.standard.factice',975000::bigint,1325000::bigint),
      ('cost.building.housing.confort.factice',1200000::bigint,1625000::bigint),
      ('cost.building.housing.premium.factice',1600000::bigint,2175000::bigint),
      ('cost.building.commercial.standard.factice',825000::bigint,1125000::bigint),
      ('cost.building.commercial.confort.factice',1000000::bigint,1350000::bigint),
      ('cost.building.commercial.premium.factice',1325000::bigint,1775000::bigint),
      ('cost.building.office.standard.factice',1100000::bigint,1500000::bigint),
      ('cost.building.office.confort.factice',1375000::bigint,1850000::bigint),
      ('cost.building.office.premium.factice',1875000::bigint,2525000::bigint),
      ('cost.building.mixed.standard.factice',975000::bigint,1325000::bigint),
      ('cost.building.mixed.confort.factice',1200000::bigint,1625000::bigint),
      ('cost.building.mixed.premium.factice',1600000::bigint,2175000::bigint),
      ('cost.building.basement.park.factice',875000::bigint,1200000::bigint),
      ('cost.building.basement.full.factice',1100000::bigint,1475000::bigint),
      ('cost.other.extension.standard.factice',1075000::bigint,1450000::bigint),
      ('cost.other.extension.confort.factice',1300000::bigint,1750000::bigint),
      ('cost.other.extension.premium.factice',1725000::bigint,2325000::bigint),
      ('cost.other.pool.concrete.factice',1525000::bigint,2050000::bigint),
      ('cost.other.pool.shell.factice',1575000::bigint,2125000::bigint),
      ('cost.other.hangar.metal.factice',375000::bigint,525000::bigint),
      ('cost.other.hangar.precast.factice',700000::bigint,925000::bigint),
      ('cost.other.fence_mesh.low.factice',40000::bigint,55000::bigint),
      ('cost.other.fence_wall.low.factice',155000::bigint,210000::bigint),
      ('cost.other.fence_stone.low.factice',230000::bigint,310000::bigint),
      ('cost.other.fence_mesh.medium.factice',60000::bigint,80000::bigint),
      ('cost.other.fence_wall.medium.factice',255000::bigint,340000::bigint),
      ('cost.other.fence_stone.medium.factice',375000::bigint,505000::bigint),
      ('cost.other.fence_mesh.tall.factice',75000::bigint,100000::bigint),
      ('cost.other.fence_wall.tall.factice',315000::bigint,425000::bigint),
      ('cost.other.fence_stone.tall.factice',465000::bigint,630000::bigint)
    ) e(code,lo,hi)
    join public.btp_sim_rates r on r.code=e.code and r.status='verified' and r.measure='cost' and r.current_revision=r.verified_revision
    join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.current_revision
    join public.btp_sim_sources s on s.id=v.source_id and s.code='valeur-factice-dao'
    order by r.code for update of r
  loop
    insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,source_id,source_locator,note)
      values(x.id,x.rev,x.lo,x.hi,x.source_id,'Estimation D.A.O. du 25/12/2026, calculée par poste, TVA de 19 % comprise',
        'Ordre de grandeur calculé par D.A.O., à ajuster par un professionnel.');
    update public.btp_sim_rates set current_revision=x.rev,verified_revision=x.rev,verified_at=now(),updated_at=now() where id=x.id;
    insert into public.btp_sim_rate_events(rate_id,revision,event_type,note) values(x.id,x.rev,'imported','Estimation indicative recalculée (#836)');
    n:=n+1;
  end loop;
  raise notice 'Estimations indicatives recalculées : %',n;
end $$;

CREATE OR REPLACE FUNCTION public.btp_sim_catalog_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_snapshot jsonb; v_lots jsonb; v_rates jsonb; v_sources jsonb; v_priced jsonb; v_guides jsonb;
  v_estimate constant jsonb:=jsonb_build_object('code','estimation-dao','title','Estimation indicative D.A.O., à ajuster par un professionnel',
    'publisher','D.A.O.','kind','dao_rule','uri','https://dao.tn/simulateur','publishedOn','2026-12-25','accessedOn','2026-12-25');
begin
  v_snapshot:=public.btp_catalog_snapshot(null,'TN');
  if v_snapshot->'catalogVersion' is null then
    return jsonb_build_object('catalogVersion',null,'lots','[]'::jsonb,'rates','[]'::jsonb,'sources','[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',l->>'id','code',l->>'code','label',l->>'label','relevance',l->>'relevance','projectTypes',l->'projectTypes',
    'subLots',(select coalesce(jsonb_agg(jsonb_build_object('id',s->>'id','code',s->>'code','label',s->>'label','relevance',s->>'relevance','projectTypes',s->'projectTypes',
      'works',(select coalesce(jsonb_agg(jsonb_build_object('id',w->>'id','code',w->>'code','label',w->>'label','unitCode',w->>'unitCode','relevance',w->>'relevance',
        'projectTypes',w->'projectTypes','aliases',w->'aliases') order by wi),'[]'::jsonb) from jsonb_array_elements(s->'works') with ordinality wx(w,wi))) order by si),'[]'::jsonb)
      from jsonb_array_elements(l->'subLots') with ordinality sx(s,si))) order by li),'[]'::jsonb)
    into v_lots from jsonb_array_elements(v_snapshot->'lots') with ordinality lx(l,li);
  select coalesce(jsonb_agg(dao_private.btp_sim_rate_json(r,r.verified_revision) order by r.measure,r.project_kind,r.position,r.code),'[]'::jsonb)
    into v_rates from public.btp_sim_rates r where r.status='verified' and (r.measure='duration' or r.project_kind in ('building','other'));
  select coalesce(jsonb_agg(dao_private.btp_sim_source_json(s) order by s.code),'[]'::jsonb) into v_sources
    from public.btp_sim_sources s where exists(select 1 from public.btp_sim_rates r join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.verified_revision
      where r.status='verified' and (r.measure='duration' or r.project_kind in ('building','other')) and v.source_id=s.id);
  -- Repères maison et rénovation : estimations D.A.O. calculées (#836), jamais reprises d'un guide commercial.
  -- L'adresse du simulateur sert de lien : une version antérieure du site ignore un repère sans lien.
  -- Seuls les libellés et unités viennent du barème ; ses anciens montants cités ne sont plus publiés.
  select coalesce(jsonb_agg(jsonb_build_object(
    'code',r.code,'scope',r.scope,'projectKind',r.project_kind,'variant',r.variant,
    'label',r.label_fr,'basis',r.basis,'min',e.value_min,'max',e.value_max,'source',v_estimate) order by r.code),'[]'::jsonb)
  into v_guides
  from public.btp_sim_rates r
  join (values
    ('cost.construction.house.standard',1075000,1450000),
    ('cost.construction.house.confort',1300000,1750000),
    ('cost.construction.house.premium',1875000,2525000),
    ('cost.renovation.apartment.refresh',340000,460000),
    ('cost.renovation.apartment.full',975000,1300000),
    ('cost.renovation.house.refresh',400000,540000),
    ('cost.renovation.house.full',1175000,1575000),
    ('cost.renovation.bathroom',7250000,12000000),
    ('cost.renovation.kitchen',8000000,13250000),
    ('cost.renovation.facade',45000,65000)
  ) e(rate_code,value_min,value_max) on r.code=e.rate_code
  where r.status in ('verified','pending') and r.measure='cost';
  v_priced:=dao_private.btp_public_qualified_benchmark_v1();
  v_rates:=v_rates || coalesce(v_priced->'rates','[]'::jsonb);
  v_sources:=v_sources || coalesce(v_priced->'sources','[]'::jsonb);
  return jsonb_build_object('catalogVersion',jsonb_build_object('code',v_snapshot->'catalogVersion'->>'code','countryCode',v_snapshot->'catalogVersion'->>'countryCode',
      'effectiveFrom',v_snapshot->'catalogVersion'->>'effectiveFrom'),
    'guides',v_guides,'lots',v_lots,'rates',v_rates,'sources',v_sources);
end; $function$;
