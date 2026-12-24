-- #880 — Demande de paiement d'un lot attribué, réglée par virement direct HORS de D.A.O.
--
--   * l'Artisan titulaire demande un montant avec son RIB ; D.A.O. crée une référence de virement ;
--   * le Client vire l'argent depuis sa banque, puis déclare le versement (#850) lié à la demande, ou refuse avec un motif ;
--   * l'Artisan confirme la réception par le circuit #850 : seul un versement confirmé compte.
--
-- Une demande n'est ni une facture, ni une dette, ni un montant exigible. Aucun mouvement d'argent ni séquestre.
-- Le RIB n'est lisible en entier que par les deux parties, tant que la demande est en cours ; il est masqué ensuite.
-- Écriture et lecture par RPC JWT uniquement ; historique append-only ; un autre Artisan ne voit rien.
begin;

create function dao_private.valid_tunisian_rib(p_rib text) returns boolean
language sql immutable set search_path='' as $$ select coalesce(p_rib ~ '^[0-9]{20}$' and p_rib::numeric > 0 and p_rib::numeric % 97 = 0, false); $$;

create table public.lot_payment_requests (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  project_id uuid not null references public.projects,
  award_item_id uuid not null references public.award_items,
  requested_by uuid not null references auth.users,
  reference text not null unique check (reference ~ '^DAO-[0-9A-F]{8}$'),
  kind text not null check (kind in ('advance','settlement')),
  label text not null check (length(btrim(label)) between 3 and 200),
  amount_millimes bigint not null check (amount_millimes between 1 and 100000000000000),
  account_holder text not null check (length(btrim(account_holder)) between 2 and 120),
  rib text not null check (dao_private.valid_tunisian_rib(rib)),
  agreement_version_id uuid references public.precontract_agreement_versions,
  installment_no integer check (installment_no is null or installment_no between 1 and 100),
  check ((agreement_version_id is null) = (installment_no is null))
);
create index lot_payment_requests_award_item_idx on public.lot_payment_requests(award_item_id, seq);
create index lot_payment_requests_project_idx on public.lot_payment_requests(project_id);
create index lot_payment_requests_requester_idx on public.lot_payment_requests(requested_by, seq);
create index lot_payment_requests_agreement_idx on public.lot_payment_requests(agreement_version_id, installment_no) where agreement_version_id is not null;

create table public.lot_payment_request_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  project_id uuid not null references public.projects,
  award_item_id uuid not null references public.award_items,
  request_id uuid not null references public.lot_payment_requests,
  actor_id uuid not null references auth.users,
  actor_role text not null check (actor_role in ('client','contractor')),
  event_type text not null check (event_type in ('requested','refused','withdrawn')),
  reason text check (reason is null or length(btrim(reason)) between 5 and 2000),
  check (event_type <> 'refused' or reason is not null),
  check ((event_type = 'refused') = (actor_role = 'client'))
);
create index lot_payment_request_events_award_item_idx on public.lot_payment_request_events(award_item_id);
create index lot_payment_request_events_project_idx on public.lot_payment_request_events(project_id);
-- Une demande s'ouvre et se ferme une seule fois : garantie indépendante des verrous.
create unique index lot_payment_request_events_open_uidx on public.lot_payment_request_events(request_id) where event_type = 'requested';
create unique index lot_payment_request_events_closed_uidx on public.lot_payment_request_events(request_id) where event_type <> 'requested';

alter table public.lot_payments add column request_id uuid references public.lot_payment_requests;
create index lot_payments_request_idx on public.lot_payments(request_id) where request_id is not null;

create trigger lot_payment_requests_append_only before update or delete on public.lot_payment_requests
  for each row execute function dao_private.append_only();
create trigger lot_payment_request_events_append_only before update or delete on public.lot_payment_request_events
  for each row execute function dao_private.append_only();
alter table public.lot_payment_requests enable row level security;
alter table public.lot_payment_request_events enable row level security;
revoke all on public.lot_payment_requests, public.lot_payment_request_events from public, anon, authenticated;
grant select, insert on public.lot_payment_requests, public.lot_payment_request_events to service_role;

