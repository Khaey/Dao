begin;

-- The same RFI history supports a private study context. Publication RFIs keep
-- their existing fields, functions, and audience; no consultation is exposed.
alter table public.technical_questions
  alter column publication_id drop not null,
  alter column publication_request_id drop not null,
  alter column request_id drop not null,
  add column engineering_study_id uuid references public.engineering_studies;
alter table public.technical_questions add constraint technical_question_context_check check (
  (engineering_study_id is null and publication_id is not null and publication_request_id is not null and request_id is not null)
  or (engineering_study_id is not null and publication_id is null and publication_request_id is null)
);
create index technical_questions_study_idx on public.technical_questions(engineering_study_id,last_activity_at desc)
  where engineering_study_id is not null;
create trigger immutable_rfi_study_context before update of engineering_study_id
  on public.technical_questions for each row execute function dao_private.immutable_rfi_history();
alter table public.technical_rfi_receipts drop constraint technical_rfi_receipts_operation_check;
alter table public.technical_rfi_receipts add constraint technical_rfi_receipts_operation_check
  check(operation in ('create_question','publish_clarification','engineering_question','engineering_answer'));

-- Keep the publication audience restricted to publication questions. In
-- particular, the original author's publication grant must not survive a
-- revoked engineering mandate.
create or replace function dao_private.rfi_question_access(p_question_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.technical_questions q where q.id=p_question_id
    and q.engineering_study_id is null and (
      q.author_id=auth.uid() or dao_private.rfi_request_owner(q.publication_request_id)
      or (q.status='published' and dao_private.rfi_request_eligible(q.publication_request_id))));
$$;
create or replace function dao_private.rfi_document_access(p_document_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.technical_rfi_documents d
    join public.technical_questions q on q.id=d.question_id
    where d.id=p_document_id and d.status='approved' and q.engineering_study_id is null and (
      q.author_id=auth.uid() or dao_private.rfi_request_owner(q.publication_request_id)
      or (d.clarification_id is not null and q.status='published'
        and dao_private.rfi_request_eligible(q.publication_request_id))));
$$;

