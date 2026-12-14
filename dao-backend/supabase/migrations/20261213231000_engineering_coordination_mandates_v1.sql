begin;

-- The canonical mandate is also used for external coordinators and trusted
-- local representatives. Neither receives a global D.A.O. role.
alter table public.engineering_mandates
  drop constraint engineering_mandates_professional_id_fkey,
  add constraint engineering_mandates_professional_id_fkey foreign key(professional_id) references auth.users(id),
  add column mandate_kind text not null default 'technical'
    check(mandate_kind in ('technical','coordinator','local_representative'));

create or replace function public.engineering_mandate_command(
  p_action text,p_mandate_id uuid default null,p_project_id uuid default null,
  p_professional_id uuid default null,p_responsibility text default null,
  p_request_id uuid default null,p_capabilities text[] default null,
  p_ends_at timestamptz default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid := auth.uid();
  v_mandate public.engineering_mandates;
  v_id uuid;
  v_kind text;
begin
  if v_actor is null or not dao_private.account_active(v_actor) then
    raise exception using errcode='42501',message='active account required';
  end if;
  if p_action in ('propose','propose_coordinator','propose_local_representative') then
    v_kind:=case p_action when 'propose_coordinator' then 'coordinator'
      when 'propose_local_representative' then 'local_representative' else 'technical' end;
    if not exists(select 1 from public.projects p where p.id=p_project_id and p.client_id=v_actor)
       or p_professional_id=v_actor or not dao_private.account_active(p_professional_id)
       or (v_kind<>'local_representative' and not exists(
         select 1 from public.engineering_qualifications q where q.user_id=p_professional_id))
       or (v_kind='local_representative' and (
         not exists(select 1 from auth.users u where u.id=p_professional_id and u.email_confirmed_at is not null)
         or p_capabilities is null or not p_capabilities <@ array[
           'view_technical_scope','view_shared_evidence','submit_observation',
           'answer_technical_question','prepare_client_decision']::text[])) then
      raise exception using errcode='42501',message='client and eligible recipient required';
    end if;
    insert into public.engineering_mandates
      (project_id,professional_id,issued_by,responsibility,request_id,capabilities,ends_at,mandate_kind)
      values(p_project_id,p_professional_id,v_actor,p_responsibility,p_request_id,p_capabilities,p_ends_at,v_kind)
      returning id into v_id;
    insert into public.engineering_mandate_events(mandate_id,actor_id,action)
      values(v_id,v_actor,'proposed');
    return v_id;
  end if;
  select * into v_mandate from public.engineering_mandates where id=p_mandate_id for update;
  if not found then raise exception using errcode='22023',message='mandate not found'; end if;
  if p_action in ('accept','decline') then
    if v_actor<>v_mandate.professional_id or v_mandate.status<>'proposed'
       or (v_mandate.ends_at is not null and v_mandate.ends_at<=now()) then
      raise exception using errcode='42501',message='mandate response not allowed';
    end if;
    update public.engineering_mandates set
      status=case when p_action='accept' then 'active' else 'declined' end,
      responded_at=now() where id=v_mandate.id;
  elsif p_action in ('revoke','complete') then
    if not exists(select 1 from public.projects p where p.id=v_mandate.project_id and p.client_id=v_actor)
       or (p_action='complete' and v_mandate.status<>'active')
       or (p_action='revoke' and v_mandate.status not in ('active','proposed')) then
      raise exception using errcode='42501',message='client and live mandate required';
    end if;
    update public.engineering_mandates set
      status=case when p_action='revoke' then 'revoked' else 'completed' end,
      responded_at=coalesce(responded_at,now()),closed_at=now() where id=v_mandate.id;
  else
    raise exception using errcode='22023',message='invalid action';
  end if;
  insert into public.engineering_mandate_events(mandate_id,actor_id,action)
    values(v_mandate.id,v_actor,case p_action when 'accept' then 'accepted'
      when 'decline' then 'declined' when 'revoke' then 'revoked'
      else 'completed' end);
  return v_mandate.id;
end;
$$;

create function public.engineering_invite_local_representative(
  p_project_id uuid,p_email text,p_request_id uuid,p_capabilities text[],p_ends_at timestamptz default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_recipient uuid;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid())
     or not exists(select 1 from public.projects p where p.id=p_project_id and p.client_id=auth.uid())
     or length(btrim(coalesce(p_email,''))) not between 3 and 320 then
    raise exception using errcode='42501',message='Invitation indisponible';
  end if;
  select u.id into v_recipient from auth.users u
    where lower(u.email)=lower(btrim(p_email)) and u.email_confirmed_at is not null;
  if v_recipient is null then raise exception using errcode='42501',message='Invitation indisponible'; end if;
  return public.engineering_mandate_command('propose_local_representative',null,p_project_id,
    v_recipient,'Représentant local du Client',p_request_id,p_capabilities,p_ends_at);
end;
$$;
revoke all on function public.engineering_invite_local_representative(uuid,text,uuid,text[],timestamptz) from public,anon;
grant execute on function public.engineering_invite_local_representative(uuid,text,uuid,text[],timestamptz) to authenticated,service_role;

-- Read only native planning fields, never award prices or confidential offer data.
create function public.engineering_schedule_scope(p_mandate_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare m public.engineering_mandates; v_items jsonb;
begin
  select * into m from public.engineering_mandates where id=p_mandate_id;
  if m.id is null or m.professional_id<>auth.uid() or m.status<>'active'
     or m.starts_at>now() or (m.ends_at is not null and m.ends_at<=now())
     or not ('propose_schedule'=any(m.capabilities))
     or not dao_private.has_engineering_capability(m.project_id,m.request_id,'propose_schedule') then
    raise exception using errcode='42501',message='Planning non autorisé';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',a.id,'requestId',a.request_id,'awardItemId',a.award_item_id,
    'parentActivityId',a.parent_activity_id,'kind',a.kind,'title',a.title,'scope',a.scope,
    'position',a.position,'revision',a.revision,'plannedStart',a.planned_start,
    'plannedEnd',a.planned_end,'durationDays',a.duration_days)
    order by a.request_id,a.position,a.id),'[]'::jsonb) into v_items
    from public.native_execution_activities a
    where a.project_id=m.project_id and (m.request_id is null or a.request_id=m.request_id)
      and a.active;
  return jsonb_build_object('mandateId',m.id,'projectId',m.project_id,'activities',v_items);
