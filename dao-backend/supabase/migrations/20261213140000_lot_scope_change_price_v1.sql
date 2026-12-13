-- #619 C7 — Incidence prix des modifications de périmètre (décision d'Ahmed du 10/12/2026, qui complète celle du
-- 07/11/2026 « périmètre seul, sans prix » de #587).
--
-- Une modification de périmètre (en attente ou acceptée) peut recevoir une incidence prix FACULTATIVE :
--   * nature plus-value ou moins-value, montant positif en millimes entiers ;
--   * montant PROPOSÉ par une partie au lot (Client propriétaire ou Artisan titulaire), montant ACCEPTÉ par l'autre
--     partie : deux valeurs distinctes et tracées (le montant accepté est une copie figée de la proposition acceptée) ;
--   * décision du prix SÉPARÉE de la décision du périmètre : refus, retrait et contre-proposition possibles sans
--     toucher au périmètre ; une seule proposition de prix en attente et un seul prix accepté par modification.
--
-- Purement informatif : aucun changement de l'attribution, du montant attribué (`award_items.agreed_millimes`), du
-- contrat, de l'échéancier, d'un paiement ou d'une facture. `lot_scope_changes.price_effect` reste 'none'
-- (= aucun effet automatique). Historique append-only (`lot_scope_change_price_events`), lecture et écriture par RPC
-- JWT uniquement ; un concurrent ne voit rien (mêmes règles d'accès que les modifications de périmètre).
begin;

create table public.lot_scope_change_price_events (
  id uuid primary key default gen_random_uuid(),
  -- Ordre total de l'historique, indépendant de la résolution de l'horloge.
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  scope_change_id uuid not null references public.lot_scope_changes,
  project_id uuid not null,
  -- null pour une proposition (l'événement est la proposition) ; sinon la proposition décidée.
  price_proposal_id uuid references public.lot_scope_change_price_events,
  actor_id uuid not null references auth.users,
  actor_role text not null check (actor_role in ('client','contractor')),
  event_type text not null check (event_type in ('proposed','accepted','rejected','withdrawn')),
  effect text check (effect in ('plus_value','moins_value')),
  amount_millimes bigint check (amount_millimes is null or amount_millimes between 1 and 100000000000000),
  reason text check (reason is null or length(btrim(reason)) between 5 and 2000),
  foreign key (scope_change_id, project_id) references public.lot_scope_changes(id, project_id),
  check ((event_type = 'proposed') = (price_proposal_id is null)),
  check ((event_type in ('proposed','accepted')) = (effect is not null and amount_millimes is not null)),
  check (event_type <> 'rejected' or reason is not null)
);
-- Une seule décision par proposition ; un seul prix accepté par modification de périmètre.
create unique index lot_scope_change_price_decision_uidx on public.lot_scope_change_price_events(price_proposal_id)
  where price_proposal_id is not null;
create unique index lot_scope_change_price_accepted_uidx on public.lot_scope_change_price_events(scope_change_id)
  where event_type = 'accepted';
create index lot_scope_change_price_events_change_idx on public.lot_scope_change_price_events(scope_change_id, seq);
create index lot_scope_change_price_events_project_idx on public.lot_scope_change_price_events(project_id);

create trigger lot_scope_change_price_events_append_only before update or delete on public.lot_scope_change_price_events
  for each row execute function dao_private.append_only();

alter table public.lot_scope_change_price_events enable row level security;
revoke all on public.lot_scope_change_price_events from public, anon, authenticated;
grant select, insert on public.lot_scope_change_price_events to service_role;

-- Proposition de prix en attente (sans décision) d'une modification.
create function dao_private.lot_scope_change_pending_price(p_scope_change_id uuid) returns public.lot_scope_change_price_events
language sql stable security definer set search_path='' as $$
  select p.* from public.lot_scope_change_price_events p
  where p.scope_change_id = p_scope_change_id and p.event_type = 'proposed'
    and not exists (select 1 from public.lot_scope_change_price_events d where d.price_proposal_id = p.id)
  order by p.seq desc limit 1;
$$;

-- Lecture de l'incidence prix d'une modification pour la partie (ou l'observateur) courante.
create function dao_private.lot_scope_change_price_json(p_change public.lot_scope_changes, p_party text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_pending public.lot_scope_change_price_events; v_accepted public.lot_scope_change_price_events;
  v_last public.lot_scope_change_price_events; v_history jsonb; v_open boolean;
begin
  v_pending := dao_private.lot_scope_change_pending_price(p_change.id);
  select * into v_accepted from public.lot_scope_change_price_events where scope_change_id = p_change.id and event_type = 'accepted';
  select * into v_last from public.lot_scope_change_price_events
    where scope_change_id = p_change.id and event_type = 'proposed' order by seq desc limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'at', e.created_at, 'event', e.event_type, 'actorRole', e.actor_role,
      'proposalId', coalesce(e.price_proposal_id, e.id), 'effect', e.effect, 'amountMillimes', e.amount_millimes::text, 'reason', e.reason)
    order by e.seq), '[]'::jsonb) into v_history
    from public.lot_scope_change_price_events e where e.scope_change_id = p_change.id;
  v_open := p_change.state in ('pending','accepted') and v_accepted.id is null;
  return jsonb_build_object(
    'state', case when v_accepted.id is not null then 'accepted' when v_pending.id is not null then 'pending' else 'none' end,
    -- Le prix accepté ne compte dans le budget (lecture C6) que si le périmètre est lui aussi accepté.
    'counted', v_accepted.id is not null and p_change.state = 'accepted',
    'proposedEffect', v_last.effect, 'proposedMillimes', v_last.amount_millimes::text,
    'acceptedEffect', v_accepted.effect, 'acceptedMillimes', v_accepted.amount_millimes::text, 'acceptedAt', v_accepted.created_at,
    'acceptedRole', v_accepted.actor_role,
    'signedAcceptedMillimes', case when v_accepted.id is null then null
      when v_accepted.effect = 'moins_value' then (-v_accepted.amount_millimes)::text else v_accepted.amount_millimes::text end,
    'pending', case when v_pending.id is null then null else jsonb_build_object('id', v_pending.id, 'proposerRole', v_pending.actor_role,
      'proposedAt', v_pending.created_at, 'effect', v_pending.effect, 'amountMillimes', v_pending.amount_millimes::text, 'reason', v_pending.reason,
      'canDecide', p_party is not null and p_party <> v_pending.actor_role,
      'canWithdraw', p_party is not null and p_party = v_pending.actor_role) end,
    'canPropose', v_open and v_pending.id is null and p_party is not null,
    'history', v_history);
end; $$;

-- La lecture existante gagne la clé additive « price » (rétrocompatible : aucune clé retirée ni renommée).
create or replace function dao_private.lot_scope_change_json(p_change public.lot_scope_changes, p_party text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id', p_change.id, 'awardItemId', p_change.award_item_id, 'requestId', p_change.request_id, 'state', p_change.state,
    'proposerRole', p_change.proposer_role, 'proposedAt', p_change.created_at, 'reason', p_change.reason,
    'items', p_change.items, 'baseVersionNo', p_change.base_version_no, 'resultVersionNo', p_change.result_version_no,
    'decidedRole', p_change.decided_role, 'decidedAt', p_change.decided_at, 'decisionReason', p_change.decision_reason,
    'priceEffect', p_change.price_effect,
    'price', dao_private.lot_scope_change_price_json(p_change, p_party),
    'canDecide', p_change.state = 'pending' and p_party is not null and p_party <> p_change.proposer_role,
    'canWithdraw', p_change.state = 'pending' and p_party = p_change.proposer_role);
$$;

-- Commande de l'incidence prix : price_propose, price_accept, price_reject, price_withdraw, price_counter.
create function dao_private.lot_scope_change_price_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_hash text; prior dao_private.lot_scope_change_command_receipts; result jsonb;
  v_change public.lot_scope_changes; v_award public.award_items; v_party text; v_pending public.lot_scope_change_price_events;
  v_reason text; v_effect text; v_amount bigint; v_keys text[]; v_event public.lot_scope_change_price_events;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  if p_action not in ('price_propose','price_accept','price_reject','price_withdraw','price_counter')
     or p_input is null or jsonb_typeof(p_input) <> 'object'
     or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$' then
    raise exception using errcode='22023', message='invalid scope change price command';
  end if;
  v_keys := case p_action
    when 'price_propose' then array['changeId','effect','amountMillimes','reason']
    when 'price_counter' then array['changeId','priceId','effect','amountMillimes','reason']
    when 'price_reject' then array['changeId','priceId','reason']
    when 'price_withdraw' then array['changeId','priceId','reason']
    else array['changeId','priceId'] end;
  if exists (select 1 from jsonb_object_keys(p_input) k where k <> all(v_keys)) then
    raise exception using errcode='22023', message='unexpected field'; end if;
  v_hash := encode(sha256(convert_to(p_action || ':' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':scope-change:' || p_idempotency_key, 0));
  select * into prior from dao_private.lot_scope_change_command_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.action <> p_action or prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    return prior.result;
  end if;

  begin select * into v_change from public.lot_scope_changes where id = (p_input->>'changeId')::uuid;
  exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
  if v_change.id is null then raise exception using errcode='P0002', message='scope change not found'; end if;
  -- Même ordre de verrou que les commandes de périmètre : lot attribué, puis modification.
  select * into v_award from public.award_items where id = v_change.award_item_id for update;
  select * into v_change from public.lot_scope_changes where id = v_change.id for update;
  v_party := dao_private.lot_scope_party(v_award.id);
  if v_party is null then raise exception using errcode='42501', message='awarded lot party required'; end if;

  if p_action in ('price_propose','price_counter') then
    v_effect := p_input->>'effect';
    if v_effect is null or v_effect not in ('plus_value','moins_value') then
      raise exception using errcode='22023', message='price effect must be plus_value or moins_value'; end if;
    if coalesce(jsonb_typeof(p_input->'amountMillimes'), '') not in ('string','number')
       or coalesce(p_input->>'amountMillimes', '') !~ '^[1-9][0-9]{0,14}$' then
      raise exception using errcode='22023', message='amount must be a positive integer number of millimes'; end if;
    v_amount := (p_input->>'amountMillimes')::bigint;
    if v_amount > 100000000000000 then raise exception using errcode='22023', message='amount too large'; end if;
  end if;
  v_reason := nullif(btrim(regexp_replace(coalesce(p_input->>'reason', ''), '\s+', ' ', 'g')), '');
  if v_reason is not null and length(v_reason) not between 5 and 2000 then
    raise exception using errcode='22023', message='reason must be 5 to 2000 characters'; end if;

  v_pending := dao_private.lot_scope_change_pending_price(v_change.id);
  if p_action <> 'price_propose' then
    begin
      if v_pending.id is null or v_pending.id <> (p_input->>'priceId')::uuid then
        raise exception using errcode='23514', message='price proposal is not pending', hint='scope_price_closed'; end if;
    exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
  end if;

  if p_action = 'price_withdraw' then
    if v_party <> v_pending.actor_role then raise exception using errcode='42501', message='only the proposing party can withdraw'; end if;
    insert into public.lot_scope_change_price_events(scope_change_id, project_id, price_proposal_id, actor_id, actor_role, event_type, reason)
    values (v_change.id, v_change.project_id, v_pending.id, actor, v_party, 'withdrawn', v_reason) returning * into v_event;
  elsif p_action in ('price_accept','price_reject','price_counter') then
    if v_party = v_pending.actor_role then
      raise exception using errcode='42501', message='the other party must decide', hint='scope_price_other_party'; end if;
    if p_action = 'price_accept' then
      if v_change.state not in ('pending','accepted') then
        raise exception using errcode='23514', message='scope change is closed', hint='scope_price_scope_closed'; end if;
      -- Montant accepté = copie figée du montant proposé : aucune saisie libre à l'acceptation.
      insert into public.lot_scope_change_price_events(scope_change_id, project_id, price_proposal_id, actor_id, actor_role, event_type, effect, amount_millimes)
      values (v_change.id, v_change.project_id, v_pending.id, actor, v_party, 'accepted', v_pending.effect, v_pending.amount_millimes) returning * into v_event;
    else
      if v_reason is null then raise exception using errcode='22023', message='reason required (5 to 2000 characters)'; end if;
      insert into public.lot_scope_change_price_events(scope_change_id, project_id, price_proposal_id, actor_id, actor_role, event_type, reason)
      values (v_change.id, v_change.project_id, v_pending.id, actor, v_party, 'rejected', v_reason) returning * into v_event;
    end if;
  end if;

  if p_action in ('price_propose','price_counter') then
    if v_change.state not in ('pending','accepted') then
      raise exception using errcode='23514', message='scope change is closed', hint='scope_price_scope_closed'; end if;
    if exists (select 1 from public.lot_scope_change_price_events where scope_change_id = v_change.id and event_type = 'accepted') then
      raise exception using errcode='23514', message='price already accepted', hint='scope_price_accepted'; end if;
    if p_action = 'price_propose' and v_pending.id is not null then
      raise exception using errcode='23514', message='a price proposal is already pending', hint='scope_price_pending'; end if;
    insert into public.lot_scope_change_price_events(scope_change_id, project_id, actor_id, actor_role, event_type, effect, amount_millimes,
      reason)
    values (v_change.id, v_change.project_id, actor, v_party, 'proposed', v_effect, v_amount,
      case when p_action = 'price_propose' then v_reason else null end) returning * into v_event;
  end if;

  result := dao_private.lot_scope_changes_snapshot_v1(v_change.project_id)
    || jsonb_build_object('changeId', v_change.id, 'priceEventId', v_event.id);
  insert into dao_private.lot_scope_change_command_receipts(actor_id, idempotency_key, action, payload_sha256, result)
  values (actor, p_idempotency_key, p_action, v_hash, result);
  return result;
end; $$;

revoke all on function dao_private.lot_scope_change_pending_price(uuid),
  dao_private.lot_scope_change_price_json(public.lot_scope_changes, text),
  dao_private.lot_scope_change_json(public.lot_scope_changes, text),
  dao_private.lot_scope_change_price_command_v1(text, jsonb, text) from public, anon, authenticated;
grant execute on function dao_private.lot_scope_change_price_command_v1(text, jsonb, text) to authenticated, service_role;

create function public.lot_scope_change_price_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.lot_scope_change_price_command_v1($1, $2, $3); $$;
revoke all on function public.lot_scope_change_price_command_v1(text, jsonb, text) from public, anon;
grant execute on function public.lot_scope_change_price_command_v1(text, jsonb, text) to authenticated, service_role;

commit;
