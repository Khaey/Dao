-- Réception, garanties convenues et clôture du chantier (#911, suite de #425, #850 et #900).
--
--   * le Client choisit pour son chantier : pas de procès-verbal (par défaut), procès-verbal accepté par les deux parties,
--     ou procès-verbal accepté puis exemplaire signé déposé ;
--   * lot par lot, une partie le prépare, l'autre le confirme ou le conteste ;
--   * les réserves techniques non levées (#425) y sont reprises automatiquement et suivent leur circuit existant ;
--   * les garanties sont celles que les parties saisissent ; aucune durée légale n'est supposée ;
--   * la clôture est une décision du Client, réversible, qui liste ce qui reste ouvert.
--
-- D.A.O. n'est pas partie au procès-verbal et ne certifie rien. Aucun effet sur les versements, le contrat ou l'attribution :
-- aucun montant exigible, retenue ou dette. Lecture et écriture par RPC ; historique append-only.
begin;

create table public.lot_receptions (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  project_id uuid not null references public.projects,
  award_item_id uuid not null references public.award_items,
  prepared_by uuid not null references auth.users,
  reference text not null unique check (reference ~ '^PV-[0-9A-F]{8}$'),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$')
);
create index lot_receptions_award_idx on public.lot_receptions(award_item_id, seq);
create index lot_receptions_project_idx on public.lot_receptions(project_id);

create table public.lot_reception_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  reception_id uuid not null references public.lot_receptions,
  actor_id uuid not null references auth.users,
  actor_role text not null check (actor_role in ('client','contractor')),
  event_type text not null check (event_type in ('prepared','replaced','withdrawn','confirmed','disputed','attached')),
  document_id uuid references public.documents,
  reason text check (reason is null or length(btrim(reason)) between 5 and 2000),
  check ((event_type = 'attached') = (document_id is not null)),
  check (event_type <> 'disputed' or reason is not null)
);
create index lot_reception_events_reception_idx on public.lot_reception_events(reception_id, seq);
create index lot_reception_events_document_idx on public.lot_reception_events(document_id) where document_id is not null;
-- Garantie indépendante des verrous : un procès-verbal ne reçoit qu'une réponse et ne se ferme qu'une fois.
create unique index lot_reception_events_prepared_uidx on public.lot_reception_events(reception_id) where event_type = 'prepared';
create unique index lot_reception_events_answer_uidx on public.lot_reception_events(reception_id) where event_type in ('confirmed','disputed');
create unique index lot_reception_events_closed_uidx on public.lot_reception_events(reception_id) where event_type in ('withdrawn','replaced');

create table public.project_closure_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  project_id uuid not null references public.projects,
  actor_id uuid not null references auth.users,
  event_type text not null check (event_type in ('closed','reopened')),
  reason text check (reason is null or length(btrim(reason)) between 5 and 2000),
  -- Ce qui restait ouvert au moment de la décision.
  remaining jsonb not null check (jsonb_typeof(remaining) = 'object'),
  check (event_type <> 'reopened' or reason is not null)
);
create index project_closure_events_project_idx on public.project_closure_events(project_id, seq);

-- Choix du Client pour son chantier ; le dernier s'applique. Aucune ligne : pas de procès-verbal.
create table public.project_reception_rules (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  project_id uuid not null references public.projects,
  actor_id uuid not null references auth.users,
  rule text not null check (rule in ('none','agreement','signed'))
);
create index project_reception_rules_project_idx on public.project_reception_rules(project_id, seq);

create table dao_private.lot_reception_receipts (
  actor_id uuid not null references auth.users, idempotency_key text not null, payload_sha256 text not null,
  project_id uuid not null, created_at timestamptz not null default now(), primary key (actor_id, idempotency_key)
);

create trigger lot_receptions_append_only before update or delete on public.lot_receptions
  for each row execute function dao_private.append_only();
create trigger lot_reception_events_append_only before update or delete on public.lot_reception_events
  for each row execute function dao_private.append_only();
create trigger project_closure_events_append_only before update or delete on public.project_closure_events
  for each row execute function dao_private.append_only();
create trigger project_reception_rules_append_only before update or delete on public.project_reception_rules
  for each row execute function dao_private.append_only();
alter table public.project_reception_rules enable row level security;
alter table public.lot_receptions enable row level security;
alter table public.lot_reception_events enable row level security;
alter table public.project_closure_events enable row level security;
revoke all on public.lot_receptions, public.lot_reception_events, public.project_closure_events, public.project_reception_rules from public, anon, authenticated;
revoke all on dao_private.lot_reception_receipts from public, anon, authenticated;