end;
$$;
revoke all on function public.engineering_schedule_scope(uuid) from public,anon;
grant execute on function public.engineering_schedule_scope(uuid) to authenticated,service_role;

-- Preserve the native proposal and its two-party acceptance. A coordinator
-- can prepare a scoped proposal but cannot accept it for either party.
create or replace function dao_private.native_execution_prepare_activity_change(
  p_award_item_id uuid,p_action text,p_activity_id uuid,p_parent_activity_id uuid,p_kind text,
  p_title text,p_scope text,p_position integer,p_planned_start date,p_planned_end date,
  p_duration_days integer,p_expected_revision integer,p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); item public.award_items; a public.native_execution_activities; activity_id uuid; proposal_id uuid;
  payload jsonb; prior public.native_execution_activity_proposals;
begin
  if actor is null or not dao_private.account_active(actor) then raise exception using errcode='42501',message='Authentification active requise'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception using errcode='22023',message='Clé idempotente invalide'; end if;
  select ai.* into item from public.award_items ai join public.awards award on award.id=ai.award_id and award.project_id=ai.project_id
    and award.status in ('confirmed','contracting','contracted')
    join public.projects p on p.id=ai.project_id
    join public.project_requests r on r.id=ai.request_id
    where ai.id=p_award_item_id and ai.active and p.status<>'archived' and r.status in ('awarded','contracted') for update of ai;
  if item.id is null or not (dao_private.manages_project(item.project_id)
    or dao_private.has_engineering_capability(item.project_id,item.request_id,'propose_schedule')) then
    raise exception using errcode='42501',message='Gestionnaire ou coordinateur mandaté requis'; end if;
  payload:=jsonb_build_object('award_item_id',p_award_item_id,'action',p_action,'activity_id',p_activity_id,
    'parent_activity_id',p_parent_activity_id,'kind',p_kind,'title',p_title,'scope',p_scope,'position',p_position,
    'planned_start',p_planned_start,'planned_end',p_planned_end,'duration_days',p_duration_days,
    'expected_revision',p_expected_revision);
  perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_idempotency_key,0));
  select * into prior from public.native_execution_activity_proposals where proposed_by=actor and idempotency_key=p_idempotency_key;
  if prior.id is not null then
    if prior.command_payload is distinct from payload then raise exception using errcode='22023',message='Clé idempotente réutilisée'; end if;
    return jsonb_build_object('proposalId',prior.id,'activityId',prior.activity_id,'state',prior.state);
  end if;
  if p_action not in ('create','update','retire') or p_kind not in ('sub_lot','activity')
    or (p_action='create' and (p_activity_id is not null or p_expected_revision is not null))
    or (p_action<>'create' and (p_activity_id is null or p_expected_revision is null)) then
    raise exception using errcode='22023',message='Proposition invalide';
  end if;
  if p_action<>'create' then
    select * into a from public.native_execution_activities where id=p_activity_id and award_item_id=item.id and active for update;
    if a.id is null or a.revision<>p_expected_revision or a.kind<>p_kind then
      raise exception using errcode='40001',message='Révision d’activité obsolète';
    end if;
    activity_id:=a.id;
  else activity_id:=gen_random_uuid(); end if;
  if p_action<>'retire' and (length(btrim(coalesce(p_title,''))) not between 1 and 180
    or p_position not between 0 and 10000 or (p_duration_days is not null and p_duration_days not between 0 and 36500)
    or (p_planned_start is not null and p_planned_end is not null and p_planned_end<p_planned_start)) then
    raise exception using errcode='22023',message='Activité proposée invalide'; end if;
  if p_kind='sub_lot' and p_parent_activity_id is not null then raise exception using errcode='22023',message='Un sous-lot ne peut pas être imbriqué'; end if;
  if p_action<>'retire' and p_kind='activity' and p_parent_activity_id is not null and not exists(
    select 1 from public.native_execution_activities parent where parent.id=p_parent_activity_id
      and parent.award_item_id=item.id and parent.kind='sub_lot' and parent.active) then
    raise exception using errcode='22023',message='Sous-lot parent invalide'; end if;
  insert into public.native_execution_activity_proposals(project_id,request_id,award_item_id,proposed_by,idempotency_key,command_payload,action,
    activity_id,expected_revision,parent_activity_id,kind,title,scope,position,planned_start,planned_end,duration_days)
  values(item.project_id,item.request_id,item.id,actor,p_idempotency_key,payload,p_action,activity_id,p_expected_revision,p_parent_activity_id,
    p_kind,nullif(btrim(p_title),''),nullif(btrim(p_scope),''),coalesce(p_position,0),p_planned_start,p_planned_end,p_duration_days)
  returning id into proposal_id;
  return jsonb_build_object('proposalId',proposal_id,
    'activityId',activity_id,'state','pending_acceptance');
