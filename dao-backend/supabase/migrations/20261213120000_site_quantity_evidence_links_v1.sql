-- #634 BIS 3: audited association ONLY; measurement, intervention and situation
-- remain authoritative in their own append-only domains. No financial effects.
-- No speculative backfill: legacy data without a link remains "unlinked".
begin;

create table public.site_quantity_evidence_links (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  project_id uuid not null references public.projects(id),
  situation_id uuid not null references public.site_work_situations(id),
  situation_revision integer not null check (situation_revision>0),
  situation_line_id uuid not null,
  event_id uuid not null references public.site_log_events(id),
  takeoff_id uuid not null references public.btp_takeoffs(id),
  takeoff_revision integer not null check (takeoff_revision>0),
  project_work_item_id uuid not null references public.project_work_items(id),
  award_item_id uuid not null references public.award_items(id),
  actor_id uuid not null references auth.users(id),
  action text not null check(action in ('link','unlink')),
  reason text not null check(length(btrim(reason)) between 8 and 500),
  idempotency_key text not null check(length(idempotency_key) between 8 and 120),
  command_payload jsonb not null,
  unique(actor_id,idempotency_key)
);
create index site_quantity_evidence_situation_idx
  on public.site_quantity_evidence_links(situation_id,situation_line_id,created_at desc,id desc);
create index site_quantity_evidence_event_idx
  on public.site_quantity_evidence_links(event_id,created_at desc);
create index site_quantity_evidence_takeoff_idx
  on public.site_quantity_evidence_links(takeoff_id,created_at desc);

alter table public.site_quantity_evidence_links enable row level security;
revoke all on public.site_quantity_evidence_links from public,anon,authenticated;
grant select on public.site_quantity_evidence_links to authenticated;
grant all on public.site_quantity_evidence_links to service_role;
create policy read_authorized_situation_evidence
  on public.site_quantity_evidence_links for select to authenticated
  using (auth.uid() is not null and dao_private.site_work_situation_can_read(situation_id)
    and (dao_private.owner(project_id) or dao_private.manages_project(project_id)));

create function dao_private.site_quantity_evidence_immutable()
returns trigger language plpgsql set search_path='' as $$
begin
  raise exception using errcode='23514',message='quantity evidence history is append-only';
end; $$;
create trigger immutable_site_quantity_evidence
  before update or delete on public.site_quantity_evidence_links
  for each row execute function dao_private.site_quantity_evidence_immutable();