create function dao_private.project_reception_rule(p_project_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce((select r.rule from public.project_reception_rules r where r.project_id = p_project_id order by r.seq desc limit 1), 'none');
$$;

create function dao_private.lot_reception_open(p_award_item_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select dao_private.lot_award_active(p_award_item_id) and exists (select 1 from public.award_items ai
    join public.projects p on p.id = ai.project_id where ai.id = p_award_item_id and p.status <> 'archived');
$$;

-- L'état vient des événements ; l'ajout d'un exemplaire signé ne le change pas. Aucun état « signé » : D.A.O. ne le certifie pas.
create function dao_private.lot_reception_state(p_reception_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select case e.event_type when 'prepared' then 'to_confirm' else e.event_type end
  from public.lot_reception_events e where e.reception_id = p_reception_id and e.event_type <> 'attached' order by e.seq desc limit 1;
$$;

create function dao_private.lot_reception_current(p_award_item_id uuid) returns public.lot_receptions
language sql stable security definer set search_path='' as $$
  select r.* from public.lot_receptions r
  where r.award_item_id = p_award_item_id and dao_private.lot_reception_state(r.id) not in ('withdrawn','replaced')
  order by r.seq desc limit 1;
$$;

-- Réception complète selon le choix du chantier : confirmée, et exemplaire signé déposé s'il est demandé.
create function dao_private.lot_reception_done(p_award_item_id uuid, p_rule text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from (select (dao_private.lot_reception_current(p_award_item_id)).id id) r
    where r.id is not null and dao_private.lot_reception_state(r.id) = 'confirmed'
      and (p_rule <> 'signed' or exists (select 1 from public.lot_reception_events e where e.reception_id = r.id and e.event_type = 'attached')));
$$;

-- Réserves encore à lever : tout ce qui n'est ni levé par le Client ni retiré.
create function dao_private.lot_open_reserves(p_award_item_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'severity', s.severity, 'location', s.location, 'dueDate', s.due_date) order by s.created_at, s.id), '[]'::jsonb)
  from public.site_technical_reserves s where s.award_item_id = p_award_item_id and s.status not in ('resolved_confirmed','withdrawn');
$$;

create function dao_private.lot_reception_json(p_reception public.lot_receptions, p_party text, p_open boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_state text := dao_private.lot_reception_state(p_reception.id); v_by text; v_confirmed timestamptz; v_new boolean;
begin
  select e.actor_role into v_by from public.lot_reception_events e where e.reception_id = p_reception.id and e.event_type = 'prepared';
  select e.created_at into v_confirmed from public.lot_reception_events e where e.reception_id = p_reception.id and e.event_type = 'confirmed';
  -- Une réserve ajoutée après la préparation doit figurer au procès-verbal avant toute confirmation.
  v_new := v_state = 'to_confirm' and exists (select 1 from jsonb_array_elements(dao_private.lot_open_reserves(p_reception.award_item_id)) o
    where not exists (select 1 from jsonb_array_elements(p_reception.content->'reserves') r where r->>'id' = o->>'id'));
  return jsonb_build_object('id', p_reception.id, 'reference', p_reception.reference, 'state', v_state, 'content', p_reception.content,
    'contentHash', p_reception.content_hash, 'preparedAt', p_reception.created_at, 'preparedBy', v_by, 'confirmedAt', v_confirmed, 'outdated', v_new,
    -- État actuel des réserves inscrites au procès-verbal.
    'reserves', coalesce((select jsonb_agg(r || jsonb_build_object('status', s.status, 'lifted', s.status in ('resolved_confirmed','withdrawn')) order by n)
      from jsonb_array_elements(p_reception.content->'reserves') with ordinality x(r, n) join public.site_technical_reserves s on s.id = (r->>'id')::uuid), '[]'::jsonb),
    'reservesSince', case when v_confirmed is null then 0 else (select count(*) from public.site_technical_reserves s
      where s.award_item_id = p_reception.award_item_id and s.created_at > v_confirmed and s.status <> 'withdrawn') end,
    'documents', case when p_party is null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.original_name, 'status', d.status, 'role', e.actor_role, 'at', e.created_at) order by e.seq)
      from public.lot_reception_events e join public.documents d on d.id = e.document_id where e.reception_id = p_reception.id), '[]'::jsonb) end,
    'events', (select jsonb_agg(jsonb_build_object('event', e.event_type, 'role', e.actor_role, 'at', e.created_at, 'reason', e.reason) order by e.seq)
      from public.lot_reception_events e where e.reception_id = p_reception.id),
    'canEdit', p_open and p_party is not null and (v_state = 'disputed' or (v_state = 'to_confirm' and v_by = p_party)),
    'canConfirm', p_open and p_party is not null and v_state = 'to_confirm' and v_by <> p_party and not v_new,
    'canDispute', p_open and p_party is not null and v_state = 'to_confirm' and v_by <> p_party,
    'canWithdraw', p_open and p_party is not null and (v_state = 'disputed' or (v_state = 'to_confirm' and v_by = p_party)),
    'canAttach', p_open and p_party is not null and v_state = 'confirmed'
      and (select count(*) from public.lot_reception_events e where e.reception_id = p_reception.id and e.event_type = 'attached') < 5);
