-- #619 C5 — Causes de retard : chaque report de date (jalon du suivi de chantier ou activité replanifiée) peut recevoir
-- une cause choisie dans une LISTE FERMÉE, avec un commentaire facultatif (obligatoire pour « autre »).
--
-- Informatif : aucun effet contractuel, financier, d'échéancier ou de pénalité. Historique APPEND-ONLY : une
-- correction de cause ajoute une ligne, la dernière fait foi dans la lecture, les précédentes restent visibles.
-- Écriture par les parties au lot (Client propriétaire ou Artisan titulaire) ; gestionnaire affecté en lecture seule ;
-- un concurrent ou un autre Client ne voit rien. Tables RPC-only.
begin;

create table public.schedule_delay_causes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  project_id uuid not null references public.projects,
  award_item_id uuid not null references public.award_items,
  subject_kind text not null check (subject_kind in ('milestone_event','activity_revision')),
  milestone_event_id uuid references public.site_log_events,
  activity_revision_id uuid references public.native_execution_activity_revisions,
  cause text not null check (cause in ('weather','client_decision','client_payment_or_access','materials_supply','labour_availability',
    'permit_authority','design_change','scope_change','previous_trade','technical_hazard','force_majeure','other')),
  comment text check (comment is null or length(btrim(comment)) between 3 and 1000),
  actor_id uuid not null references auth.users,
  actor_role text not null check (actor_role in ('client','contractor')),
  check ((subject_kind = 'milestone_event') = (milestone_event_id is not null)),
  check ((subject_kind = 'activity_revision') = (activity_revision_id is not null)),
  check (cause <> 'other' or comment is not null)
);
create index schedule_delay_causes_milestone_idx on public.schedule_delay_causes(milestone_event_id, created_at desc, id desc) where milestone_event_id is not null;
create index schedule_delay_causes_revision_idx on public.schedule_delay_causes(activity_revision_id, created_at desc, id desc) where activity_revision_id is not null;
create index schedule_delay_causes_project_idx on public.schedule_delay_causes(project_id, award_item_id);

create trigger schedule_delay_causes_append_only before update or delete on public.schedule_delay_causes
  for each row execute function dao_private.append_only();
alter table public.schedule_delay_causes enable row level security;
revoke all on public.schedule_delay_causes from public, anon, authenticated;
grant select, insert on public.schedule_delay_causes to service_role;

create table dao_private.schedule_delay_command_receipts (
  actor_id uuid not null,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_id, idempotency_key)
);
revoke all on dao_private.schedule_delay_command_receipts from public, anon, authenticated;