create function dao_private.engineering_question_access(p_question_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and dao_private.account_active(auth.uid()) and exists (
    select 1 from public.technical_questions q
    join public.engineering_studies s on s.id=q.engineering_study_id
    join public.projects p on p.id=s.project_id
    where q.id=p_question_id and q.project_id=s.project_id
      and (p.client_id=auth.uid() or (s.professional_id=auth.uid()
        and dao_private.has_engineering_capability(s.project_id,s.request_id,'answer_technical_question')))
  );
$$;
revoke all on function dao_private.engineering_question_access(uuid) from public,anon;
grant execute on function dao_private.engineering_question_access(uuid) to authenticated,service_role;
create policy engineering_questions_visible on public.technical_questions for select to authenticated
  using(dao_private.engineering_question_access(id));
create policy engineering_clarifications_visible on public.technical_clarifications for select to authenticated
  using(dao_private.engineering_question_access(question_id));
create policy engineering_rfi_documents_visible on public.technical_rfi_documents for select to authenticated
  using((status='approved' or (status='quarantined' and owner_id=auth.uid()))
    and dao_private.engineering_question_access(question_id));
create policy engineering_rfi_reads_visible on public.technical_rfi_reads for select to authenticated
  using(user_id=auth.uid() and dao_private.engineering_question_access(question_id));

create function public.engineering_study_question_command(
  p_action text,p_study_id uuid,p_question_id uuid,p_body text,p_idempotency_key text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid(); v_study public.engineering_studies;
  v_question public.technical_questions; v_id uuid; v_previous uuid; v_version integer;
begin
  if v_actor is null or not dao_private.account_active(v_actor)
     or length(btrim(coalesce(p_body,''))) not between 1 and 4000
     or length(coalesce(p_idempotency_key,'')) not between 8 and 120 then
    raise exception using errcode='22023',message='Question invalide';
  end if;
  select (r.result->>'id')::uuid into v_previous from public.technical_rfi_receipts r
    where r.actor_id=v_actor and r.idempotency_key=p_idempotency_key;
  if found then return v_previous; end if;
  select * into v_study from public.engineering_studies where id=p_study_id;
  if v_study.id is null or v_study.status='completed' then
    raise exception using errcode='42501',message='Étude indisponible';
  end if;
  if p_action='ask' then
    if p_question_id is not null or not (
      exists(select 1 from public.projects p where p.id=v_study.project_id and p.client_id=v_actor)
      or (v_actor=v_study.professional_id and
        dao_private.has_engineering_capability(v_study.project_id,v_study.request_id,'answer_technical_question'))
    ) then raise exception using errcode='42501',message='Question refusée'; end if;
    if (select count(*) from public.technical_questions where author_id=v_actor
      and created_at>now()-interval '1 hour')>=10 then
      raise exception using errcode='P0001',message='Trop de questions';
    end if;
    insert into public.technical_questions(project_id,request_id,engineering_study_id,author_id,body)
      values(v_study.project_id,v_study.request_id,v_study.id,v_actor,btrim(p_body)) returning id into v_id;
  elsif p_action='answer' then
    select * into v_question from public.technical_questions where id=p_question_id for update;
    if v_question.id is null or v_question.engineering_study_id is distinct from v_study.id
      or v_question.author_id=v_actor or not dao_private.engineering_question_access(v_question.id) then
      raise exception using errcode='42501',message='Réponse refusée';
    end if;
    select coalesce(max(version_no),0)+1 into v_version from public.technical_clarifications
      where question_id=v_question.id;
    if v_version>100 then raise exception using errcode='22023',message='Limite de versions atteinte'; end if;
    insert into public.technical_clarifications(question_id,version_no,author_id,body,impacts_scope,supersedes_id)
      values(v_question.id,v_version,v_actor,btrim(p_body),false,
        (select id from public.technical_clarifications where question_id=v_question.id order by version_no desc limit 1));
    update public.technical_questions set status='published',updated_at=now(),last_activity_at=now()
      where id=v_question.id;
    v_id:=v_question.id;
  else raise exception using errcode='22023',message='Action inconnue'; end if;
  insert into public.technical_rfi_receipts(actor_id,idempotency_key,operation,result)
    values(v_actor,p_idempotency_key,case when p_action='ask' then 'engineering_question' else 'engineering_answer' end,
      jsonb_build_object('id',v_id));
  return v_id;
end;
$$;
revoke all on function public.engineering_study_question_command(text,uuid,uuid,text,text) from public,anon;
grant execute on function public.engineering_study_question_command(text,uuid,uuid,text,text) to authenticated,service_role;

-- Reuse the private RFI file workflow, with the study audience and author
-- checked before registration. Quarantine and file validation remain shared.
create or replace function dao_private.create_rfi_document(p_question_id uuid,p_clarification_id uuid,p_object_path text,p_original_name text,p_mime_type text,p_size_bytes bigint)
returns public.technical_rfi_documents language plpgsql security definer set search_path='' as $$
declare q public.technical_questions; d public.technical_rfi_documents;
begin
  select * into q from public.technical_questions where id=p_question_id for update;
  if q.id is null then raise exception using errcode='42501',message='Question introuvable'; end if;
  if q.engineering_study_id is null then
    if not (q.author_id=auth.uid() or dao_private.rfi_request_owner(q.publication_request_id))
      then raise exception using errcode='42501',message='Question introuvable'; end if;
    if p_clarification_id is null and q.author_id<>auth.uid() then raise exception using errcode='42501',message='Document question refusé'; end if;
    if p_clarification_id is not null and (not dao_private.rfi_request_owner(q.publication_request_id) or not exists(select 1 from public.technical_clarifications c where c.id=p_clarification_id and c.question_id=q.id))
      then raise exception using errcode='42501',message='Clarification refusée'; end if;
  else
    if not dao_private.engineering_question_access(q.id) then raise exception using errcode='42501',message='Question introuvable'; end if;
    if p_clarification_id is null and q.author_id<>auth.uid() then raise exception using errcode='42501',message='Document question refusé'; end if;
    if p_clarification_id is not null and not exists(select 1 from public.technical_clarifications c
      where c.id=p_clarification_id and c.question_id=q.id and c.author_id=auth.uid())
      then raise exception using errcode='42501',message='Document réponse refusé'; end if;
  end if;
  if p_object_path not like 'rfi/'||q.id::text||'/%' or p_mime_type not in ('application/pdf','image/jpeg','image/png','image/webp') or p_size_bytes not between 1 and 20971520
    then raise exception using errcode='22023',message='Document invalide'; end if;
  insert into public.technical_rfi_documents(question_id,clarification_id,owner_id,object_path,original_name,mime_type,size_bytes)
    values(q.id,p_clarification_id,auth.uid(),p_object_path,p_original_name,p_mime_type,p_size_bytes) returning * into d;
  return d;
end $$;

notify pgrst,'reload schema';
commit;