end; $$;

-- Ce qui reste ouvert sur les lots attribués du chantier. Un solde inconnu est compté à part : inconnu n'est pas zéro,
-- mais le Client qui ne suit pas ses versements dans D.A.O. n'a rien à expliquer.
create function dao_private.project_closure_remaining(p_project_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('lots', count(*),
    'withoutReception', count(*) filter (where l.rule <> 'none' and not l.received), 'openReserves', coalesce(sum(jsonb_array_length(l.reserves)), 0),
    'unknownBalance', count(*) filter (where l.m->>'balanceMillimes' is null),
    'unsettled', count(*) filter (where (l.m->>'balanceMillimes')::bigint <> 0),
    'pendingPayments', coalesce(sum((l.m->>'pendingCount')::int + (l.m->>'disputedCount')::int), 0))
  from (select dao_private.lot_open_reserves(ai.id) reserves, dao_private.lot_money_summary(ai.id) m,
      x.rule, dao_private.lot_reception_done(ai.id, x.rule) received
    from public.award_items ai cross join (select dao_private.project_reception_rule(p_project_id) rule) x where ai.project_id = p_project_id and dao_private.lot_award_active(ai.id)) l;
$$;

create function dao_private.project_closure_json(p_project_id uuid, p_actor uuid, p_observer boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_last public.project_closure_events; v_owner boolean := dao_private.owner(p_project_id); v_open boolean; v_remaining jsonb;
begin
  select * into v_last from public.project_closure_events where project_id = p_project_id order by seq desc limit 1;
  select p.status <> 'archived' into v_open from public.projects p where p.id = p_project_id;
  if v_owner or p_observer then v_remaining := dao_private.project_closure_remaining(p_project_id); end if;
  -- Un Artisan sait que le chantier est clôturé, sans rien apprendre des autres lots.
  return jsonb_build_object('closed', coalesce(v_last.event_type = 'closed', false), 'at', v_last.created_at,
    'reason', case when v_remaining is not null then v_last.reason end, 'remaining', v_remaining,
    'canSetRule', v_owner and v_open,
    'canClose', v_owner and v_open and coalesce(v_last.event_type <> 'closed', true) and (v_remaining->>'lots')::int > 0,
    'canReopen', v_owner and v_open and coalesce(v_last.event_type = 'closed', false));
end; $$;

create function dao_private.lot_receptions_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_observer boolean; v_lots jsonb; v_rule text := dao_private.project_reception_rule(p_project_id);
begin
  if auth.uid() is null or p_project_id is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  v_observer := dao_private.manages_project(p_project_id);
  with items as (
    select ai.id, ai.award_id, cp.business_name, dao_private.lot_payment_party(ai.id) party, dao_private.lot_reception_open(ai.id) open,
      (select v.title from public.project_request_versions v where v.request_id = ai.request_id order by v.version_no desc limit 1) title,
      dao_private.lot_reception_current(ai.id) r
    from public.award_items ai join public.contractor_profiles cp on cp.id = ai.contractor_id
    where ai.project_id = p_project_id
      and (dao_private.lot_award_active(ai.id) or exists (select 1 from public.lot_receptions x where x.award_item_id = ai.id))
  )
  select jsonb_agg(jsonb_build_object('awardItemId', i.id, 'awardId', i.award_id, 'title', i.title, 'contractorName', i.business_name,
      'active', dao_private.lot_award_active(i.id), 'viewerRole', coalesce(i.party, 'observer'),
      'openReserves', dao_private.lot_open_reserves(i.id),
      'reserveCount', (select count(*) from public.site_technical_reserves s where s.award_item_id = i.id and s.status <> 'withdrawn'),
      'money', (select jsonb_build_object('revisedMillimes', m->>'revisedMillimes', 'confirmedMillimes', m->>'confirmedMillimes', 'balanceMillimes', m->>'balanceMillimes')
        from (select dao_private.lot_money_summary(i.id) m) s),
      'reception', case when (i.r).id is not null then dao_private.lot_reception_json(i.r, i.party, i.open) end,
      'done', dao_private.lot_reception_done(i.id, v_rule),
      'canPrepare', v_rule <> 'none' and i.open and i.party is not null and (i.r).id is null,
      'previous', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reference', x.reference, 'state', dao_private.lot_reception_state(x.id), 'preparedAt', x.created_at) order by x.seq desc)
        from public.lot_receptions x where x.award_item_id = i.id and x.id is distinct from (i.r).id), '[]'::jsonb))
    order by dao_private.lot_award_active(i.id) desc, i.title, i.id) into v_lots
  from items i where i.party is not null or v_observer;
  if v_lots is null and not v_observer and not dao_private.owner(p_project_id) then
    raise exception using errcode='42501', message='awarded lot party required'; end if;
  return jsonb_build_object('projectId', p_project_id, 'rule', v_rule, 'daoIsParty', false, 'moneyMoved', false,
    'lots', coalesce(v_lots, '[]'::jsonb), 'closure', dao_private.project_closure_json(p_project_id, auth.uid(), v_observer));
