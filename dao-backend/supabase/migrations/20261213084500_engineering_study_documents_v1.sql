begin;

-- A technical study links revisions from the existing private document dossier.
-- This exception grants a professional no general project membership or file access.
create or replace function dao_private.document_family_readable(p_family_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and dao_private.account_active(auth.uid()) and exists(
    select 1 from public.document_families f where f.id=p_family_id and (
      f.created_by=auth.uid()
      or dao_private.manages_project(f.project_id)
      or (f.visibility in ('project','lots') and dao_private.owner(f.project_id))
      or (f.visibility='project' and dao_private.project_member(f.project_id))
      or (f.visibility='lots' and exists(select 1 from public.document_family_lots l
        where l.family_id=f.id and l.revoked_at is null and dao_private.document_lot_holder(l.request_id)))
      or exists(select 1 from public.engineering_study_deliverables l
        join public.document_revisions r on r.id=l.revision_id and r.family_id=f.id
        join public.engineering_studies s on s.id=l.study_id and s.project_id=f.project_id
        join public.projects p on p.id=s.project_id
        where p.client_id=auth.uid())
    ));
$$;

create function public.engineering_study_document_create(
  p_study_id uuid,p_family_id uuid,p_expected_revision_id uuid,
  p_object_path text,p_original_name text,p_mime_type text,p_size_bytes bigint,
  p_title text,p_note text,p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid:=auth.uid();
  s public.engineering_studies;
  m public.engineering_mandates;
  f public.document_families;
  d public.documents;
  r public.document_revisions;
  current_revision public.document_revisions;
  previous public.document_dossier_events;
  event_kind text;
begin
  if me is null or not dao_private.account_active(me) then
    raise exception using errcode='42501',message='active account required';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then
    raise exception using errcode='22023',message='idempotency key required';
  end if;
  select * into previous from public.document_dossier_events
    where actor_id=me and idempotency_key=p_idempotency_key;
  if previous.id is not null then
    if previous.payload->>'studyId' is distinct from p_study_id::text then
      raise exception using errcode='23505',message='idempotency key reused';
    end if;
    return jsonb_build_object('documentId',previous.document_id,'familyId',previous.family_id,
      'revisionId',previous.revision_id,'replayed',true);
  end if;
  select * into s from public.engineering_studies where id=p_study_id for update;
  if s.id is null or s.professional_id<>me or s.status<>'in_progress' then
    raise exception using errcode='42501',message='active study required';
  end if;
  select * into m from public.engineering_mandates where id=s.mandate_id;
  if m.status<>'active' or m.professional_id<>me or m.project_id<>s.project_id
     or m.starts_at>now() or (m.ends_at is not null and m.ends_at<=now())
     or not 'submit_study'=any(m.capabilities) then
    raise exception using errcode='42501',message='active scoped mandate required';
  end if;
  if p_object_path is null or p_object_path not like ('project/'||s.project_id::text||'/engineering/'||s.id::text||'/%')
     or p_mime_type not in ('application/pdf','image/jpeg','image/png','image/webp','image/vnd.dwg')
     or (p_mime_type='image/vnd.dwg' and lower(coalesce(p_original_name,'')) !~ '\.dwg$')
     or p_size_bytes not between 1 and 20971520 then
    raise exception using errcode='22023',message='invalid study file';
  end if;
  if p_family_id is null then
    if p_expected_revision_id is not null or length(btrim(coalesce(p_title,''))) not between 1 and 160 then
      raise exception using errcode='22023',message='title required for first revision';
    end if;
    insert into public.document_families(project_id,created_by,title,category,visibility)
      values(s.project_id,me,btrim(p_title),'plan','private') returning * into f;
    event_kind:='family_created';
  else
    select * into f from public.document_families where id=p_family_id for update;
    if f.id is null or f.project_id<>s.project_id or f.created_by<>me or f.visibility<>'private'
       or not exists(select 1 from public.engineering_study_deliverables l
         join public.document_revisions old on old.id=l.revision_id and old.family_id=f.id
         where l.study_id=s.id) then
      raise exception using errcode='42501',message='study document family required';
    end if;
    select * into current_revision from public.document_revisions
      where family_id=f.id order by revision_no desc limit 1;
    if p_expected_revision_id is null or current_revision.id<>p_expected_revision_id then
      raise exception using errcode='40001',message='newer revision exists';
    end if;
    event_kind:='revision_added';
  end if;
  insert into public.documents(project_id,owner_id,object_path,original_name,mime_type,size_bytes)
    values(s.project_id,me,p_object_path,p_original_name,p_mime_type,p_size_bytes) returning * into d;
  insert into public.document_revisions(family_id,project_id,document_id,revision_no,note,created_by)
    values(f.id,s.project_id,d.id,coalesce(current_revision.revision_no,0)+1,
      nullif(btrim(coalesce(p_note,'')),''),me) returning * into r;
  if current_revision.id is not null then
    update public.document_families set version=version+1,updated_at=now() where id=f.id;
  end if;
  insert into public.engineering_study_deliverables(study_id,revision_id,linked_by)
    values(s.id,r.id,me);
  insert into public.document_dossier_events(family_id,revision_id,project_id,document_id,
    actor_id,actor_role,event_kind,note,payload,idempotency_key)
    values(f.id,r.id,s.project_id,d.id,me,'author',event_kind,
      nullif(btrim(coalesce(p_note,'')),''),
      jsonb_build_object('studyId',s.id,'revisionNo',r.revision_no,'supersedes',current_revision.id),
      p_idempotency_key);
  return jsonb_build_object('documentId',d.id,'familyId',f.id,'revisionId',r.id,'replayed',false);
end;
$$;
revoke all on function public.engineering_study_document_create(uuid,uuid,uuid,text,text,text,bigint,text,text,text) from public,anon;
grant execute on function public.engineering_study_document_create(uuid,uuid,uuid,text,text,text,bigint,text,text,text) to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
