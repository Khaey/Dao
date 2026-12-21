begin;

create table public.engineering_inspections (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.engineering_expert_missions,
  project_id uuid not null references public.projects,
  request_id uuid,
  expert_id uuid not null references auth.users,
  checklist_template_id uuid references public.engineering_checklist_templates,
  checklist_snapshot jsonb not null,
  visited_at timestamptz,
  status text not null default 'draft' check(status in ('draft','submitted')),
  limits text check(limits is null or length(btrim(limits)) between 1 and 2000),
  created_at timestamptz not null default now(),submitted_at timestamptz,
  unique(mission_id),unique(id,project_id),
  foreign key(request_id,project_id) references public.project_requests(id,project_id),
  check((status='submitted')=(submitted_at is not null)),
  check(jsonb_typeof(checklist_snapshot)='array' and jsonb_array_length(checklist_snapshot) between 1 and 50)
);
create index engineering_inspections_project_idx on public.engineering_inspections(project_id,created_at desc);
create table public.engineering_inspection_findings (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null,
  project_id uuid not null,
  point_position integer not null check(point_position between 1 and 50),
  result text not null check(result in ('satisfactory_observed','adverse_observation','to_check','not_verifiable','not_applicable')),
  observation text check(observation is null or length(btrim(observation)) between 1 and 2000),
  location_id uuid,
  created_by uuid not null references auth.users,
  updated_at timestamptz not null default now(),
  unique(inspection_id,point_position),unique(id,inspection_id),
  foreign key(inspection_id,project_id) references public.engineering_inspections(id,project_id),
  foreign key(location_id,project_id) references public.project_locations(id,project_id),
  check(result<>'adverse_observation' or observation is not null)
);
create table public.engineering_inspection_events (
  id uuid primary key default gen_random_uuid(),
  inspection_id uuid not null references public.engineering_inspections,
  actor_id uuid not null references auth.users,
  action text not null check(action in ('created','point_recorded','submitted')),
  payload jsonb not null default '{}'::jsonb,
  idempotency_key text not null check(length(idempotency_key) between 8 and 120),
  occurred_at timestamptz not null default now(),unique(actor_id,idempotency_key)
);
create index engineering_inspection_events_order on public.engineering_inspection_events(inspection_id,occurred_at,id);
create table public.engineering_inspection_evidence (
  finding_id uuid not null,
  inspection_id uuid not null,
  document_id uuid not null unique references public.documents,
  linked_by uuid not null references auth.users,
  linked_at timestamptz not null default now(),
  idempotency_key text not null check(length(idempotency_key) between 8 and 120),
  primary key(finding_id,document_id),
  unique(linked_by,idempotency_key),
  foreign key(finding_id,inspection_id) references public.engineering_inspection_findings(id,inspection_id)
);

alter table public.engineering_inspections enable row level security;
alter table public.engineering_inspection_findings enable row level security;
alter table public.engineering_inspection_events enable row level security;
alter table public.engineering_inspection_evidence enable row level security;
revoke all on public.engineering_inspections,public.engineering_inspection_findings,
  public.engineering_inspection_events,public.engineering_inspection_evidence from anon,authenticated;
grant select on public.engineering_inspections,public.engineering_inspection_findings,
  public.engineering_inspection_events,public.engineering_inspection_evidence to authenticated;
grant all on public.engineering_inspections,public.engineering_inspection_findings,
  public.engineering_inspection_events,public.engineering_inspection_evidence to service_role;
create policy engineering_inspections_read on public.engineering_inspections for select to authenticated
  using(dao_private.account_active(auth.uid()) and (expert_id=auth.uid() or dao_private.admin()
    or exists(select 1 from public.projects p where p.id=project_id and p.client_id=auth.uid())));
create policy engineering_inspection_findings_read on public.engineering_inspection_findings for select to authenticated
  using(dao_private.account_active(auth.uid()) and exists(select 1 from public.engineering_inspections visit where visit.id=inspection_id));
create policy engineering_inspection_events_read on public.engineering_inspection_events for select to authenticated
  using(dao_private.account_active(auth.uid()) and exists(select 1 from public.engineering_inspections visit where visit.id=inspection_id));
create policy engineering_inspection_evidence_read on public.engineering_inspection_evidence for select to authenticated
  using(dao_private.account_active(auth.uid()) and exists(select 1 from public.engineering_inspection_findings finding where finding.id=finding_id));

create function dao_private.engineering_findings_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.engineering_inspections visit where visit.id=old.inspection_id and visit.status='submitted') then
    raise exception using errcode='23514',message='submitted inspection findings are immutable';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger engineering_findings_guard before update or delete on public.engineering_inspection_findings
  for each row execute function dao_private.engineering_findings_guard();
