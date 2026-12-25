-- #900 — Contrat Client–Artisan FACULTATIF, attribution par attribution, signé sur papier ou en ligne.
--
--   * sans contrat, rien ne change : aucune étape, aucun blocage, aucun rappel ;
--   * le Client ou l'Artisan titulaire prépare un contrat ; son contenu est figé avec son empreinte ;
--   * papier : une partie dépose le document signé, l'autre le confirme ou le conteste ;
--   * en ligne : le seul prestataire connecté (#509) est en mode essai. Un essai terminé n'est JAMAIS un contrat signé.
--
-- D.A.O. n'est pas partie à ce contrat et ne certifie rien. Le dossier tripartite `contracts` est inchangé. Aucun effet
-- sur l'attribution, les versements ou le suivi. Lecture et écriture par RPC ; historique append-only ; parties seules.
begin;

create table public.work_contracts (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  project_id uuid not null references public.projects,
  award_id uuid not null references public.awards,
  prepared_by uuid not null references auth.users,
  reference text not null unique check (reference ~ '^CT-[0-9A-F]{8}$'),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$')
);
create index work_contracts_award_idx on public.work_contracts(award_id, seq);
create index work_contracts_project_idx on public.work_contracts(project_id);

create table public.work_contract_events (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  contract_id uuid not null references public.work_contracts,
  actor_id uuid not null references auth.users,
  actor_role text not null check (actor_role in ('client','contractor')),
  event_type text not null check (event_type in ('prepared','replaced','withdrawn','deposited','confirmed','disputed',
    'esign_started','esign_sent','esign_completed','esign_cancelled')),
  document_id uuid references public.documents,
  provider_ref text check (provider_ref ~ '^[0-9a-f]{40}$'),
  reason text check (reason is null or length(btrim(reason)) between 5 and 2000),
  check ((event_type = 'deposited') = (document_id is not null)),
  check ((event_type = 'esign_sent') = (provider_ref is not null)),
  check (event_type <> 'disputed' or reason is not null)
);
create index work_contract_events_contract_idx on public.work_contract_events(contract_id, seq);
create index work_contract_events_document_idx on public.work_contract_events(document_id) where document_id is not null;
-- Garantie indépendante des verrous : un contrat ne se prépare, ne se confirme et ne se ferme qu'une fois.
create unique index work_contract_events_once_uidx on public.work_contract_events(contract_id, event_type) where event_type in ('prepared','confirmed');
create unique index work_contract_events_closed_uidx on public.work_contract_events(contract_id) where event_type in ('withdrawn','replaced');

create table dao_private.work_contract_receipts (
  actor_id uuid not null references auth.users, idempotency_key text not null, payload_sha256 text not null,
  award_id uuid not null, created_at timestamptz not null default now(), primary key (actor_id, idempotency_key)
);

create trigger work_contracts_append_only before update or delete on public.work_contracts
  for each row execute function dao_private.append_only();
create trigger work_contract_events_append_only before update or delete on public.work_contract_events
  for each row execute function dao_private.append_only();
alter table public.work_contracts enable row level security;
alter table public.work_contract_events enable row level security;
revoke all on public.work_contracts, public.work_contract_events from public, anon, authenticated;
revoke all on dao_private.work_contract_receipts from public, anon, authenticated;

create function dao_private.work_contract_party(p_award_id uuid, p_actor uuid) returns text
language sql stable security definer set search_path='' as $$
  select case when p_actor is not null and dao_private.account_active(p_actor) then dao_private.precontract_party_for_award(p_award_id, p_actor) end;
$$;

create function dao_private.work_contract_open(p_award_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.awards a join public.projects p on p.id = a.project_id
    where a.id = p_award_id and a.status <> 'cancelled' and p.status <> 'archived'
      and exists (select 1 from public.award_items ai where ai.award_id = a.id and ai.active));
$$;

-- L'état est celui du dernier événement ; aucun statut stocké. Aucun état « signé » : D.A.O. ne le certifie pas.
create function dao_private.work_contract_state(p_contract_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select case e.event_type when 'prepared' then 'draft' when 'esign_cancelled' then 'draft' when 'deposited' then 'to_confirm'
      when 'esign_started' then 'esign_sending' when 'esign_completed' then 'esign_tested' else e.event_type end
  from public.work_contract_events e where e.contract_id = p_contract_id order by e.seq desc limit 1;
$$;

-- Contrat en cours : le dernier préparé, sauf s'il a été retiré.
create function dao_private.work_contract_current(p_award_id uuid) returns public.work_contracts
language sql stable security definer set search_path='' as $$
  select c.* from public.work_contracts c
  where c.award_id = p_award_id and dao_private.work_contract_state(c.id) not in ('withdrawn','replaced')
  order by c.seq desc limit 1;
$$;

-- Signature en ligne : ouverte seulement si une connexion d'essai existe et que son dernier contrôle a réussi.
create function dao_private.work_contract_esign_connection() returns uuid
language sql stable security definer set search_path='' as $$
  select c.id from dao_private.provider_connections c
  where c.provider_id = 'dropbox_sign_test' and c.environment = 'sandbox' and c.lifecycle_state = 'configured'
    and (select k.status from dao_private.provider_checks k where k.connection_id = c.id order by k.checked_at desc limit 1) = 'verified'
  order by c.updated_at desc, c.id limit 1;
$$;

create function dao_private.work_contract_project_title(p_project_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select v.title from public.project_versions v where v.project_id = p_project_id order by v.version_no desc limit 1;
$$;

-- Contenu proposé : parties, lots, modifications acceptées et dernières conditions acceptées par les deux parties.
create function dao_private.work_contract_basis(p_award_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  with ref as (select dao_private.precontract_award_reference(p_award_id) r),
  changes as (
    select coalesce(sum((m.s->>'netChangesMillimes')::bigint), 0)::bigint net
    from public.award_items ai cross join lateral (select dao_private.lot_money_summary(ai.id) s) m
    where ai.award_id = p_award_id and ai.active
  ), terms as (
    select (v.v).content->'terms' t, (v.v).version_no no from public.precontract_agreements g
    cross join lateral (select dao_private.precontract_latest_agreed_version(g.id) v) v
    where g.award_id = p_award_id and (v.v).id is not null limit 1
  )
  select jsonb_build_object('schema', 'dao-work-contract-v1',
    'projectTitle', dao_private.work_contract_project_title(a.project_id),
    'clientName', (select pr.display_name from public.profiles pr where pr.user_id = p.client_id limit 1),
    'contractorName', cp.business_name, 'currency', 'TND',
    'lots', coalesce((select jsonb_agg(jsonb_build_object('title', i->>'title', 'scope', i->>'scope', 'inclusions', i->>'inclusions',
        'exclusions', i->>'exclusions', 'durationDays', i->'duration_days', 'amountMillimes', i->>'agreed_millimes') order by i->>'title')
      from jsonb_array_elements(ref.r->'items') i), '[]'::jsonb),
    'agreedMillimes', coalesce(ref.r->>'total_millimes', '0'), 'changesMillimes', changes.net::text,
    'totalMillimes', (coalesce((ref.r->>'total_millimes')::bigint, 0) + changes.net)::text,
    'terms', (select t from terms), 'termsVersion', (select no from terms))
  from public.awards a join public.projects p on p.id = a.project_id join public.contractor_profiles cp on cp.id = a.contractor_id
  left join ref on true cross join changes
  where a.id = p_award_id;
$$;

create function dao_private.work_contract_json(p_contract public.work_contracts, p_party text, p_open boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_state text := dao_private.work_contract_state(p_contract.id); v_last public.work_contract_events; v_deposit public.work_contract_events; v_doc text;
begin
  select * into v_last from public.work_contract_events where contract_id = p_contract.id order by seq desc limit 1;
  select * into v_deposit from public.work_contract_events where contract_id = p_contract.id and event_type = 'deposited' order by seq desc limit 1;
  select d.status into v_doc from public.documents d where d.id = v_deposit.document_id;
  return jsonb_build_object('id', p_contract.id, 'reference', p_contract.reference, 'state', v_state, 'content', p_contract.content,
    'contentHash', p_contract.content_hash, 'preparedAt', p_contract.created_at,
    'document', case when v_deposit.id is not null then jsonb_build_object('id', v_deposit.document_id, 'status', v_doc,
      'name', (select d.original_name from public.documents d where d.id = v_deposit.document_id), 'role', v_deposit.actor_role, 'at', v_deposit.created_at) end,
    'events', (select jsonb_agg(jsonb_build_object('event', e.event_type, 'role', e.actor_role, 'at', e.created_at, 'reason', e.reason) order by e.seq)
      from public.work_contract_events e where e.contract_id = p_contract.id),
    'canEdit', p_open and v_state in ('draft','disputed','esign_tested'),
    'canDeposit', p_open and (v_state in ('draft','disputed','esign_tested') or (v_state = 'to_confirm' and v_deposit.actor_role = p_party)),
    'canConfirm', p_open and v_state = 'to_confirm' and v_deposit.actor_role <> p_party and v_doc = 'approved',
    'canDispute', p_open and v_state = 'to_confirm' and v_deposit.actor_role <> p_party,
    'canWithdraw', p_open and (v_state in ('draft','disputed','esign_tested') or (v_state = 'to_confirm' and v_deposit.actor_role = p_party)),
    'canEsign', p_open and v_state in ('draft','disputed','esign_tested') and dao_private.work_contract_esign_connection() is not null,
    'canEsignRefresh', p_open and v_state = 'esign_sent',
    'canEsignCancel', p_open and (v_state = 'esign_sent' or (v_state = 'esign_sending' and v_last.created_at < clock_timestamp() - interval '5 minutes')));
end; $$;

create function dao_private.work_contract_snapshot(p_award_id uuid, p_actor uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_party text := dao_private.work_contract_party(p_award_id, p_actor); v_open boolean; v_current public.work_contracts; v_project uuid;
begin
  if v_party is null then raise exception using errcode='42501', message='award party required'; end if;
  select a.project_id into v_project from public.awards a where a.id = p_award_id;
  v_open := dao_private.work_contract_open(p_award_id);
  v_current := dao_private.work_contract_current(p_award_id);
  return jsonb_build_object('awardId', p_award_id, 'projectId', v_project, 'viewerRole', v_party, 'optional', true, 'daoIsParty', false,
    'open', v_open, 'basis', dao_private.work_contract_basis(p_award_id),
    'esign', jsonb_build_object('available', dao_private.work_contract_esign_connection() is not null, 'test', true),
    'contract', case when v_current.id is not null then dao_private.work_contract_json(v_current, v_party, v_open) end,
    'canPrepare', v_open and v_current.id is null,
    'previous', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'reference', c.reference, 'state', dao_private.work_contract_state(c.id), 'preparedAt', c.created_at) order by c.seq desc)
      from public.work_contracts c where c.award_id = p_award_id and c.id is distinct from v_current.id), '[]'::jsonb));
end; $$;

create function dao_private.work_contracts_v1(p_award_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  if p_award_id is not null then return dao_private.work_contract_snapshot(p_award_id, auth.uid()); end if;
  -- Sans attribution : mes attributions en cours, avec ou sans contrat.
  return coalesce((select jsonb_agg(jsonb_build_object('awardId', x.id, 'projectId', x.project_id, 'projectTitle', dao_private.work_contract_project_title(x.project_id),
      'viewerRole', x.party, 'otherParty', case x.party when 'client' then x.business_name else x.client_name end,
      'lots', x.lots, 'totalMillimes', x.total::text, 'reference', (x.c).reference,
      'state', case when (x.c).id is null then 'none' else dao_private.work_contract_state((x.c).id) end,
      'mine', (x.c).id is not null and dao_private.work_contract_state((x.c).id) = 'to_confirm' and x.open
        and (select e.actor_role from public.work_contract_events e where e.contract_id = (x.c).id and e.event_type = 'deposited' order by e.seq desc limit 1) <> x.party,
      'open', x.open) order by x.created_at desc, x.id)
    from (
      select a.id, a.project_id, a.created_at, cp.business_name, dao_private.precontract_party_for_award(a.id, auth.uid()) party,
        dao_private.work_contract_open(a.id) open, dao_private.work_contract_current(a.id) c,
        (select pr.display_name from public.profiles pr where pr.user_id = p.client_id limit 1) client_name,
        (select jsonb_agg(prv.title order by prv.title) from public.award_items ai join public.bid_items bi on bi.id = ai.bid_item_id
          join public.project_request_versions prv on prv.id = bi.request_version_id where ai.award_id = a.id) lots,
        (select coalesce(sum(ai.agreed_millimes), 0) from public.award_items ai where ai.award_id = a.id) total
      from public.awards a join public.projects p on p.id = a.project_id join public.contractor_profiles cp on cp.id = a.contractor_id
      where p.client_id = auth.uid() or cp.user_id = auth.uid()
    ) x where x.party is not null and (x.open or (x.c).id is not null)), '[]'::jsonb);
end; $$;

create function dao_private.work_contract_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_keys text[]; v_hash text; prior dao_private.work_contract_receipts; v_award uuid; v_contract public.work_contracts;
  v_party text; v_json jsonb; v_clauses text; v_content jsonb; v_new uuid; v_doc uuid; v_reason text; v_other uuid; v_event text;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  v_keys := case p_action when 'prepare' then array['awardId','clauses'] when 'deposit' then array['contractId','documentId']
    when 'confirm' then array['contractId'] when 'dispute' then array['contractId','reason']
    when 'withdraw' then array['contractId','reason'] when 'esign_cancel' then array['contractId'] end;
  if v_keys is null or p_input is null or jsonb_typeof(p_input) <> 'object' or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$'
     or exists (select 1 from jsonb_object_keys(p_input) k where k <> all(v_keys)) then
    raise exception using errcode='22023', message='invalid contract command'; end if;
  v_hash := encode(sha256(convert_to(p_action || ':' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':work-contract:' || p_idempotency_key, 0));
  select * into prior from dao_private.work_contract_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    return dao_private.work_contract_snapshot(prior.award_id, actor);
  end if;

  begin
    if p_action = 'prepare' then v_award := (p_input->>'awardId')::uuid;
    else select c.award_id into v_award from public.work_contracts c where c.id = (p_input->>'contractId')::uuid; end if;
    v_doc := (p_input->>'documentId')::uuid;
  exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
  -- L'attribution sérialise toutes les écritures de son contrat.
  perform 1 from public.awards where id = v_award for update;
  if v_award is null or not found then raise exception using errcode='P0002', message='contract not found'; end if;
  v_party := dao_private.work_contract_party(v_award, actor);
  if v_party is null then raise exception using errcode='42501', message='award party required'; end if;
  if not dao_private.work_contract_open(v_award) then
    raise exception using errcode='23514', message='award is closed', hint='contract_award_closed'; end if;
  v_contract := dao_private.work_contract_current(v_award);
  if p_action <> 'prepare' and v_contract.id is distinct from (p_input->>'contractId')::uuid then
    raise exception using errcode='23514', message='contract is closed', hint='contract_closed'; end if;
  if v_contract.id is not null then v_json := dao_private.work_contract_json(v_contract, v_party, true); end if;
  v_reason := nullif(btrim(regexp_replace(coalesce(p_input->>'reason', ''), '\s+', ' ', 'g')), '');
  if (v_reason is not null and length(v_reason) not between 5 and 2000) or (v_reason is null and p_action = 'dispute') then
    raise exception using errcode='22023', message='reason must be 5 to 2000 characters'; end if;

  if p_action = 'prepare' then
    if v_contract.id is not null and not (v_json->>'canEdit')::boolean then
      raise exception using errcode='23514', message='contract is closed', hint='contract_closed'; end if;
    v_clauses := nullif(btrim(coalesce(p_input->>'clauses', '')), '');
    if length(v_clauses) > 4000 then raise exception using errcode='22023', message='clauses too long'; end if;
    if v_contract.id is not null then
      insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type) values (v_contract.id, actor, v_party, 'replaced'); end if;
    v_content := dao_private.work_contract_basis(v_award) || jsonb_build_object('clauses', v_clauses);
    v_new := gen_random_uuid();
    insert into public.work_contracts(id, project_id, award_id, prepared_by, reference, content, content_hash)
      select v_new, a.project_id, v_award, actor, 'CT-' || upper(left(replace(gen_random_uuid()::text, '-', ''), 8)), v_content,
        encode(sha256(convert_to(v_content::text, 'UTF8')), 'hex') from public.awards a where a.id = v_award;
    insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type) values (v_new, actor, v_party, 'prepared');
  elsif p_action = 'deposit' then
    if not (v_json->>'canDeposit')::boolean then raise exception using errcode='23514', message='contract is closed', hint='contract_closed'; end if;
    if not exists (select 1 from public.documents d where d.id = v_doc and d.project_id = v_contract.project_id and d.owner_id = actor and d.status <> 'rejected') then
      raise exception using errcode='42501', message='document is not authorized'; end if;
    insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type, document_id) values (v_contract.id, actor, v_party, 'deposited', v_doc);
    -- Le document reste privé : seule l'autre partie reçoit un accès, effectif après le contrôle du fichier.
    select case v_party when 'client' then cp.user_id else p.client_id end into v_other
      from public.awards a join public.projects p on p.id = a.project_id join public.contractor_profiles cp on cp.id = a.contractor_id where a.id = v_award;
    insert into public.document_grants(document_id, user_id) values (v_doc, v_other) on conflict (document_id, user_id) do update set revoked_at = null;
  else
    if not (v_json->>(case p_action when 'confirm' then 'canConfirm' when 'dispute' then 'canDispute' when 'withdraw' then 'canWithdraw' else 'canEsignCancel' end))::boolean then
      if p_action in ('confirm','dispute') and v_json->>'state' = 'to_confirm' then
        if v_json->'document'->>'role' = v_party then raise exception using errcode='42501', message='other party must answer', hint='contract_other_party'; end if;
        raise exception using errcode='23514', message='document is still being checked', hint='contract_document_pending';
      end if;
      raise exception using errcode='23514', message='contract is closed', hint='contract_closed';
    end if;
    v_event := case p_action when 'confirm' then 'confirmed' when 'dispute' then 'disputed' when 'withdraw' then 'withdrawn' else 'esign_cancelled' end;
    insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type, reason) values (v_contract.id, actor, v_party, v_event, v_reason);
  end if;

  insert into dao_private.work_contract_receipts(actor_id, idempotency_key, payload_sha256, award_id) values (actor, p_idempotency_key, v_hash, v_award);
  return dao_private.work_contract_snapshot(v_award, actor);
