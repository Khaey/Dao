-- #880 (lot 2) — Prévenir l'autre partie aux étapes qui mènent au paiement : conditions proposées ou acceptées,
-- échéance déclarée ou autorisée, situation de travaux soumise ou validée. Aucun effet sur ces étapes, aucun droit étendu.
begin;

-- Seules les branches agreement_*, installment_* et situation_* sont ajoutées à la version précédente.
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
  elsif n.kind in ('payment_to_answer','payment_answered') then return workspace in ('client','contractor') and exists(
    select 1 from public.lot_payment_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
      and e.project_id=pid and e.actor_role<>workspace and dao_private.lot_payment_party(e.award_item_id)=workspace);
  elsif n.kind in ('payment_request_received','payment_request_refused') then return workspace in ('client','contractor') and exists(
    select 1 from public.lot_payment_request_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
      and e.project_id=pid and e.actor_role<>workspace and dao_private.lot_payment_party(e.award_item_id)=workspace
      and (n.kind='payment_request_refused' or dao_private.lot_payment_request_state(e.request_id)<>'withdrawn'));
  elsif n.kind in ('agreement_to_answer','agreement_answered') then return workspace in ('client','contractor') and exists(
    select 1 from public.precontract_agreement_events e join public.precontract_agreements a on a.id=e.agreement_id
      where e.id=dao_private.notification_uuid(n.payload->>'event_id') and a.project_id=pid and e.actor_role<>workspace
        and dao_private.precontract_party_for_award(a.award_id,auth.uid())=workspace
        and (n.kind='agreement_answered' or a.current_version_id=e.agreement_version_id));
  elsif n.kind in ('installment_to_check','installment_answered') then return workspace in ('client','contractor') and exists(
    select 1 from public.precontract_installment_events e join public.precontract_agreements a on a.id=e.agreement_id
      where e.id=dao_private.notification_uuid(n.payload->>'event_id') and a.project_id=pid and e.actor_role<>workspace
        and dao_private.precontract_party_for_award(a.award_id,auth.uid())=workspace);
  elsif n.kind in ('situation_to_check','situation_answered') then return workspace in ('client','contractor') and exists(
    select 1 from public.site_work_situation_events e
      where e.id=dao_private.notification_uuid(n.payload->>'event_id') and e.project_id=pid and e.actor_role<>workspace
        and dao_private.site_work_situation_actor_role(e.project_id,e.contractor_id)=workspace);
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

create function dao_private.payment_path_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_kind text; v_project uuid; v_client uuid; v_contractor uuid;
begin
  if tg_table_name = 'site_work_situation_events' then
    v_kind := case when new.event_kind = 'submitted' then 'situation_to_check'
      when new.event_kind in ('quantities_validated','revision_requested','contested') and new.actor_role = 'client' then 'situation_answered' end;
    v_project := new.project_id;
    if v_kind is null then return new; end if;
    select p.client_id into v_client from public.projects p where p.id = new.project_id;
    select cp.user_id into v_contractor from public.contractor_profiles cp where cp.id = new.contractor_id;
  else
    select a.project_id, a.client_id, a.contractor_user_id into v_project, v_client, v_contractor from public.precontract_agreements a where a.id = new.agreement_id;
    if tg_table_name = 'precontract_installment_events' then
      v_kind := case when new.event_type = 'declared' then 'installment_to_check' when new.event_type in ('authorized','contested') then 'installment_answered' end;
    else
      -- L'auteur d'une proposition n'est prévenu d'une acceptation que s'il doit encore accepter lui-même.
      v_kind := case when new.event_type in ('proposed','counter_proposed') then 'agreement_to_answer'
        when new.event_type in ('agreed','rejected') then 'agreement_answered'
        when new.event_type = 'accepted' and exists (select 1 from public.precontract_agreement_versions v where v.id = new.agreement_version_id and v.proposed_role <> new.actor_role)
          and not exists (select 1 from public.precontract_agreement_acceptances x where x.agreement_version_id = new.agreement_version_id and x.party_role <> new.actor_role) then 'agreement_to_answer' end;
    end if;
    if v_kind is null then return new; end if;
  end if;
  perform dao_private.emit_internal_notification(case when new.actor_role = 'client' then v_contractor else v_client end, v_kind, v_kind || ':' || new.id,
    jsonb_build_object('project_id', v_project, 'event_id', new.id, 'workspace', case when new.actor_role = 'client' then 'contractor' else 'client' end));
  return new;
end;
$$;
create trigger payment_path_notification after insert on public.precontract_agreement_events
  for each row execute function dao_private.payment_path_notification();
create trigger payment_path_notification after insert on public.precontract_installment_events
  for each row execute function dao_private.payment_path_notification();
create trigger payment_path_notification after insert on public.site_work_situation_events
  for each row execute function dao_private.payment_path_notification();
revoke all on function dao_private.payment_path_notification() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
