-- #629 T1. Containment while the canonical tariff register is reviewed.
-- All 22 legacy cost rates lack at least tax basis, effective validity and
-- explicit base/extra inclusion. Admin history and PDF snapshots stay intact.
-- Keep verified durations available; the public facade exposes no monetary
-- value until a qualified, versioned real-price projection replaces this filter.
-- This is intentionally a fail-closed temporary gate, not a new price store.
begin;

create or replace function public.btp_sim_catalog_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_snapshot jsonb; v_lots jsonb; v_rates jsonb; v_sources jsonb;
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
    into v_rates from public.btp_sim_rates r where r.status='verified' and r.measure='duration';
  select coalesce(jsonb_agg(dao_private.btp_sim_source_json(s) order by s.code),'[]'::jsonb) into v_sources
    from public.btp_sim_sources s where exists(select 1 from public.btp_sim_rates r join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.verified_revision
      where r.status='verified' and r.measure='duration' and v.source_id=s.id);
  return jsonb_build_object('catalogVersion',jsonb_build_object('code',v_snapshot->'catalogVersion'->>'code','countryCode',v_snapshot->'catalogVersion'->>'countryCode',
      'effectiveFrom',v_snapshot->'catalogVersion'->>'effectiveFrom'),
    'lots',v_lots,'rates',v_rates,'sources',v_sources);
end; $$;

commit;
