begin;

-- A file approval makes bytes readable. Technical review is a separate,
-- explicit event by someone other than the author, after submission.
create function dao_private.engineering_study_receive_guard()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.status='technically_received' and old.status is distinct from new.status and not exists(
    select 1 from public.engineering_study_deliverables l
    join public.document_revisions r on r.id=l.revision_id
    join public.documents d on d.id=r.document_id and d.status='approved'
    join public.document_dossier_events e on e.revision_id=r.id and e.event_kind='reviewed'
    where l.study_id=new.id and r.project_id=new.project_id
      and e.actor_id=auth.uid() and e.actor_id<>r.created_by
      and r.revision_no=(select max(latest.revision_no) from public.document_revisions latest
        where latest.family_id=r.family_id)
      and e.created_at>=(select max(submitted.occurred_at) from public.engineering_study_events submitted
        where submitted.study_id=new.id and submitted.action='submitted')
  ) then
    raise exception using errcode='22023',message='current controlled revision requires independent technical review after submission';
  end if;
  return new;
end;
$$;
create trigger engineering_study_receive_guard before update on public.engineering_studies
  for each row execute function dao_private.engineering_study_receive_guard();

alter table public.document_dossier_events drop constraint document_dossier_events_event_kind_check;
alter table public.document_dossier_events add constraint document_dossier_events_event_kind_check
  check(event_kind in ('family_created','revision_added','metadata_updated','file_approved','file_rejected',
    'start_review','observations','correction_requested','reviewed','comment','transmitted'));

-- Transmission of one controlled revision to one accepted contractor member.
-- The existing member revocation command also revokes document_grants.
create function public.engineering_study_transmit(
  p_study_id uuid,p_revision_id uuid,p_recipient_id uuid,p_idempotency_key text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  me uuid:=auth.uid();
  s public.engineering_studies;
  r public.document_revisions;
  d public.documents;
  previous public.document_dossier_events;
begin
  if me is null or not dao_private.account_active(me) or p_idempotency_key is null
     or length(p_idempotency_key) not between 8 and 100 then
    raise exception using errcode='42501',message='active client required';
  end if;
  select * into previous from public.document_dossier_events
    where actor_id=me and idempotency_key=p_idempotency_key;
  if previous.id is not null then
    if previous.revision_id is distinct from p_revision_id
       or previous.payload->>'recipientId' is distinct from p_recipient_id::text then
      raise exception using errcode='23505',message='idempotency key reused';
    end if;
    return previous.document_id;
  end if;
  select * into s from public.engineering_studies where id=p_study_id;
  if s.id is null or s.status not in ('technically_received','completed')
     or not exists(select 1 from public.projects p where p.id=s.project_id and p.client_id=me)
     or not exists(select 1 from public.project_members member
       where member.project_id=s.project_id and member.user_id=p_recipient_id
         and member.participation_role='contractor' and member.status='accepted'
         and (s.request_id is null or exists(select 1 from public.project_requests lot
           where lot.id=s.request_id and lot.contractor_member_id=member.id))) then
    raise exception using errcode='42501',message='scoped recipient required';
  end if;
  select revision.* into r from public.engineering_study_deliverables link
    join public.document_revisions revision on revision.id=link.revision_id
    where link.study_id=s.id and revision.id=p_revision_id and revision.project_id=s.project_id;
  select * into d from public.documents where id=r.document_id and status='approved';
  if r.id is null or d.id is null or not exists(select 1 from public.document_dossier_events e
    where e.revision_id=r.id and e.event_kind='reviewed' and e.actor_id=me
      and e.actor_id<>r.created_by) then
    raise exception using errcode='22023',message='reviewed controlled revision required';
  end if;
  insert into public.document_grants(document_id,user_id) values(d.id,p_recipient_id)
    on conflict(document_id,user_id) do update set revoked_at=null;
  insert into public.document_dossier_events(family_id,revision_id,project_id,document_id,
    actor_id,actor_role,event_kind,payload,idempotency_key)
    values(r.family_id,r.id,s.project_id,d.id,me,'client','transmitted',
      jsonb_build_object('studyId',s.id,'recipientId',p_recipient_id,'revisionNo',r.revision_no,'legalEffect',false),
      p_idempotency_key);
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(me,'engineering_revision_transmitted','document',d.id,
      jsonb_build_object('study_id',s.id,'revision_id',r.id,'recipient_id',p_recipient_id));
  return d.id;
end;
$$;
revoke all on function public.engineering_study_transmit(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.engineering_study_transmit(uuid,uuid,uuid,text) to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