end; $$;

-- Serveur uniquement : réserve l'envoi d'essai (start) ou relit la demande en cours (read). La clé et les adresses ne
-- sont jamais rendues au navigateur ; les droits de la personne sont revérifiés ici.
create function public.work_contract_esign_context_v1(p_contract_id uuid, p_actor uuid, p_step text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_award uuid; v_party text; v_contract public.work_contracts; v_json jsonb; v_connection uuid; v_key text; v_ref text;
begin
  if p_step not in ('start','read') then raise exception using errcode='22023', message='invalid step'; end if;
  select c.award_id into v_award from public.work_contracts c where c.id = p_contract_id;
  if v_award is null then raise exception using errcode='P0002', message='contract not found'; end if;
  perform 1 from public.awards where id = v_award for update;
  v_party := dao_private.work_contract_party(v_award, p_actor);
  if v_party is null then raise exception using errcode='42501', message='award party required'; end if;
  v_contract := dao_private.work_contract_current(v_award);
  if v_contract.id is distinct from p_contract_id or not dao_private.work_contract_open(v_award) then
    raise exception using errcode='23514', message='contract is closed', hint='contract_closed'; end if;
  v_json := dao_private.work_contract_json(v_contract, v_party, true);
  v_connection := dao_private.work_contract_esign_connection();
  if v_connection is null then raise exception using errcode='23514', message='electronic signature is not open', hint='contract_esign_unavailable'; end if;
  if not (v_json->>(case p_step when 'start' then 'canEsign' else 'canEsignRefresh' end))::boolean then
    raise exception using errcode='23514', message='contract is closed', hint='contract_closed'; end if;
  select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'dao-provider/' || v_connection::text || '/api_key' limit 1;
  if coalesce(v_key, '') = '' then raise exception using errcode='23514', message='electronic signature is not open', hint='contract_esign_unavailable'; end if;
  if p_step = 'start' then
    if (select count(*) from public.work_contract_events e join public.work_contracts c on c.id = e.contract_id
        where c.award_id = v_award and e.event_type = 'esign_started' and e.created_at > clock_timestamp() - interval '1 day') >= 3 then
      raise exception using errcode='23514', message='too many trials today', hint='contract_esign_limit'; end if;
    insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type) values (p_contract_id, p_actor, v_party, 'esign_started');
  else
    select e.provider_ref into v_ref from public.work_contract_events e where e.contract_id = p_contract_id and e.event_type = 'esign_sent' order by e.seq desc limit 1;
  end if;
  return (select jsonb_build_object('apiKey', v_key, 'providerRef', v_ref, 'reference', v_contract.reference, 'content', v_contract.content, 'contentHash', v_contract.content_hash,
      'preparedAt', v_contract.created_at,
      'contractor', jsonb_build_object('userId', cp.user_id, 'name', cp.business_name, 'email', (select u.email from auth.users u where u.id = cp.user_id)),
      'client', jsonb_build_object('userId', p.client_id, 'name', v_contract.content->>'clientName', 'email', (select u.email from auth.users u where u.id = p.client_id)))
    from public.awards a join public.projects p on p.id = a.project_id join public.contractor_profiles cp on cp.id = a.contractor_id where a.id = v_award);