-- État calculé depuis l'historique et les versements liés (aucun statut stocké) : l'annulation d'un versement
-- confirmé rouvre donc la demande d'elle-même. paying = un versement déclaré ou contesté attend une réponse.
create function dao_private.lot_payment_request_state(p_request_id uuid) returns text
language sql stable security definer set search_path='' as $$
  with pay as (
    select p.amount_millimes, dao_private.lot_payment_state(p.id) state from public.lot_payments p where p.request_id = p_request_id
  ), sums as (
    select coalesce(sum(amount_millimes) filter (where state = 'confirmed'), 0) confirmed, coalesce(bool_or(state in ('declared','disputed')), false) pending from pay
  )
  select case
    when e.event_type is not null then e.event_type
    when s.confirmed >= q.amount_millimes then 'settled'
    when s.pending then 'paying'
    when s.confirmed > 0 then 'partial'
    else 'open' end
  from public.lot_payment_requests q cross join sums s
  left join public.lot_payment_request_events e on e.request_id = q.id and e.event_type <> 'requested'
  where q.id = p_request_id;
$$;

-- Montant encore demandable : engagement révisé − versements confirmés − déclarés hors demande − reste des demandes en cours.
create function dao_private.lot_payment_requestable(p_award_item_id uuid) returns bigint
language sql stable security definer set search_path='' as $$
  select ((dao_private.lot_money_summary(p_award_item_id)->>'maxBalanceMillimes')::bigint
    - coalesce((select sum(p.amount_millimes) from public.lot_payments p
        where p.award_item_id = p_award_item_id and p.request_id is null and dao_private.lot_payment_state(p.id) = 'declared'), 0)
    - coalesce((select sum(greatest(q.amount_millimes - coalesce((select sum(p.amount_millimes) from public.lot_payments p
          where p.request_id = q.id and dao_private.lot_payment_state(p.id) = 'confirmed'), 0), 0))
        from public.lot_payment_requests q
        where q.award_item_id = p_award_item_id and dao_private.lot_payment_request_state(q.id) in ('open','partial','paying')), 0))::bigint;
$$;

-- Repère pour le Client, sans effet sur le paiement : dernier contrôle technique terminé par le Client et aucune réserve ouverte.
create function dao_private.lot_validation_json(p_award_item_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('validated', coalesce(i.status = 'technical_check_complete', false) and r.n = 0, 'openReserves', r.n)
  from (select count(*)::int n from public.site_technical_reserves x
      where x.award_item_id = p_award_item_id and x.status not in ('resolved_confirmed','withdrawn')) r
    left join lateral (select x.status from public.site_technical_inspections x
      where x.award_item_id = p_award_item_id and x.status <> 'withdrawn' order by x.created_at desc, x.id desc limit 1) i on true;
$$;

create function dao_private.lot_payment_requests_json(p_award_item_id uuid, p_party text, p_open boolean) returns jsonb
language sql stable security definer set search_path='' as $$
  with rows as (
    select q.*, dao_private.lot_payment_request_state(q.id) state,
      coalesce(m.confirmed, 0) confirmed, coalesce(m.pending, 0) pending,
      lag(q.rib) over (order by q.seq) previous_rib
    from public.lot_payment_requests q
    left join lateral (select sum(p.amount_millimes) filter (where s.state = 'confirmed') confirmed,
        sum(p.amount_millimes) filter (where s.state in ('declared','disputed')) pending
      from public.lot_payments p cross join lateral (select dao_private.lot_payment_state(p.id) state) s where p.request_id = q.id) m on true
    where q.award_item_id = p_award_item_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'reference', r.reference, 'state', r.state, 'kind', r.kind, 'label', r.label,
      'amountMillimes', r.amount_millimes::text, 'confirmedMillimes', r.confirmed::text, 'pendingMillimes', r.pending::text,
      'remainingMillimes', greatest(r.amount_millimes - r.confirmed - r.pending, 0)::text,
      'installmentNo', r.installment_no, 'requestedAt', r.created_at,
      'account', case when p_party is not null then jsonb_build_object('holder', r.account_holder,
        'rib', case when r.state in ('open','partial','paying') then r.rib end, 'ribEnd', right(r.rib, 4)) end,
      'accountChanged', r.previous_rib is not null and r.previous_rib <> r.rib,
      'history', (select jsonb_agg(jsonb_build_object('event', e.event_type, 'role', e.actor_role, 'at', e.created_at, 'reason', e.reason) order by e.seq)
        from public.lot_payment_request_events e where e.request_id = r.id),
      'canPay', p_open and p_party is not distinct from 'client' and r.state in ('open','partial'),
      'canRefuse', p_open and p_party is not distinct from 'client' and r.state in ('open','partial'),
      'canWithdraw', p_open and p_party is not distinct from 'contractor' and r.state in ('open','partial'))
    order by r.seq desc), '[]'::jsonb)
  from rows r;
$$;

