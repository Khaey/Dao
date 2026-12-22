-- Public planning illustrations, never returned as qualified project benchmarks.
-- Only the reviewed first editions of the ten national guide entries. Changes,
-- withdrawals and unpublished editions fail closed. No IDs or internal notes.
CREATE OR REPLACE FUNCTION public.btp_sim_catalog_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_snapshot jsonb; v_lots jsonb; v_rates jsonb; v_sources jsonb; v_priced jsonb; v_guides jsonb;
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
  select coalesce(jsonb_agg(jsonb_build_object(
    'code',r.code,'scope',r.scope,'projectKind',r.project_kind,'variant',r.variant,
    'label',r.label_fr,'basis',r.basis,'min',v.value_min,'max',v.value_max,
    'source',dao_private.btp_sim_source_json(s)-'id'-'note') order by r.code),'[]'::jsonb)
  into v_guides
  from public.btp_sim_rates r
  join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.verified_revision
  join public.btp_sim_sources s on s.id=v.source_id
  join (values
    ('cost.construction.house.standard','limmobilier-2025-construction'),
    ('cost.construction.house.confort','protunisie-construction-2026'),
    ('cost.construction.house.premium','protunisie-construction-2026'),
    ('cost.renovation.apartment.full','medina-renovation-appartement'),
    ('cost.renovation.apartment.refresh','medina-renovation-appartement'),
    ('cost.renovation.house.full','medina-renovation-maison'),
    ('cost.renovation.house.refresh','medina-renovation-maison'),
    ('cost.renovation.bathroom','medina-renovation-appartement'),
    ('cost.renovation.kitchen','medina-renovation-appartement'),
    ('cost.renovation.facade','medina-peinture-2026')
  ) allowed(rate_code,source_code) on r.code=allowed.rate_code and s.code=allowed.source_code
  where r.status='verified' and r.measure='cost' and r.verified_revision=1 and r.current_revision=1
    and s.uri like 'https://%' and v.value_min>0 and v.value_max>=v.value_min;
  v_priced:=dao_private.btp_public_qualified_benchmark_v1();
  v_rates:=v_rates || coalesce(v_priced->'rates','[]'::jsonb);
  v_sources:=v_sources || coalesce(v_priced->'sources','[]'::jsonb);
  return jsonb_build_object('catalogVersion',jsonb_build_object('code',v_snapshot->'catalogVersion'->>'code','countryCode',v_snapshot->'catalogVersion'->>'countryCode',
      'effectiveFrom',v_snapshot->'catalogVersion'->>'effectiveFrom'),
    'guides',v_guides,'lots',v_lots,'rates',v_rates,'sources',v_sources);
end; $function$;