end; $$;

create function public.work_contract_esign_record_v1(p_contract_id uuid, p_actor uuid, p_event text, p_provider_ref text) returns void
language plpgsql security definer set search_path='' as $$
declare v_award uuid; v_party text; v_state text;
begin
  select c.award_id into v_award from public.work_contracts c where c.id = p_contract_id;
  perform 1 from public.awards where id = v_award for update;
  v_party := dao_private.work_contract_party(v_award, p_actor);
  if v_party is null then raise exception using errcode='42501', message='award party required'; end if;
  v_state := dao_private.work_contract_state(p_contract_id);
  if not ((v_state = 'esign_sending' and p_event in ('esign_sent','esign_cancelled')) or (v_state = 'esign_sent' and p_event = 'esign_completed')) then
    raise exception using errcode='23514', message='contract is closed', hint='contract_closed'; end if;
  insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type, provider_ref) values (p_contract_id, p_actor, v_party, p_event, p_provider_ref);
end; $$;

-- Prévenir l'autre partie : contrat préparé ou déposé, puis réponse.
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

create function dao_private.work_contract_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_kind text := case when new.event_type in ('prepared','deposited') then 'contract_received' when new.event_type in ('confirmed','disputed','withdrawn') then 'contract_answered' end;
  v_project uuid; v_to uuid;