-- Retards du chantier : jalons dont la date cible a reculé et activités dont la fin planifiée a reculé,
-- avec la dernière cause et l'historique. Lecture : parties au lot, gestionnaire affecté, Admin ; jamais un tiers.
create function dao_private.schedule_delays_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_manager boolean; v_items jsonb;
begin
  if auth.uid() is null or p_project_id is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501', message='schedule delay access required';
  end if;
  v_manager := dao_private.manages_project(p_project_id);
  -- Ni gestionnaire affecté/Admin, ni Client propriétaire, ni Artisan titulaire d'un lot attribué : refus net.
  if not v_manager and not dao_private.site_client_project(p_project_id) and not exists (
      select 1 from public.award_items ai where ai.project_id = p_project_id and ai.active and dao_private.site_contractor_award_item(ai.id)) then
    raise exception using errcode='42501', message='schedule delay access required';
  end if;
  with allowed as (
    select ai.id award_item_id, r.id request_id,
      dao_private.site_client_project(ai.project_id) as is_client, dao_private.site_contractor_award_item(ai.id) as is_contractor
    from public.award_items ai
    join public.awards a on a.id = ai.award_id and a.project_id = ai.project_id and a.status <> 'cancelled'
    join public.project_requests r on r.id = ai.request_id and r.project_id = ai.project_id
    where ai.project_id = p_project_id and ai.active and r.status in ('awarded','contracted')
  ), visible as (
    select * from allowed where is_client or is_contractor or v_manager
  ), ms as (
    select e.id, e.award_item_id, e.milestone_key, e.title, e.target_date, e.created_at,
      lag(e.target_date) over w as previous_date
    from public.site_log_events e join visible v on v.award_item_id = e.award_item_id
    where e.event_kind = 'milestone' window w as (partition by e.milestone_key order by e.created_at, e.id)
  ), act as (
    select rv.id, rv.award_item_id, rv.activity_id, rv.revision, rv.title, rv.planned_end, rv.created_at, rv.active,
      lag(rv.planned_end) over w as previous_date
    from public.native_execution_activity_revisions rv join visible v on v.award_item_id = rv.award_item_id
    window w as (partition by rv.activity_id order by rv.revision)
  ), delays as (
    select 'milestone_event'::text as kind, m.id as subject_id, m.award_item_id, m.title, m.previous_date, m.target_date as new_date, m.created_at
      from ms m where m.previous_date is not null and m.target_date > m.previous_date
    union all
    select 'activity_revision', a.id, a.award_item_id, a.title, a.previous_date, a.planned_end, a.created_at
      from act a where a.active and a.previous_date is not null and a.planned_end > a.previous_date
  ), shaped as (
    select d.*, (d.new_date - d.previous_date) as days_late,
      (select c from public.schedule_delay_causes c
        where (d.kind = 'milestone_event' and c.milestone_event_id = d.subject_id)
           or (d.kind = 'activity_revision' and c.activity_revision_id = d.subject_id)
        order by c.created_at desc, c.id desc limit 1) as last_cause,
      (select coalesce(jsonb_agg(jsonb_build_object('at', c.created_at, 'cause', c.cause, 'comment', c.comment, 'role', c.actor_role)
          order by c.created_at, c.id), '[]'::jsonb)
        from public.schedule_delay_causes c
        where (d.kind = 'milestone_event' and c.milestone_event_id = d.subject_id)
           or (d.kind = 'activity_revision' and c.activity_revision_id = d.subject_id)) as history,
      v.is_client or v.is_contractor as can_record
    from delays d join visible v on v.award_item_id = d.award_item_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'subjectKind', s.kind, 'subjectId', s.subject_id, 'awardItemId', s.award_item_id, 'title', s.title,
      'previousDate', s.previous_date, 'newDate', s.new_date, 'daysLate', s.days_late, 'at', s.created_at,
      'cause', (s.last_cause).cause, 'comment', (s.last_cause).comment, 'causeRole', (s.last_cause).actor_role,
      'causeAt', (s.last_cause).created_at, 'history', s.history, 'canRecord', s.can_record)
      order by s.created_at desc, s.subject_id), '[]'::jsonb)
  into v_items
  from shaped s;
  -- Synthèse par cause (nombre de reports et jours cumulés), recalculée sur les éléments retournés.
  return jsonb_build_object('projectId', p_project_id, 'items', v_items,
    'summary', (select coalesce(jsonb_agg(jsonb_build_object('cause', cause, 'count', n, 'days', days) order by days desc, cause), '[]'::jsonb)
      from (select coalesce(i->>'cause', 'unknown') cause, count(*) n, sum((i->>'daysLate')::int) days
            from jsonb_array_elements(v_items) i group by 1) g));
end; $$;

