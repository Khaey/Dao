begin;

-- #1124 MCO 1: a declared progress is not official until the Client confirms
-- that exact immutable event. Existing observations and permissions stay intact.
alter table public.site_client_observations
  drop constraint site_client_observations_outcome_check,
  drop constraint site_client_observations_check,
  add constraint site_client_observations_outcome_check
    check(outcome in ('acknowledged','disputed','technical_validated','question','progress_confirmed','evidence_requested')),
  add constraint site_client_observations_check check (
    (outcome in ('acknowledged','technical_validated') and (reason is null or length(btrim(reason)) between 1 and 1000))
    or (outcome in ('disputed','question','evidence_requested') and length(btrim(coalesce(reason,''))) between 3 and 1000)
    or (outcome='progress_confirmed' and (reason is null or length(btrim(reason)) between 1 and 1000))
  );

-- Read model shared by project summary, the execution notebook and the photo
-- journal. No legacy observation is promoted to a progress confirmation.
create or replace function dao_private.site_progress_projection_v1(p_award_item_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  latest public.site_log_events;
  official public.site_log_events;
  latest_outcome text;
  agreement text:='not_started';
begin
  select e.* into latest
  from public.site_log_events e
  where e.award_item_id=p_award_item_id and e.event_kind='progress'
  order by e.created_at desc,e.id desc limit 1;
  if latest.id is not null then
    select x.outcome into latest_outcome from public.site_client_observations x
      where x.event_id=latest.id and x.outcome in ('progress_confirmed','disputed','evidence_requested')
      order by x.created_at desc,x.id desc limit 1;
    agreement:=case latest_outcome
      when 'progress_confirmed' then 'confirmed'
      when 'disputed' then 'contested'
      when 'evidence_requested' then 'evidence_requested'
      else 'pending' end;
  end if;

  select e.* into official
  from public.site_log_events e
  where e.award_item_id=p_award_item_id and e.event_kind='progress'
    and exists(select 1 from public.site_client_observations x
      where x.event_id=e.id and x.outcome='progress_confirmed')
  order by e.created_at desc,e.id desc limit 1;

  return jsonb_build_object(
    'declared_event_id',latest.id,
    'declared_percent',latest.progress_percent,
    'declared_status',latest.declared_status,
    'declared_at',latest.created_at,
    'agreement_status',agreement,
    'official_event_id',official.id,
    'official_percent',coalesce(official.progress_percent,0),
    'official_status',coalesce(official.declared_status,'not_started'),
    'official_at',official.created_at
  );
end;
$$;
revoke all on function dao_private.site_progress_projection_v1(uuid) from public,anon,authenticated;

create or replace function dao_private.record_site_observation(
  p_event_id uuid,p_outcome text,p_reason text,p_idempotency_key text
) returns public.site_client_observations language plpgsql security definer set search_path='' as $$
declare event public.site_log_events; payload jsonb; v public.site_client_observations;
begin
  if auth.uid() is null or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then
    raise exception using errcode='22023',message='valid idempotency key required';
  end if;
  payload:=jsonb_build_object('event_id',p_event_id,'outcome',p_outcome,
    'reason',nullif(btrim(coalesce(p_reason,'')),''));
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':site-observation:'||p_idempotency_key,0));
  select * into v from public.site_client_observations
    where actor_id=auth.uid() and idempotency_key=p_idempotency_key;
  if v.id is not null then
    if v.command_payload<>payload then
      raise exception using errcode='22023',message='idempotency key reused with different command';
    end if;
    return v;
  end if;
  select * into event from public.site_log_events where id=p_event_id;
  if event.id is null or not dao_private.site_client_project(event.project_id)
    or not dao_private.site_can_read_award_item(event.award_item_id) then
    raise exception using errcode='42501',message='confirmed project client required';
  end if;

  -- Serialize decisions with new declarations and refuse a stale decision.
  if event.event_kind='progress' and p_outcome in ('progress_confirmed','disputed','evidence_requested') then
    perform 1 from public.award_items where id=event.award_item_id for update;
    if not dao_private.site_client_project(event.project_id)
      or not dao_private.site_can_read_award_item(event.award_item_id)
      or not exists(select 1 from public.site_log_events e
        where e.id=p_event_id and e.award_item_id=event.award_item_id and e.event_kind='progress'
          and e.id=(select x.id from public.site_log_events x
            where x.award_item_id=event.award_item_id and x.event_kind='progress'
            order by x.created_at desc,x.id desc limit 1)) then
      raise exception using errcode='40001',message='current progress declaration required';
    end if;
  end if;
  if p_outcome is null or p_outcome not in ('acknowledged','disputed','technical_validated','question','progress_confirmed','evidence_requested')
    or (p_outcome in ('disputed','question','evidence_requested') and length(btrim(coalesce(p_reason,''))) not between 3 and 1000)
    or (p_outcome in ('acknowledged','technical_validated','progress_confirmed') and length(btrim(coalesce(p_reason,'')))>1000)
    or (p_outcome='progress_confirmed' and event.event_kind<>'progress')
    or (p_outcome='evidence_requested' and event.event_kind<>'progress') then
    raise exception using errcode='22023',message='invalid client observation';
  end if;
  insert into public.site_client_observations(event_id,project_id,award_item_id,actor_id,
    outcome,reason,idempotency_key,command_payload)
  values(event.id,event.project_id,event.award_item_id,auth.uid(),p_outcome,
    nullif(btrim(coalesce(p_reason,'')),''),p_idempotency_key,payload) returning * into v;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),'site_observation_recorded','project',v.project_id,
      jsonb_build_object('observation_id',v.id,'event_id',v.event_id,'outcome',v.outcome));
  if p_outcome in ('question','disputed','evidence_requested','progress_confirmed')
    and event.event_kind in ('progress','intervention') then
    perform dao_private.emit_internal_notification(event.actor_id,
      case p_outcome when 'question' then 'site_photo_question'
        when 'disputed' then 'site_photo_reported'
        when 'evidence_requested' then 'site_progress_decision'
        else 'site_progress_decision' end,
      'site_observation:'||v.id,
      jsonb_build_object('project_id',v.project_id,'event_id',event.id,'workspace','contractor'));
  end if;
  return v;
