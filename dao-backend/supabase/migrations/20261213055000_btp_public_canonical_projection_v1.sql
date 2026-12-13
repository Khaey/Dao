-- #629 T5a: fail-closed read-only projection of the SAME canonical register.
-- No price entered, copied or published, and old simulator costs stay private.
-- Publication approval writer follows separately with explicit source evidence T8.
begin;
create table dao_private.btp_public_price_approvals (
 item_id uuid not null,
 revision integer not null check (revision>0),
 catalog_version_id uuid not null references public.btp_catalog_versions,
 included_work_codes text[] not null check(cardinality(included_work_codes) between 1 and 200),
 evidence_reason text not null check(length(btrim(evidence_reason)) between 30 and 2000),
 source_license_attested boolean not null check (source_license_attested),
 approved_by uuid not null references auth.users,
 approved_at timestamptz not null default now(),
 primary key(item_id,revision),
 foreign key(item_id,revision) references public.btp_price_item_revisions(item_id,revision)
);
alter table dao_private.btp_public_price_approvals enable row level security;
revoke all on dao_private.btp_public_price_approvals from public,anon,authenticated;

create table dao_private.btp_public_price_revocations (
 item_id uuid not null, revision integer not null,
 reason text not null check(length(btrim(reason)) between 8 and 1000),
 revoked_by uuid not null references auth.users,
 revoked_at timestamptz not null default now(),
 primary key(item_id,revision),
 foreign key(item_id,revision) references dao_private.btp_public_price_approvals(item_id,revision)
);
alter table dao_private.btp_public_price_revocations enable row level security;
revoke all on dao_private.btp_public_price_revocations from public,anon,authenticated;

-- Only trusted SQL can build this projection. No user/anon direct EXECUTE grant.
create function dao_private.btp_public_qualified_benchmark_v1() returns jsonb
language sql stable security definer set search_path='' as $$
with eligible as (
 select i.id,i.project_kind,i.scope_code,i.variant,i.verified_revision,
  r.amount_min_minor,r.amount_max_minor,r.source_locator,r.observed_on,
  a.included_work_codes,a.approved_at,
  'canonical-price-'||replace(s.id::text,'-','') as source_code,s.name as source_name,s.publisher,s.source_kind,s.uri
 from public.btp_price_items i
 join public.btp_price_item_revisions r on r.item_id=i.id and r.revision=i.current_revision
 join public.btp_price_sources s on s.id=i.source_id
 join dao_private.btp_public_price_approvals a on a.item_id=i.id and a.revision=i.current_revision
 join public.btp_catalog_versions cv on cv.id=a.catalog_version_id and cv.status='published' and cv.country_code='TN'
 where i.tariff_type='project_benchmark' and i.price_kind='observed'
  and i.status='verified' and i.verified_revision=i.current_revision
  and i.project_kind='construction' and i.building_usage='house'
  and i.country_code='TN' and i.governorate_id is null and i.scope_code='house'
  and i.basis='m2' and i.surface_definition='habitable'
  and i.variant in ('standard','confort','premium')
  and s.data_nature='real'
  and s.source_kind in ('official_publication','professional_body','supplier_catalog')
  and s.uri is not null and length(btrim(s.license_note)) >= 15
  and r.currency='TND' and r.tax_basis='TTC'
  and r.amount_min_minor is not null and r.amount_max_minor is not null
  and r.amount_min_minor <= r.amount_max_minor
  and r.observed_on >= current_date - interval '12 months'
  and r.observed_on <= current_date and r.valid_from <= current_date
  and (r.valid_to is null or r.valid_to >= current_date)
  -- Match the exact active published catalog selected by btp_catalog_snapshot.
  -- Older approved revisions must not price a newly published work catalog.
  and a.catalog_version_id = (
    select active.id from public.btp_catalog_versions active
    where active.status='published' and active.country_code='TN'
    order by active.effective_from desc limit 1
  )
  and a.source_license_attested and a.approved_by <> r.recorded_by
  and not exists(select 1 from dao_private.btp_public_price_revocations x
   where x.item_id=i.id and x.revision=i.current_revision)
  and not exists(
   select 1 from unnest(a.included_work_codes) as inc(code)
   where not exists(
    select 1 from public.btp_works w
    join public.btp_sub_lots sl on sl.id=w.sub_lot_id and sl.catalog_version_id=w.catalog_version_id
    join public.btp_lots l on l.id=sl.lot_id and l.catalog_version_id=sl.catalog_version_id
    where w.catalog_version_id=a.catalog_version_id and w.active and sl.active and l.active
      and 'construction'=any(w.project_types) and 'construction'=any(sl.project_types)
      and 'construction'=any(l.project_types) and w.code=inc.code
   )
  )
)
select jsonb_build_object(
 'rates',coalesce((
  select jsonb_agg(jsonb_build_object(
   'code','canonical.'||replace(e.id::text,'-',''),
   'measure','cost','projectKind',e.project_kind,'scope',e.scope_code,
   'variant',e.variant,'basis','m2','label','Benchmark au m² — source approuvée',
   'lotCodes','[]'::jsonb,'workCodes','[]'::jsonb,
   'includedWorkCodes',to_jsonb(e.included_work_codes),
   'position',100,'revision',e.verified_revision,
   -- Both canonical amount_*_minor and simulator rate min/max are in TND millimes.
   -- The simulator's tnd() formatter divides by 1000 exactly once for display;
   -- NEVER divide here, or 180 m2 x 1,250 TND/m2 would appear as 225 TND.
   'min',e.amount_min_minor,'max',e.amount_max_minor,
   'sourceCode',e.source_code,'sourceLocator',e.source_locator,
   'verifiedAt',e.approved_at) order by e.variant,e.id)
  from eligible e),'[]'::jsonb),
 'sources',coalesce((
  select jsonb_agg(jsonb_build_object(
   'code',q.source_code,'title',q.source_name,'publisher',q.publisher,
   'kind',q.source_kind,'uri',q.uri,'publishedOn',null,
   'accessedOn',q.approved_at,'note','Licence vérifiée et approuvée') order by q.source_code)
  from (select distinct on(source_code) source_code,source_name,publisher,source_kind,uri,approved_at
   from eligible order by source_code,approved_at desc) q),'[]'::jsonb)
);
$$;
revoke all on function dao_private.btp_public_qualified_benchmark_v1() from public,anon,authenticated;

create or replace function public.btp_sim_catalog_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_snapshot jsonb; v_lots jsonb; v_rates jsonb; v_sources jsonb; v_priced jsonb;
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
  v_priced:=dao_private.btp_public_qualified_benchmark_v1();
  v_rates:=v_rates || coalesce(v_priced->'rates','[]'::jsonb);
  v_sources:=v_sources || coalesce(v_priced->'sources','[]'::jsonb);
  return jsonb_build_object('catalogVersion',jsonb_build_object('code',v_snapshot->'catalogVersion'->>'code','countryCode',v_snapshot->'catalogVersion'->>'countryCode',
      'effectiveFrom',v_snapshot->'catalogVersion'->>'effectiveFrom'),
    'lots',v_lots,'rates',v_rates,'sources',v_sources);
end; $$;


commit;
