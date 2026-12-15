begin;

-- T22 extends the personal notification engine. RFI/publication notifications
-- remain owned by their existing triggers; engineering study RFI uses the same
-- notifications table and live source authorization.
create or replace function dao_private.notification_visible(n public.notifications) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare workspace text; pid uuid; iid uuid; cid uuid; qid uuid; mid uuid; sid uuid; visit_id uuid;
begin
  if auth.uid() is null or n.user_id is distinct from auth.uid() or not dao_private.account_active(auth.uid()) then return false; end if;
  workspace:=dao_private.notification_workspace();
  if workspace='staff' then return false; end if;
  pid:=dao_private.notification_uuid(n.payload->>'project_id');
  if not exists(select 1 from public.projects where id=pid and status<>'archived') then return false; end if;
  if n.kind='project_message' then
    cid:=dao_private.notification_uuid(n.payload->>'conversation_id');
    return exists(select 1 from public.conversations c join public.projects p on p.id=c.project_id
      where c.id=cid and c.project_id=pid and dao_private.conversation(c.id)
        and workspace=case when p.client_id=auth.uid() then 'client' else 'contractor' end);
  end if;
  if n.payload->>'workspace' is distinct from workspace then return false; end if;
  qid:=dao_private.notification_uuid(n.payload->>'question_id');
  if n.kind='rfi_question' then return workspace='client' and exists(
    select 1 from public.technical_questions q where q.id=qid and q.engineering_study_id is null
      and q.project_id=pid and dao_private.rfi_request_owner(q.publication_request_id)); end if;
  if n.kind='rfi_clarification' then return workspace='contractor' and exists(
    select 1 from public.technical_questions q where q.id=qid and q.engineering_study_id is null
      and q.project_id=pid and q.status='published' and dao_private.rfi_request_eligible(q.publication_request_id)); end if;
  if n.kind in ('review_approved','review_rejected') then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.project_versions v where v.id=dao_private.notification_uuid(n.payload->>'version_id')
      and v.project_id=pid and v.status=case when n.kind='review_approved' then 'approved' else 'rejected' end); end if;
  iid:=dao_private.notification_uuid(n.payload->>'invitation_id');
  if n.kind='invitation_expiring' then return exists(select 1 from public.project_invitations i where i.id=iid
    and i.project_id=pid and i.expected_role=workspace and dao_private.invitation_expiry_reminder_allowed(i,auth.uid(),now()));
  elsif n.kind='invitation_received' then return exists(select 1 from public.project_invitations i
    join auth.users u on u.id=auth.uid()
    join public.project_members sender on sender.project_id=i.project_id and sender.user_id=i.created_by and sender.status='accepted'
    where i.id=iid and i.project_id=pid and i.expected_role=workspace and i.status='pending' and i.expires_at>now()
      and u.email_confirmed_at is not null and lower(u.email)=i.recipient_email and dao_private.account_active(i.created_by)
      and (sender.participation_role<>'contractor' or not exists(select 1 from public.contractor_profiles
        where user_id=i.created_by and verification_status='suspended')));
  elsif n.kind='invitation_accepted' then return exists(select 1 from public.project_invitations i
    join public.projects p on p.id=i.project_id
    join public.project_members recipient on recipient.project_id=p.id and recipient.user_id=auth.uid()
      and recipient.status='accepted' and recipient.participation_role=workspace
    join public.project_members joined on joined.project_id=p.id and joined.user_id=i.accepted_by
      and joined.status='accepted' and joined.participation_role=i.expected_role
    where i.id=iid and p.id=pid and i.status='accepted' and p.initiator_id=auth.uid()
      and i.accepted_by<>auth.uid() and dao_private.account_active(i.accepted_by)
      and exists(select 1 from public.user_roles where user_id=i.accepted_by and role=i.expected_role)
      and (i.expected_role<>'contractor' or not exists(select 1 from public.contractor_profiles
        where user_id=i.accepted_by and verification_status='suspended')));
  end if;

  mid:=dao_private.notification_uuid(n.payload->>'mandate_id');
  sid:=dao_private.notification_uuid(n.payload->>'study_id');
  visit_id:=dao_private.notification_uuid(n.payload->>'inspection_id');
  if n.kind='engineering_mandate_received' then return workspace='contractor' and exists(
    select 1 from public.engineering_mandates m where m.id=mid and m.project_id=pid
      and m.professional_id=auth.uid() and m.status='proposed' and m.starts_at<=now()
      and (m.ends_at is null or m.ends_at>now()) and dao_private.account_active(m.issued_by)
      and exists(select 1 from public.engineering_mandate_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
        and e.mandate_id=m.id and e.action='proposed'));
  elsif n.kind='engineering_mandate_accepted' then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.engineering_mandates m where m.id=mid and m.project_id=pid
      and m.status in ('active','completed') and m.issued_by=auth.uid()
      and exists(select 1 from public.engineering_mandate_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
        and e.mandate_id=m.id and e.action='accepted'));
  elsif n.kind='engineering_mandate_revoked' then return workspace='contractor' and exists(
    select 1 from public.engineering_mandates m where m.id=mid and m.project_id=pid
      and m.professional_id=auth.uid() and m.status='revoked'
      and exists(select 1 from public.engineering_mandate_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
        and e.mandate_id=m.id and e.action='revoked'));
  elsif n.kind='engineering_study_submitted' then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.engineering_studies s join public.engineering_mandates m on m.id=s.mandate_id
      where s.id=sid and s.project_id=pid and s.status in ('submitted','technically_received','completed')
        and m.project_id=pid and m.issued_by=auth.uid()
        and exists(select 1 from public.engineering_study_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
          and e.study_id=s.id and e.action='submitted'));
  elsif n.kind='engineering_study_correction_requested' then return workspace='contractor' and exists(
    select 1 from public.engineering_studies s join public.engineering_mandates m on m.id=s.mandate_id
      where s.id=sid and s.project_id=pid and s.professional_id=auth.uid() and s.status='changes_requested'
        and m.status='active' and m.starts_at<=now() and (m.ends_at is null or m.ends_at>now())
        and exists(select 1 from public.engineering_study_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
          and e.study_id=s.id and e.action='changes_requested'));
  elsif n.kind in ('engineering_question_received','engineering_question_answered') then return exists(
    select 1 from public.technical_questions q where q.id=qid and q.project_id=pid
      and q.engineering_study_id=sid and dao_private.engineering_question_access(q.id)
      and (n.kind<>'engineering_question_received' or q.author_id<>auth.uid())
      and (n.kind<>'engineering_question_answered' or q.author_id=auth.uid()));
  elsif n.kind='engineering_inspection_scheduled' then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.engineering_inspections i join public.engineering_expert_missions x on x.id=i.mission_id
      join public.engineering_mandates m on m.id=x.mandate_id
      where i.id=visit_id and i.project_id=pid and i.visited_at is not null and i.status='draft'
        and x.project_id=pid and m.issued_by=auth.uid() and m.status='active'
        and n.payload->>'mission_id'=x.id::text);
  elsif n.kind='engineering_report_available' then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.engineering_inspections i join public.engineering_expert_missions x on x.id=i.mission_id
      join public.engineering_mandates m on m.id=x.mandate_id
      where i.id=visit_id and i.project_id=pid and i.status='submitted' and x.project_id=pid
        and m.issued_by=auth.uid() and n.payload->>'mission_id'=x.id::text
        and exists(select 1 from public.engineering_inspection_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
          and e.inspection_id=i.id and e.action='submitted'));
  elsif n.kind='decision_expected' then
    -- The Decisions aggregate is intentionally project-member scoped. An awarded
    -- contractor can instead read/decide a scope change through its source RPC,
    -- so authorize that notification against the same active award party.
    if n.payload->>'decision_kind'='scope_change' then return workspace in ('client','contractor') and exists(
      select 1 from public.lot_scope_changes c
      where c.id=dao_private.notification_uuid(n.payload->>'decision_id') and c.project_id=pid
        and c.state='pending' and c.proposer_role<>workspace
        and dao_private.lot_scope_party(c.award_item_id)=workspace);
    elsif n.payload->>'decision_kind'='reserve' and workspace='client' and dao_private.can_view_project(pid) then
      return exists(select 1 from jsonb_array_elements(coalesce(dao_private.project_decisions_v1(pid,200)->'items','[]'::jsonb)) item
        where item->>'kind'='reserve' and item->>'id'=n.payload->>'decision_id' and item->>'mine'='true');
    end if;
    return false;
  end if;
  return false;