-- Fonctions #850 reprises à l'identique, avec le lien facultatif vers une demande.

create or replace function dao_private.lot_payment_json(p_payment public.lot_payments, p_party text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_state text := dao_private.lot_payment_state(p_payment.id); v_cancel public.lot_payment_events;
begin
  v_cancel := dao_private.lot_payment_pending_cancel(p_payment.id);
  return jsonb_build_object('id', p_payment.id, 'state', v_state, 'kind', p_payment.kind, 'amountMillimes', p_payment.amount_millimes::text,
    'paidOn', p_payment.paid_on, 'method', p_payment.method, 'note', p_payment.note, 'declaredAt', p_payment.created_at,
    'installmentNo', p_payment.installment_no, 'replacesId', p_payment.replaces_id, 'requestId', p_payment.request_id,
    'pendingCancel', case when v_state = 'confirmed' and v_cancel.id is not null then jsonb_build_object('role', v_cancel.actor_role, 'reason', v_cancel.reason, 'at', v_cancel.created_at) end,
    'documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.original_name, 'status', d.status) order by x.created_at, d.id)
      from public.lot_payment_documents x join public.documents d on d.id = x.document_id where x.payment_id = p_payment.id), '[]'::jsonb),
    'history', (select jsonb_agg(jsonb_build_object('event', e.event_type, 'role', e.actor_role, 'at', e.created_at, 'reason', e.reason) order by e.seq)
      from public.lot_payment_events e where e.payment_id = p_payment.id),
    'canConfirm', p_party is not distinct from 'contractor' and v_state in ('declared','disputed'),
    'canDispute', p_party is not distinct from 'contractor' and v_state = 'declared',
    'canCorrect', p_party is not distinct from 'client' and v_state in ('declared','disputed'),
    'canWithdraw', p_party is not distinct from 'client' and v_state in ('declared','disputed'),
    'canAttach', p_party is not distinct from 'client' and v_state in ('declared','disputed','confirmed'),
    'canRequestCancel', p_party is not null and v_state = 'confirmed' and v_cancel.id is null,
    'canAnswerCancel', p_party is not null and v_state = 'confirmed' and v_cancel.id is not null and v_cancel.actor_role <> p_party);
end; $$;

create or replace function dao_private.lot_payments_snapshot_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_observer boolean; v_lots jsonb; v_open boolean;
begin
  if auth.uid() is null or p_project_id is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  v_observer := dao_private.manages_project(p_project_id);
  select p.status <> 'archived' into v_open from public.projects p where p.id = p_project_id;
  with items as (
    select ai.id, ai.award_id, ai.request_id, cp.business_name, dao_private.lot_award_active(ai.id) active, dao_private.lot_payment_party(ai.id) party,
      (select v.title from public.project_request_versions v where v.request_id = ai.request_id order by v.version_no desc limit 1) title
    from public.award_items ai join public.contractor_profiles cp on cp.id = ai.contractor_id
    where ai.project_id = p_project_id
      and (dao_private.lot_award_active(ai.id) or exists (select 1 from public.lot_payments p where p.award_item_id = ai.id))
  )
  select jsonb_agg(jsonb_build_object('awardItemId', i.id, 'awardId', i.award_id, 'requestId', i.request_id, 'title', i.title,
      'contractorName', i.business_name, 'active', i.active, 'viewerRole', coalesce(i.party, 'observer'),
      'summary', dao_private.lot_money_summary(i.id),
      'canDeclare', v_open and i.active and i.party is not distinct from 'client',
      'canStateHistory', v_open and i.party is not null and h.h->>'state' = 'unknown',
      'canAnswerHistory', v_open and i.party is not null and h.h->>'state' = 'stated' and h.h->>'role' <> i.party,
      'installments', case when i.party is not null then dao_private.lot_payment_installments(i.award_id) end,
      'validation', dao_private.lot_validation_json(i.id),
      'requests', dao_private.lot_payment_requests_json(i.id, i.party, v_open and i.active),
      'canRequest', v_open and i.active and i.party is not distinct from 'contractor',
      'requestableMillimes', case when i.party is not distinct from 'contractor' then greatest(dao_private.lot_payment_requestable(i.id), 0)::text end,
      'lastAccount', case when i.party is not distinct from 'contractor' then (select jsonb_build_object('holder', q.account_holder, 'rib', q.rib)
        from public.lot_payment_requests q where q.requested_by = auth.uid() order by q.seq desc limit 1) end,
      'payments', coalesce((select jsonb_agg(dao_private.lot_payment_json(p, case when v_open then i.party end) order by p.paid_on desc, p.seq desc)
        from public.lot_payments p where p.award_item_id = i.id), '[]'::jsonb))
    order by i.active desc, i.title, i.id) into v_lots
  from items i cross join lateral (select dao_private.lot_payment_history(i.id) h) h
  where i.party is not null or v_observer;
  if v_lots is null and not v_observer and not dao_private.owner(p_project_id) then
    raise exception using errcode='42501', message='awarded lot party required';
  end if;
  return jsonb_build_object('projectId', p_project_id, 'currency', 'TND', 'declarativeOnly', true, 'moneyMoved', false,
    'debtCreated', false, 'lots', coalesce(v_lots, '[]'::jsonb));
