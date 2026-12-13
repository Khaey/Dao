begin;

create table public.engineering_expert_missions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects,
  mandate_id uuid not null,
  request_id uuid,
  expert_id uuid not null references auth.users,
  created_by uuid not null references auth.users,
  mission_type text not null check(mission_type in ('before_start','work_check','progress','lot_inspection','correction_check','technical_opinion')),
  title text not null check(length(btrim(title)) between 1 and 160),
  scope text not null check(length(btrim(scope)) between 1 and 4000),
  points_to_examine text[] not null check(cardinality(points_to_examine) between 1 and 30),
  evidence_required text[] not null default '{}',
  due_at timestamptz,
  expected_result text not null check(length(btrim(expected_result)) between 1 and 1000),
  status text not null default 'to_prepare' check(status in ('to_prepare','in_progress','submitted','completed','conflicted','recused')),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  foreign key(mandate_id,project_id) references public.engineering_mandates(id,project_id),
  foreign key(request_id,project_id) references public.project_requests(id,project_id)
);
create index engineering_expert_missions_project_idx on public.engineering_expert_missions(project_id,status,created_at desc);
create index engineering_expert_missions_expert_idx on public.engineering_expert_missions(expert_id,status,created_at desc);

create table public.engineering_expert_events (
  id uuid primary key default gen_random_uuid(),mission_id uuid not null references public.engineering_expert_missions,
  actor_id uuid not null references auth.users,
  action text not null check(action in ('created','started','submitted','completed','conflict_declared','recused')),
  note text check(note is null or length(btrim(note)) between 1 and 2000),
  idempotency_key text not null check(length(idempotency_key) between 8 and 120),
  occurred_at timestamptz not null default now(),unique(actor_id,idempotency_key)
);
create index engineering_expert_events_order on public.engineering_expert_events(mission_id,occurred_at,id);

create function dao_private.engineering_known_conflict(p_project_id uuid,p_request_id uuid,p_expert_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.project_members member
    where member.project_id=p_project_id and member.user_id=p_expert_id
      and member.participation_role='contractor' and member.status='accepted'
      and (p_request_id is null or exists(select 1 from public.project_requests lot
        where lot.id=p_request_id and lot.contractor_member_id=member.id)))
    or exists(select 1 from public.award_items item
      join public.contractor_profiles contractor on contractor.id=item.contractor_id
      where item.project_id=p_project_id and item.active and contractor.user_id=p_expert_id
        and (p_request_id is null or item.request_id=p_request_id))
    or exists(select 1 from public.engineering_studies study
      where study.project_id=p_project_id and study.professional_id=p_expert_id
        and (p_request_id is null or study.request_id is null or study.request_id=p_request_id))
    or exists(select 1 from public.review_assignments assignment
      where assignment.project_id=p_project_id and assignment.reviewer_id=p_expert_id);
$$;

alter table public.engineering_expert_missions enable row level security;
alter table public.engineering_expert_events enable row level security;
revoke all on public.engineering_expert_missions,public.engineering_expert_events from anon,authenticated;
grant select on public.engineering_expert_missions,public.engineering_expert_events to authenticated;
grant all on public.engineering_expert_missions,public.engineering_expert_events to service_role;
create policy engineering_expert_missions_read on public.engineering_expert_missions for select to authenticated
  using(dao_private.account_active(auth.uid()) and (expert_id=auth.uid() or created_by=auth.uid()
    or dao_private.admin() or exists(select 1 from public.projects p where p.id=project_id and p.client_id=auth.uid())));
create policy engineering_expert_events_read on public.engineering_expert_events for select to authenticated
  using(dao_private.account_active(auth.uid()) and exists(select 1 from public.engineering_expert_missions m where m.id=mission_id));