end;
$$;

create or replace function dao_private.my_notifications_s2(
  p_limit integer default 20,p_before timestamptz default null,p_before_id uuid default null,
  p_unread boolean default false,p_action boolean default false
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; current_workspace text;
begin
  current_workspace:=dao_private.notification_workspace();
  if p_limit is null or p_limit<1 or p_limit>50 or p_unread is null or p_action is null
     or (p_before is null)<>(p_before_id is null) then
    raise exception using errcode='22023',message='Pagination invalide';
  end if;
  with visible as materialized (
    select n.* from public.notifications n where n.user_id=auth.uid() and dao_private.notification_visible(n)
  ), page as (
    select n.id,n.created_at,n.kind,n.read_at,n.kind='invitation_expiring' action_required,
      case when n.kind='invitation_expiring' then
        (select i.expires_at from public.project_invitations i where i.id=dao_private.notification_uuid(n.payload->>'invitation_id'))
        else null end expires_at,
      case when n.kind='project_message' then dao_private.notification_uuid(n.payload->>'conversation_id')
        when n.kind in ('rfi_question','rfi_clarification') then dao_private.notification_uuid(n.payload->>'question_id')
        when n.kind in ('invitation_received','invitation_expiring') then dao_private.notification_uuid(n.payload->>'invitation_id')
        else dao_private.notification_uuid(n.payload->>'project_id') end target_id,
      case
        when n.kind like 'engineering_mandate_%' then dao_private.notification_uuid(n.payload->>'mandate_id')
        when n.kind like 'engineering_study_%' then dao_private.notification_uuid(n.payload->>'study_id')
        when n.kind like 'engineering_question_%' then dao_private.notification_uuid(n.payload->>'question_id')
        when n.kind like 'engineering_inspection_%' or n.kind='engineering_report_available'
          then dao_private.notification_uuid(n.payload->>'inspection_id')
        when n.kind='decision_expected' then dao_private.notification_uuid(n.payload->>'decision_id')
        else null end source_id
    from visible n where (not p_unread or n.read_at is null)
      and (not p_action or n.kind='invitation_expiring')
      and (p_before is null or (n.created_at,n.id)<(p_before,p_before_id))
    order by n.created_at desc,n.id desc limit p_limit+1
  ), bounded as (select * from page order by created_at desc,id desc limit p_limit)
  select jsonb_build_object('workspace',current_workspace,
    'rows',coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc,b.id desc) from bounded b),'[]'::jsonb),
    'unread_count',(select count(*) from visible where read_at is null),
    'has_more',(select count(*)>p_limit from page)) into result;
  return result;
