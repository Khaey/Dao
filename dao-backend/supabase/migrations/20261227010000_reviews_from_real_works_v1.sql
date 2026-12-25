-- #213 — Avis clients : ouverture sur les travaux réels et notifications.
-- Décision du propriétaire (17/10) : l'avis est possible dès le démarrage des travaux. Jusqu'ici seul
-- l'avancement déclaré à la main (projects.project_stage) comptait ; il reste presque toujours à « non commencé »
-- sur les chantiers attribués. Un travail enregistré par le professionnel sur son lot ouvre désormais aussi l'avis.
-- Toutes les autres conditions (Client confirmé, professionnel réellement retenu, comptes actifs) sont inchangées.
begin;

-- Travaux enregistrés pour ce professionnel sur ce chantier. Un versement ne compte pas : une avance précède les travaux.
create function dao_private.review_work_recorded(p_project_id uuid,p_contractor_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.award_items ai join public.site_log_events e on e.award_item_id=ai.id
      where ai.project_id=p_project_id and ai.contractor_id=p_contractor_id and ai.active
        and (e.event_kind='intervention' or (e.event_kind='progress' and e.declared_status<>'not_started')))
    or exists(select 1 from public.award_items ai join public.site_technical_inspections i on i.award_item_id=ai.id
      where ai.project_id=p_project_id and ai.contractor_id=p_contractor_id and ai.active and i.status='technical_check_complete')
    or exists(select 1 from public.site_work_situations s
      where s.project_id=p_project_id and s.contractor_id=p_contractor_id and s.status not in ('draft','withdrawn'));
$$;

create or replace function dao_private.review_pair(p_project_id uuid,p_contractor_id uuid,p_author uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select p_author is not null and exists(
    select 1
    from public.projects p
    join public.contractor_profiles cp on cp.id=p_contractor_id
    where p.id=p_project_id
      and p.client_id=p_author and p.confirmed_at is not null
      and (p.project_stage in ('started','in_progress','completed') or dao_private.review_work_recorded(p.id,cp.id))
      and cp.user_id<>p_author
      and dao_private.account_active(p_author) and dao_private.account_active(cp.user_id)
      and exists(select 1 from public.user_roles r where r.user_id=p_author and r.role='client')
      and exists(select 1 from public.project_members m where m.project_id=p.id and m.user_id=p_author
        and m.participation_role='client' and m.status='accepted')
      and (exists(select 1 from public.project_members m where m.project_id=p.id and m.user_id=cp.user_id
            and m.participation_role='contractor' and m.status='accepted')
        or exists(select 1 from public.awards a where a.project_id=p.id and a.contractor_id=cp.id
            and a.status in ('confirmed','contracting','contracted')))
  );
$$;

create or replace function dao_private.my_review_opportunities()
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(row_data order by row_data->>'project_title',row_data->>'contractor_name'),'[]'::jsonb) from (
    select distinct on (p.id,cp.id) jsonb_build_object(
      'project_id',p.id,
      'project_title',(select v.title from public.project_versions v where v.project_id=p.id order by v.version_no desc limit 1),
      -- Travaux constatés sans avancement déclaré : le chantier a démarré.
      'project_stage',case when p.project_stage='not_started' then 'started' else p.project_stage end,
      'contractor_id',cp.id,
      'contractor_name',coalesce(nullif(cp.public_trade_name,''),cp.business_name),
      'review',(select jsonb_build_object('id',r.id,'status',r.status,'rating',r.rating,
          'criteria',jsonb_build_object('quality',r.rating_quality,'deadlines',r.rating_deadlines,'budget',r.rating_budget,
            'communication',r.rating_communication,'cleanliness',r.rating_cleanliness),
          'comment',r.comment,'created_at',r.created_at,'edited_at',r.edited_at,
          'hidden_reason',case when r.status='hidden' then r.hidden_reason end)
        from public.contractor_reviews r where r.project_id=p.id and r.contractor_id=cp.id and r.author_id=auth.uid())
    ) as row_data
    from public.projects p
    join public.contractor_profiles cp on
      exists(select 1 from public.project_members m where m.project_id=p.id and m.user_id=cp.user_id
        and m.participation_role='contractor' and m.status='accepted')
      or exists(select 1 from public.awards a where a.project_id=p.id and a.contractor_id=cp.id
        and a.status in ('confirmed','contracting','contracted'))
    where p.client_id=auth.uid() and dao_private.review_pair(p.id,cp.id,auth.uid())
  ) s;