end; $$;

-- Garanties convenues : cinq au plus, durée en mois ; la fin est comptée depuis la date écrite au procès-verbal.
create function dao_private.lot_reception_warranties(p_input jsonb, p_from date) returns jsonb
language plpgsql immutable security definer set search_path='' as $$
declare w jsonb; v_out jsonb := '[]'::jsonb; v_label text; v_months int;
begin
  if p_input is null or p_input = 'null'::jsonb then return v_out; end if;
  if jsonb_typeof(p_input) <> 'array' or jsonb_array_length(p_input) > 5 then raise exception using errcode='22023', message='invalid warranties'; end if;
  for w in select value from jsonb_array_elements(p_input) loop
    if jsonb_typeof(w) <> 'object' or exists (select 1 from jsonb_object_keys(w) k where k not in ('label','months'))
       or coalesce(w->>'months', '') !~ '^[1-9][0-9]{0,2}$' then raise exception using errcode='22023', message='invalid warranties'; end if;
    v_label := btrim(regexp_replace(coalesce(w->>'label', ''), '\s+', ' ', 'g')); v_months := (w->>'months')::int;
    if length(v_label) not between 3 and 120 or v_months > 240 then raise exception using errcode='22023', message='invalid warranties'; end if;
    v_out := v_out || jsonb_build_object('label', v_label, 'months', v_months, 'endsOn', (p_from + make_interval(months => v_months))::date);
  end loop;
  return v_out;
end; $$;

