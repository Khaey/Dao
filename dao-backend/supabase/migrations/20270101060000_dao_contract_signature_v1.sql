-- D.A.O. signe le contrat de travaux en dernier (décision d'Ahmed, 28/12/2026). L'Admin coche un compte signataire, Gestionnaire
-- ou Admin ; après le Client et l'Artisan, ce compte vérifie le contrat puis dépose l'exemplaire aux trois signatures, ou demande
-- une correction. Le contrat reste facultatif, et le contrat à deux garde ses règles. Aucun effet sur l'argent ni sur les travaux.
begin;

-- 1. Compte signataire. Chaque changement ajoute une ligne : la dernière fait foi, un seul signataire à la fois.
create table public.dao_contract_signers (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid not null references auth.users,
  user_id uuid not null references auth.users,
  active boolean not null,
  name text not null check (length(btrim(name)) between 2 and 160),
  quality text not null check (length(btrim(quality)) between 2 and 80),
  company text not null check (length(btrim(company)) between 2 and 160),
  tax_id text not null check (length(btrim(tax_id)) between 2 and 40),
  address text not null check (length(btrim(address)) between 2 and 300)
);
create index dao_contract_signers_seq_idx on public.dao_contract_signers(seq desc);
create trigger dao_contract_signers_append_only before update or delete on public.dao_contract_signers
  for each row execute function dao_private.append_only();
alter table public.dao_contract_signers enable row level security;
revoke all on public.dao_contract_signers from public, anon, authenticated;
grant select, insert on public.dao_contract_signers to service_role;

create function dao_private.dao_signer_account(p_user_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select dao_private.account_active(p_user_id) and exists (select 1 from public.user_roles r where r.user_id = p_user_id and r.role in ('dao_admin','dao_reviewer')); $$;

-- Un compte suspendu, ou qui n'est plus de l'équipe, n'est plus signataire.
create function dao_private.dao_signer_current() returns public.dao_contract_signers
language sql stable security definer set search_path='' as $$
  select s.* from (select x.* from public.dao_contract_signers x order by x.seq desc limit 1) s
  where s.active and dao_private.dao_signer_account(s.user_id); $$;

-- D.A.O. ne signe pas un contrat dont son signataire est déjà le Client ou l'Artisan.
create function dao_private.work_contract_dao_signer(p_award_id uuid) returns public.dao_contract_signers
language sql stable security definer set search_path='' as $$
  select s.* from dao_private.dao_signer_current() s where s.id is not null and not exists (select 1 from public.awards a
    join public.projects p on p.id = a.project_id join public.contractor_profiles cp on cp.id = a.contractor_id
    where a.id = p_award_id and s.user_id in (p.client_id, cp.user_id)); $$;

create function dao_private.work_contract_role(p_award_id uuid, p_actor uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce(dao_private.work_contract_party(p_award_id, p_actor),
    case when p_actor = (dao_private.work_contract_dao_signer(p_award_id)).user_id then 'dao' end); $$;

create function dao_private.dao_signer_v1(p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v public.dao_contract_signers; v_user uuid; v_text text[];
begin
  if actor is null or not dao_private.staff() then raise exception using errcode='42501', message='staff required'; end if;
  if p_input is not null then
    if not dao_private.admin() then raise exception using errcode='42501', message='admin required'; end if;
    if jsonb_typeof(p_input) <> 'object' or exists (select 1 from jsonb_object_keys(p_input) k where k not in ('userId','name','quality','company','taxId','address','remove')) then
      raise exception using errcode='22023', message='invalid signer'; end if;
    begin v_user := (p_input->>'userId')::uuid;
    exception when invalid_text_representation then raise exception using errcode='22023', message='invalid signer'; end;
    perform pg_advisory_xact_lock(hashtextextended('dao-contract-signer', 0));
    select * into v from public.dao_contract_signers order by seq desc limit 1;
    if p_input->'remove' = 'true'::jsonb then
      if v.active and v.user_id = v_user then
        insert into public.dao_contract_signers(created_by, user_id, active, name, quality, company, tax_id, address)
          values (actor, v.user_id, false, v.name, v.quality, v.company, v.tax_id, v.address);
        insert into public.audit_events(actor_id, action, entity_type, entity_id, metadata) values (actor, 'dao_signer_removed', 'user', v_user, '{}'::jsonb);
      end if;
    else
      if p_input ? 'remove' or v_user is null or not dao_private.dao_signer_account(v_user) then
        raise exception using errcode='22023', message='the signer must be an active staff account'; end if;
      select array_agg(btrim(regexp_replace(coalesce(p_input->>k, ''), '\s+', ' ', 'g')) order by o) into v_text
        from unnest(array['name','quality','company','taxId','address']) with ordinality u(k, o);
      if length(v_text[1]) not between 2 and 160 or length(v_text[2]) not between 2 and 80 or length(v_text[3]) not between 2 and 160
         or length(v_text[4]) not between 2 and 40 or length(v_text[5]) not between 2 and 300 then
        raise exception using errcode='22023', message='every signer field is required'; end if;
      if v.id is null or (v.active, v.user_id, v.name, v.quality, v.company, v.tax_id, v.address) is distinct from (true, v_user, v_text[1], v_text[2], v_text[3], v_text[4], v_text[5]) then
        insert into public.dao_contract_signers(created_by, user_id, active, name, quality, company, tax_id, address)
          values (actor, v_user, true, v_text[1], v_text[2], v_text[3], v_text[4], v_text[5]);
        insert into public.audit_events(actor_id, action, entity_type, entity_id, metadata)
          values (actor, 'dao_signer_changed', 'user', v_user, jsonb_build_object('name', v_text[1], 'quality', v_text[2], 'company', v_text[3]));
      end if;
    end if;
  end if;
  v := dao_private.dao_signer_current();
  return jsonb_build_object('signer', case when v.id is not null then jsonb_build_object('userId', v.user_id, 'name', v.name, 'quality', v.quality,
    'company', v.company, 'taxId', v.tax_id, 'address', v.address) end);
end; $$;

-- 2. Événements de D.A.O. La confirmation nomme désormais son document : après une correction, un NOUVEAU document se confirme.
alter table public.work_contract_events
  drop constraint work_contract_events_actor_role_check, drop constraint work_contract_events_event_type_check, drop constraint work_contract_events_check;
alter table public.work_contract_events
  add constraint work_contract_events_actor_role_check check (actor_role in ('client','contractor','dao')),
  add constraint work_contract_events_event_type_check check (event_type in ('prepared','replaced','withdrawn','deposited','confirmed','disputed',
    'esign_started','esign_sent','esign_completed','esign_cancelled','dao_returned','dao_signed')),
  add constraint work_contract_events_document_check check (event_type = 'confirmed' or (event_type in ('deposited','dao_signed')) = (document_id is not null)),
  add constraint work_contract_events_dao_check check ((actor_role = 'dao') = (event_type in ('dao_returned','dao_signed')) and (event_type <> 'dao_returned' or reason is not null));
drop index public.work_contract_events_once_uidx;
create unique index work_contract_events_once_uidx on public.work_contract_events(contract_id, event_type) where event_type in ('prepared','dao_signed');
create unique index work_contract_events_confirmed_uidx on public.work_contract_events(contract_id, coalesce(document_id, contract_id)) where event_type = 'confirmed';

create or replace function dao_private.work_contract_state(p_contract_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select case e.event_type when 'prepared' then 'draft' when 'esign_cancelled' then 'draft' when 'deposited' then 'to_confirm'
      when 'esign_started' then 'esign_sending' when 'esign_completed' then 'esign_tested' when 'dao_returned' then 'dao_to_fix'
      when 'confirmed' then case when (select c.content ? 'dao' from public.work_contracts c where c.id = p_contract_id) then 'dao_review' else 'confirmed' end
      else e.event_type end
  from public.work_contract_events e where e.contract_id = p_contract_id order by e.seq desc limit 1;
$$;

create or replace function dao_private.work_contract_json(p_contract public.work_contracts, p_party text, p_open boolean) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_state text := dao_private.work_contract_state(p_contract.id); v_last public.work_contract_events; v_deposit public.work_contract_events; v_doc text;
  v_dao jsonb := p_contract.content->'dao'; v_free boolean := v_state in ('draft','disputed','esign_tested','dao_to_fix');
begin
  select * into v_last from public.work_contract_events where contract_id = p_contract.id order by seq desc limit 1;
  select * into v_deposit from public.work_contract_events where contract_id = p_contract.id and event_type = 'deposited' order by seq desc limit 1;
  select d.status into v_doc from public.documents d where d.id = v_deposit.document_id;
  return jsonb_build_object('id', p_contract.id, 'reference', p_contract.reference, 'state', v_state, 'content', p_contract.content,
    'contentHash', p_contract.content_hash, 'preparedAt', p_contract.created_at,
    'document', case when v_deposit.id is not null then jsonb_build_object('id', v_deposit.document_id, 'status', v_doc,
      'name', (select d.original_name from public.documents d where d.id = v_deposit.document_id), 'role', v_deposit.actor_role, 'at', v_deposit.created_at) end,
    'dao', case when v_dao is not null then jsonb_build_object('signer', jsonb_build_object('name', v_dao->'name', 'quality', v_dao->'quality', 'company', v_dao->'company'),
      'signedAt', case when v_state = 'dao_signed' then v_last.created_at end, 'documentId', case when v_state = 'dao_signed' then v_last.document_id end,
      'note', case when v_state = 'dao_to_fix' then v_last.reason end) end,
    'events', (select jsonb_agg(jsonb_build_object('event', e.event_type, 'role', e.actor_role, 'at', e.created_at, 'reason', e.reason) order by e.seq)
      from public.work_contract_events e where e.contract_id = p_contract.id),
    'canEdit', p_open and v_free,
    -- D.A.O. dépose seulement l'exemplaire final, après les deux autres signatures.
    'canDeposit', p_open and case when p_party = 'dao' then v_state = 'dao_review' else v_free or (v_state = 'to_confirm' and v_deposit.actor_role = p_party) end,
    'canConfirm', p_open and v_state = 'to_confirm' and v_deposit.actor_role <> p_party and v_doc = 'approved',
    'canDispute', p_open and v_state = 'to_confirm' and v_deposit.actor_role <> p_party,
    'canWithdraw', p_open and (v_free or (v_state = 'to_confirm' and v_deposit.actor_role = p_party)),
    -- L'essai en ligne ne connaît que deux signataires.
    'canEsign', p_open and v_free and v_dao is null and dao_private.work_contract_esign_connection() is not null,
    'canEsignRefresh', p_open and v_state = 'esign_sent',
    'canEsignCancel', p_open and (v_state = 'esign_sent' or (v_state = 'esign_sending' and v_last.created_at < clock_timestamp() - interval '5 minutes')));
end; $$;

-- Les autres fonctions gardent leur texte : chaque ajout vise un repère présent une seule fois, sinon la migration s'arrête.
create or replace function pg_temp.patch(p_function text, p_anchor text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_function::regprocedure);
begin
  if (length(d) - length(replace(d, p_anchor, ''))) / length(p_anchor) <> 1 then raise exception '%: anchor count changed (%)', p_function, left(p_anchor, 60); end if;
  execute replace(d, p_anchor, p_new);
end; $$;

select pg_temp.patch('dao_private.work_contract_snapshot(uuid,uuid)', $a$'daoIsParty', false,$a$,
  $b$'daoIsParty', coalesce(v_current.content ? 'dao', false),
    'daoSigner', (select jsonb_build_object('name', s.name, 'quality', s.quality, 'company', s.company) from dao_private.work_contract_dao_signer(p_award_id) s where s.id is not null),$b$);
select pg_temp.patch('dao_private.work_contract_command_v1(text,jsonb,text)', $a$array['awardId','clauses']$a$, $b$array['awardId','clauses','parties']$b$);
select pg_temp.patch('dao_private.work_contract_command_v1(text,jsonb,text)', $a$|| jsonb_build_object('clauses', v_clauses);$a$,
  $b$|| jsonb_build_object('clauses', v_clauses);
    if p_input ? 'parties' then
      if p_input->>'parties' is distinct from 'three' then raise exception using errcode='22023', message='invalid parties'; end if;
      -- Le représentant et la société sont figés avec le contrat.
      v_content := v_content || (select jsonb_build_object('dao', jsonb_build_object('name', s.name, 'quality', s.quality, 'company', s.company, 'taxId', s.tax_id, 'address', s.address))
        from dao_private.work_contract_dao_signer(v_award) s where s.id is not null);
      if v_content is null then raise exception using errcode='23514', message='no signer for D.A.O.', hint='contract_no_signer'; end if;
    end if;$b$);
select pg_temp.patch('dao_private.work_contract_command_v1(text,jsonb,text)',
  $a$insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type, reason) values (v_contract.id, actor, v_party, v_event, v_reason);$a$,
  $b$insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type, reason, document_id)
      values (v_contract.id, actor, v_party, v_event, v_reason, case when v_event = 'confirmed' then (v_json->'document'->>'id')::uuid end);$b$);
select pg_temp.patch('dao_private.work_contract_document_v1(uuid,text,text,bigint)', $a$dao_private.work_contract_party(v_award, actor)$a$, $b$dao_private.work_contract_role(v_award, actor)$b$);
select pg_temp.patch('dao_private.work_contract_document_check_v1(uuid,uuid,uuid,text)', $a$dao_private.work_contract_party(v_award, p_actor)$a$, $b$dao_private.work_contract_role(v_award, p_actor)$b$);
-- Un Gestionnaire n'écrit que dans ses dossiers. Le compte signataire, lui, dépose l'exemplaire final de tout contrat qui l'attend : rien d'autre.
create function dao_private.dao_signature_waiting(p_project_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select 1 from public.work_contracts c where c.project_id = p_project_id and c.content ? 'dao'
    and dao_private.work_contract_state(c.id) = 'dao_review' and dao_private.work_contract_role(c.award_id, auth.uid()) = 'dao'); $$;
select pg_temp.patch('dao_private.staff_scope_guard()', $a$and not dao_private.manages_project(pid) then$a$,
  $b$and not dao_private.manages_project(pid)
    and not (TG_TABLE_NAME='documents' and TG_OP='INSERT' and data->>'share_scope'='owner_only' and data->>'owner_id'=auth.uid()::text and dao_private.dao_signature_waiting(pid)) then$b$);
-- Une attribution dont le contrat est signé par les deux parties ne s'annule pas, que D.A.O. ait déjà signé ou non.
select pg_temp.patch('dao_private.award_cancellation_blockers(uuid,uuid[])', $a$('to_confirm','confirmed','disputed')$a$, $b$('to_confirm','confirmed','disputed','dao_review','dao_to_fix','dao_signed')$b$);

-- 3. Commande du compte signataire : signer, ou demander une correction. Le Client et l'Artisan n'y ont pas accès.
create function dao_private.work_contract_dao_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_keys text[]; v_hash text; prior dao_private.work_contract_receipts; v_id uuid; v_doc uuid; v_award uuid;
  v_contract public.work_contracts; v_signer public.dao_contract_signers; v_reason text;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  v_keys := case p_action when 'dao_sign' then array['contractId','documentId'] when 'dao_return' then array['contractId','reason'] end;
  if v_keys is null or p_input is null or jsonb_typeof(p_input) <> 'object' or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$'
     or exists (select 1 from jsonb_object_keys(p_input) k where k <> all(v_keys)) then
    raise exception using errcode='22023', message='invalid contract command'; end if;
  begin v_id := (p_input->>'contractId')::uuid; v_doc := (p_input->>'documentId')::uuid;
  exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
  v_hash := encode(sha256(convert_to(p_action || ':' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':work-contract:' || p_idempotency_key, 0));
  select c.award_id into v_award from public.work_contracts c where c.id = v_id;
  if v_award is null then raise exception using errcode='P0002', message='contract not found'; end if;
  perform 1 from public.awards where id = v_award for update;
  if dao_private.work_contract_role(v_award, actor) is distinct from 'dao' then
    raise exception using errcode='42501', message='signer account required', hint='contract_signer_only'; end if;
  select * into prior from dao_private.work_contract_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    return jsonb_build_object('contractId', v_id, 'state', dao_private.work_contract_state(v_id));
  end if;
  if not dao_private.work_contract_open(v_award) then
    raise exception using errcode='23514', message='award is closed', hint='contract_award_closed'; end if;
  v_contract := dao_private.work_contract_current(v_award);
  if v_contract.id is distinct from v_id or dao_private.work_contract_state(v_id) <> 'dao_review' then
    raise exception using errcode='23514', message='contract is closed', hint='contract_closed'; end if;
  if p_action = 'dao_sign' then
    -- La personne qui signe est celle que le contrat nomme.
    v_signer := dao_private.dao_signer_current();
    if (v_signer.name, v_signer.company) is distinct from (v_contract.content#>>'{dao,name}', v_contract.content#>>'{dao,company}') then
      raise exception using errcode='23514', message='the contract names another signer', hint='contract_signer_changed'; end if;
    if not exists (select 1 from public.documents d where d.id = v_doc and d.project_id = v_contract.project_id and d.owner_id = actor and d.status = 'approved'
        and d.share_scope = 'owner_only') or exists (select 1 from public.work_contract_events e where e.document_id = v_doc) then
      raise exception using errcode='42501', message='document is not authorized'; end if;
    insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type, document_id) values (v_id, actor, 'dao', 'dao_signed', v_doc);
    insert into public.document_grants(document_id, user_id)
      select v_doc, u.id from public.awards a join public.projects p on p.id = a.project_id join public.contractor_profiles cp on cp.id = a.contractor_id
        cross join lateral (values (p.client_id), (cp.user_id)) u(id) where a.id = v_award
      on conflict (document_id, user_id) do update set revoked_at = null;
  else
    v_reason := btrim(regexp_replace(coalesce(p_input->>'reason', ''), '\s+', ' ', 'g'));
    if length(v_reason) not between 5 and 2000 then raise exception using errcode='22023', message='reason must be 5 to 2000 characters'; end if;
    insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type, reason) values (v_id, actor, 'dao', 'dao_returned', v_reason);
  end if;
  insert into public.audit_events(actor_id, action, entity_type, entity_id, metadata)
    values (actor, case p_action when 'dao_sign' then 'work_contract_dao_signed' else 'work_contract_dao_returned' end, 'work_contract', v_id, jsonb_build_object('project_id', v_contract.project_id));
  insert into dao_private.work_contract_receipts(actor_id, idempotency_key, payload_sha256, award_id) values (actor, p_idempotency_key, v_hash, v_award);
  return jsonb_build_object('contractId', v_id, 'state', dao_private.work_contract_state(v_id));
end; $$;

-- 4. Liste de l'équipe : l'Admin et le signataire voient tous les contrats à trois ; un autre Gestionnaire, ceux de ses dossiers.
create function dao_private.work_contracts_dao_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_signer public.dao_contract_signers := dao_private.dao_signer_current(); v_all boolean;
begin
  if actor is null or not dao_private.staff() then raise exception using errcode='42501', message='staff required'; end if;
  v_all := dao_private.admin() or coalesce(v_signer.user_id = actor, false);
  return jsonb_build_object('signer', case when v_signer.id is not null then jsonb_build_object('name', v_signer.name, 'quality', v_signer.quality, 'company', v_signer.company) end,
    'canSign', coalesce(v_signer.user_id = actor, false),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('contractId', x.id, 'reference', x.reference, 'projectTitle', x.content->'projectTitle',
        'lots', (select coalesce(jsonb_agg(l->'title'), '[]'::jsonb) from jsonb_array_elements(x.content->'lots') l),
        'clientName', x.content->'clientName', 'contractorName', x.content->'contractorName', 'totalMillimes', x.content->'totalMillimes',
        'state', case when x.state in ('dao_review','dao_to_fix','dao_signed') then x.state else 'parties' end, 'at', e.created_at,
        'documentId', (select d.id from public.work_contract_events f join public.documents d on d.id = f.document_id and d.status = 'approved'
          where f.contract_id = x.id and f.event_type = 'deposited' order by f.seq desc limit 1),
        'finalDocumentId', case when x.state = 'dao_signed' then e.document_id end, 'note', case when x.state = 'dao_to_fix' then e.reason end)
        order by x.state <> 'dao_review', x.state = 'dao_signed', e.seq desc)
      from (select c.*, dao_private.work_contract_state(c.id) state from public.work_contracts c join public.awards a on a.id = c.award_id
          join public.projects p on p.id = c.project_id join public.contractor_profiles cp on cp.id = a.contractor_id
          where c.content ? 'dao' and actor not in (p.client_id, cp.user_id) and (v_all or dao_private.manages_project(c.project_id))) x
      join lateral (select f.* from public.work_contract_events f where f.contract_id = x.id order by f.seq desc limit 1) e on true
      where x.state not in ('withdrawn','replaced') and (x.state = 'dao_signed' or dao_private.work_contract_open(x.award_id))), '[]'::jsonb));