end;
$$;

create function dao_private.engineering_mandate_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare m public.engineering_mandates; owner_id uuid; kind text; recipient uuid; workspace text;
begin
  select * into m from public.engineering_mandates where id=new.mandate_id;
  select client_id into owner_id from public.projects where id=m.project_id and status<>'archived';
  if m.id is null or owner_id is null then return new; end if;
  if new.action='proposed' and m.status='proposed' then
    kind:='engineering_mandate_received';recipient:=m.professional_id;workspace:='contractor';
  elsif new.action='accepted' then
    kind:='engineering_mandate_accepted';recipient:=owner_id;workspace:='client';
  elsif new.action='revoked' then
    kind:='engineering_mandate_revoked';recipient:=m.professional_id;workspace:='contractor';
  else return new; end if;
  perform dao_private.emit_internal_notification(recipient,kind,kind||':'||m.id||':'||new.id,
    jsonb_build_object('project_id',m.project_id,'mandate_id',m.id,'event_id',new.id,'workspace',workspace));
  return new;
end;
$$;
create trigger engineering_mandate_notification after insert on public.engineering_mandate_events
  for each row execute function dao_private.engineering_mandate_notification();

create function dao_private.engineering_study_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare s public.engineering_studies; owner_id uuid; kind text; recipient uuid; workspace text;
begin
  select * into s from public.engineering_studies where id=new.study_id;
  select client_id into owner_id from public.projects where id=s.project_id and status<>'archived';
  if s.id is null or owner_id is null then return new; end if;
  if new.action='submitted' then kind:='engineering_study_submitted';recipient:=owner_id;workspace:='client';
  elsif new.action='changes_requested' then kind:='engineering_study_correction_requested';recipient:=s.professional_id;workspace:='contractor';
  else return new; end if;
  perform dao_private.emit_internal_notification(recipient,kind,kind||':'||new.id,
    jsonb_build_object('project_id',s.project_id,'study_id',s.id,'event_id',new.id,'workspace',workspace));
  return new;
end;
$$;
create trigger engineering_study_notification after insert on public.engineering_study_events
  for each row execute function dao_private.engineering_study_notification();

create function dao_private.engineering_question_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare s public.engineering_studies; owner_id uuid; recipient uuid; workspace text;
begin
  if new.engineering_study_id is null then return new; end if;
  select * into s from public.engineering_studies where id=new.engineering_study_id;
  select client_id into owner_id from public.projects where id=s.project_id and status<>'archived';
  if s.id is null or owner_id is null then return new; end if;
  if new.author_id=owner_id then recipient:=s.professional_id;workspace:='contractor';
  elsif new.author_id=s.professional_id then recipient:=owner_id;workspace:='client';
  else return new; end if;
  perform dao_private.emit_internal_notification(recipient,'engineering_question_received',
    'engineering_question_received:'||new.id,
    jsonb_build_object('project_id',s.project_id,'study_id',s.id,'question_id',new.id,'workspace',workspace));
  return new;