end;
$$;

-- A representative's site note is an append-only journal event. It is not a
-- progress declaration, Client acknowledgement, technical acceptance or payment proof.
alter table public.site_log_events
  drop constraint site_log_events_event_kind_check,
  drop constraint site_log_events_check,
  add constraint site_log_events_event_kind_check
    check(event_kind in ('progress','intervention','milestone','representative_observation')),
  add constraint site_log_events_check check (
    (event_kind='progress' and milestone_key is null and declared_status in ('not_started','in_progress','completed')
      and progress_percent is not null and work_date is null and title is null and target_date is null
      and length(btrim(coalesce(note,''))) between 3 and 1000)
    or (event_kind='intervention' and milestone_key is null and declared_status is null and work_date is not null
      and title is null and target_date is null and length(btrim(coalesce(note,''))) between 3 and 2000)
    or (event_kind='milestone' and milestone_key is not null and declared_status in ('planned','in_progress','completed','cancelled')
      and progress_percent is null and work_date is null and length(btrim(coalesce(title,''))) between 1 and 160
      and (note is null or length(btrim(note)) between 1 and 1000))
    or (event_kind='representative_observation' and milestone_key is null and declared_status is null
      and progress_percent is null and work_date is not null and target_date is null
      and length(btrim(coalesce(title,''))) between 1 and 160
      and length(btrim(coalesce(note,''))) between 3 and 2000)
  );