create function dao_private.schedule_delay_cause_command_v1(p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_hash text; prior dao_private.schedule_delay_command_receipts; result jsonb;
  v_kind text; v_subject uuid; v_cause text; v_comment text; v_award uuid; v_project uuid; v_role text;
  v_ev public.site_log_events; v_prev_date date; v_rev public.native_execution_activity_revisions; v_prev_rev date; v_row public.schedule_delay_causes;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object' or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$'
     or exists (select 1 from jsonb_object_keys(p_input) k where k not in ('subjectKind','subjectId','cause','comment')) then
    raise exception using errcode='22023', message='invalid delay cause command'; end if;
  v_hash := encode(sha256(convert_to(p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':delay-cause:' || p_idempotency_key, 0));
  select * into prior from dao_private.schedule_delay_command_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    return prior.result; end if;
  v_kind := p_input->>'subjectKind'; v_cause := p_input->>'cause';
  v_comment := nullif(btrim(regexp_replace(coalesce(p_input->>'comment', ''), '\s+', ' ', 'g')), '');
  if v_kind not in ('milestone_event','activity_revision') or v_cause is null
     or v_cause not in ('weather','client_decision','client_payment_or_access','materials_supply','labour_availability','permit_authority',
       'design_change','scope_change','previous_trade','technical_hazard','force_majeure','other')
     or (v_comment is not null and length(v_comment) not between 3 and 1000) or (v_cause = 'other' and v_comment is null) then
    raise exception using errcode='22023', message='invalid delay cause'; end if;
  begin v_subject := (p_input->>'subjectId')::uuid;
  exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
  if v_kind = 'milestone_event' then
    select * into v_ev from public.site_log_events where id = v_subject and event_kind = 'milestone';
    if v_ev.id is null then raise exception using errcode='P0002', message='delay not found'; end if;
    v_award := v_ev.award_item_id; v_project := v_ev.project_id;
    select e.target_date into v_prev_date from public.site_log_events e where e.milestone_key = v_ev.milestone_key
      and (e.created_at, e.id) < (v_ev.created_at, v_ev.id) order by e.created_at desc, e.id desc limit 1;
    if v_prev_date is null or v_ev.target_date is null or v_ev.target_date <= v_prev_date then
      raise exception using errcode='23514', message='not a delay', hint='schedule_not_a_delay'; end if;
  else
    select * into v_rev from public.native_execution_activity_revisions where id = v_subject;
    if v_rev.id is null then raise exception using errcode='P0002', message='delay not found'; end if;
    v_award := v_rev.award_item_id; v_project := v_rev.project_id;
    select r.planned_end into v_prev_rev from public.native_execution_activity_revisions r
      where r.activity_id = v_rev.activity_id and r.revision = v_rev.revision - 1;
    if v_prev_rev is null or v_rev.planned_end is null or v_rev.planned_end <= v_prev_rev or not v_rev.active then
      raise exception using errcode='23514', message='not a delay', hint='schedule_not_a_delay'; end if;
  end if;
  v_role := case when dao_private.site_client_project(v_project) then 'client'
    when dao_private.site_contractor_award_item(v_award) then 'contractor' else null end;
  if v_role is null or not dao_private.site_can_read_award_item(v_award) then
    raise exception using errcode='42501', message='awarded lot party required'; end if;
  insert into public.schedule_delay_causes(project_id, award_item_id, subject_kind, milestone_event_id, activity_revision_id, cause, comment, actor_id, actor_role)
  values (v_project, v_award, v_kind, case when v_kind = 'milestone_event' then v_subject end,
    case when v_kind = 'activity_revision' then v_subject end, v_cause, v_comment, actor, v_role) returning * into v_row;
  result := dao_private.schedule_delays_v1(v_project) || jsonb_build_object('causeId', v_row.id);
  insert into dao_private.schedule_delay_command_receipts(actor_id, idempotency_key, payload_sha256, result) values (actor, p_idempotency_key, v_hash, result);
  return result;
end; $$;

revoke all on function dao_private.schedule_delays_v1(uuid), dao_private.schedule_delay_cause_command_v1(jsonb, text) from public, anon, authenticated;
grant execute on function dao_private.schedule_delays_v1(uuid), dao_private.schedule_delay_cause_command_v1(jsonb, text) to authenticated, service_role;

create function public.schedule_delays_v1(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.schedule_delays_v1($1); $$;
create function public.schedule_delay_cause_command_v1(p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.schedule_delay_cause_command_v1($1, $2); $$;
revoke all on function public.schedule_delays_v1(uuid), public.schedule_delay_cause_command_v1(jsonb, text) from public, anon;
grant execute on function public.schedule_delays_v1(uuid), public.schedule_delay_cause_command_v1(jsonb, text) to authenticated, service_role;

commit;
