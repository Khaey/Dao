begin;

-- Reusable observation prompts, without invented regulatory thresholds.
-- Every inspection will copy the selected version so later templates cannot
-- rewrite its recorded observations.
create table public.engineering_checklist_templates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects,
  created_by uuid references auth.users,
  family text not null check(family in ('structure','masonry','waterproofing','electricity','plumbing','joinery','coverings','finishes')),
  title text not null check(length(btrim(title)) between 1 and 160),
  source_template_id uuid references public.engineering_checklist_templates,
  version integer not null default 1 check(version>0),
  idempotency_key text,
  created_at timestamptz not null default now(),
  unique(created_by,idempotency_key),
  check((project_id is null and created_by is null and idempotency_key is null)
     or (project_id is not null and created_by is not null and length(idempotency_key) between 8 and 120))
);
create index engineering_checklist_templates_project_idx on public.engineering_checklist_templates(project_id,family,created_at desc);
create table public.engineering_checklist_points (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.engineering_checklist_templates,
  position integer not null check(position between 1 and 50),
  description text not null check(length(btrim(description)) between 1 and 500),
  reference_source text check(reference_source is null or length(btrim(reference_source)) between 1 and 500),
  observation_method text not null check(length(btrim(observation_method)) between 1 and 500),
  expected_evidence text check(expected_evidence is null or length(btrim(expected_evidence)) between 1 and 500),
  unique(template_id,position)
);

create function dao_private.engineering_checklist_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception using errcode='23514',message='published checklist versions are immutable'; end;
$$;
create trigger engineering_checklist_template_immutable before update or delete on public.engineering_checklist_templates
  for each row execute function dao_private.engineering_checklist_immutable();
create trigger engineering_checklist_point_immutable before update or delete on public.engineering_checklist_points
  for each row execute function dao_private.engineering_checklist_immutable();

alter table public.engineering_checklist_templates enable row level security;
alter table public.engineering_checklist_points enable row level security;
revoke all on public.engineering_checklist_templates,public.engineering_checklist_points from anon,authenticated;
grant select on public.engineering_checklist_templates,public.engineering_checklist_points to authenticated;
grant all on public.engineering_checklist_templates,public.engineering_checklist_points to service_role;
create policy engineering_checklist_templates_read on public.engineering_checklist_templates for select to authenticated
  using(dao_private.account_active(auth.uid()) and (project_id is null or dao_private.owner(project_id)
    or exists(select 1 from public.engineering_expert_missions mission
      where mission.project_id=engineering_checklist_templates.project_id and mission.expert_id=auth.uid()
        and mission.status not in ('conflicted','recused'))));
create policy engineering_checklist_points_read on public.engineering_checklist_points for select to authenticated
  using(dao_private.account_active(auth.uid()) and exists(select 1 from public.engineering_checklist_templates template
    where template.id=template_id));

create function public.engineering_checklist_create(p_project_id uuid,p_family text,p_title text,
  p_points jsonb,p_source_template_id uuid,p_idempotency_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  me uuid:=auth.uid();
  previous uuid;
  template public.engineering_checklist_templates;
  source public.engineering_checklist_templates;
  point jsonb;
  pos integer:=0;
begin
  if me is null or not dao_private.account_active(me) or p_project_id is null
     or not dao_private.owner(p_project_id) then
    raise exception using errcode='42501',message='project client required';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 120
     or p_family not in ('structure','masonry','waterproofing','electricity','plumbing','joinery','coverings','finishes')
     or length(btrim(coalesce(p_title,''))) not between 1 and 160
     or jsonb_typeof(p_points)<>'array' or jsonb_array_length(p_points) not between 1 and 50 then
    raise exception using errcode='22023',message='invalid checklist';
  end if;
  select id into previous from public.engineering_checklist_templates
    where created_by=me and idempotency_key=p_idempotency_key;
  if found then return previous; end if;
  if p_source_template_id is not null then
    select * into source from public.engineering_checklist_templates where id=p_source_template_id;
    if source.id is null or (source.project_id is not null and source.project_id<>p_project_id)
       or source.family<>p_family then
      raise exception using errcode='42501',message='source checklist unavailable';
    end if;
  end if;
  insert into public.engineering_checklist_templates(project_id,created_by,family,title,source_template_id,version,idempotency_key)
    values(p_project_id,me,p_family,btrim(p_title),source.id,coalesce(source.version,0)+1,p_idempotency_key)
    returning * into template;
  for point in select value from jsonb_array_elements(p_points) value loop
    pos:=pos+1;
    if jsonb_typeof(point)<>'object' then raise exception using errcode='22023',message='invalid checklist point'; end if;
    insert into public.engineering_checklist_points(template_id,position,description,reference_source,observation_method,expected_evidence)
      values(template.id,pos,point->>'description',nullif(btrim(point->>'reference_source'),''),
        point->>'observation_method',nullif(btrim(point->>'expected_evidence'),''));
  end loop;
  return template.id;
end;
$$;
revoke all on function public.engineering_checklist_create(uuid,text,text,jsonb,uuid,text) from public,anon;
grant execute on function public.engineering_checklist_create(uuid,text,text,jsonb,uuid,text) to authenticated,service_role;

insert into public.engineering_checklist_templates(family,title) values
  ('structure','Gros œuvre'),('masonry','Maçonnerie'),('waterproofing','Étanchéité'),
  ('electricity','Électricité'),('plumbing','Plomberie'),('joinery','Menuiserie'),
  ('coverings','Revêtements'),('finishes','Finitions');
insert into public.engineering_checklist_points(template_id,position,description,observation_method,expected_evidence)
  select id,1,'Documenter l’état observable de l’ouvrage confié',
    'Observation sur place selon le périmètre de la mission','Photo si autorisée et utile'
    from public.engineering_checklist_templates where project_id is null;

notify pgrst, 'reload schema';
commit;