create function public.engineering_site_observation(
  p_mandate_id uuid,p_award_item_id uuid,p_title text,p_note text,
  p_document_ids uuid[],p_idempotency_key text
) returns uuid language plpgsql security definer set search_path='' as $$
declare m public.engineering_mandates; item public.award_items;
  v public.site_log_events; payload jsonb;
begin
  select * into m from public.engineering_mandates where id=p_mandate_id for share;
  select * into item from public.award_items where id=p_award_item_id;
  if auth.uid() is null or m.id is null or item.id is null or m.professional_id<>auth.uid()
     or m.mandate_kind<>'local_representative' or m.status<>'active'
     or m.starts_at>now() or (m.ends_at is not null and m.ends_at<=now())
     or not dao_private.account_active(auth.uid()) or not ('submit_observation'=any(m.capabilities))
     or m.project_id<>item.project_id or (m.request_id is not null and m.request_id<>item.request_id)
     or not item.active or not exists(select 1 from public.projects p where p.id=item.project_id and p.status<>'archived') then
    raise exception using errcode='42501',message='Constat non autorisé';
  end if;
  if length(btrim(coalesce(p_title,''))) not between 1 and 160
     or length(btrim(coalesce(p_note,''))) not between 3 and 2000
     or coalesce(cardinality(p_document_ids),0)>10 then
    raise exception using errcode='22023',message='Constat invalide';
  end if;
  payload:=jsonb_build_object('mandate_id',m.id,'award_item_id',item.id,'title',btrim(p_title),
    'note',btrim(p_note),'document_ids',to_jsonb(coalesce(p_document_ids,array[]::uuid[])));
  v:=dao_private.site_existing_event(p_idempotency_key,'representative_observation',payload);
  if v.id is not null then return v.id; end if;
  insert into public.site_log_events(project_id,award_item_id,request_id,actor_id,event_kind,
    work_date,title,note,idempotency_key,command_payload)
  values(item.project_id,item.id,item.request_id,auth.uid(),'representative_observation',
    current_date,btrim(p_title),btrim(p_note),p_idempotency_key,payload) returning * into v;
  perform dao_private.site_attach_evidence(v,coalesce(p_document_ids,array[]::uuid[]));
  return v.id;
end;
$$;
revoke all on function public.engineering_site_observation(uuid,uuid,text,text,uuid[],text) from public,anon;
grant execute on function public.engineering_site_observation(uuid,uuid,text,text,uuid[],text) to authenticated,service_role;

