begin;

-- Technical participation is deliberately separate from project_members.
-- No existing project, commercial, document, or planning policy is widened.
create table public.engineering_mandates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects,
  professional_id uuid not null references public.engineering_professionals(user_id),
  issued_by uuid not null references auth.users,
  responsibility text not null check(length(btrim(responsibility)) between 1 and 160),
  request_id uuid,
  capabilities text[] not null,
  status text not null default 'proposed'
    check(status in ('proposed','active','declined','revoked','completed')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  closed_at timestamptz,
  foreign key(request_id,project_id) references public.project_requests(id,project_id),
  unique(id,project_id),
  check(ends_at is null or ends_at>starts_at),
  check(cardinality(capabilities) between 1 and 12 and capabilities <@ array[
    'view_technical_scope','view_shared_plans','submit_study','propose_technical_change',
    'answer_technical_question','propose_schedule','inspect','submit_observation',
    'view_shared_evidence','prepare_report','prepare_client_decision']::text[]),
  check((status='proposed')=(responded_at is null)),
  check((status in ('revoked','completed'))=(closed_at is not null))
);
create index engineering_mandates_professional_idx on public.engineering_mandates(professional_id,project_id,status);
create index engineering_mandates_project_idx on public.engineering_mandates(project_id,status,created_at desc);

create table public.engineering_mandate_events (
  id uuid primary key default gen_random_uuid(),
  mandate_id uuid not null references public.engineering_mandates,
  actor_id uuid not null references auth.users,
  action text not null check(action in ('proposed','accepted','declined','revoked','completed')),
  occurred_at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb
);
create index engineering_mandate_events_order on public.engineering_mandate_events(mandate_id,occurred_at,id);

alter table public.engineering_mandates enable row level security;
alter table public.engineering_mandate_events enable row level security;
revoke all on public.engineering_mandates,public.engineering_mandate_events from anon,authenticated;
grant select on public.engineering_mandates,public.engineering_mandate_events to authenticated;
grant all on public.engineering_mandates,public.engineering_mandate_events to service_role;
create policy engineering_mandates_read on public.engineering_mandates for select to authenticated
  using(dao_private.account_active(auth.uid()) and (
    professional_id=auth.uid() or issued_by=auth.uid() or dao_private.admin() or
    exists(select 1 from public.projects p where p.id=project_id and p.client_id=auth.uid())));
create policy engineering_mandate_events_read on public.engineering_mandate_events for select to authenticated
  using(dao_private.account_active(auth.uid()) and exists(
    select 1 from public.engineering_mandates m where m.id=mandate_id));

-- Exactly one scope applies. A lot mandate can read only that lot's technical
-- resources when a later policy explicitly opts into this helper.
create function dao_private.has_engineering_capability(
  p_project_id uuid,p_request_id uuid,p_capability text
) returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and dao_private.account_active(auth.uid()) and exists(
    select 1 from public.engineering_mandates m where m.project_id=p_project_id
      and m.professional_id=auth.uid() and m.status='active'
      and m.starts_at<=now() and (m.ends_at is null or m.ends_at>now())
      and p_capability=any(m.capabilities)
      and (m.request_id is null or m.request_id=p_request_id));
$$;
revoke all on function dao_private.has_engineering_capability(uuid,uuid,text) from public,anon;
grant execute on function dao_private.has_engineering_capability(uuid,uuid,text) to authenticated,service_role;

create function public.engineering_mandate_command(
  p_action text,p_mandate_id uuid default null,p_project_id uuid default null,
  p_professional_id uuid default null,p_responsibility text default null,
  p_request_id uuid default null,p_capabilities text[] default null,
  p_ends_at timestamptz default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid := auth.uid();
  v_mandate public.engineering_mandates;
  v_id uuid;
begin
  if v_actor is null or not dao_private.account_active(v_actor) then
    raise exception using errcode='42501',message='active account required';
  end if;
  if p_action='propose' then
    if not exists(select 1 from public.projects p where p.id=p_project_id and p.client_id=v_actor)
       or p_professional_id=v_actor or not dao_private.account_active(p_professional_id)
       or not exists(select 1 from public.engineering_qualifications q where q.user_id=p_professional_id) then
      raise exception using errcode='42501',message='client and declared professional required';
    end if;
    insert into public.engineering_mandates
      (project_id,professional_id,issued_by,responsibility,request_id,capabilities,ends_at)
      values(p_project_id,p_professional_id,v_actor,p_responsibility,p_request_id,p_capabilities,p_ends_at)
      returning id into v_id;
    insert into public.engineering_mandate_events(mandate_id,actor_id,action)
      values(v_id,v_actor,'proposed');
    return v_id;
  end if;
  select * into v_mandate from public.engineering_mandates where id=p_mandate_id for update;
  if not found then raise exception using errcode='22023',message='mandate not found'; end if;
  if p_action in ('accept','decline') then
    if v_actor<>v_mandate.professional_id or v_mandate.status<>'proposed'
       or (v_mandate.ends_at is not null and v_mandate.ends_at<=now()) then
      raise exception using errcode='42501',message='mandate response not allowed';
    end if;
    update public.engineering_mandates set
      status=case when p_action='accept' then 'active' else 'declined' end,
      responded_at=now() where id=v_mandate.id;
  elsif p_action in ('revoke','complete') then
    if not exists(select 1 from public.projects p where p.id=v_mandate.project_id and p.client_id=v_actor)
       or (p_action='complete' and v_mandate.status<>'active')
       or (p_action='revoke' and v_mandate.status not in ('active','proposed')) then
      raise exception using errcode='42501',message='client and live mandate required';
    end if;
    update public.engineering_mandates set
      status=case when p_action='revoke' then 'revoked' else 'completed' end,
      responded_at=coalesce(responded_at,now()),closed_at=now() where id=v_mandate.id;
  else
    raise exception using errcode='22023',message='invalid action';
  end if;
  insert into public.engineering_mandate_events(mandate_id,actor_id,action)
    values(v_mandate.id,v_actor,case p_action when 'accept' then 'accepted'
      when 'decline' then 'declined' when 'revoke' then 'revoked'
      else 'completed' end);
  return v_mandate.id;
end;
$$;
revoke all on function public.engineering_mandate_command(text,uuid,uuid,uuid,text,uuid,text[],timestamptz)
  from public,anon;
grant execute on function public.engineering_mandate_command(text,uuid,uuid,uuid,text,uuid,text[],timestamptz)
  to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