$$;

-- Seules les branches rating_* sont ajoutées à la version précédente.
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
  elsif n.kind in ('contract_received','contract_answered') then return workspace in ('client','contractor') and exists(
    select 1 from public.work_contract_events e join public.work_contracts c on c.id=e.contract_id
      where e.id=dao_private.notification_uuid(n.payload->>'event_id') and c.project_id=pid and e.actor_role<>workspace
        and dao_private.work_contract_party(c.award_id,auth.uid())=workspace
        and (n.kind='contract_answered' or dao_private.work_contract_state(c.id) not in ('withdrawn','replaced')));
  elsif n.kind='rating_invited' then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.projects p where p.id=pid and p.project_stage='completed');
  elsif n.kind='rating_received' then return workspace='contractor' and exists(
    select 1 from public.contractor_reviews r join public.contractor_profiles cp on cp.id=r.contractor_id
      where r.id=dao_private.notification_uuid(n.payload->>'review_id') and r.project_id=pid
        and r.status='published' and cp.user_id=auth.uid());
  elsif n.kind='rating_answered' then return workspace='client' and exists(
    select 1 from public.contractor_reviews r join public.contractor_review_responses x on x.review_id=r.id
      where r.id=dao_private.notification_uuid(n.payload->>'review_id') and r.project_id=pid
        and r.status='published' and r.author_id=auth.uid() and x.status='published');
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

-- Chantier terminé : une seule invitation par chantier, même après réouverture, et seulement s'il reste un avis à donner.
create function dao_private.rating_invitation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.project_stage='completed' and old.project_stage is distinct from new.project_stage and new.client_id is not null
    and exists(select 1 from public.contractor_profiles cp
      where (exists(select 1 from public.awards a where a.project_id=new.id and a.contractor_id=cp.id)
          or exists(select 1 from public.project_members m where m.project_id=new.id and m.user_id=cp.user_id))
        and dao_private.review_pair(new.id,cp.id,new.client_id)
        and not exists(select 1 from public.contractor_reviews r where r.project_id=new.id and r.contractor_id=cp.id)) then
    perform dao_private.emit_internal_notification(new.client_id,'rating_invited','rating_invited:'||new.id,
      jsonb_build_object('project_id',new.id,'workspace','client'));
  end if;
  return new;
end;
$$;
create trigger rating_invitation after update of project_stage on public.projects
  for each row execute function dao_private.rating_invitation();

create function dao_private.rating_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_review public.contractor_reviews; v_to uuid;
begin
  if tg_table_name='contractor_reviews' then
    select cp.user_id into v_to from public.contractor_profiles cp where cp.id=new.contractor_id;
    perform dao_private.emit_internal_notification(v_to,'rating_received','rating_received:'||new.id,
      jsonb_build_object('project_id',new.project_id,'review_id',new.id,'workspace','contractor'));
  else
    select r.* into v_review from public.contractor_reviews r where r.id=new.review_id;
    perform dao_private.emit_internal_notification(v_review.author_id,'rating_answered','rating_answered:'||new.review_id,
      jsonb_build_object('project_id',v_review.project_id,'review_id',new.review_id,'workspace','client'));
  end if;
  return new;
end;
$$;
create trigger rating_notification after insert on public.contractor_reviews
  for each row execute function dao_private.rating_notification();
create trigger rating_notification after insert on public.contractor_review_responses
  for each row execute function dao_private.rating_notification();

revoke all on function dao_private.review_work_recorded(uuid,uuid),dao_private.rating_invitation(),dao_private.rating_notification()
  from public,anon,authenticated;

notify pgrst, 'reload schema';
commit;
