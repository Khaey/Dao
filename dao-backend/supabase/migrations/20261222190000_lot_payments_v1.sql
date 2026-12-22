-- #850 — Suivi déclaratif des versements d'un lot attribué (du devis au solde).
--
--   * le Client déclare un versement fait HORS de D.A.O. (avance ou règlement), avec un justificatif privé facultatif ;
--   * l'Artisan titulaire (bénéficiaire) confirme l'avoir reçu ou signale un désaccord motivé ;
--   * une déclaration non confirmée se retire ou se corrige : la correction crée une NOUVELLE déclaration liée à
--     l'ancienne ; un versement confirmé ne s'annule qu'avec l'accord des deux parties ;
--   * l'historique du lot est « complet » seulement quand une partie l'atteste et que l'autre le confirme : c'est ce
--     qui sépare un montant versé INCONNU (null) d'un ZÉRO confirmé.
--
-- Seul un versement confirmé compte. Une échéance autorisée (P9-A3), une situation validée (P12) ou une déclaration
-- en attente ne comptent jamais comme versées. Aucun mouvement d'argent, dette, facture, quittance ni effet sur
-- l'attribution, le contrat ou l'échéancier. Aucun montant « exigible » n'est calculé.
-- Écriture et lecture par RPC JWT uniquement ; historique append-only ; un autre Artisan ne voit rien.
begin;

create table public.lot_payments (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  project_id uuid not null references public.projects,
  award_item_id uuid not null references public.award_items,
  declared_by uuid not null references auth.users,
  kind text not null check (kind in ('advance','settlement')),
  amount_millimes bigint not null check (amount_millimes between 1 and 100000000000000),
  paid_on date not null,
  method text not null check (method in ('cash','transfer','cheque','other')),
  note text check (note is null or length(btrim(note)) between 1 and 500),
  -- Rapprochement facultatif avec une échéance convenue : ne change jamais l'état de l'échéance.
  agreement_version_id uuid references public.precontract_agreement_versions,
  installment_no integer check (installment_no is null or installment_no between 1 and 100),
  -- Correction tracée : une déclaration n'est remplacée qu'une seule fois.
  replaces_id uuid unique references public.lot_payments,
  check ((agreement_version_id is null) = (installment_no is null))
);
create index lot_payments_award_item_idx on public.lot_payments(award_item_id, seq);
create index lot_payments_project_idx on public.lot_payments(project_id);
create index lot_payments_agreement_version_idx on public.lot_payments(agreement_version_id) where agreement_version_id is not null;

create table public.lot_payment_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  project_id uuid not null references public.projects,
  award_item_id uuid not null references public.award_items,
  payment_id uuid references public.lot_payments,
  actor_id uuid not null references auth.users,
  actor_role text not null check (actor_role in ('client','contractor')),
  event_type text not null check (event_type in ('declared','confirmed','disputed','withdrawn','replaced',
    'cancel_requested','cancel_refused','cancelled','history_stated','history_confirmed','history_rejected')),
  reason text check (reason is null or length(btrim(reason)) between 5 and 2000),
  check ((event_type like 'history\_%') = (payment_id is null)),
  check (event_type not in ('disputed','cancel_requested','cancel_refused','history_rejected') or reason is not null)
);
create index lot_payment_events_payment_idx on public.lot_payment_events(payment_id, seq) where payment_id is not null;
create index lot_payment_events_award_item_idx on public.lot_payment_events(award_item_id, seq);
create index lot_payment_events_project_idx on public.lot_payment_events(project_id);
-- Un versement ne se déclare, ne se confirme et ne se clôt qu'une fois : garantie indépendante des verrous.
create unique index lot_payment_events_once_uidx on public.lot_payment_events(payment_id, event_type)
  where event_type in ('declared','confirmed','withdrawn','replaced','cancelled');

create table public.lot_payment_documents (
  payment_id uuid not null references public.lot_payments,
  document_id uuid not null references public.documents,
  created_at timestamptz not null default now(),
  added_by uuid not null references auth.users,
  primary key (payment_id, document_id)
);
create index lot_payment_documents_document_idx on public.lot_payment_documents(document_id);

create table dao_private.lot_payment_command_receipts (
  actor_id uuid not null references auth.users, idempotency_key text not null, action text not null,
  payload_sha256 text not null, project_id uuid not null, payment_id uuid, created_at timestamptz not null default now(),
  primary key (actor_id, idempotency_key)
);

create trigger lot_payments_append_only before update or delete on public.lot_payments
  for each row execute function dao_private.append_only();
create trigger lot_payment_events_append_only before update or delete on public.lot_payment_events
  for each row execute function dao_private.append_only();
create trigger lot_payment_documents_append_only before update or delete on public.lot_payment_documents
  for each row execute function dao_private.append_only();