create function public.engineering_expert_command(p_action text,p_input jsonb,p_idempotency_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  me uuid:=auth.uid();
  mandate public.engineering_mandates;
  mission public.engineering_expert_missions;
  previous uuid;
  next_status text;
  event_action text;
  points text[];
  evidence text[];
begin
  if me is null or not dao_private.account_active(me) then
    raise exception using errcode='42501',message='active account required';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 120
     or jsonb_typeof(p_input)<>'object' then
    raise exception using errcode='22023',message='invalid expert command';
  end if;
  select event.mission_id into previous from public.engineering_expert_events event
    where event.actor_id=me and event.idempotency_key=p_idempotency_key;
  if found then return previous; end if;
  if p_action='create' then
    select * into mandate from public.engineering_mandates
      where id=nullif(p_input->>'mandate_id','')::uuid for update;
    if mandate.id is null or mandate.status<>'active' or mandate.starts_at>now()
      or (mandate.ends_at is not null and mandate.ends_at<=now())
      or not 'inspect'=any(mandate.capabilities)
      or not exists(select 1 from public.projects p where p.id=mandate.project_id and p.client_id=me)
      or (mandate.request_id is not null and mandate.request_id is distinct from nullif(p_input->>'request_id','')::uuid)
      or dao_private.engineering_known_conflict(mandate.project_id,nullif(p_input->>'request_id','')::uuid,mandate.professional_id) then
      raise exception using errcode='42501',message='independent scoped expert required';
    end if;
    if jsonb_typeof(p_input->'points_to_examine')<>'array'
      or jsonb_typeof(p_input->'evidence_required') not in ('array','null') then
      raise exception using errcode='22023',message='invalid inspection points';
    end if;
    select array_agg(value) into points from jsonb_array_elements_text(p_input->'points_to_examine') value;
    select array_agg(value) into evidence from jsonb_array_elements_text(coalesce(p_input->'evidence_required','[]'::jsonb)) value;
    if cardinality(points) not between 1 and 30 or exists(select 1 from unnest(points) item where length(btrim(item)) not between 1 and 200)
       or cardinality(coalesce(evidence,'{}'::text[]))>20
       or exists(select 1 from unnest(evidence) item where length(btrim(item)) not between 1 and 200) then
      raise exception using errcode='22023',message='invalid inspection points';
    end if;
    insert into public.engineering_expert_missions(project_id,mandate_id,request_id,expert_id,created_by,
      mission_type,title,scope,points_to_examine,evidence_required,due_at,expected_result)
      values(mandate.project_id,mandate.id,nullif(p_input->>'request_id','')::uuid,mandate.professional_id,me,
        p_input->>'mission_type',p_input->>'title',p_input->>'scope',points,coalesce(evidence,'{}'::text[]),
        nullif(p_input->>'due_at','')::timestamptz,p_input->>'expected_result') returning * into mission;
    event_action:='created';
  else
    select * into mission from public.engineering_expert_missions
      where id=nullif(p_input->>'mission_id','')::uuid for update;
    if mission.id is null then raise exception using errcode='22023',message='mission not found'; end if;
    select * into mandate from public.engineering_mandates where id=mission.mandate_id;
    if p_action in ('start','submit','declare_conflict','recuse') then
      if mission.expert_id<>me or mandate.status<>'active' or mandate.starts_at>now()
        or (mandate.ends_at is not null and mandate.ends_at<=now()) or not 'inspect'=any(mandate.capabilities) then
        raise exception using errcode='42501',message='expert mandate required';
      end if;
      if p_action in ('start','submit') and dao_private.engineering_known_conflict(mission.project_id,mission.request_id,me) then
        raise exception using errcode='42501',message='known conflict of interest';
      end if;
      if (p_action='start' and mission.status<>'to_prepare')
        or (p_action='submit' and mission.status<>'in_progress')
        or (p_action='declare_conflict' and mission.status not in ('to_prepare','in_progress'))
        or (p_action='recuse' and mission.status<>'conflicted') then
        raise exception using errcode='22023',message='invalid expert transition';
      end if;
      if p_action='declare_conflict' and length(btrim(coalesce(p_input->>'note','')))=0 then
        raise exception using errcode='22023',message='conflict declaration required';
      end if;
      next_status:=case p_action when 'start' then 'in_progress' when 'submit' then 'submitted'
        when 'declare_conflict' then 'conflicted' else 'recused' end;
      event_action:=case p_action when 'start' then 'started' when 'submit' then 'submitted'
        when 'declare_conflict' then 'conflict_declared' else 'recused' end;
    elsif p_action='complete' then
      if mission.status<>'submitted' or not exists(select 1 from public.projects p
        where p.id=mission.project_id and p.client_id=me)
        or dao_private.engineering_known_conflict(mission.project_id,mission.request_id,mission.expert_id) then
        raise exception using errcode='42501',message='client completion of independent mission required';
      end if;
      next_status:='completed';event_action:='completed';
    else raise exception using errcode='22023',message='invalid expert action';
    end if;
    update public.engineering_expert_missions set status=next_status,updated_at=now() where id=mission.id;
  end if;
  insert into public.engineering_expert_events(mission_id,actor_id,action,note,idempotency_key)
    values(mission.id,me,event_action,nullif(btrim(coalesce(p_input->>'note','')),''),p_idempotency_key);
  return mission.id;
end;
$$;
revoke all on function public.engineering_expert_command(text,jsonb,text) from public,anon;
grant execute on function public.engineering_expert_command(text,jsonb,text) to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
