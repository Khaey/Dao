begin;

-- Expert observations can reference the existing reserve workflow. They do
-- not create a second reserve state machine or change an award item.
create table public.engineering_inspection_reserve_links (
  finding_id uuid not null references public.engineering_inspection_findings,
  reserve_id uuid not null references public.site_technical_reserves,
  linked_by uuid not null references auth.users,
  linked_at timestamptz not null default now(),
  primary key(finding_id,reserve_id)
);
alter table public.engineering_inspection_reserve_links enable row level security;
revoke all on public.engineering_inspection_reserve_links from anon,authenticated;
grant select on public.engineering_inspection_reserve_links to authenticated;
grant all on public.engineering_inspection_reserve_links to service_role;
create policy engineering_inspection_reserve_links_read on public.engineering_inspection_reserve_links
  for select to authenticated using(dao_private.account_active(auth.uid()) and exists(
    select 1 from public.engineering_inspection_findings finding where finding.id=finding_id));

create function public.engineering_inspection_link_reserve(p_finding_id uuid,p_reserve_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  me uuid:=auth.uid();
  finding public.engineering_inspection_findings;
  visit public.engineering_inspections;
  reserve public.site_technical_reserves;
  inserted integer;
begin
  if me is null or not dao_private.account_active(me) then
    raise exception using errcode='42501',message='client required';
  end if;
  select * into finding from public.engineering_inspection_findings where id=p_finding_id;
  select * into visit from public.engineering_inspections where id=finding.inspection_id;
  select * into reserve from public.site_technical_reserves where id=p_reserve_id;
  if finding.id is null or visit.status<>'submitted' or finding.result<>'adverse_observation'
    or reserve.id is null or reserve.project_id<>visit.project_id
    or reserve.request_id is distinct from visit.request_id
    or not exists(select 1 from public.projects p where p.id=visit.project_id and p.client_id=me) then
    raise exception using errcode='42501',message='matching submitted finding and reserve required';
  end if;
  insert into public.engineering_inspection_reserve_links(finding_id,reserve_id,linked_by)
    values(finding.id,reserve.id,me) on conflict(finding_id,reserve_id) do nothing;
  get diagnostics inserted=row_count;
  if inserted>0 then
    insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
      values(me,'engineering_finding_reserve_linked','inspection',visit.id,
        jsonb_build_object('finding_id',finding.id,'reserve_id',reserve.id));
  end if;
  return true;
end;
$$;
revoke all on function public.engineering_inspection_link_reserve(uuid,uuid) from public,anon;
grant execute on function public.engineering_inspection_link_reserve(uuid,uuid) to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