alter table public.lot_payments enable row level security;
alter table public.lot_payment_events enable row level security;
alter table public.lot_payment_documents enable row level security;
revoke all on public.lot_payments, public.lot_payment_events, public.lot_payment_documents from public, anon, authenticated;
revoke all on dao_private.lot_payment_command_receipts from public, anon, authenticated;
grant select, insert on public.lot_payments, public.lot_payment_events, public.lot_payment_documents to service_role;

-- Partie au lot. Contrairement à lot_scope_party, une attribution annulée reste lisible : l'argent déjà versé
-- à un ancien titulaire ne disparaît pas de l'historique.
create function dao_private.lot_payment_party(p_award_item_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select case
    when auth.uid() is null or not dao_private.account_active(auth.uid()) then null
    when dao_private.owner(ai.project_id) then 'client'
    when cp.user_id = auth.uid() then 'contractor'
    else null end
  from public.award_items ai join public.contractor_profiles cp on cp.id = ai.contractor_id
  where ai.id = p_award_item_id;
$$;

create function dao_private.lot_award_active(p_award_item_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.award_items ai
    join public.awards a on a.id = ai.award_id and a.project_id = ai.project_id and a.status <> 'cancelled'
    where ai.id = p_award_item_id and ai.active);
$$;

-- État d'un versement, calculé depuis son historique (aucun statut stocké).
create function dao_private.lot_payment_state(p_payment_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select case
    when bool_or(e.event_type = 'cancelled') then 'cancelled'
    when bool_or(e.event_type = 'replaced') then 'replaced'
    when bool_or(e.event_type = 'withdrawn') then 'withdrawn'
    when bool_or(e.event_type = 'confirmed') then 'confirmed'
    when bool_or(e.event_type = 'disputed') then 'disputed'
    else 'declared' end
  from public.lot_payment_events e where e.payment_id = p_payment_id;
$$;

-- Demande d'annulation d'un versement confirmé encore sans réponse.
create function dao_private.lot_payment_pending_cancel(p_payment_id uuid) returns public.lot_payment_events
language sql stable security definer set search_path='' as $$
  select e.* from public.lot_payment_events e
  where e.payment_id = p_payment_id and e.event_type = 'cancel_requested'
    and not exists (select 1 from public.lot_payment_events d where d.payment_id = e.payment_id and d.seq > e.seq
      and d.event_type in ('cancel_refused','cancelled'))
  order by e.seq desc limit 1;
$$;

-- Historique du lot : unknown (rien d'attesté), stated (attesté par une partie), complete (confirmé par l'autre).
create function dao_private.lot_payment_history(p_award_item_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce((
    select jsonb_build_object('state', case e.event_type when 'history_stated' then 'stated' when 'history_confirmed' then 'complete' else 'unknown' end,
      'role', e.actor_role, 'at', e.created_at, 'reason', e.reason)
    from public.lot_payment_events e where e.award_item_id = p_award_item_id and e.payment_id is null
    order by e.seq desc limit 1), jsonb_build_object('state', 'unknown', 'role', null, 'at', null, 'reason', null));
$$;

-- Valeur indicative des travaux constatés : quantités validées (P12) × prix unitaire du devis attribué.
--   * une ligne du devis est cumulée puis plafonnée à sa quantité prévue : le surplus relève d'un avenant ;
--   * une intervention déjà comptée dans une situation antérieure n'est jamais recomptée ;
--   * une ligne sans prix au devis n'est pas valorisée, elle est seulement signalée.
create function dao_private.lot_validated_works(p_award_item_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  with lines as (
    select s.id situation_id, s.period_start, l.value line,
      nullif(l.value->>'quoteLineId', '')::uuid quote_line_id,
      coalesce((l.value->>'quantityValidatedMilli')::numeric, 0) qty
    from public.award_items ai
    join public.site_work_situations s on s.project_id = ai.project_id and s.contractor_id = ai.contractor_id and s.status = 'validated_technical'
    cross join lateral jsonb_array_elements(s.lines) l
    where ai.id = p_award_item_id and l.value->>'awardItemId' = p_award_item_id::text
  ), checked as (
    select x.*, exists (
      select 1 from lines y
      cross join lateral jsonb_array_elements_text(coalesce(y.line->'sourceEventIds', '[]'::jsonb)) ys
      join lateral jsonb_array_elements_text(coalesce(x.line->'sourceEventIds', '[]'::jsonb)) xs on xs = ys
      where (y.period_start, y.situation_id) < (x.period_start, x.situation_id)) duplicated
    from lines x
  ), per_line as (
    select q.id, sum(c.qty) qty, q.quantity_milli, q.unit_price_millimes
    from checked c join public.award_items ai on ai.id = p_award_item_id
    join public.bid_quote_lines q on q.id = c.quote_line_id and q.bid_item_id = ai.bid_item_id
    where not c.duplicated group by q.id, q.quantity_milli, q.unit_price_millimes
  )
  select jsonb_build_object(
    'situations', (select count(distinct situation_id) from lines),
    'valuedMillimes', case when exists (select 1 from per_line)
      then (select sum(floor((least(qty, quantity_milli) * unit_price_millimes + 500) / 1000))::bigint::text from per_line) end,
    'unpricedLines', (select count(*) from checked c where not c.duplicated and c.qty > 0 and not exists (select 1 from per_line p where p.id = c.quote_line_id)),
    'duplicatedLines', (select count(*) from checked where duplicated),
    'overQuantityLines', (select count(*) from per_line where qty > quantity_milli),
    'indicative', true);
$$;

-- Rapprochement d'un lot : devis attribué + avenants acceptés = engagement révisé ; versé confirmé ; solde.
-- paidMillimes et balanceMillimes restent null tant que l'historique n'est pas complet ; maxBalanceMillimes est
-- alors le plus grand solde possible au vu des versements déjà confirmés.
create function dao_private.lot_money_summary(p_award_item_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  with item as (
    select ai.id, ai.agreed_millimes from public.award_items ai where ai.id = p_award_item_id
  ), changes as (
    select coalesce(sum(case when e.effect = 'moins_value' then -e.amount_millimes else e.amount_millimes end), 0)::bigint net, count(*) n
    from public.lot_scope_changes c
    join public.lot_scope_change_price_events e on e.scope_change_id = c.id and e.event_type = 'accepted'
    where c.award_item_id = p_award_item_id and c.state = 'accepted'
  ), pay as (
    select p.kind, p.amount_millimes, dao_private.lot_payment_state(p.id) state from public.lot_payments p where p.award_item_id = p_award_item_id
  ), sums as (
    select coalesce(sum(amount_millimes) filter (where state = 'confirmed'), 0)::bigint confirmed,
      coalesce(sum(amount_millimes) filter (where state = 'confirmed' and kind = 'advance'), 0)::bigint advances,
      coalesce(sum(amount_millimes) filter (where state = 'declared'), 0)::bigint pending,
      coalesce(sum(amount_millimes) filter (where state = 'disputed'), 0)::bigint disputed,
      count(*) filter (where state = 'confirmed') confirmed_n, count(*) filter (where state = 'declared') pending_n,
      count(*) filter (where state = 'disputed') disputed_n
    from pay
  ), history as (select dao_private.lot_payment_history(p_award_item_id) h)
  select jsonb_build_object(
    'agreedMillimes', i.agreed_millimes::text, 'netChangesMillimes', c.net::text, 'acceptedChanges', c.n,
    'revisedMillimes', (i.agreed_millimes + c.net)::text,
    'confirmedMillimes', s.confirmed::text, 'confirmedCount', s.confirmed_n,
    'advanceMillimes', s.advances::text, 'settlementMillimes', (s.confirmed - s.advances)::text,
    'pendingMillimes', s.pending::text, 'pendingCount', s.pending_n,
    'disputedMillimes', s.disputed::text, 'disputedCount', s.disputed_n,
    'history', h.h,
    'paidMillimes', case when h.h->>'state' = 'complete' then s.confirmed::text end,
    'balanceMillimes', case when h.h->>'state' = 'complete' then (i.agreed_millimes + c.net - s.confirmed)::text end,
    'maxBalanceMillimes', (i.agreed_millimes + c.net - s.confirmed)::text,
    'works', dao_private.lot_validated_works(p_award_item_id))
  from item i cross join changes c cross join sums s cross join history h;
$$;

create function dao_private.lot_payment_json(p_payment public.lot_payments, p_party text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_state text := dao_private.lot_payment_state(p_payment.id); v_cancel public.lot_payment_events;
begin
  v_cancel := dao_private.lot_payment_pending_cancel(p_payment.id);
  return jsonb_build_object('id', p_payment.id, 'state', v_state, 'kind', p_payment.kind, 'amountMillimes', p_payment.amount_millimes::text,
    'paidOn', p_payment.paid_on, 'method', p_payment.method, 'note', p_payment.note, 'declaredAt', p_payment.created_at,
    'installmentNo', p_payment.installment_no, 'replacesId', p_payment.replaces_id,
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

-- Échéances convenues d'une attribution, pour le rapprochement ; mêmes parties que le suivi P9-A3.
create function dao_private.lot_payment_installments(p_award_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('no', i.no, 'label', i.entry->>'label', 'dueDate', i.entry->>'due_date',
      'amountMillimes', i.entry->>'amount_millimes', 'status', coalesce(e.event_type, 'pending')) order by i.no), '[]'::jsonb)
  from public.precontract_agreements ag
  cross join lateral dao_private.precontract_latest_agreed_version(ag.id) v
  cross join lateral jsonb_array_elements(coalesce(v.content#>'{terms,installments}', '[]'::jsonb)) with ordinality i(entry, no)
  left join lateral (select ev.event_type from public.precontract_installment_events ev
    where ev.agreement_version_id = v.id and ev.installment_no = i.no order by ev.created_at desc, ev.event_seq desc limit 1) e on true
  where ag.award_id = p_award_id and v.id is not null;
$$;

create function dao_private.lot_payments_snapshot_v1(p_project_id uuid) returns jsonb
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

create function dao_private.lot_payment_attach(p_payment public.lot_payments, p_document_ids jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare v_ids uuid[]; v_n integer; v_recipient uuid;
begin
  if p_document_ids is null or p_document_ids = 'null'::jsonb then return; end if;
  if jsonb_typeof(p_document_ids) <> 'array' or jsonb_array_length(p_document_ids) > 5 then
    raise exception using errcode='22023', message='invalid evidence documents'; end if;
  select coalesce(array_agg(distinct x::uuid), '{}') into v_ids from jsonb_array_elements_text(p_document_ids) x;
  if cardinality(v_ids) = 0 then return; end if;
  select count(*) into v_n from public.documents d
    where d.id = any(v_ids) and d.project_id = p_payment.project_id and d.owner_id = auth.uid() and d.status <> 'rejected';
  if v_n <> cardinality(v_ids) then raise exception using errcode='42501', message='evidence document is not authorized'; end if;
  insert into public.lot_payment_documents(payment_id, document_id, added_by)
    select p_payment.id, x, auth.uid() from unnest(v_ids) x on conflict do nothing;
  if (select count(*) from public.lot_payment_documents where payment_id = p_payment.id) > 10 then
    raise exception using errcode='22023', message='too many evidence documents'; end if;
  -- Le justificatif reste privé : seul le titulaire du lot reçoit un accès, effectif après le contrôle du fichier.
  select cp.user_id into v_recipient from public.award_items ai join public.contractor_profiles cp on cp.id = ai.contractor_id
    where ai.id = p_payment.award_item_id;
  insert into public.document_grants(document_id, user_id) select x, v_recipient from unnest(v_ids) x
    on conflict (document_id, user_id) do update set revoked_at = null;
end; $$;

create function dao_private.lot_payment_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_hash text; prior dao_private.lot_payment_command_receipts; v_keys text[]; v_reason text;
  v_payment public.lot_payments; v_new public.lot_payments; v_item public.award_items; v_party text; v_state text;
  v_cancel public.lot_payment_events; v_history jsonb; v_amount bigint; v_paid_on date; v_note text; v_version uuid; v_no integer;
  v_all boolean := false; v_result_id uuid;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  v_keys := case p_action
    when 'declare' then array['awardItemId','kind','amountMillimes','paidOn','method','note','installmentNo','documentIds','historyComplete']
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
    insert into public.lot_payments(project_id, award_item_id, declared_by, kind, amount_millimes, paid_on, method, note, agreement_version_id, installment_no, replaces_id)
      values (v_item.project_id, v_item.id, actor, p_input->>'kind', v_amount, v_paid_on, p_input->>'method', v_note, v_version, v_no, v_payment.id) returning * into v_new;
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

revoke all on function dao_private.lot_payment_party(uuid), dao_private.lot_award_active(uuid), dao_private.lot_payment_state(uuid),
  dao_private.lot_payment_pending_cancel(uuid), dao_private.lot_payment_history(uuid), dao_private.lot_validated_works(uuid),
  dao_private.lot_money_summary(uuid), dao_private.lot_payment_json(public.lot_payments, text), dao_private.lot_payment_installments(uuid),
  dao_private.lot_payment_attach(public.lot_payments, jsonb), dao_private.lot_payments_snapshot_v1(uuid),
  dao_private.lot_payment_command_v1(text, jsonb, text) from public, anon, authenticated;
grant execute on function dao_private.lot_payments_snapshot_v1(uuid), dao_private.lot_payment_command_v1(text, jsonb, text) to authenticated, service_role;

create function public.lot_payments_snapshot_v1(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.lot_payments_snapshot_v1($1); $$;
create function public.lot_payment_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.lot_payment_command_v1($1, $2, $3); $$;
revoke all on function public.lot_payments_snapshot_v1(uuid), public.lot_payment_command_v1(text, jsonb, text) from public, anon;
grant execute on function public.lot_payments_snapshot_v1(uuid), public.lot_payment_command_v1(text, jsonb, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