create function public.engineering_observation_document_create(
  p_mandate_id uuid,p_award_item_id uuid,p_object_path text,p_original_name text,
  p_mime_type text,p_size_bytes bigint,p_upload_key text
) returns uuid language plpgsql security definer set search_path='' as $$
declare m public.engineering_mandates; item public.award_items; doc public.documents;
begin
  select * into m from public.engineering_mandates where id=p_mandate_id for share;
  select * into item from public.award_items where id=p_award_item_id;
  if auth.uid() is null or m.id is null or item.id is null or m.professional_id<>auth.uid()
     or m.mandate_kind<>'local_representative' or m.status<>'active'
     or m.starts_at>now() or (m.ends_at is not null and m.ends_at<=now())
     or not dao_private.account_active(auth.uid()) or not ('submit_observation'=any(m.capabilities))
     or m.project_id<>item.project_id or (m.request_id is not null and m.request_id<>item.request_id)
     or not item.active then
    raise exception using errcode='42501',message='Photo non autorisée';
  end if;
  if p_upload_key is null or length(p_upload_key) not between 8 and 100
     or p_object_path not like ('project/'||m.project_id::text||'/engineering/observations/'||m.id::text||'/'||p_upload_key||'/%')
     or p_mime_type not in ('image/jpeg','image/png','image/webp')
     or p_size_bytes not between 1 and 10485760
     or length(btrim(coalesce(p_original_name,''))) not between 1 and 240 then
    raise exception using errcode='22023',message='Photo invalide';
  end if;
  insert into public.documents(project_id,owner_id,object_path,original_name,mime_type,size_bytes,share_scope)
    values(m.project_id,auth.uid(),p_object_path,btrim(p_original_name),p_mime_type,p_size_bytes,'project_members')
    returning * into doc;
  insert into public.document_grants(document_id,user_id)
    select doc.id,p.client_id from public.projects p where p.id=m.project_id and p.client_id is not null
    on conflict(document_id,user_id) do nothing;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),'engineering_observation_photo_prepared','document',doc.id,
      jsonb_build_object('mandate_id',m.id,'award_item_id',item.id));
  return doc.id;
end;
$$;
revoke all on function public.engineering_observation_document_create(uuid,uuid,text,text,text,bigint,text) from public,anon;
grant execute on function public.engineering_observation_document_create(uuid,uuid,text,text,text,bigint,text) to authenticated,service_role;

create function public.engineering_observation_scope(p_mandate_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare m public.engineering_mandates; v_items jsonb; v_notes jsonb; v_photos jsonb;
begin
  select * into m from public.engineering_mandates where id=p_mandate_id;
  if m.id is null or m.professional_id<>auth.uid() or m.mandate_kind<>'local_representative'
     or m.status<>'active' or m.starts_at>now() or (m.ends_at is not null and m.ends_at<=now())
     or not dao_private.account_active(auth.uid()) or not ('submit_observation'=any(m.capabilities)) then
    raise exception using errcode='42501',message='Constats non autorisés';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',ai.id,'requestId',ai.request_id,
    'title',coalesce(rv.title,'Lot du chantier')) order by ai.request_id,ai.id),'[]'::jsonb) into v_items
  from public.award_items ai left join lateral (
    select title from public.project_request_versions v where v.request_id=ai.request_id
    order by v.version_no desc limit 1) rv on true
  where ai.project_id=m.project_id and ai.active and (m.request_id is null or ai.request_id=m.request_id);
  select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'awardItemId',e.award_item_id,
    'title',e.title,'note',e.note,'at',e.created_at) order by e.created_at desc,e.id desc),'[]'::jsonb)
    into v_notes from (select * from public.site_log_events
      where project_id=m.project_id and actor_id=auth.uid() and event_kind='representative_observation'
        and (m.request_id is null or request_id=m.request_id)
      order by created_at desc,id desc limit 100) e;
  select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.original_name,'status',d.status)
    order by d.created_at desc,d.id desc),'[]'::jsonb) into v_photos
  from (select * from public.documents where project_id=m.project_id and owner_id=auth.uid()
    and object_path like ('project/'||m.project_id::text||'/engineering/observations/'||m.id::text||'/%')
    order by created_at desc,id desc limit 100) d;
  return jsonb_build_object('lots',v_items,'observations',v_notes,'photos',v_photos);
end;
$$;
revoke all on function public.engineering_observation_scope(uuid) from public,anon;
grant execute on function public.engineering_observation_scope(uuid) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