create function dao_private.lot_reception_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_keys text[]; v_hash text; prior dao_private.lot_reception_receipts; v_item uuid; v_project uuid; v_party text;
  v_current public.lot_receptions; v_json jsonb; v_reason text; v_notes text; v_on date; v_reserves jsonb; v_content jsonb; v_new uuid; v_doc uuid; v_other uuid; v_closure jsonb;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  v_keys := case p_action when 'prepare' then array['awardItemId','receivedOn','warranties','notes'] when 'confirm' then array['receptionId']
    when 'dispute' then array['receptionId','reason'] when 'withdraw' then array['receptionId','reason'] when 'attach' then array['receptionId','documentId']
    when 'set_rule' then array['projectId','rule']
    when 'close' then array['projectId','reason'] when 'reopen' then array['projectId','reason'] end;
  if v_keys is null or p_input is null or jsonb_typeof(p_input) <> 'object' or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$'
     or exists (select 1 from jsonb_object_keys(p_input) k where k <> all(v_keys)) then
    raise exception using errcode='22023', message='invalid reception command'; end if;
  v_hash := encode(sha256(convert_to(p_action || ':' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':lot-reception:' || p_idempotency_key, 0));
  select * into prior from dao_private.lot_reception_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    return dao_private.lot_receptions_v1(prior.project_id);
  end if;
  v_reason := nullif(btrim(regexp_replace(coalesce(p_input->>'reason', ''), '\s+', ' ', 'g')), '');
  if (v_reason is not null and length(v_reason) not between 5 and 2000) or (v_reason is null and p_action in ('dispute','reopen')) then
    raise exception using errcode='22023', message='reason must be 5 to 2000 characters'; end if;
  begin
    v_doc := (p_input->>'documentId')::uuid;
    if p_action in ('set_rule','close','reopen') then v_project := (p_input->>'projectId')::uuid;
    elsif p_action = 'prepare' then v_item := (p_input->>'awardItemId')::uuid;
    else select r.award_item_id into v_item from public.lot_receptions r where r.id = (p_input->>'receptionId')::uuid; end if;
  exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;

  if p_action = 'set_rule' then
    perform 1 from public.projects where id = v_project for update;
    if v_project is null or not found then raise exception using errcode='P0002', message='project not found'; end if;
    if not dao_private.owner(v_project) then raise exception using errcode='42501', message='project client required'; end if;
    if coalesce(p_input->>'rule', '') not in ('none','agreement','signed') then raise exception using errcode='22023', message='invalid reception rule'; end if;
    if not exists (select 1 from public.projects where id = v_project and status <> 'archived') then
      raise exception using errcode='23514', message='project is archived', hint='reception_award_closed'; end if;
    if dao_private.project_reception_rule(v_project) <> p_input->>'rule' then
      insert into public.project_reception_rules(project_id, actor_id, rule) values (v_project, actor, p_input->>'rule'); end if;
  elsif p_action in ('close','reopen') then
    -- Clôture : décision du Client seul. Elle ne ferme ni les réserves, ni les versements, ni les garanties.
    perform 1 from public.projects where id = v_project for update;
    if v_project is null or not found then raise exception using errcode='P0002', message='project not found'; end if;
    if not dao_private.owner(v_project) then raise exception using errcode='42501', message='project client required'; end if;
    v_closure := dao_private.project_closure_json(v_project, actor, false);
    if not (v_closure->>(case p_action when 'close' then 'canClose' else 'canReopen' end))::boolean then
      raise exception using errcode='23514', message='project closure changed', hint='closure_state'; end if;
    -- Un procès-verbal demandé par le Client est obligatoire ; le reste peut être laissé ouvert avec une explication.
    if p_action = 'close' and (v_closure->'remaining'->>'withoutReception')::int > 0 then
      raise exception using errcode='23514', message='reception report is required', hint='closure_reception'; end if;
    if p_action = 'close' and v_reason is null and exists (select 1 from jsonb_each_text(v_closure->'remaining') x where x.key not in ('lots','unknownBalance') and x.value::bigint > 0) then
      raise exception using errcode='23514', message='project still has open items', hint='closure_remaining'; end if;
    insert into public.project_closure_events(project_id, actor_id, event_type, reason, remaining)
      values (v_project, actor, case p_action when 'close' then 'closed' else 'reopened' end, v_reason, v_closure->'remaining');
    update public.projects set project_stage = case p_action when 'close' then 'completed' else 'in_progress' end where id = v_project;
    insert into public.audit_events(actor_id, action, entity_type, entity_id, metadata)
      values (actor, 'project_' || case p_action when 'close' then 'closed' else 'reopened' end, 'project', v_project, jsonb_build_object('remaining', v_closure->'remaining'));
  else
    -- Le lot attribué sérialise ses réserves, ses versements et sa réception.
    perform 1 from public.award_items where id = v_item for update;
    if v_item is null or not found then raise exception using errcode='P0002', message='reception not found'; end if;
    v_party := dao_private.lot_payment_party(v_item);
    if v_party is null then raise exception using errcode='42501', message='awarded lot party required'; end if;
    if not dao_private.lot_reception_open(v_item) then
      raise exception using errcode='23514', message='award is closed', hint='reception_award_closed'; end if;
    select ai.project_id into v_project from public.award_items ai where ai.id = v_item;
    v_current := dao_private.lot_reception_current(v_item);
    if p_action <> 'prepare' and v_current.id is distinct from (p_input->>'receptionId')::uuid then
      raise exception using errcode='23514', message='reception changed', hint='reception_state'; end if;
    if v_current.id is not null then v_json := dao_private.lot_reception_json(v_current, v_party, true); end if;

    if p_action = 'prepare' then
      if v_current.id is null and dao_private.project_reception_rule(v_project) = 'none' then
        raise exception using errcode='23514', message='reception report is not requested', hint='reception_not_requested'; end if;
      if v_current.id is not null and not (v_json->>'canEdit')::boolean then
        raise exception using errcode='23514', message='reception changed', hint='reception_state'; end if;
      if coalesce(p_input->>'receivedOn', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception using errcode='22023', message='invalid reception date', hint='reception_date'; end if;
      begin v_on := (p_input->>'receivedOn')::date;
      exception when datetime_field_overflow or invalid_datetime_format then raise exception using errcode='22023', message='invalid reception date', hint='reception_date'; end;
      if v_on > (clock_timestamp() at time zone 'Africa/Tunis')::date or v_on < date '2000-01-01' then
        raise exception using errcode='22023', message='invalid reception date', hint='reception_date'; end if;
      v_notes := nullif(btrim(coalesce(p_input->>'notes', '')), '');
      if length(v_notes) > 4000 then raise exception using errcode='22023', message='notes too long'; end if;
      v_reserves := dao_private.lot_open_reserves(v_item);
      select jsonb_build_object('schema', 'dao-lot-reception-v1', 'projectTitle', dao_private.work_contract_project_title(ai.project_id),
          'lotTitle', (select v.title from public.project_request_versions v where v.request_id = ai.request_id order by v.version_no desc limit 1),
          'clientName', (select pr.display_name from public.profiles pr where pr.user_id = p.client_id limit 1), 'contractorName', cp.business_name,
          'receivedOn', v_on, 'outcome', case when jsonb_array_length(v_reserves) > 0 then 'with_reserves' else 'without_reserves' end, 'reserves', v_reserves,
          'warranties', dao_private.lot_reception_warranties(p_input->'warranties', v_on), 'notes', v_notes, 'currency', 'TND',
          'money', (select jsonb_build_object('revisedMillimes', m->>'revisedMillimes', 'confirmedMillimes', m->>'confirmedMillimes', 'balanceMillimes', m->>'balanceMillimes')
            from (select dao_private.lot_money_summary(ai.id) m) s))
        into v_content
        from public.award_items ai join public.projects p on p.id = ai.project_id join public.contractor_profiles cp on cp.id = ai.contractor_id where ai.id = v_item;
      if v_current.id is not null then
        insert into public.lot_reception_events(reception_id, actor_id, actor_role, event_type) values (v_current.id, actor, v_party, 'replaced'); end if;
      v_new := gen_random_uuid();
      insert into public.lot_receptions(id, project_id, award_item_id, prepared_by, reference, content, content_hash)
        values (v_new, v_project, v_item, actor, 'PV-' || upper(left(replace(gen_random_uuid()::text, '-', ''), 8)), v_content, encode(sha256(convert_to(v_content::text, 'UTF8')), 'hex'));
      insert into public.lot_reception_events(reception_id, actor_id, actor_role, event_type) values (v_new, actor, v_party, 'prepared');
    elsif p_action = 'attach' then
      if not (v_json->>'canAttach')::boolean then raise exception using errcode='23514', message='reception changed', hint='reception_state'; end if;
      if not exists (select 1 from public.documents d where d.id = v_doc and d.project_id = v_project and d.owner_id = actor and d.status = 'approved' and d.share_scope = 'owner_only')
         or exists (select 1 from public.lot_reception_events e where e.document_id = v_doc) then
        raise exception using errcode='42501', message='document is not authorized'; end if;
      insert into public.lot_reception_events(reception_id, actor_id, actor_role, event_type, document_id) values (v_current.id, actor, v_party, 'attached', v_doc);
      select case v_party when 'client' then cp.user_id else p.client_id end into v_other
        from public.award_items ai join public.projects p on p.id = ai.project_id join public.contractor_profiles cp on cp.id = ai.contractor_id where ai.id = v_item;
      insert into public.document_grants(document_id, user_id) values (v_doc, v_other) on conflict (document_id, user_id) do update set revoked_at = null;
    else
      if not (v_json->>(case p_action when 'confirm' then 'canConfirm' when 'dispute' then 'canDispute' else 'canWithdraw' end))::boolean then
        if p_action = 'confirm' and (v_json->>'outdated')::boolean and v_json->>'preparedBy' <> v_party then
          raise exception using errcode='23514', message='new reserves are missing', hint='reception_reserves_changed'; end if;
        if p_action in ('confirm','dispute') and v_json->>'state' = 'to_confirm' then
          raise exception using errcode='42501', message='other party must answer', hint='reception_other_party'; end if;
        raise exception using errcode='23514', message='reception changed', hint='reception_state'; end if;
      insert into public.lot_reception_events(reception_id, actor_id, actor_role, event_type, reason)
        values (v_current.id, actor, v_party, case p_action when 'confirm' then 'confirmed' when 'dispute' then 'disputed' else 'withdrawn' end, v_reason);
    end if;
  end if;
  insert into dao_private.lot_reception_receipts(actor_id, idempotency_key, payload_sha256, project_id) values (actor, p_idempotency_key, v_hash, v_project);
  return dao_private.lot_receptions_v1(v_project);
end; $$;

-- Exemplaire signé : l'Artisan retenu sur offre n'est pas toujours membre du chantier, son lot suffit (même règle que #900).
-- Le document naît privé et en quarantaine ; seul le serveur contrôle sa taille et son vrai type.
create function dao_private.lot_reception_document_v1(p_reception_id uuid, p_original_name text, p_mime_type text, p_size_bytes bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); r public.lot_receptions; v_party text; v_name text; v_path text; v_id uuid;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  select * into r from public.lot_receptions where id = p_reception_id;
  if r.id is null then raise exception using errcode='P0002', message='reception not found'; end if;
  v_party := dao_private.lot_payment_party(r.award_item_id);
  if v_party is null then raise exception using errcode='42501', message='awarded lot party required'; end if;
  if not (dao_private.lot_reception_json(r, v_party, dao_private.lot_reception_open(r.award_item_id))->>'canAttach')::boolean then
    raise exception using errcode='23514', message='reception changed', hint='reception_state'; end if;
  v_name := btrim(coalesce(p_original_name, ''));
  if length(v_name) not between 1 and 255 or p_mime_type is null or p_mime_type not in ('application/pdf','image/jpeg','image/png','image/webp')
     or p_size_bytes is null or p_size_bytes not between 1 and 20971520 then
    raise exception using errcode='22023', message='invalid reception document', hint='reception_file'; end if;
  v_path := 'project/' || r.project_id::text || '/' || gen_random_uuid()::text || '-pv.'
    || case p_mime_type when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end;
  insert into public.documents(project_id, owner_id, object_path, original_name, mime_type, size_bytes)
    values (r.project_id, actor, v_path, v_name, p_mime_type, p_size_bytes) returning id into v_id;
  return jsonb_build_object('documentId', v_id, 'path', v_path);
end; $$;

create function dao_private.lot_reception_document_check_v1(p_reception_id uuid, p_document_id uuid, p_actor uuid, p_step text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.lot_receptions; v_party text; d public.documents;
begin
  if p_step is null or p_step not in ('read','approve') then raise exception using errcode='22023', message='invalid check step'; end if;
  if p_actor is null or not dao_private.account_active(p_actor) then raise exception using errcode='42501', message='active authentication required'; end if;
  select * into r from public.lot_receptions where id = p_reception_id;
  if r.id is null then raise exception using errcode='P0002', message='reception not found'; end if;
  select case when p.client_id = p_actor then 'client' when cp.user_id = p_actor then 'contractor' end into v_party
    from public.award_items ai join public.projects p on p.id = ai.project_id join public.contractor_profiles cp on cp.id = ai.contractor_id where ai.id = r.award_item_id;
  select * into d from public.documents where id = p_document_id for update;
  if v_party is null or d.id is null or d.owner_id <> p_actor or d.project_id <> r.project_id or d.share_scope <> 'owner_only'
     or exists (select 1 from public.document_revisions x where x.document_id = d.id) then
    raise exception using errcode='42501', message='document is not authorized'; end if;
  if p_step = 'approve' and d.status = 'quarantined' then
    if not (dao_private.lot_reception_json(r, v_party, dao_private.lot_reception_open(r.award_item_id))->>'canAttach')::boolean then
      raise exception using errcode='23514', message='reception changed', hint='reception_state'; end if;
    update public.documents set status = 'approved' where id = d.id returning * into d;
    insert into public.audit_events(actor_id, action, entity_type, entity_id, metadata)
      values (p_actor, 'lot_reception_file_checked', 'document', d.id, jsonb_build_object('project_id', d.project_id, 'reception_id', r.id, 'automatic', true));
  end if;
  return jsonb_build_object('status', d.status, 'path', d.object_path, 'mime', d.mime_type, 'size', d.size_bytes);
end; $$;

-- Prévenir l'autre partie : procès-verbal à lire, puis réponse.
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
  -- Résultat d'une offre : condition de 20261024080000, perdue lors d'un remplacement ultérieur de cette fonction.
  if n.kind='bid_result' then return workspace='contractor' and exists(
    select 1 from public.bid_item_results r join public.bid_items bi on bi.id=r.bid_item_id
      join public.contractor_profiles cp on cp.id=bi.contractor_id
      where bi.id=dao_private.notification_uuid(n.payload->>'bid_item_id') and bi.project_id=pid and cp.user_id=auth.uid()
        and r.id::text=n.payload->>'result_id' and r.status=n.payload->>'result'); end if;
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
  elsif n.kind in ('reception_to_answer','reception_answered') then return workspace in ('client','contractor') and exists(
    select 1 from public.lot_reception_events e join public.lot_receptions r on r.id=e.reception_id
      where e.id=dao_private.notification_uuid(n.payload->>'event_id') and r.project_id=pid and e.actor_role<>workspace
        and dao_private.lot_payment_party(r.award_item_id)=workspace
        and (n.kind='reception_answered' or dao_private.lot_reception_state(r.id) not in ('withdrawn','replaced')));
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

create function dao_private.lot_reception_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_kind text := case new.event_type when 'prepared' then 'reception_to_answer' when 'confirmed' then 'reception_answered' when 'disputed' then 'reception_answered' end;
  v_project uuid; v_to uuid;
begin
  if v_kind is null then return new; end if;
  select r.project_id, case new.actor_role when 'client' then cp.user_id else p.client_id end into v_project, v_to
    from public.lot_receptions r join public.award_items ai on ai.id = r.award_item_id join public.projects p on p.id = r.project_id
    join public.contractor_profiles cp on cp.id = ai.contractor_id where r.id = new.reception_id;
  perform dao_private.emit_internal_notification(v_to, v_kind, v_kind || ':' || new.id,
    jsonb_build_object('project_id', v_project, 'event_id', new.id, 'workspace', case when new.actor_role = 'client' then 'contractor' else 'client' end));
  return new;
end;
$$;
create trigger lot_reception_notification after insert on public.lot_reception_events
  for each row execute function dao_private.lot_reception_notification();

revoke all on function dao_private.project_reception_rule(uuid), dao_private.lot_reception_done(uuid, text), dao_private.lot_reception_open(uuid), dao_private.lot_reception_state(uuid), dao_private.lot_reception_current(uuid),
  dao_private.lot_open_reserves(uuid), dao_private.lot_reception_json(public.lot_receptions, text, boolean), dao_private.project_closure_remaining(uuid),
  dao_private.project_closure_json(uuid, uuid, boolean), dao_private.lot_receptions_v1(uuid), dao_private.lot_reception_warranties(jsonb, date),
  dao_private.lot_reception_command_v1(text, jsonb, text), dao_private.lot_reception_document_v1(uuid, text, text, bigint),
  dao_private.lot_reception_document_check_v1(uuid, uuid, uuid, text), dao_private.lot_reception_notification() from public, anon, authenticated;
grant execute on function dao_private.lot_receptions_v1(uuid), dao_private.lot_reception_command_v1(text, jsonb, text),
  dao_private.lot_reception_document_v1(uuid, text, text, bigint) to authenticated;

create function public.lot_receptions_v1(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.lot_receptions_v1($1); $$;
create function public.lot_reception_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.lot_reception_command_v1($1, $2, $3); $$;
create function public.lot_reception_document_v1(p_reception_id uuid, p_original_name text, p_mime_type text, p_size_bytes bigint) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.lot_reception_document_v1($1, $2, $3, $4); $$;
create function public.lot_reception_document_check_v1(p_reception_id uuid, p_document_id uuid, p_actor uuid, p_step text) returns jsonb
language sql security definer set search_path='' as $$ select dao_private.lot_reception_document_check_v1($1, $2, $3, $4); $$;
revoke all on function public.lot_receptions_v1(uuid), public.lot_reception_command_v1(text, jsonb, text), public.lot_reception_document_v1(uuid, text, text, bigint),
  public.lot_reception_document_check_v1(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.lot_receptions_v1(uuid), public.lot_reception_command_v1(text, jsonb, text), public.lot_reception_document_v1(uuid, text, text, bigint) to authenticated;
grant execute on function public.lot_reception_document_check_v1(uuid, uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