end;
$$;
create trigger engineering_question_notification after insert on public.technical_questions
  for each row execute function dao_private.engineering_question_notification();

create function dao_private.engineering_answer_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare q public.technical_questions; s public.engineering_studies; owner_id uuid; workspace text;
begin
  select * into q from public.technical_questions where id=new.question_id;
  if q.engineering_study_id is null then return new; end if;
  select * into s from public.engineering_studies where id=q.engineering_study_id;
  select client_id into owner_id from public.projects where id=s.project_id and status<>'archived';
  if s.id is null or owner_id is null or q.author_id=new.author_id then return new; end if;
  workspace:=case when q.author_id=owner_id then 'client' when q.author_id=s.professional_id then 'contractor' else null end;
  if workspace is null then return new; end if;
  perform dao_private.emit_internal_notification(q.author_id,'engineering_question_answered',
    'engineering_question_answered:'||new.id,
    jsonb_build_object('project_id',s.project_id,'study_id',s.id,'question_id',q.id,'workspace',workspace));
  return new;
end;
$$;
create trigger engineering_answer_notification after insert on public.technical_clarifications
  for each row execute function dao_private.engineering_answer_notification();

create function dao_private.engineering_inspection_schedule_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare owner_id uuid;
begin
  if new.visited_at is null then return new; end if;
  select client_id into owner_id from public.projects where id=new.project_id and status<>'archived';
  perform dao_private.emit_internal_notification(owner_id,'engineering_inspection_scheduled',
    'engineering_inspection_scheduled:'||new.id,
    jsonb_build_object('project_id',new.project_id,'inspection_id',new.id,'mission_id',new.mission_id,'workspace','client'));
  return new;
end;
$$;
create trigger engineering_inspection_schedule_notification after insert on public.engineering_inspections
  for each row execute function dao_private.engineering_inspection_schedule_notification();

create function dao_private.engineering_report_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare i public.engineering_inspections; owner_id uuid;
begin
  if new.action<>'submitted' then return new; end if;
  select * into i from public.engineering_inspections where id=new.inspection_id;
  select client_id into owner_id from public.projects where id=i.project_id and status<>'archived';
  perform dao_private.emit_internal_notification(owner_id,'engineering_report_available',
    'engineering_report_available:'||i.id||':'||new.id,
    jsonb_build_object('project_id',i.project_id,'inspection_id',i.id,'mission_id',i.mission_id,'event_id',new.id,'workspace','client'));
  return new;
end;
$$;
create trigger engineering_report_notification after insert on public.engineering_inspection_events
  for each row execute function dao_private.engineering_report_notification();

create function dao_private.engineering_decision_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare owner_id uuid;
begin
  if new.event_kind<>'correction_declared' then return new; end if;
  select client_id into owner_id from public.projects where id=new.project_id and status<>'archived';
  perform dao_private.emit_internal_notification(owner_id,'decision_expected',
    'decision_expected:reserve:'||new.id,
    jsonb_build_object('project_id',new.project_id,'decision_kind','reserve','decision_id',new.reserve_id,'source_id',new.id,'workspace','client'));
  return new;
end;
$$;
create trigger engineering_decision_notification after insert on public.site_technical_reserve_events
  for each row execute function dao_private.engineering_decision_notification();

create function dao_private.scope_change_decision_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient uuid; workspace text; contractor_id uuid;
begin
  if new.state<>'pending' then return new; end if;
  if new.proposer_role='client' then
    select cp.user_id into recipient from public.award_items ai
      join public.contractor_profiles cp on cp.id=ai.contractor_id where ai.id=new.award_item_id;
    workspace:='contractor';
  else
    select client_id into recipient from public.projects where id=new.project_id;
    workspace:='client';
  end if;
  perform dao_private.emit_internal_notification(recipient,'decision_expected',
    'decision_expected:scope_change:'||new.id,
    jsonb_build_object('project_id',new.project_id,'decision_kind','scope_change','decision_id',new.id,'workspace',workspace));
  return new;
end;
$$;
create trigger scope_change_decision_notification after insert on public.lot_scope_changes
  for each row execute function dao_private.scope_change_decision_notification();

revoke all on function dao_private.engineering_mandate_notification(),dao_private.engineering_study_notification(),
  dao_private.engineering_question_notification(),dao_private.engineering_answer_notification(),
  dao_private.engineering_inspection_schedule_notification(),dao_private.engineering_report_notification(),
  dao_private.engineering_decision_notification(),dao_private.scope_change_decision_notification()
  from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
