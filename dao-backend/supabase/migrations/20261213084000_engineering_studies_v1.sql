begin;

create table public.engineering_studies (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects,
  mandate_id uuid not null,
  request_id uuid,
  professional_id uuid not null references auth.users,
  created_by uuid not null references auth.users,
  study_type text not null check(study_type in (
    'architecture','structure','electricity','plumbing','thermal','feasibility','other')),
  title text not null check(length(btrim(title)) between 1 and 160),
  description text not null check(length(btrim(description)) between 1 and 4000),
  expected_deliverables text[] not null check(cardinality(expected_deliverables) between 1 and 10),
  due_at timestamptz,
  status text not null default 'to_prepare' check(status in (
    'to_prepare','in_progress','submitted','changes_requested','technically_received','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(mandate_id,project_id) references public.engineering_mandates(id,project_id),
  foreign key(request_id,project_id) references public.project_requests(id,project_id)
);
create index engineering_studies_project_idx on public.engineering_studies(project_id,status,created_at desc);
create index engineering_studies_professional_idx on public.engineering_studies(professional_id,status,created_at desc);

create table public.engineering_study_events (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references public.engineering_studies,
  actor_id uuid not null references auth.users,
  action text not null check(action in ('created','started','submitted','changes_requested','restarted','technically_received','completed')),
  note text check(note is null or length(btrim(note)) between 1 and 2000),
  idempotency_key text not null check(length(idempotency_key) between 8 and 120),
  occurred_at timestamptz not null default now(),
  unique(actor_id,idempotency_key)
);
create index engineering_study_events_order on public.engineering_study_events(study_id,occurred_at,id);

-- Uses the existing document dossier and its revision identity. This table is
-- only a scoped link, never another file store or document approval authority.
create table public.engineering_study_deliverables (
  study_id uuid not null references public.engineering_studies,
  revision_id uuid not null unique references public.document_revisions,
  linked_by uuid not null references auth.users,
  linked_at timestamptz not null default now(),
  primary key(study_id,revision_id)
);

alter table public.engineering_studies enable row level security;
alter table public.engineering_study_events enable row level security;
alter table public.engineering_study_deliverables enable row level security;
revoke all on public.engineering_studies,public.engineering_study_events from anon,authenticated;
revoke all on public.engineering_study_deliverables from anon,authenticated;
grant select on public.engineering_studies,public.engineering_study_events to authenticated;
grant select on public.engineering_study_deliverables to authenticated;
grant all on public.engineering_studies,public.engineering_study_events to service_role;
grant all on public.engineering_study_deliverables to service_role;
create policy engineering_studies_read on public.engineering_studies for select to authenticated
  using(dao_private.account_active(auth.uid()) and (
    professional_id=auth.uid() or created_by=auth.uid() or dao_private.admin() or
    exists(select 1 from public.projects p where p.id=project_id and p.client_id=auth.uid())));
create policy engineering_study_events_read on public.engineering_study_events for select to authenticated
  using(dao_private.account_active(auth.uid()) and exists(
    select 1 from public.engineering_studies s where s.id=study_id));
create policy engineering_study_deliverables_read on public.engineering_study_deliverables for select to authenticated
  using(dao_private.account_active(auth.uid()) and exists(
    select 1 from public.engineering_studies s where s.id=study_id));

create function public.engineering_study_command(p_action text,p_input jsonb,p_idempotency_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  v_mandate public.engineering_mandates;
  v_study public.engineering_studies;
  v_previous uuid;
  v_action text;
  v_next text;
begin
  if v_actor is null or not dao_private.account_active(v_actor) then
    raise exception using errcode='42501',message='active account required';
  end if;
  if length(p_idempotency_key) not between 8 and 120 or p_input is null
     or jsonb_typeof(p_input)<>'object' then
    raise exception using errcode='22023',message='invalid study command';
  end if;
  select e.study_id into v_previous from public.engineering_study_events e
    where e.actor_id=v_actor and e.idempotency_key=p_idempotency_key;
  if found then return v_previous; end if;

  if p_action='create' then
    if p_input->>'mandate_id' is null then raise exception using errcode='22023',message='mandate required'; end if;
    select * into v_mandate from public.engineering_mandates where id=(p_input->>'mandate_id')::uuid for update;
    if v_mandate.id is null or v_mandate.status<>'active'
       or v_mandate.starts_at>now() or (v_mandate.ends_at is not null and v_mandate.ends_at<=now())
       or not 'submit_study'=any(v_mandate.capabilities)
       or not exists(select 1 from public.projects p where p.id=v_mandate.project_id and p.client_id=v_actor)
       or (v_mandate.request_id is not null and v_mandate.request_id is distinct from nullif(p_input->>'request_id','')::uuid) then
      raise exception using errcode='42501',message='active scoped study mandate required';
    end if;
    if jsonb_typeof(p_input->'expected_deliverables')<>'array'
       or exists(select 1 from jsonb_array_elements_text(p_input->'expected_deliverables') x
          where length(btrim(x)) not between 1 and 200) then
      raise exception using errcode='22023',message='invalid deliverables';
    end if;
    insert into public.engineering_studies(project_id,mandate_id,request_id,professional_id,created_by,
      study_type,title,description,expected_deliverables,due_at)
      values(v_mandate.project_id,v_mandate.id,nullif(p_input->>'request_id','')::uuid,
        v_mandate.professional_id,v_actor,p_input->>'study_type',p_input->>'title',
        p_input->>'description',array(select jsonb_array_elements_text(p_input->'expected_deliverables')),
        nullif(p_input->>'due_at','')::timestamptz)
      returning * into v_study;
    v_action:='created';
  else
    select * into v_study from public.engineering_studies
      where id=nullif(p_input->>'study_id','')::uuid for update;
    if v_study.id is null then raise exception using errcode='22023',message='study not found'; end if;
    select * into v_mandate from public.engineering_mandates where id=v_study.mandate_id;
    if p_action in ('start','restart','submit') then
      if v_actor<>v_study.professional_id or v_mandate.status<>'active'
         or v_mandate.starts_at>now() or (v_mandate.ends_at is not null and v_mandate.ends_at<=now())
         or not 'submit_study'=any(v_mandate.capabilities) then
        raise exception using errcode='42501',message='professional mandate required';
      end if;
      if (p_action='start' and v_study.status<>'to_prepare')
         or (p_action='restart' and v_study.status<>'changes_requested')
         or (p_action='submit' and v_study.status<>'in_progress') then
        raise exception using errcode='22023',message='invalid study transition';
      end if;
      v_next:=case when p_action='submit' then 'submitted' else 'in_progress' end;
      v_action:=case p_action when 'start' then 'started' when 'restart' then 'restarted' else 'submitted' end;
    elsif p_action in ('request_changes','receive','complete') then
      if not exists(select 1 from public.projects p where p.id=v_study.project_id and p.client_id=v_actor) then
        raise exception using errcode='42501',message='client required';
      end if;
      if (p_action='request_changes' and v_study.status<>'submitted')
         or (p_action='receive' and v_study.status<>'submitted')
         or (p_action='complete' and v_study.status<>'technically_received') then
        raise exception using errcode='22023',message='invalid study transition';
      end if;
      if p_action='request_changes' and length(btrim(coalesce(p_input->>'note','')))=0 then
        raise exception using errcode='22023',message='correction note required';
      end if;
      if p_action='receive' and not exists(
        select 1 from public.engineering_study_deliverables l
        join public.document_revisions r on r.id=l.revision_id
        join public.documents d on d.id=r.document_id and d.status='approved'
        where l.study_id=v_study.id and r.project_id=v_study.project_id) then
        raise exception using errcode='22023',message='controlled document revision required';
      end if;
      v_next:=case p_action when 'request_changes' then 'changes_requested'
        when 'receive' then 'technically_received' else 'completed' end;
      v_action:=case p_action when 'request_changes' then 'changes_requested'
        when 'receive' then 'technically_received' else 'completed' end;
    else
      raise exception using errcode='22023',message='invalid action';
    end if;
    update public.engineering_studies set status=v_next,updated_at=now()
      where id=v_study.id;
  end if;
  insert into public.engineering_study_events(study_id,actor_id,action,note,idempotency_key)
    values(v_study.id,v_actor,v_action,nullif(btrim(p_input->>'note'),''),p_idempotency_key);
  return v_study.id;
end;
$$;
revoke all on function public.engineering_study_command(text,jsonb,text) from public,anon;
grant execute on function public.engineering_study_command(text,jsonb,text) to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