create function dao_private.engineering_inspection_event_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception using errcode='23514',message='inspection history is immutable'; end;
$$;
create trigger engineering_inspection_event_immutable before update or delete on public.engineering_inspection_events
  for each row execute function dao_private.engineering_inspection_event_immutable();

create function dao_private.engineering_expert_completion_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status in ('submitted','completed') and old.status is distinct from new.status
    and not exists(select 1 from public.engineering_inspections visit
      where visit.mission_id=new.id and visit.status='submitted') then
    raise exception using errcode='22023',message='submitted inspection required before expert completion';
  end if;
  return new;
end;
$$;
create trigger engineering_expert_completion_guard before update on public.engineering_expert_missions
  for each row execute function dao_private.engineering_expert_completion_guard();

create function public.engineering_inspection_command(p_action text,p_input jsonb,p_idempotency_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  me uuid:=auth.uid();
  mission public.engineering_expert_missions;
  mandate public.engineering_mandates;
  visit public.engineering_inspections;
  template public.engineering_checklist_templates;
  snapshot jsonb;
  previous uuid;
  position integer;
  finding public.engineering_inspection_findings;
  result text;
  note text;
  location uuid;
begin
  if me is null or not dao_private.account_active(me) then
    raise exception using errcode='42501',message='active expert required';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 120
     or jsonb_typeof(p_input)<>'object' then
    raise exception using errcode='22023',message='invalid inspection command';
  end if;
  select event.inspection_id into previous from public.engineering_inspection_events event
    where event.actor_id=me and event.idempotency_key=p_idempotency_key;
  if found then return previous; end if;
  if p_action='create' then
    select * into mission from public.engineering_expert_missions
      where id=nullif(p_input->>'mission_id','')::uuid for update;
    if mission.id is null or mission.expert_id<>me or mission.status<>'in_progress' then
      raise exception using errcode='42501',message='active expert mission required';
    end if;
  else
    select * into visit from public.engineering_inspections
      where id=nullif(p_input->>'inspection_id','')::uuid for update;
    if visit.id is null or visit.expert_id<>me or visit.status<>'draft' then
      raise exception using errcode='42501',message='editable inspection required';
    end if;
    select * into mission from public.engineering_expert_missions where id=visit.mission_id;
  end if;
  select * into mandate from public.engineering_mandates where id=mission.mandate_id;
  if mandate.status<>'active' or mandate.professional_id<>me or mandate.starts_at>now()
     or (mandate.ends_at is not null and mandate.ends_at<=now())
     or not 'inspect'=any(mandate.capabilities)
     or dao_private.engineering_known_conflict(mission.project_id,mission.request_id,me) then
    raise exception using errcode='42501',message='independent active expert required';
  end if;
  if p_action='create' then
    select * into template from public.engineering_checklist_templates
      where id=nullif(p_input->>'template_id','')::uuid;
    if template.id is null or (template.project_id is not null and template.project_id<>mission.project_id) then
      raise exception using errcode='42501',message='checklist unavailable';
    end if;
    select jsonb_agg(jsonb_build_object('position',point.position,'description',point.description,
      'reference_source',point.reference_source,'observation_method',point.observation_method,
      'expected_evidence',point.expected_evidence) order by point.position)
      into snapshot from public.engineering_checklist_points point where point.template_id=template.id;
    insert into public.engineering_inspections(mission_id,project_id,request_id,expert_id,checklist_template_id,
      checklist_snapshot,visited_at)
      values(mission.id,mission.project_id,mission.request_id,me,template.id,snapshot,
        nullif(p_input->>'visited_at','')::timestamptz) returning * into visit;
    insert into public.engineering_inspection_events(inspection_id,actor_id,action,payload,idempotency_key)
      values(visit.id,me,'created',jsonb_build_object('templateId',template.id,'version',template.version),p_idempotency_key);
  elsif p_action='record_point' then
    position:=(p_input->>'position')::integer;
    result:=p_input->>'result';
    note:=nullif(btrim(coalesce(p_input->>'observation','')),'');
    location:=nullif(p_input->>'location_id','')::uuid;
    if position is null or position<1 or position>jsonb_array_length(visit.checklist_snapshot)
       or result not in ('satisfactory_observed','adverse_observation','to_check','not_verifiable','not_applicable')
       or (result='adverse_observation' and note is null) then
      raise exception using errcode='22023',message='invalid finding';
    end if;
    if location is not null and not exists(select 1 from public.project_locations place
      where place.id=location and place.project_id=visit.project_id and place.status='active') then
      raise exception using errcode='42501',message='location unavailable';
    end if;
    insert into public.engineering_inspection_findings(inspection_id,project_id,point_position,result,observation,location_id,created_by)
      values(visit.id,visit.project_id,position,result,note,location,me)
      on conflict(inspection_id,point_position) do update set result=excluded.result,
        observation=excluded.observation,location_id=excluded.location_id,updated_at=now()
      returning * into finding;
    insert into public.engineering_inspection_events(inspection_id,actor_id,action,payload,idempotency_key)
      values(visit.id,me,'point_recorded',jsonb_build_object('findingId',finding.id,'position',position,
        'result',result,'observation',note,'locationId',location),p_idempotency_key);
  elsif p_action='submit' then
    if (select count(*) from public.engineering_inspection_findings f where f.inspection_id=visit.id)
      <>jsonb_array_length(visit.checklist_snapshot) then
      raise exception using errcode='22023',message='all checklist points require a result';
    end if;
    update public.engineering_inspections set status='submitted',submitted_at=now(),
      visited_at=coalesce(visited_at,now()),limits=nullif(btrim(coalesce(p_input->>'limits','')),'')
      where id=visit.id;
    insert into public.engineering_inspection_events(inspection_id,actor_id,action,payload,idempotency_key)
      values(visit.id,me,'submitted',jsonb_build_object('legalEffect',false),p_idempotency_key);
  else raise exception using errcode='22023',message='invalid inspection action';
  end if;
  return visit.id;
end;
$$;
revoke all on function public.engineering_inspection_command(text,jsonb,text) from public,anon;
grant execute on function public.engineering_inspection_command(text,jsonb,text) to authenticated,service_role;

create function public.engineering_inspection_evidence_create(
  p_finding_id uuid,p_object_path text,p_original_name text,p_mime_type text,
  p_size_bytes bigint,p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid:=auth.uid();
  finding public.engineering_inspection_findings;
  visit public.engineering_inspections;
  mission public.engineering_expert_missions;
  mandate public.engineering_mandates;
  document public.documents;
  previous public.engineering_inspection_evidence;
  client uuid;
begin
  if me is null or not dao_private.account_active(me) or p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 120 then
    raise exception using errcode='42501',message='active expert required';
  end if;
  select * into previous from public.engineering_inspection_evidence
    where linked_by=me and idempotency_key=p_idempotency_key;
  if previous.document_id is not null then
    return jsonb_build_object('documentId',previous.document_id,'replayed',true);
  end if;
  select * into finding from public.engineering_inspection_findings where id=p_finding_id;
  select * into visit from public.engineering_inspections where id=finding.inspection_id for update;
  select * into mission from public.engineering_expert_missions where id=visit.mission_id;
  select * into mandate from public.engineering_mandates where id=mission.mandate_id;
  if finding.id is null or visit.status<>'draft' or visit.expert_id<>me
     or mission.status<>'in_progress' or mandate.status<>'active' or mandate.starts_at>now()
     or (mandate.ends_at is not null and mandate.ends_at<=now())
     or not 'inspect'=any(mandate.capabilities)
     or dao_private.engineering_known_conflict(visit.project_id,visit.request_id,me) then
    raise exception using errcode='42501',message='scoped inspection required';
  end if;
  if p_object_path is null or p_object_path not like ('project/'||visit.project_id::text||'/inspection/'||visit.id::text||'/%')
     or p_mime_type not in ('application/pdf','image/jpeg','image/png','image/webp')
     or p_size_bytes not between 1 and 20971520 then
    raise exception using errcode='22023',message='invalid inspection evidence';
  end if;
  insert into public.documents(project_id,owner_id,object_path,original_name,mime_type,size_bytes)
    values(visit.project_id,me,p_object_path,p_original_name,p_mime_type,p_size_bytes) returning * into document;
  insert into public.engineering_inspection_evidence(finding_id,inspection_id,document_id,linked_by,idempotency_key)
    values(finding.id,visit.id,document.id,me,p_idempotency_key);
  select p.client_id into client from public.projects p where p.id=visit.project_id;
  insert into public.document_grants(document_id,user_id) values(document.id,client);
  return jsonb_build_object('documentId',document.id,'replayed',false);
end;
$$;
revoke all on function public.engineering_inspection_evidence_create(uuid,text,text,text,bigint,text) from public,anon;
grant execute on function public.engineering_inspection_evidence_create(uuid,text,text,text,bigint,text) to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