create function dao_private.site_quantity_evidence_command_v1(
  p_action text, p_input jsonb, p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid := auth.uid();
  v_s public.site_work_situations;
  v_line jsonb;
  v_e public.site_log_events;
  v_t public.btp_takeoffs;
  v_i public.project_work_items;
  v_award public.award_items;
  v_revision public.btp_takeoff_revisions;
  v_previous public.site_quantity_evidence_links;
  v_existing public.site_quantity_evidence_links;
  v_created public.site_quantity_evidence_links;
  v_project uuid;
  v_situation uuid;
  v_line_id uuid;
  v_event uuid;
  v_takeoff uuid;
  v_takeoff_revision integer;
  v_work_item uuid;
  v_reason text;
  v_payload jsonb;
begin
  if v_actor is null or not dao_private.account_active(v_actor) then
    raise exception using errcode='42501',message='active authenticated user required';
  end if;
  if p_action not in ('link','unlink') or p_input is null or jsonb_typeof(p_input)<>'object'
    or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 120 then
    raise exception using errcode='22023',message='invalid quantity evidence command';
  end if;
  -- A named scalar column avoids comparing the function's whole
  -- record/table alias with a text literal (which silently rejected valid
  -- payloads under PGlite/PostgreSQL).
  if exists(select 1 from jsonb_object_keys(p_input) as field(key)
      where field.key not in ('projectId','situationId','situationRevision','lineId',
        'eventId','takeoffId','takeoffRevision','workItemId','reason')) then
    raise exception using errcode='22023',message='unsupported quantity evidence fields';
  end if;
  v_project := (p_input->>'projectId')::uuid;
  v_situation := (p_input->>'situationId')::uuid;
  v_line_id := (p_input->>'lineId')::uuid;
  v_event := (p_input->>'eventId')::uuid;
  v_takeoff := (p_input->>'takeoffId')::uuid;
  v_work_item := (p_input->>'workItemId')::uuid;
  v_takeoff_revision := (p_input->>'takeoffRevision')::integer;
  v_reason := btrim(p_input->>'reason');
  if v_project is null or v_situation is null or v_line_id is null or v_event is null
    or v_takeoff is null or v_work_item is null or v_takeoff_revision is null
    or v_takeoff_revision<=0 or v_reason is null or length(v_reason) not between 8 and 500
    or (p_input->>'situationRevision') is null then
    raise exception using errcode='22023',message='missing quantity evidence field';
  end if;
  v_payload := jsonb_build_object(
    'action',p_action,'projectId',v_project,'situationId',v_situation,
    'situationRevision',(p_input->>'situationRevision')::integer,
    'lineId',v_line_id,'eventId',v_event,'takeoffId',v_takeoff,
    'takeoffRevision',v_takeoff_revision,'workItemId',v_work_item,'reason',v_reason
  );
  -- Revocation is checked BEFORE even an idempotent replay, otherwise a
  -- former manager could still read evidence identifiers after access loss.
  if not dao_private.manages_project(v_project) then
    raise exception using errcode='42501',message='manager access required to attest evidence';
  end if;
  -- Single situation lock serializes competing link/unlink commands and
  -- protects against a situation revision change during the transaction.
  select * into v_s from public.site_work_situations
    where id=v_situation and project_id=v_project for update;
  if v_s.id is null or v_s.revision<>(p_input->>'situationRevision')::integer
    or v_s.status='withdrawn' or not dao_private.site_work_situation_can_read(v_situation) then
    raise exception using errcode='23514',message='current authorized situation required';
  end if;
  -- The locked situation serializes competing links for this situation.
  -- Re-read idempotency under that lock so a concurrent identical command
  -- returns created=false rather than a unique-key violation.
  select * into v_existing from public.site_quantity_evidence_links
    where actor_id=v_actor and idempotency_key=p_idempotency_key;
  if v_existing.id is not null then
    if v_existing.project_id<>v_project or v_existing.command_payload<>v_payload then
      raise exception using errcode='23505',message='quantity evidence idempotency conflict';
    end if;
    return jsonb_build_object('id',v_existing.id,'created',false,'action',v_existing.action);
  end if;
  select l.value into v_line from jsonb_array_elements(v_s.lines) l(value)
    where l.value->>'lineId'=v_line_id::text;
  if v_line is null then
    raise exception using errcode='23514',message='current situation line required';
  end if;
  if not exists(
    select 1 from jsonb_array_elements_text(coalesce(v_line->'sourceEventIds','[]'::jsonb)) source(value)
    where source.value=v_event::text
  ) then
    raise exception using errcode='23514',message='intervention must be cited by situation line';
  end if;
  select * into v_e from public.site_log_events
    where id=v_event and project_id=v_project and event_kind='intervention'
      and executed_quantity_milli is not null;
  if v_e.id is null or (v_line->>'awardItemId')::uuid<>v_e.award_item_id
    or v_e.quantity_unit is distinct from (v_line->>'quantityUnit')
    or (nullif(v_line->>'quoteLineId','') is not null
      and v_e.quote_line_id is distinct from nullif(v_line->>'quoteLineId','')::uuid) then
    raise exception using errcode='23514',message='intervention/award/unit outside situation line';
  end if;
  select ai.* into v_award from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status<>'cancelled'
    where ai.id=v_e.award_item_id and ai.project_id=v_project
      and ai.request_id=v_e.request_id and ai.active;
  select * into v_i from public.project_work_items
    where id=v_work_item and project_id=v_project and request_id=v_e.request_id
      and status='active';
  select * into v_t from public.btp_takeoffs
    where id=v_takeoff and project_id=v_project and project_work_item_id=v_work_item
      and work_id=v_i.work_id and catalog_version_id=v_i.catalog_version_id
      and kind='execution' and validated_revision=v_takeoff_revision;
  select * into v_revision from public.btp_takeoff_revisions
    where takeoff_id=v_takeoff and revision=v_takeoff_revision
      and calculation_status='calculated';
  if v_award.id is null or v_i.id is null or v_t.id is null or v_revision.id is null
    or (v_revision.justification->'result'->>'unit') is distinct from v_e.quantity_unit
    or nullif(v_revision.justification->'result'->>'value','') is null then
    raise exception using errcode='23514',message='validated execution takeoff mismatch';
  end if;
  -- A previous revision's link is historical, not a live reservation.
  -- Re-attesting the SAME source after an authorised situation edit must
  -- remain possible without first erasing or "un-linking" the old revision.
  select * into v_previous from public.site_quantity_evidence_links
    where situation_id=v_situation and situation_revision=v_s.revision
      and situation_line_id=v_line_id and event_id=v_event and takeoff_id=v_takeoff
    order by created_at desc,id desc limit 1;
  if (p_action='link' and v_previous.action='link')
    or (p_action='unlink' and coalesce(v_previous.action,'')<>'link') then
    raise exception using errcode='23514',message='evidence association state conflict';
  end if;
  insert into public.site_quantity_evidence_links(
    project_id,situation_id,situation_revision,situation_line_id,event_id,
    takeoff_id,takeoff_revision,project_work_item_id,award_item_id,
    actor_id,action,reason,idempotency_key,command_payload
  ) values(v_project,v_situation,v_s.revision,v_line_id,v_event,
    v_takeoff,v_takeoff_revision,v_work_item,v_e.award_item_id,
    v_actor,p_action,v_reason,p_idempotency_key,v_payload)
  returning * into v_created;
  return jsonb_build_object('id',v_created.id,'created',true,'action',v_created.action);
end; $$;

create function dao_private.site_quantity_evidence_snapshot_v1(
  p_project_id uuid,p_situation_id uuid
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_s public.site_work_situations;
  v_events jsonb;
  v_measurements jsonb;
  v_links jsonb;
  v_reused jsonb;
  v_reused_takeoffs jsonb := '[]'::jsonb;
  v_can_attest boolean := false;
  v_candidates jsonb := '[]'::jsonb;
  v_candidates_truncated boolean := false;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='active authentication required';
  end if;
  select * into v_s from public.site_work_situations
    where id=p_situation_id and project_id=p_project_id;
  if v_s.id is null or not dao_private.site_work_situation_can_read(v_s.id)
    or not (dao_private.owner(p_project_id) or dao_private.manages_project(p_project_id)) then
    raise exception using errcode='42501',message='situation not readable';
  end if;

  -- Include only interventions EXPLICITLY cited by visible situation lines,
  -- and only when their awarded lot matches the cited line. A broken reference
  -- becomes "missing_event" in the read model; never leak another lot.
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',e.id,'projectId',e.project_id,'awardItemId',e.award_item_id,
    'requestId',e.request_id,'quoteLineId',e.quote_line_id,
    'workDate',e.work_date,'quantityUnit',e.quantity_unit,
    'executedQuantityMilli',e.executed_quantity_milli::text
  ) order by e.id),'[]'::jsonb) into v_events
  from public.site_log_events e
  where e.project_id=p_project_id and e.event_kind='intervention'
    and exists(select 1 from jsonb_array_elements(v_s.lines) ln(value)
      where ln.value->>'awardItemId'=e.award_item_id::text
        and exists(select 1 from jsonb_array_elements_text(
          coalesce(ln.value->'sourceEventIds','[]'::jsonb)) src(value)
          where src.value=e.id::text));

  with latest as (
    select distinct on (l.situation_line_id,l.event_id,l.takeoff_id) l.*
    from public.site_quantity_evidence_links l
    where l.situation_id=p_situation_id and l.project_id=p_project_id
    order by l.situation_line_id,l.event_id,l.takeoff_id,l.created_at desc,l.id desc
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',l.id,'action',l.action,'createdAt',l.created_at,
    'projectId',l.project_id,'situationId',l.situation_id,
    'situationRevision',l.situation_revision,'lineId',l.situation_line_id,
    'eventId',l.event_id,'takeoffId',l.takeoff_id,'takeoffRevision',l.takeoff_revision,
    'workItemId',l.project_work_item_id,'awardItemId',l.award_item_id,
    'awardActive',exists(
      select 1 from public.award_items ai join public.awards a on a.id=ai.award_id
      where ai.id=l.award_item_id and ai.project_id=l.project_id
        and ai.active and a.status<>'cancelled'
    ),
    'workItemActive',exists(
      select 1 from public.project_work_items wi
      where wi.id=l.project_work_item_id and wi.project_id=l.project_id
        and wi.status='active'
    )
  ) order by l.created_at,l.id),'[]'::jsonb) into v_links from latest l;

  with latest as (
    select distinct on (l.situation_line_id,l.event_id,l.takeoff_id) l.*
    from public.site_quantity_evidence_links l
    where l.situation_id=p_situation_id and l.project_id=p_project_id
    order by l.situation_line_id,l.event_id,l.takeoff_id,l.created_at desc,l.id desc
  ), active as (
    select distinct l.takeoff_id,l.takeoff_revision,l.project_work_item_id
    from latest l where l.action='link' and l.situation_revision=v_s.revision
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',t.id,'projectId',t.project_id,'projectWorkItemId',a.project_work_item_id,
    'kind',t.kind,'validatedRevision',t.validated_revision,
    'result',r.justification->'result'
  ) order by t.id),'[]'::jsonb) into v_measurements
  from active a join public.btp_takeoffs t on t.id=a.takeoff_id and t.project_id=p_project_id
    and t.kind='execution' and t.validated_revision=a.takeoff_revision
  join public.btp_takeoff_revisions r on r.takeoff_id=t.id and r.revision=a.takeoff_revision;

  -- Return only IDs referenced in THIS situation that also appear in another
  -- period; no foreign situation metadata/amount exposed.
  select coalesce(jsonb_agg(e.id::text),'[]'::jsonb) into v_reused
  from public.site_log_events e where e.project_id=p_project_id
    and exists(select 1 from jsonb_array_elements(v_s.lines) ln(value)
      cross join lateral jsonb_array_elements_text(coalesce(ln.value->'sourceEventIds','[]'::jsonb)) src(value)
      where src.value=e.id::text)
    and exists(select 1 from public.site_work_situations other
      cross join lateral jsonb_array_elements(other.lines) ol(value)
      cross join lateral jsonb_array_elements_text(coalesce(ol.value->'sourceEventIds','[]'::jsonb)) src(value)
      where other.project_id=p_project_id and other.id<>p_situation_id and src.value=e.id::text);
  -- A single validated measurement may support multiple interventions on ONE
  -- technical situation line, but its reuse on ANOTHER line or period must
  -- be flagged as ambiguous. Do not silently sum it twice; do not reveal
  -- data of another situation. Historical unlinked/revoked association rows
  -- are deliberately excluded from this active-link cross-check.
  with latest as (
    select distinct on (l.situation_id,l.situation_line_id,l.event_id,l.takeoff_id) l.*
    from public.site_quantity_evidence_links l
    where l.project_id=p_project_id
    order by l.situation_id,l.situation_line_id,l.event_id,l.takeoff_id,l.created_at desc,l.id desc
  ), active as (
    select l.* from latest l
    join public.site_work_situations os on os.id=l.situation_id and os.revision=l.situation_revision
    join public.award_items ai on ai.id=l.award_item_id and ai.project_id=l.project_id and ai.active
    join public.awards aw on aw.id=ai.award_id and aw.status<>'cancelled'
    join public.project_work_items wi on wi.id=l.project_work_item_id and wi.project_id=l.project_id
      and wi.status='active'
    where l.action='link' and os.status<>'withdrawn'
  )
  select coalesce(jsonb_agg(distinct this_takeoff.takeoff_id::text),'[]'::jsonb)
  into v_reused_takeoffs
  from active this_takeoff
  where this_takeoff.situation_id=p_situation_id
    and exists (
      select 1 from active other
      where other.takeoff_id=this_takeoff.takeoff_id
        and (other.situation_id<>this_takeoff.situation_id
          or other.situation_line_id<>this_takeoff.situation_line_id)
    );

  -- A manager may select an explicit association from compatible candidates.
  -- These are CHOICES, NOT automatic matches: the candidate is only from the
  -- same awarded request, an active work occurrence and an execution takeoff
  -- whose validated result has the exact declared unit. No invented price,
  -- quantity or inferred link. Owner/Artisan do not see these private choices.
  v_can_attest := dao_private.manages_project(p_project_id)
    and v_s.status<>'withdrawn';
  if v_can_attest then
    select coalesce(jsonb_agg(jsonb_build_object(
      'lineId',opt.line_id,'eventId',opt.event_id,
      'takeoffId',opt.takeoff_id,'takeoffRevision',opt.takeoff_revision,
      'workItemId',opt.work_item_id,'workLabel',opt.work_label,
      'scopeKey',opt.scope_key,'value',opt.value,'unit',opt.unit
    ) order by opt.seq) filter(where opt.seq<=100),'[]'::jsonb),
    coalesce(bool_or(opt.seq>100),false)
    into v_candidates,v_candidates_truncated
    from (
      select row_number() over(order by ln.value->>'lineId',e.id,i.label,t.id) as seq,
        ln.value->>'lineId' as line_id,
        e.id as event_id,t.id as takeoff_id,t.validated_revision as takeoff_revision,
        i.id as work_item_id,i.label as work_label,t.scope_key,
        r.justification->'result'->>'value' as value,
        r.justification->'result'->>'unit' as unit
      from jsonb_array_elements(v_s.lines) ln(value)
      cross join lateral jsonb_array_elements_text(coalesce(ln.value->'sourceEventIds','[]'::jsonb)) src(value)
      join public.site_log_events e on e.id::text=src.value and e.project_id=p_project_id
        and e.award_item_id=(ln.value->>'awardItemId')::uuid
        and e.event_kind='intervention' and e.executed_quantity_milli is not null
      join public.award_items ai on ai.id=e.award_item_id and ai.project_id=p_project_id
        and ai.request_id=e.request_id and ai.active
      join public.awards awarded on awarded.id=ai.award_id and awarded.status<>'cancelled'
      join public.project_work_items i on i.project_id=p_project_id
        and i.request_id=ai.request_id and i.status='active'
      join public.btp_takeoffs t on t.project_id=p_project_id and t.project_work_item_id=i.id
        and t.work_id=i.work_id and t.catalog_version_id=i.catalog_version_id
        and t.kind='execution' and t.validated_revision is not null
      join public.btp_takeoff_revisions r on r.takeoff_id=t.id and r.revision=t.validated_revision
        and r.calculation_status='calculated'
      where (r.justification->'result'->>'unit')=ln.value->>'quantityUnit'
        and e.quantity_unit=ln.value->>'quantityUnit'
        and (nullif(ln.value->>'quoteLineId','') is null
          or e.quote_line_id is not distinct from nullif(ln.value->>'quoteLineId','')::uuid)
      order by ln.value->>'lineId',e.id,i.label,t.id
      limit 101
    ) opt;
  end if;
  return jsonb_build_object(
    'projectId',p_project_id,
    'situation',jsonb_build_object('id',v_s.id,'projectId',v_s.project_id,
      'periodStart',v_s.period_start,'periodEnd',v_s.period_end,
      'status',v_s.status,'revision',v_s.revision,'lines',v_s.lines),
    'interventions',v_events,'takeoffs',v_measurements,
    'links',v_links,'reusedEventIds',v_reused,'reusedTakeoffIds',v_reused_takeoffs,
    'canAttest',v_can_attest,'candidates',v_candidates,
    'candidatesTruncated',v_candidates_truncated
  );