end;
$$;

create or replace function dao_private.site_progress_review_notice_v1()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.event_kind='progress' and coalesce(new.command_payload->>'source','')<>'photo' then
    perform dao_private.emit_internal_notification(
      (select p.client_id from public.projects p where p.id=new.project_id),
      'site_progress_review','site_progress_review:'||new.id,
      jsonb_build_object('project_id',new.project_id,'event_id',new.id,'workspace','client'));
  end if;
  return new;
end;
$$;
create trigger site_progress_review_notice_v1 after insert on public.site_log_events
  for each row when (new.event_kind='progress') execute function dao_private.site_progress_review_notice_v1();

create or replace function dao_private.site_observation_reply_v1(p_observation_id uuid,p_body text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.site_client_observations; r public.site_observation_replies; v_body text:=btrim(coalesce(p_body,''));
begin
  select * into o from public.site_client_observations where id=p_observation_id for share;
  if o.id is null or not dao_private.site_contractor_award_item(o.award_item_id) then
    raise exception using errcode='42501',message='active awarded contractor required'; end if;
  if o.outcome not in ('question','disputed','evidence_requested') or length(v_body) not between 2 and 1000 then
    raise exception using errcode='22023',message='invalid reply'; end if;
  insert into public.site_observation_replies(observation_id,project_id,event_id,actor_id,body)
    values(o.id,o.project_id,o.event_id,auth.uid(),v_body) on conflict(observation_id) do nothing;
  select * into r from public.site_observation_replies where observation_id=o.id;
  if r.body<>v_body then raise exception using errcode='23514',message='reply already sent',hint='reply_exists'; end if;
  perform dao_private.emit_internal_notification(o.actor_id,'site_photo_reply','site_reply:'||o.id,
    jsonb_build_object('project_id',o.project_id,'event_id',o.event_id,'workspace','client'));
  return jsonb_build_object('observationId',r.observation_id,'eventId',r.event_id,'createdAt',r.created_at,'body',r.body);
end;
$$;

create or replace function pg_temp.patch(p_function regprocedure,p_from text,p_to text) returns void language plpgsql as $$
declare v_def text:=pg_get_functiondef(p_function);
begin
  if (length(v_def)-length(replace(v_def,p_from,'')))/length(p_from)<>1 then
    raise exception '%: anchor not found exactly once: %',p_function,p_from; end if;
  execute replace(v_def,p_from,p_to);
end $$;

select pg_temp.patch('dao_private.notification_source(text,jsonb)',
  'when p_kind like ''site\_photo%'' then ''event_id''',
  'when p_kind like ''site\_photo%'' or p_kind like ''site\_progress%'' then ''event_id''');
select pg_temp.patch('dao_private.notification_visible(public.notifications)',
  'n.kind in (''site_photo'',''site_photo_question'',''site_photo_reported'',''site_photo_reply'')',
  'n.kind in (''site_photo'',''site_photo_question'',''site_photo_reported'',''site_photo_reply'',''site_progress_review'',''site_progress_decision'')');

-- Preserve the existing journal contract and append official/declaration state.
create or replace function dao_private.site_execution_snapshot_v3(
  p_project_id uuid,p_before_created_at timestamptz,p_before_id uuid,p_limit integer
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare base jsonb;
begin
  base:=dao_private.site_execution_snapshot_v2(p_project_id,p_before_created_at,p_before_id,p_limit);
  base:=jsonb_set(base,'{lots}',coalesce((
    select jsonb_agg(
      case when lot.value->'latest_progress' is null or lot.value->'latest_progress'='null'::jsonb then lot.value
      else jsonb_set(lot.value,'{latest_progress}',lot.value->'latest_progress'||jsonb_build_object(
        'official_percent',(projection.progress->>'official_percent')::integer,
        'agreement_status',projection.progress->>'agreement_status',
        'official_event_id',projection.progress->>'official_event_id'
      )) end order by lot.ordinality)
    from jsonb_array_elements(base->'lots') with ordinality lot(value,ordinality)
      cross join lateral (select dao_private.site_progress_projection_v1((lot.value->>'award_item_id')::uuid) as progress) projection
  ),'[]'::jsonb));
  base:=jsonb_set(base,'{events}',coalesce((
    select jsonb_agg(event.value||jsonb_build_object(
      'is_current_progress',event.value->>'kind'='progress'
        and event.value->>'id'=projection.progress->>'declared_event_id',
      'official_percent',(projection.progress->>'official_percent')::integer,
      'agreement_status',projection.progress->>'agreement_status',
      'official_event_id',projection.progress->>'official_event_id'
    ) order by event.ordinality)
    from jsonb_array_elements(base->'events') with ordinality event(value,ordinality)
      cross join lateral (select dao_private.site_progress_projection_v1((event.value->>'award_item_id')::uuid) as progress) projection
  ),'[]'::jsonb));
  return base;
end;
$$;

create function public.site_execution_snapshot_v3(
  p_project_id uuid,p_before_created_at timestamptz,p_before_id uuid,p_limit integer
) returns jsonb language sql stable security definer set search_path='' as $$
  select dao_private.site_execution_snapshot_v3($1,$2,$3,$4);
$$;
revoke all on function public.site_execution_snapshot_v3(uuid,timestamptz,uuid,integer) from public,anon;
grant execute on function public.site_execution_snapshot_v3(uuid,timestamptz,uuid,integer) to authenticated;

-- Photo journal: retain `percent` as the immutable declared value and add a
-- separate confirmed value and decision state for every lot/entry.
create function dao_private.site_photo_journal_v2(
  p_project_id uuid,p_event_id uuid,p_before_created_at timestamptz,p_before_id uuid,p_limit integer
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare base jsonb;
begin
  base:=dao_private.site_photo_journal_v1(p_project_id,p_event_id,p_before_created_at,p_before_id,p_limit);
  base:=jsonb_set(base,'{lots}',coalesce((
    select jsonb_agg(lot.value||jsonb_build_object(
      'officialPercent',(projection.progress->>'official_percent')::integer,
      'declaredPercent',(projection.progress->>'declared_percent')::integer,
      'agreementStatus',projection.progress->>'agreement_status'
    ) order by lot.ordinality)
    from jsonb_array_elements(base->'lots') with ordinality lot(value,ordinality)
      cross join lateral (select dao_private.site_progress_projection_v1((lot.value->>'awardItemId')::uuid) as progress) projection
  ),'[]'::jsonb));
  base:=jsonb_set(base,'{entries}',coalesce((
    select jsonb_agg(entry.value||jsonb_build_object(
      'agreementStatus',case when entry.value->>'percent' is null then 'not_started' else coalesce((select case o.outcome when 'progress_confirmed' then 'confirmed'
        when 'disputed' then 'contested' when 'evidence_requested' then 'evidence_requested' else 'pending' end
        from public.site_client_observations o where o.event_id=(entry.value->>'id')::uuid
          and o.outcome in ('progress_confirmed','disputed','evidence_requested')
        order by o.created_at desc,o.id desc limit 1),'pending') end,
      'officialPercent',(projection.progress->>'official_percent')::integer,
      'isCurrentDeclaration',(entry.value->>'percent') is not null
        and entry.value->>'id'=projection.progress->>'declared_event_id'
    ) order by entry.ordinality)
    from jsonb_array_elements(base->'entries') with ordinality entry(value,ordinality)
      cross join lateral (select dao_private.site_progress_projection_v1((entry.value->>'awardItemId')::uuid) as progress) projection
  ),'[]'::jsonb));
  return base;
end;
$$;
create function public.site_photo_journal_v2(
  p_project_id uuid,p_event_id uuid,p_before_created_at timestamptz,p_before_id uuid,p_limit integer
) returns jsonb language sql stable security definer set search_path='' as $$
  select dao_private.site_photo_journal_v2($1,$2,$3,$4,$5);
$$;
revoke all on function public.site_photo_journal_v2(uuid,uuid,timestamptz,uuid,integer) from public,anon;
grant execute on function public.site_photo_journal_v2(uuid,uuid,timestamptz,uuid,integer) to authenticated;

create or replace function dao_private.project_today_v1(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  manager boolean:=dao_private.site_manager_reads_project(p_project_id);
  is_client boolean:=dao_private.site_client_project(p_project_id);
  out jsonb;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='active account required';
  end if;
  if not manager and not is_client and not exists(
    select 1 from public.award_items ai where ai.project_id=p_project_id
      and dao_private.site_contractor_award_item(ai.id)) then
    raise exception using errcode='42501',message='project today access denied';
  end if;

  with lots as (
    select ai.id as award_item_id,ai.request_id,ai.agreed_millimes,
      coalesce(rv.title,'Lot attribué') as title,cp.business_name as contractor_name,
      (progress->>'official_percent')::integer as percent,
      coalesce(progress->>'official_status','not_started') as status,
      (progress->>'declared_percent')::integer as declared_percent,
      coalesce(progress->>'declared_status','not_started') as declared_status,
      coalesce(progress->>'agreement_status','not_started') as agreement_status,
      (progress->>'declared_at')::timestamptz as progress_at,
      progress->>'declared_event_id' as declared_event_id,
      progress->>'official_event_id' as official_event_id,
      (select count(*) from public.site_log_evidence x join public.site_log_events e on e.id=x.event_id
        where e.award_item_id=ai.id and dao_private.site_can_read_document(x.document_id,ai.project_id)) as evidence_count
    from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status<>'cancelled'
    join public.project_requests r on r.id=ai.request_id and r.status in ('awarded','contracted')
    join public.contractor_profiles cp on cp.id=ai.contractor_id
    left join lateral (select v.title from public.project_request_versions v
      where v.request_id=ai.request_id order by v.version_no desc limit 1) rv on true
    cross join lateral (select dao_private.site_progress_projection_v1(ai.id) progress) lp
    where ai.project_id=p_project_id and ai.active
      and (manager or dao_private.site_can_read_award_item(ai.id))
  ), totals as (
    select coalesce(sum(agreed_millimes),0) as weight,
      coalesce(sum(agreed_millimes*coalesce(percent,0)),0) as weighted,
      count(*) filter (where coalesce(percent,0)>=100 or status='completed') as done,
      count(*) filter (where not (coalesce(percent,0)>=100 or status='completed')
        and (coalesce(percent,0)>0 or status='in_progress')) as running,
      count(*) as total
    from lots
  )
  select jsonb_build_object(
    'project_id',p_project_id,
    'global_percent',(select case when weight>0 then round(weighted::numeric/weight)::int
      else (select coalesce(round(avg(coalesce(percent,0)))::int,0) from lots) end from totals),
    'weighted_by','agreed_millimes',
    'lots_total',(select total from totals),
    'lots_running',(select running from totals),
    'lots_done',(select done from totals),
    'decisions_pending',(select count(*) from public.lot_scope_changes c
      where c.project_id=p_project_id and c.state='pending'
        and ((is_client and c.proposer_role='contractor')
          or (not is_client and not manager and c.proposer_role='client'))
        and (manager or is_client or dao_private.site_can_read_award_item(c.award_item_id))),
    'lots',coalesce((select jsonb_agg(jsonb_build_object(
      'award_item_id',award_item_id,'request_id',request_id,'title',title,
      'contractor_name',contractor_name,'agreed_millimes',agreed_millimes,
      'percent',coalesce(percent,0),'status',status,'progress_at',progress_at,
      'declared_percent',declared_percent,'declared_status',declared_status,
      'agreement_status',agreement_status,'declared_event_id',declared_event_id,
      'official_event_id',official_event_id,'evidence_count',evidence_count) order by title,award_item_id) from lots),'[]'::jsonb),
    'latest_proofs',coalesce((select jsonb_agg(p order by p.created_at desc) from (
      select x.created_at,d.id as document_id,d.original_name as name,d.mime_type,e.award_item_id
      from public.site_log_evidence x
      join public.site_log_events e on e.id=x.event_id
      join public.documents d on d.id=x.document_id
      where x.project_id=p_project_id and e.award_item_id in (select award_item_id from lots)
        and dao_private.site_can_read_document(d.id,x.project_id)
      order by x.created_at desc,x.id desc limit 6) p),'[]'::jsonb)
  ) into out;
  return out;
end;
$$;

notify pgrst, 'reload schema';
commit;