begin
  if v_kind is null then return new; end if;
  select c.project_id, case new.actor_role when 'client' then cp.user_id else p.client_id end into v_project, v_to
    from public.work_contracts c join public.awards a on a.id = c.award_id join public.projects p on p.id = c.project_id
    join public.contractor_profiles cp on cp.id = a.contractor_id where c.id = new.contract_id;
  perform dao_private.emit_internal_notification(v_to, v_kind, v_kind || ':' || new.id,
    jsonb_build_object('project_id', v_project, 'event_id', new.id, 'workspace', case when new.actor_role = 'client' then 'contractor' else 'client' end));
  return new;
end;
$$;
create trigger work_contract_notification after insert on public.work_contract_events
  for each row execute function dao_private.work_contract_notification();

revoke all on function dao_private.work_contract_party(uuid, uuid), dao_private.work_contract_open(uuid), dao_private.work_contract_state(uuid),
  dao_private.work_contract_current(uuid), dao_private.work_contract_esign_connection(), dao_private.work_contract_project_title(uuid),
  dao_private.work_contract_basis(uuid), dao_private.work_contract_json(public.work_contracts, text, boolean), dao_private.work_contract_snapshot(uuid, uuid),
  dao_private.work_contracts_v1(uuid), dao_private.work_contract_command_v1(text, jsonb, text), dao_private.work_contract_notification()
  from public, anon, authenticated;
grant execute on function dao_private.work_contracts_v1(uuid), dao_private.work_contract_command_v1(text, jsonb, text) to authenticated;

create function public.work_contracts_v1(p_award_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.work_contracts_v1($1); $$;
create function public.work_contract_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.work_contract_command_v1($1, $2, $3); $$;
revoke all on function public.work_contracts_v1(uuid), public.work_contract_command_v1(text, jsonb, text),
  public.work_contract_esign_context_v1(uuid, uuid, text), public.work_contract_esign_record_v1(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.work_contracts_v1(uuid), public.work_contract_command_v1(text, jsonb, text) to authenticated;
grant execute on function public.work_contract_esign_context_v1(uuid, uuid, text), public.work_contract_esign_record_v1(uuid, uuid, text, text) to service_role;

notify pgrst, 'reload schema';
commit;