end; $$;

-- Minimal invoker facades: the private functions enforce auth/ownership,
-- and raw writes to evidence table remain impossible for authenticated roles.
create function public.site_quantity_evidence_command_v1(
  p_action text,p_input jsonb,p_idempotency_key text
) returns jsonb language sql security invoker set search_path='' as $$
  select dao_private.site_quantity_evidence_command_v1($1,$2,$3);
$$;
create function public.site_quantity_evidence_snapshot_v1(
  p_project_id uuid,p_situation_id uuid
) returns jsonb language sql stable security invoker set search_path='' as $$
  select dao_private.site_quantity_evidence_snapshot_v1($1,$2);
$$;

revoke all on function dao_private.site_quantity_evidence_immutable(),
  dao_private.site_quantity_evidence_command_v1(text,jsonb,text),
  dao_private.site_quantity_evidence_snapshot_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function dao_private.site_quantity_evidence_command_v1(text,jsonb,text),
  dao_private.site_quantity_evidence_snapshot_v1(uuid,uuid) to authenticated,service_role;
revoke all on function public.site_quantity_evidence_command_v1(text,jsonb,text),
  public.site_quantity_evidence_snapshot_v1(uuid,uuid) from public,anon;
grant execute on function public.site_quantity_evidence_command_v1(text,jsonb,text),
  public.site_quantity_evidence_snapshot_v1(uuid,uuid) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
