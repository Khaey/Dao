-- Avenant à un contrat de travaux déjà signé (décision d'Ahmed, 29/12/2026).
--   * le contrat signé ne change jamais : l'avenant est un document à part, avec son contenu figé et son empreinte ;
--   * les mêmes parties le signent, avec les mêmes étapes : le Client et l'Artisan, puis D.A.O. si elle a signé le contrat ;
--   * un seul avenant en préparation à la fois ; son prix reprend les modifications déjà acceptées, il ne se saisit jamais.
-- Facultatif. Aucun effet automatique sur l'attribution, les versements ou les travaux.
begin;

alter table public.work_contracts add column amends uuid references public.work_contracts;
alter table public.work_contracts drop constraint work_contracts_reference_check;
alter table public.work_contracts add constraint work_contracts_reference_check
  check (reference ~ case when amends is null then '^CT-[0-9A-F]{8}$' else '^AV-[0-9A-F]{8}$' end);
alter table public.work_contracts add constraint work_contracts_amends_check check ((amends is not null) = (content ? 'amendment') and amends is distinct from id);
create index work_contracts_amends_idx on public.work_contracts(amends, seq) where amends is not null;

create function dao_private.work_contract_signed(p_contract_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(dao_private.work_contract_state(p_contract_id) in ('confirmed','dao_signed'), false); $$;

-- Contrat en cours : jamais un avenant.
create or replace function dao_private.work_contract_current(p_award_id uuid) returns public.work_contracts
language sql stable security definer set search_path='' as $$
  select c.* from public.work_contracts c
  where c.award_id = p_award_id and c.amends is null and dao_private.work_contract_state(c.id) not in ('withdrawn','replaced')
  order by c.seq desc limit 1;
$$;

-- Avenant qui attend encore une signature.
create function dao_private.work_contract_amendment_pending(p_contract_id uuid) returns public.work_contracts
language sql stable security definer set search_path='' as $$
  select c.* from public.work_contracts c
  where c.amends = p_contract_id and dao_private.work_contract_state(c.id) not in ('withdrawn','replaced','confirmed','dao_signed')
  order by c.seq desc limit 1;
$$;

-- Document visé par une commande : un avenant du contrat en cours s'il est nommé, sinon le contrat en cours.
create function dao_private.work_contract_target(p_award_id uuid, p_contract_id uuid) returns public.work_contracts
language sql stable security definer set search_path='' as $$
  with base as (select (dao_private.work_contract_current(p_award_id)).id)
  select c.* from public.work_contracts c join base b on c.id = b.id or (c.id = p_contract_id and c.amends = b.id
    and dao_private.work_contract_state(c.id) not in ('withdrawn','replaced'))
  order by (c.id = p_contract_id) is true desc limit 1;
$$;

-- Numéro et montants du prochain avenant, ou de celui en préparation.
create function dao_private.work_contract_amendment_basis(p_contract public.work_contracts) returns jsonb
language sql stable security definer set search_path='' as $$
  with signed as (select c.content, c.seq from public.work_contracts c where c.amends = p_contract.id and dao_private.work_contract_signed(c.id))
  select jsonb_build_object('number', (select count(*) from signed) + 1,
    'previousMillimes', coalesce((select s.content->>'totalMillimes' from signed s order by s.seq desc limit 1), p_contract.content->>'totalMillimes'),
    'totalMillimes', dao_private.work_contract_basis(p_contract.award_id)->>'totalMillimes');
$$;

create function dao_private.work_contract_amend(p_contract public.work_contracts, p_actor uuid, p_party text, p_input jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare v_text text := nullif(btrim(coalesce(p_input->>'changes', '')), ''); v_days text := p_input->>'extraDays'; v_basis jsonb; v_content jsonb; v_new uuid := gen_random_uuid();
  v_pending public.work_contracts;
begin
  if p_contract.id is null or not dao_private.work_contract_signed(p_contract.id) then
    raise exception using errcode='23514', message='only a signed contract can be amended', hint='contract_not_signed'; end if;
  if v_text is null or length(v_text) not between 5 and 4000 or (v_days is not null and v_days !~ '^[1-9][0-9]{0,2}$') then
    raise exception using errcode='22023', message='invalid amendment'; end if;
  v_basis := dao_private.work_contract_amendment_basis(p_contract);
  v_pending := dao_private.work_contract_amendment_pending(p_contract.id);
  v_content := dao_private.work_contract_basis(p_contract.award_id) || jsonb_build_object('schema', 'dao-work-contract-amendment-v1', 'terms', null, 'termsVersion', null, 'clauses', null,
    'amendment', jsonb_build_object('number', v_basis->'number', 'changes', v_text, 'extraDays', v_days::integer, 'previousMillimes', v_basis->>'previousMillimes',
      'contractReference', p_contract.reference, 'contractSignedAt', (select e.created_at from public.work_contract_events e where e.contract_id = p_contract.id order by e.seq desc limit 1)));
  if p_contract.content ? 'dao' then
    v_content := v_content || (select jsonb_build_object('dao', jsonb_build_object('name', s.name, 'quality', s.quality, 'company', s.company, 'taxId', s.tax_id, 'address', s.address))
      from dao_private.work_contract_dao_signer(p_contract.award_id) s where s.id is not null);
    if v_content is null then raise exception using errcode='23514', message='no signer for D.A.O.', hint='amendment_no_signer'; end if;
  end if;
  if v_pending.id is not null then
    if not (dao_private.work_contract_json(v_pending, p_party, true)->>'canEdit')::boolean then
      raise exception using errcode='23514', message='amendment is being signed', hint='contract_closed'; end if;
    insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type) values (v_pending.id, p_actor, p_party, 'replaced');
  end if;
  insert into public.work_contracts(id, project_id, award_id, prepared_by, reference, content, content_hash, amends)
    values (v_new, p_contract.project_id, p_contract.award_id, p_actor, 'AV-' || upper(left(replace(gen_random_uuid()::text, '-', ''), 8)), v_content,
      encode(sha256(convert_to(v_content::text, 'UTF8')), 'hex'), p_contract.id);
  insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type) values (v_new, p_actor, p_party, 'prepared');
end; $$;

revoke all on function dao_private.work_contract_signed(uuid), dao_private.work_contract_amendment_pending(uuid), dao_private.work_contract_target(uuid, uuid),
  dao_private.work_contract_amendment_basis(public.work_contracts), dao_private.work_contract_amend(public.work_contracts, uuid, text, jsonb) from public, anon, authenticated;

-- Les autres fonctions gardent leur texte : chaque ajout vise un repère présent une seule fois, sinon la migration s'arrête.
create or replace function pg_temp.patch(p_function text, p_anchor text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_function::regprocedure);
begin
  if (length(d) - length(replace(d, p_anchor, ''))) / length(p_anchor) <> 1 then raise exception '%: anchor count changed (%)', p_function, left(p_anchor, 60); end if;
  execute replace(d, p_anchor, p_new);
end; $$;

select pg_temp.patch('dao_private.work_contract_command_v1(text,jsonb,text)', $a$when 'deposit' then array['contractId','documentId']$a$,
  $b$when 'amend' then array['awardId','changes','extraDays'] when 'deposit' then array['contractId','documentId']$b$);
select pg_temp.patch('dao_private.work_contract_command_v1(text,jsonb,text)', $a$if p_action = 'prepare' then v_award$a$, $b$if p_action in ('prepare','amend') then v_award$b$);
select pg_temp.patch('dao_private.work_contract_command_v1(text,jsonb,text)', $a$dao_private.work_contract_current(v_award)$a$, $b$dao_private.work_contract_target(v_award, (p_input->>'contractId')::uuid)$b$);
select pg_temp.patch('dao_private.work_contract_command_v1(text,jsonb,text)', $a$if p_action <> 'prepare' and v_contract.id$a$, $b$if p_action not in ('prepare','amend') and v_contract.id$b$);
select pg_temp.patch('dao_private.work_contract_command_v1(text,jsonb,text)', $a$elsif p_action = 'deposit' then$a$,
  $b$elsif p_action = 'amend' then perform dao_private.work_contract_amend(v_contract, actor, v_party, p_input);
  elsif p_action = 'deposit' then$b$);
select pg_temp.patch('dao_private.work_contract_document_v1(uuid,text,text,bigint)', $a$dao_private.work_contract_current(v_award)$a$, $b$dao_private.work_contract_target(v_award, p_contract_id)$b$);
select pg_temp.patch('dao_private.work_contract_document_check_v1(uuid,uuid,uuid,text)', $a$dao_private.work_contract_current(v_award)$a$, $b$dao_private.work_contract_target(v_award, p_contract_id)$b$);
select pg_temp.patch('dao_private.work_contract_dao_command_v1(text,jsonb,text)', $a$dao_private.work_contract_current(v_award)$a$, $b$dao_private.work_contract_target(v_award, v_id)$b$);
-- L'essai en ligne reste réservé au contrat lui-même.
select pg_temp.patch('dao_private.work_contract_json(public.work_contracts,text,boolean)', $a$v_free and v_dao is null and$a$, $b$v_free and v_dao is null and p_contract.amends is null and$b$);
select pg_temp.patch('dao_private.work_contract_snapshot(uuid,uuid)', $a$'canPrepare', v_open and v_current.id is null,$a$,
  $b$'canPrepare', v_open and v_current.id is null,
    'canAmend', v_open and v_current.id is not null and dao_private.work_contract_signed(v_current.id) and (dao_private.work_contract_amendment_pending(v_current.id)).id is null,
    'amendmentBasis', case when v_current.id is not null and dao_private.work_contract_signed(v_current.id) then dao_private.work_contract_amendment_basis(v_current) end,
    'amendments', coalesce((select jsonb_agg(dao_private.work_contract_json(c, v_party, v_open) order by c.seq) from public.work_contracts c
      where c.amends = v_current.id and dao_private.work_contract_state(c.id) not in ('withdrawn','replaced')), '[]'::jsonb),$b$);
select pg_temp.patch('dao_private.work_contract_snapshot(uuid,uuid)', $a$c.id is distinct from v_current.id)$a$, $b$c.amends is null and c.id is distinct from v_current.id)$b$);
-- « Votre réponse est attendue » : aussi pour un avenant déposé par l'autre partie.
select pg_temp.patch('dao_private.work_contracts_v1(uuid)', $a$'open', x.open)$a$,
  $b$'amendment', (select jsonb_build_object('number', m.p->'content'->'amendment'->'number', 'state', m.p->'state', 'mine', (m.p->>'canDispute')::boolean)
        from (select dao_private.work_contract_json(pending, x.party, x.open) p from dao_private.work_contract_amendment_pending((x.c).id) pending where pending.id is not null) m),
      'open', x.open)$b$);
select pg_temp.patch('dao_private.work_contracts_dao_v1()', $a$'contractId', x.id,$a$, $b$'contractId', x.id, 'amendment', x.content->'amendment',$b$);

notify pgrst, 'reload schema';
commit;