end; $$;

create or replace function dao_private.lot_payment_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_hash text; prior dao_private.lot_payment_command_receipts; v_keys text[]; v_reason text;
  v_payment public.lot_payments; v_new public.lot_payments; v_item public.award_items; v_party text; v_state text;
  v_cancel public.lot_payment_events; v_history jsonb; v_amount bigint; v_paid_on date; v_note text; v_version uuid; v_no integer;
  v_all boolean := false; v_result_id uuid; v_request public.lot_payment_requests;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  v_keys := case p_action
    when 'declare' then array['awardItemId','kind','amountMillimes','paidOn','method','note','installmentNo','documentIds','historyComplete','requestId']
    when 'correct' then array['paymentId','kind','amountMillimes','paidOn','method','note','installmentNo','documentIds','reason']
    when 'attach' then array['paymentId','documentIds']
    when 'confirm' then array['paymentId','historyComplete']
    when 'withdraw' then array['paymentId','reason']
    when 'dispute' then array['paymentId','reason']
    when 'cancel_request' then array['paymentId','reason']
    when 'cancel_refuse' then array['paymentId','reason']
    when 'cancel_accept' then array['paymentId']
    when 'history_state' then array['awardItemId']
    when 'history_confirm' then array['awardItemId']
    when 'history_reject' then array['awardItemId','reason'] end;
  if v_keys is null or p_input is null or jsonb_typeof(p_input) <> 'object'
     or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$' then
    raise exception using errcode='22023', message='invalid payment command';
  end if;
  if exists (select 1 from jsonb_object_keys(p_input) k where k <> all(v_keys)) then
    raise exception using errcode='22023', message='unexpected field'; end if;
  if p_input ? 'historyComplete' then
    if jsonb_typeof(p_input->'historyComplete') <> 'boolean' then raise exception using errcode='22023', message='invalid history flag'; end if;
    v_all := (p_input->>'historyComplete')::boolean;
  end if;

  v_hash := encode(sha256(convert_to(p_action || ':' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':lot-payment:' || p_idempotency_key, 0));
  select * into prior from dao_private.lot_payment_command_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.action <> p_action or prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    -- Rejeu : aucune écriture, lecture à jour avec les droits actuels.
    return dao_private.lot_payments_snapshot_v1(prior.project_id) || jsonb_build_object('paymentId', prior.payment_id, 'replayed', true);
  end if;

  begin
    if v_keys[1] = 'paymentId' then
      select * into v_payment from public.lot_payments where id = (p_input->>'paymentId')::uuid;
      if v_payment.id is null then raise exception using errcode='P0002', message='payment not found'; end if;
    end if;
    select * into v_item from public.award_items where id = coalesce(v_payment.award_item_id, (p_input->>'awardItemId')::uuid);
  exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
  if v_item.id is null then raise exception using errcode='P0002', message='awarded lot not found'; end if;
  -- Même ordre de verrou que les modifications de périmètre : le lot attribué sérialise toutes ses écritures.
  perform 1 from public.award_items where id = v_item.id for update;
  v_party := dao_private.lot_payment_party(v_item.id);
  if v_party is null then raise exception using errcode='42501', message='awarded lot party required'; end if;
  if exists (select 1 from public.projects where id = v_item.project_id and status = 'archived') then
    raise exception using errcode='23514', message='project is archived', hint='payment_archived'; end if;

  v_reason := nullif(btrim(regexp_replace(coalesce(p_input->>'reason', ''), '\s+', ' ', 'g')), '');
  if v_reason is not null and length(v_reason) not between 5 and 2000 then
    raise exception using errcode='22023', message='reason must be 5 to 2000 characters'; end if;
  if v_reason is null and p_action in ('correct','dispute','cancel_request','cancel_refuse','history_reject') then
    raise exception using errcode='22023', message='reason required (5 to 2000 characters)'; end if;

  if v_payment.id is not null then
    v_state := dao_private.lot_payment_state(v_payment.id);
    v_cancel := dao_private.lot_payment_pending_cancel(v_payment.id);
  end if;
  v_history := dao_private.lot_payment_history(v_item.id);

  if p_action in ('declare','correct') then
    -- Le payeur déclare, le bénéficiaire confirme : une partie ne valide jamais sa propre déclaration.
    if v_party <> 'client' then raise exception using errcode='42501', message='only the client declares a payment', hint='payment_client_only'; end if;
    if p_action = 'declare' and not dao_private.lot_award_active(v_item.id) then
      raise exception using errcode='23514', message='award is not active', hint='payment_award_inactive'; end if;
    if p_action = 'correct' and v_state not in ('declared','disputed') then
      raise exception using errcode='23514', message='payment is closed', hint='payment_closed'; end if;
    if coalesce(p_input->>'kind', '') not in ('advance','settlement') or coalesce(p_input->>'method', '') not in ('cash','transfer','cheque','other') then
      raise exception using errcode='22023', message='invalid payment kind or method'; end if;
    if coalesce(jsonb_typeof(p_input->'amountMillimes'), '') not in ('string','number') or coalesce(p_input->>'amountMillimes', '') !~ '^[1-9][0-9]{0,14}$' then
      raise exception using errcode='22023', message='amount must be a positive integer number of millimes'; end if;
    v_amount := (p_input->>'amountMillimes')::bigint;
    if v_amount > 100000000000000 then raise exception using errcode='22023', message='amount too large'; end if;
    if coalesce(p_input->>'paidOn', '') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception using errcode='22023', message='invalid payment date'; end if;
    begin v_paid_on := (p_input->>'paidOn')::date;
    exception when datetime_field_overflow or invalid_datetime_format then raise exception using errcode='22023', message='invalid payment date'; end;
    if v_paid_on < date '2000-01-01' or v_paid_on > (now() at time zone 'Africa/Tunis')::date then
      raise exception using errcode='22023', message='payment date cannot be in the future', hint='payment_future_date'; end if;
    v_note := nullif(btrim(coalesce(p_input->>'note', '')), '');
    if length(v_note) > 500 then raise exception using errcode='22023', message='note too long'; end if;
    if coalesce(jsonb_typeof(p_input->'installmentNo'), 'null') <> 'null' then
      if (p_input->>'installmentNo') !~ '^[1-9][0-9]{0,2}$' then raise exception using errcode='22023', message='invalid installment'; end if;
      v_no := (p_input->>'installmentNo')::integer;
      select v.id into v_version from public.precontract_agreements ag
        cross join lateral dao_private.precontract_latest_agreed_version(ag.id) v
        where ag.award_id = v_item.award_id and jsonb_typeof(v.content#>array['terms','installments',(v_no - 1)::text]) = 'object';
      if v_version is null then raise exception using errcode='22023', message='installment not agreed', hint='payment_installment'; end if;
    end if;
    -- #880 : versement fait en réponse à une demande de paiement du même lot, encore ouverte.
    if p_action = 'declare' and coalesce(jsonb_typeof(p_input->'requestId'), 'null') <> 'null' then
      begin select * into v_request from public.lot_payment_requests where id = (p_input->>'requestId')::uuid and award_item_id = v_item.id;
      exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
      if v_request.id is null then raise exception using errcode='P0002', message='payment request not found'; end if;
      if dao_private.lot_payment_request_state(v_request.id) not in ('open','partial') then
        raise exception using errcode='23514', message='payment request is closed', hint='payment_request_closed'; end if;
      v_version := v_request.agreement_version_id; v_no := v_request.installment_no;
    end if;
    insert into public.lot_payments(project_id, award_item_id, declared_by, kind, amount_millimes, paid_on, method, note, agreement_version_id, installment_no, replaces_id, request_id)
      values (v_item.project_id, v_item.id, actor, p_input->>'kind', v_amount, v_paid_on, p_input->>'method', v_note, v_version, v_no, v_payment.id, coalesce(v_request.id, v_payment.request_id)) returning * into v_new;
    if p_action = 'correct' then
      insert into public.lot_payment_events(project_id, award_item_id, payment_id, actor_id, actor_role, event_type, reason)
        values (v_item.project_id, v_item.id, v_payment.id, actor, v_party, 'replaced', v_reason);
      -- Les justificatifs déjà joints suivent la déclaration corrigée.
      insert into public.lot_payment_documents(payment_id, document_id, added_by)
        select v_new.id, document_id, added_by from public.lot_payment_documents where payment_id = v_payment.id;
    end if;
    insert into public.lot_payment_events(project_id, award_item_id, payment_id, actor_id, actor_role, event_type)
      values (v_item.project_id, v_item.id, v_new.id, actor, v_party, 'declared');
    perform dao_private.lot_payment_attach(v_new, p_input->'documentIds');
    if v_all and v_history->>'state' = 'unknown' then
      insert into public.lot_payment_events(project_id, award_item_id, actor_id, actor_role, event_type)
        values (v_item.project_id, v_item.id, actor, v_party, 'history_stated');
    end if;
    v_result_id := v_new.id;

  elsif p_action = 'attach' then
    if v_party <> 'client' then raise exception using errcode='42501', message='only the client attaches evidence', hint='payment_client_only'; end if;
    if v_state not in ('declared','disputed','confirmed') then raise exception using errcode='23514', message='payment is closed', hint='payment_closed'; end if;
    if coalesce(jsonb_typeof(p_input->'documentIds'), '') <> 'array' or jsonb_array_length(p_input->'documentIds') = 0 then
      raise exception using errcode='22023', message='evidence document required'; end if;
    perform dao_private.lot_payment_attach(v_payment, p_input->'documentIds');
    v_result_id := v_payment.id;

  elsif p_action in ('confirm','dispute') then
    if v_party <> 'contractor' then raise exception using errcode='42501', message='only the beneficiary answers', hint='payment_other_party'; end if;
    if v_state not in ('declared','disputed') or (p_action = 'dispute' and v_state = 'disputed') then
      raise exception using errcode='23514', message='payment is closed', hint='payment_closed'; end if;
    insert into public.lot_payment_events(project_id, award_item_id, payment_id, actor_id, actor_role, event_type, reason)
      values (v_item.project_id, v_item.id, v_payment.id, actor, v_party, case p_action when 'confirm' then 'confirmed' else 'disputed' end, v_reason);
    if v_all then
      if v_history->>'state' is distinct from 'stated' or v_history->>'role' = v_party then
        raise exception using errcode='23514', message='no history statement to confirm', hint='payment_history_closed'; end if;
      insert into public.lot_payment_events(project_id, award_item_id, actor_id, actor_role, event_type)
        values (v_item.project_id, v_item.id, actor, v_party, 'history_confirmed');
    end if;
    v_result_id := v_payment.id;

  elsif p_action = 'withdraw' then
    if v_party <> 'client' then raise exception using errcode='42501', message='only the client withdraws', hint='payment_client_only'; end if;
    if v_state not in ('declared','disputed') then raise exception using errcode='23514', message='payment is closed', hint='payment_closed'; end if;
    insert into public.lot_payment_events(project_id, award_item_id, payment_id, actor_id, actor_role, event_type, reason)
      values (v_item.project_id, v_item.id, v_payment.id, actor, v_party, 'withdrawn', v_reason);
    v_result_id := v_payment.id;

  elsif p_action in ('cancel_request','cancel_accept','cancel_refuse') then
    if v_state <> 'confirmed' or (p_action = 'cancel_request') = (v_cancel.id is not null) then
      raise exception using errcode='23514', message='cancellation is not available', hint='payment_closed'; end if;
    if p_action <> 'cancel_request' and v_cancel.actor_role = v_party then
      raise exception using errcode='42501', message='the other party must answer', hint='payment_other_party'; end if;
    insert into public.lot_payment_events(project_id, award_item_id, payment_id, actor_id, actor_role, event_type, reason)
      values (v_item.project_id, v_item.id, v_payment.id, actor, v_party,
        case p_action when 'cancel_request' then 'cancel_requested' when 'cancel_accept' then 'cancelled' else 'cancel_refused' end, v_reason);
    v_result_id := v_payment.id;

  else
    if p_action = 'history_state' and v_history->>'state' <> 'unknown'
       or p_action <> 'history_state' and v_history->>'state' <> 'stated' then
      raise exception using errcode='23514', message='history statement is closed', hint='payment_history_closed'; end if;
    if p_action <> 'history_state' and v_history->>'role' = v_party then
      raise exception using errcode='42501', message='the other party must answer', hint='payment_other_party'; end if;
    insert into public.lot_payment_events(project_id, award_item_id, actor_id, actor_role, event_type, reason)
      values (v_item.project_id, v_item.id, actor, v_party,
        case p_action when 'history_state' then 'history_stated' when 'history_confirm' then 'history_confirmed' else 'history_rejected' end, v_reason);
  end if;

  insert into dao_private.lot_payment_command_receipts(actor_id, idempotency_key, action, payload_sha256, project_id, payment_id)
    values (actor, p_idempotency_key, p_action, v_hash, v_item.project_id, v_result_id);
  return dao_private.lot_payments_snapshot_v1(v_item.project_id) || jsonb_build_object('paymentId', v_result_id, 'replayed', false);
end; $$;

create function dao_private.lot_payment_request_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_hash text; prior dao_private.lot_payment_command_receipts; v_keys text[]; v_reason text;
  v_request public.lot_payment_requests; v_item public.award_items; v_party text; v_amount bigint; v_label text; v_holder text; v_rib text;
  v_no integer; v_version uuid; v_entry jsonb; v_status text; v_asked bigint;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  v_keys := case p_action
    when 'request' then array['awardItemId','kind','label','amountMillimes','accountHolder','rib','installmentNo']
    when 'request_withdraw' then array['requestId','reason']
    when 'request_refuse' then array['requestId','reason'] end;
  if v_keys is null or p_input is null or jsonb_typeof(p_input) <> 'object'
     or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$' then
    raise exception using errcode='22023', message='invalid payment request command';
  end if;
  if exists (select 1 from jsonb_object_keys(p_input) k where k <> all(v_keys)) then
    raise exception using errcode='22023', message='unexpected field'; end if;

  v_hash := encode(sha256(convert_to(p_action || ':' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':lot-payment:' || p_idempotency_key, 0));
  select * into prior from dao_private.lot_payment_command_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.action <> p_action or prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    return dao_private.lot_payments_snapshot_v1(prior.project_id) || jsonb_build_object('replayed', true);
  end if;

  begin
    if v_keys[1] = 'requestId' then
      select * into v_request from public.lot_payment_requests where id = (p_input->>'requestId')::uuid;
      if v_request.id is null then raise exception using errcode='P0002', message='payment request not found'; end if;
    end if;
    select * into v_item from public.award_items where id = coalesce(v_request.award_item_id, (p_input->>'awardItemId')::uuid);
  exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
  if v_item.id is null then raise exception using errcode='P0002', message='awarded lot not found'; end if;
  -- Même verrou que les versements : le lot attribué sérialise demandes, déclarations et confirmations.
  perform 1 from public.award_items where id = v_item.id for update;
  v_party := dao_private.lot_payment_party(v_item.id);
  if v_party is null then raise exception using errcode='42501', message='awarded lot party required'; end if;
  if exists (select 1 from public.projects where id = v_item.project_id and status = 'archived') then
    raise exception using errcode='23514', message='project is archived', hint='payment_archived'; end if;

  if p_action = 'request' then
    -- Le bénéficiaire demande pour lui-même : le Client ne saisit jamais le RIB de l'Artisan.
    if v_party <> 'contractor' then raise exception using errcode='42501', message='only the lot holder requests a payment', hint='payment_request_contractor_only'; end if;
    if not dao_private.lot_award_active(v_item.id) then
      raise exception using errcode='23514', message='award is not active', hint='payment_award_inactive'; end if;
    if coalesce(p_input->>'kind', '') not in ('advance','settlement') then raise exception using errcode='22023', message='invalid payment kind'; end if;
    v_label := btrim(regexp_replace(coalesce(p_input->>'label', ''), '\s+', ' ', 'g'));
    v_holder := btrim(regexp_replace(coalesce(p_input->>'accountHolder', ''), '\s+', ' ', 'g'));
    if length(v_label) not between 3 and 200 or length(v_holder) not between 2 and 120 then
      raise exception using errcode='22023', message='invalid label or account holder'; end if;
    v_rib := regexp_replace(coalesce(p_input->>'rib', ''), '\s', '', 'g');
    if not dao_private.valid_tunisian_rib(v_rib) then raise exception using errcode='22023', message='invalid RIB', hint='payment_request_rib'; end if;
    if coalesce(jsonb_typeof(p_input->'amountMillimes'), '') not in ('string','number') or coalesce(p_input->>'amountMillimes', '') !~ '^[1-9][0-9]{0,14}$' then
      raise exception using errcode='22023', message='amount must be a positive integer number of millimes'; end if;
    v_amount := (p_input->>'amountMillimes')::bigint;
    if v_amount > dao_private.lot_payment_requestable(v_item.id) then
      raise exception using errcode='23514', message='amount exceeds the committed balance', hint='payment_request_over'; end if;

    if coalesce(jsonb_typeof(p_input->'installmentNo'), 'null') <> 'null' then
      if (p_input->>'installmentNo') !~ '^[1-9][0-9]{0,2}$' then raise exception using errcode='22023', message='invalid installment'; end if;
      v_no := (p_input->>'installmentNo')::integer;
      -- Une échéance peut couvrir plusieurs lots de la même attribution : l'attribution sérialise son cumul.
      perform 1 from public.awards where id = v_item.award_id for update;
      select v.id, v.content#>array['terms','installments',(v_no - 1)::text] into v_version, v_entry
        from public.precontract_agreements ag cross join lateral dao_private.precontract_latest_agreed_version(ag.id) v
        where ag.award_id = v_item.award_id;
      if v_version is null or jsonb_typeof(v_entry) is distinct from 'object' then
        raise exception using errcode='22023', message='installment not agreed', hint='payment_installment'; end if;
      select e.event_type into v_status from public.precontract_installment_events e
        where e.agreement_version_id = v_version and e.installment_no = v_no order by e.created_at desc, e.event_seq desc limit 1;
      if v_status is distinct from 'authorized' then
        raise exception using errcode='23514', message='installment is not authorized', hint='payment_request_installment'; end if;
      select coalesce(sum(q.amount_millimes), 0) into v_asked from public.lot_payment_requests q
        where q.agreement_version_id = v_version and q.installment_no = v_no
          and dao_private.lot_payment_request_state(q.id) not in ('refused','withdrawn');
      if v_entry->>'amount_millimes' is not null and v_asked + v_amount > (v_entry->>'amount_millimes')::bigint then
        raise exception using errcode='23514', message='installment already requested', hint='payment_request_installment_over'; end if;
    end if;

    insert into public.lot_payment_requests(project_id, award_item_id, requested_by, reference, kind, label, amount_millimes, account_holder, rib, agreement_version_id, installment_no)
      values (v_item.project_id, v_item.id, actor, 'DAO-' || upper(left(replace(gen_random_uuid()::text, '-', ''), 8)),
        p_input->>'kind', v_label, v_amount, v_holder, v_rib, case when v_no is not null then v_version end, v_no) returning * into v_request;
  else
    v_reason := nullif(btrim(regexp_replace(coalesce(p_input->>'reason', ''), '\s+', ' ', 'g')), '');
    if v_reason is not null and length(v_reason) not between 5 and 2000 or v_reason is null and p_action = 'request_refuse' then
      raise exception using errcode='22023', message='reason must be 5 to 2000 characters'; end if;
    if v_party <> (case p_action when 'request_refuse' then 'client' else 'contractor' end) then
      raise exception using errcode='42501', message='the other party must answer', hint='payment_other_party'; end if;
    if dao_private.lot_payment_request_state(v_request.id) not in ('open','partial') then
      raise exception using errcode='23514', message='payment request is closed', hint='payment_request_closed'; end if;
  end if;
  insert into public.lot_payment_request_events(project_id, award_item_id, request_id, actor_id, actor_role, event_type, reason)
    values (v_item.project_id, v_item.id, v_request.id, actor, v_party,
      case p_action when 'request' then 'requested' when 'request_refuse' then 'refused' else 'withdrawn' end, v_reason);

  insert into dao_private.lot_payment_command_receipts(actor_id, idempotency_key, action, payload_sha256, project_id)
    values (actor, p_idempotency_key, p_action, v_hash, v_item.project_id);
  return dao_private.lot_payments_snapshot_v1(v_item.project_id) || jsonb_build_object('replayed', false);
end; $$;

revoke all on function dao_private.valid_tunisian_rib(text), dao_private.lot_payment_request_state(uuid), dao_private.lot_payment_requestable(uuid), dao_private.lot_validation_json(uuid),
  dao_private.lot_payment_requests_json(uuid, text, boolean), dao_private.lot_payment_request_command_v1(text, jsonb, text) from public, anon, authenticated;
grant execute on function dao_private.valid_tunisian_rib(text) to service_role;
grant execute on function dao_private.lot_payment_request_command_v1(text, jsonb, text) to authenticated, service_role;

create function public.lot_payment_request_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.lot_payment_request_command_v1($1, $2, $3); $$;
revoke all on function public.lot_payment_request_command_v1(text, jsonb, text) from public, anon;
grant execute on function public.lot_payment_request_command_v1(text, jsonb, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