end; $$;

-- 5. Prévenir : une réponse de D.A.O. concerne le Client et l'Artisan.
create or replace function dao_private.work_contract_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare r record; v_kind text := case when new.event_type in ('prepared','deposited') then 'contract_received'
  when new.event_type in ('confirmed','disputed','withdrawn','dao_returned','dao_signed') then 'contract_answered' end;
begin
  if v_kind is null then return new; end if;
  for r in select c.project_id, u.id uid, u.workspace from public.work_contracts c join public.awards a on a.id = c.award_id join public.projects p on p.id = c.project_id
      join public.contractor_profiles cp on cp.id = a.contractor_id cross join lateral (values (p.client_id, 'client'), (cp.user_id, 'contractor')) u(id, workspace)
      where c.id = new.contract_id and u.workspace <> new.actor_role loop
    perform dao_private.emit_internal_notification(r.uid, v_kind, v_kind || ':' || new.id,
      jsonb_build_object('project_id', r.project_id, 'event_id', new.id, 'workspace', r.workspace));
  end loop;
  return new;
end; $$;

revoke all on function dao_private.dao_signer_account(uuid), dao_private.dao_signer_current(), dao_private.work_contract_dao_signer(uuid), dao_private.work_contract_role(uuid, uuid), dao_private.dao_signature_waiting(uuid),
  dao_private.dao_signer_v1(jsonb), dao_private.work_contract_dao_command_v1(text, jsonb, text), dao_private.work_contracts_dao_v1() from public, anon, authenticated;
grant execute on function dao_private.dao_signer_v1(jsonb), dao_private.work_contract_dao_command_v1(text, jsonb, text), dao_private.work_contracts_dao_v1() to authenticated;
create function public.dao_signer_v1(p_input jsonb default null) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.dao_signer_v1($1); $$;
create function public.work_contract_dao_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.work_contract_dao_command_v1($1, $2, $3); $$;
create function public.work_contracts_dao_v1() returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.work_contracts_dao_v1(); $$;
revoke all on function public.dao_signer_v1(jsonb), public.work_contract_dao_command_v1(text, jsonb, text), public.work_contracts_dao_v1() from public, anon, authenticated;
grant execute on function public.dao_signer_v1(jsonb), public.work_contract_dao_command_v1(text, jsonb, text), public.work_contracts_dao_v1() to authenticated;

notify pgrst, 'reload schema';
commit;
