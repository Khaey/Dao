-- Commission D.A.O. d'un chantier (décisions du propriétaire, 28/12/2026). L'Admin choisit, après accord avec le Client : un pourcentage de
-- chaque paiement à l'Artisan, un montant fixe à la signature du contrat, ou rien. Sans réglage, aucune commission : rien ne change.
-- Le Client accepte avant que la commission s'applique. Il la vire à D.A.O. à part ; l'argent des travaux ne passe jamais par D.A.O.
-- L'Admin confirme chaque virement après l'avoir vu sur le compte. L'Artisan ne voit rien. Aucun paiement n'est bloqué par une commission due.
begin;

create table dao_private.commission_terms (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  project_id uuid not null references public.projects,
  mode text not null check (mode in ('percent','fixed','none')),
  rate_bps integer check (rate_bps between 1 and 10000),
  fixed_millimes bigint check (fixed_millimes between 1 and 100000000000),
  vat_bps integer not null default 1900 check (vat_bps between 0 and 10000),
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid not null references auth.users,
  -- Vide tant que le Client n'a pas répondu. Sans commission, ou retour à la commission déjà acceptée : effet immédiat.
  accepted_at timestamptz,
  accepted_by uuid references auth.users,
  check ((mode = 'percent') = (rate_bps is not null)),
  check ((mode = 'fixed') = (fixed_millimes is not null))
);
create index commission_terms_project on dao_private.commission_terms(project_id, seq desc);

-- Part de D.A.O. sur un versement, figée au taux accepté ce jour-là. Un versement retiré, remplacé ou annulé ne compte plus.
create table dao_private.commission_charges (
  payment_id uuid primary key references public.lot_payments,
  project_id uuid not null references public.projects,
  terms_id uuid not null references dao_private.commission_terms,
  net_millimes bigint not null check (net_millimes >= 0),
  vat_millimes bigint not null check (vat_millimes >= 0)
);
create index commission_charges_project on dao_private.commission_charges(project_id);

create table dao_private.commission_transfers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects,
  amount_millimes bigint not null check (amount_millimes > 0),
  state text not null default 'declared' check (state in ('declared','confirmed','rejected')),
  declared_at timestamptz not null default clock_timestamp(),
  declared_by uuid not null references auth.users,
  decided_at timestamptz,
  decided_by uuid references auth.users,
  reason text check (length(btrim(reason)) between 5 and 500),
  check ((state = 'declared') = (decided_at is null)),
  check ((state = 'rejected') = (reason is not null))
);
create index commission_transfers_project on dao_private.commission_transfers(project_id, declared_at desc);

create table dao_private.commission_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  actor_id uuid not null references auth.users,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  action text not null,
  project_id uuid not null references public.projects,
  detail jsonb not null,
  unique (actor_id, idempotency_key)
);
create index commission_events_project on dao_private.commission_events(project_id, created_at);
create trigger commission_events_append_only before update or delete on dao_private.commission_events for each row execute function dao_private.append_only();
create trigger commission_charges_append_only before update or delete on dao_private.commission_charges for each row execute function dao_private.append_only();

-- Une condition acceptée et un virement traité ne changent plus.
create function dao_private.commission_settled_once() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op = 'UPDATE' then
    if tg_table_name = 'commission_terms' then
      if to_jsonb(old)->>'accepted_at' is null and to_jsonb(new) - array['accepted_at','accepted_by'] = to_jsonb(old) - array['accepted_at','accepted_by'] then return new; end if;
    elsif to_jsonb(old)->>'state' = 'declared'
      and to_jsonb(new) - array['state','decided_at','decided_by','reason'] = to_jsonb(old) - array['state','decided_at','decided_by','reason'] then return new; end if;
  end if;
  raise exception using errcode='23514', message='Historique de la commission en ajout seul';
end; $$;
create trigger commission_terms_settled before update or delete on dao_private.commission_terms for each row execute function dao_private.commission_settled_once();
create trigger commission_transfers_settled before update or delete on dao_private.commission_transfers for each row execute function dao_private.commission_settled_once();

alter table dao_private.commission_terms enable row level security;
alter table dao_private.commission_charges enable row level security;
alter table dao_private.commission_transfers enable row level security;
alter table dao_private.commission_events enable row level security;
revoke all on dao_private.commission_terms, dao_private.commission_charges, dao_private.commission_transfers, dao_private.commission_events from public, anon, authenticated;

create function dao_private.commission_share(p_amount bigint, p_bps integer) returns bigint
language sql immutable set search_path='' as $$ select (p_amount * p_bps + 5000) / 10000; $$;

create function dao_private.commission_latest(p_project uuid, p_accepted boolean) returns dao_private.commission_terms
language sql stable security definer set search_path='' as $$
  select t.* from dao_private.commission_terms t where t.project_id = p_project and (not p_accepted or t.accepted_at is not null) order by t.seq desc limit 1;
$$;

create function dao_private.commission_charge_payment() returns trigger
language plpgsql security definer set search_path='' as $$
declare t dao_private.commission_terms; v_net bigint;
begin
  if new.replaces_id is not null then
    -- Une correction garde le taux du versement corrigé, ou l'absence de commission.
    select x.* into t from dao_private.commission_charges c join dao_private.commission_terms x on x.id = c.terms_id where c.payment_id = new.replaces_id;
  else
    t := dao_private.commission_latest(new.project_id, true);
    if t.mode is distinct from 'percent' or new.paid_on < (t.accepted_at at time zone 'Africa/Tunis')::date then return new; end if;
  end if;
  if t.id is null then return new; end if;
  v_net := dao_private.commission_share(new.amount_millimes, t.rate_bps);
  insert into dao_private.commission_charges(payment_id, project_id, terms_id, net_millimes, vat_millimes)
    values (new.id, new.project_id, t.id, v_net, dao_private.commission_share(v_net, t.vat_bps));
  return new;
end; $$;
create trigger commission_charge_payment after insert on public.lot_payments for each row execute function dao_private.commission_charge_payment();

-- Le montant fixe est dû une fois un contrat du chantier signé par le Client et l'Artisan. Une correction demandée ensuite n'y change rien ;
-- un contrat retiré, remplacé ou d'une attribution annulée ne compte plus.
create function dao_private.commission_contract_signed(p_project uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.work_contracts c join public.awards a on a.id = c.award_id and a.status <> 'cancelled'
    join public.work_contract_events e on e.contract_id = c.id and e.event_type = 'confirmed'
    where c.project_id = p_project and dao_private.work_contract_state(c.id) not in ('withdrawn','replaced'));
$$;

-- due : pourcentages des versements valables, plus le montant fixe (fixed) quand il est dû. remaining est négatif si le Client a viré trop.
create function dao_private.commission_balance(p_project uuid, out due bigint, out fixed bigint, out declared bigint, out confirmed bigint, out remaining bigint)
language sql stable security definer set search_path='' as $$
  select p.due + f.due, f.due, m.declared, m.confirmed, p.due + f.due - m.declared - m.confirmed from
    (select coalesce(sum(c.net_millimes + c.vat_millimes), 0)::bigint due from dao_private.commission_charges c
      where c.project_id = p_project and dao_private.lot_payment_state(c.payment_id) not in ('withdrawn','replaced','cancelled')) p,
    (select coalesce((select t.fixed_millimes + dao_private.commission_share(t.fixed_millimes, t.vat_bps) from dao_private.commission_latest(p_project, true) t
      where t.mode = 'fixed' and dao_private.commission_contract_signed(p_project)), 0)::bigint due) f,
    (select coalesce(sum(amount_millimes) filter (where state = 'declared'), 0)::bigint declared, coalesce(sum(amount_millimes) filter (where state = 'confirmed'), 0)::bigint confirmed
      from dao_private.commission_transfers where project_id = p_project) m;
$$;

-- Montant fixe déjà viré : la commission de ce chantier est réglée et ne se renégocie plus ici.
create function dao_private.commission_locked(p_project uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select t.mode = 'fixed' from dao_private.commission_latest(p_project, true) t), false)
    and (select b.declared + b.confirmed > b.due - b.fixed from dao_private.commission_balance(p_project) b);
$$;

-- Au moment où D.A.O. signe, après les deux parties : faux tant qu'une commission fixe n'est pas acceptée puis reçue.
create function dao_private.commission_signature_ready(p_project_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select not exists(select 1 from dao_private.commission_latest(p_project_id, false) t where t.mode = 'fixed' and t.accepted_at is null)
    and (select b.fixed = 0 or b.confirmed >= b.due from dao_private.commission_balance(p_project_id) b);
$$;

create function dao_private.commission_contract_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_project uuid; v_client uuid;
begin
  select c.project_id, p.client_id into v_project, v_client from public.work_contracts c join public.projects p on p.id = c.project_id where c.id = new.contract_id;
  if (select b.fixed > 0 and b.remaining > 0 from dao_private.commission_balance(v_project) b) then
    perform dao_private.emit_internal_notification(v_client, 'commission_due', 'commission_due:' || new.id, jsonb_build_object('project_id', v_project, 'workspace', 'client'));
  end if;
  return new;
end; $$;
create trigger commission_contract_notification after insert on public.work_contract_events
  for each row when (new.event_type = 'confirmed') execute function dao_private.commission_contract_notification();

create function dao_private.commission_json(p_project uuid, p_role text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('role', p_role, 'termsId', t.id, 'mode', coalesce(t.mode, 'none'), 'rateBps', t.rate_bps, 'fixedMillimes', t.fixed_millimes::text, 'vatBps', coalesce(t.vat_bps, 1900),
    'accepted', t.id is null or t.accepted_at is not null,
    'inForce', case when f.mode <> 'none' then jsonb_build_object('mode', f.mode, 'rateBps', f.rate_bps, 'fixedMillimes', f.fixed_millimes::text, 'vatBps', f.vat_bps) end,
    'locked', dao_private.commission_locked(p_project), 'contractSigned', dao_private.commission_contract_signed(p_project), 'remainingMillimes', b.remaining::text, 'declaredMillimes', b.declared::text, 'confirmedMillimes', b.confirmed::text,
    'rejected', (select x.reason from (select state, reason from dao_private.commission_transfers where project_id = p_project order by declared_at desc limit 1) x where x.state = 'rejected'),
    'account', case when r.account_holder is not null and r.rib is not null then
      jsonb_build_object('holder', r.account_holder, 'rib', r.rib, 'reference', 'COM-' || upper(left(md5('commission:' || p_project), 8))) end)
  from dao_private.subscription_rules r cross join dao_private.commission_balance(p_project) b
    left join dao_private.commission_latest(p_project, false) t on true left join dao_private.commission_latest(p_project, true) f on true;
$$;

create function dao_private.commission_role(p_project uuid) returns text
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is not null and dao_private.account_active(auth.uid()) then
    if dao_private.owner(p_project) then return 'client'; end if;
    if dao_private.admin() and exists(select 1 from public.projects where id = p_project) then return 'admin'; end if;
  end if;
  raise exception using errcode='42501', message='Commission réservée au Client et à l''Admin';
end; $$;

create function dao_private.commission_v1(p_project_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$ select dao_private.commission_json(p_project_id, dao_private.commission_role(p_project_id)); $$;

create function dao_private.commission_admin_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform dao_private.settings_require_admin();
  return jsonb_build_object(
    'receivedMillimes', (select coalesce(sum(amount_millimes), 0)::text from dao_private.commission_transfers
      where state = 'confirmed' and date_trunc('year', decided_at at time zone 'Africa/Tunis') = date_trunc('year', now() at time zone 'Africa/Tunis')),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'projectId', x.project_id, 'amountMillimes', x.amount_millimes::text, 'declaredAt', x.declared_at,
        'reference', 'COM-' || upper(left(md5('commission:' || x.project_id), 8)),
        'project', coalesce((select v.title from public.project_versions v where v.project_id = x.project_id order by v.version_no desc limit 1), 'Chantier'),
        'client', coalesce((select d.display_name from public.profiles d where d.user_id = x.declared_by), a.email, 'Client')) order by x.declared_at)
      from dao_private.commission_transfers x join auth.users a on a.id = x.declared_by where x.state = 'declared'), '[]'::jsonb));
end; $$;

create function dao_private.commission_command_v1(p_action text, p_input jsonb, p_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid := auth.uid(); v_project uuid := (p_input->>'projectId')::uuid; v_role text; t dao_private.commission_terms; f dao_private.commission_terms; x dao_private.commission_transfers;
  v_amount bigint; v_client uuid; v_event uuid := gen_random_uuid(); v_notice text;
begin
  if p_action in ('confirm','reject') then
    perform dao_private.settings_require_admin();
    select project_id into v_project from dao_private.commission_transfers where id = (p_input->>'transferId')::uuid;
    if not found then raise exception using errcode='22023', message='Virement introuvable'; end if;
    v_role := 'admin';
  elsif p_action = 'set' then perform dao_private.settings_require_admin(); v_role := 'admin';
    if not exists(select 1 from public.projects where id = v_project) then raise exception using errcode='22023', message='Chantier introuvable'; end if;
  elsif p_action in ('accept','declare') then
    v_role := dao_private.commission_role(v_project);
    -- Personne n'accepte ni ne paie à la place du Client.
    if v_role <> 'client' then raise exception using errcode='42501', message='Réservé au Client'; end if;
  else raise exception using errcode='22023', message='Action inconnue'; end if;

  perform pg_advisory_xact_lock(hashtextextended('commission:' || v_project, 0));
  if exists(select 1 from dao_private.commission_events where actor_id = u and idempotency_key = p_key) then
    return case when p_action in ('confirm','reject') then dao_private.commission_admin_v1() else dao_private.commission_json(v_project, v_role) end; end if;
  t := dao_private.commission_latest(v_project, false);
  f := dao_private.commission_latest(v_project, true);

  if p_action = 'set' then
    if dao_private.commission_locked(v_project) then raise exception using errcode='23514', message='Commission déjà payée', hint='commission_paid'; end if;
    if p_input->>'mode' <> 'none' and not exists(select 1 from dao_private.subscription_rules where account_holder is not null and rib is not null) then
      raise exception using errcode='23514', message='Compte de D.A.O. absent', hint='commission_account'; end if;
    insert into dao_private.commission_terms(project_id, mode, rate_bps, fixed_millimes, created_by, accepted_at)
      values (v_project, p_input->>'mode', (p_input->>'rateBps')::integer, (p_input->>'fixedMillimes')::bigint, u,
        case when p_input->>'mode' = 'none' then clock_timestamp()
          when f.mode = p_input->>'mode' and f.rate_bps is not distinct from (p_input->>'rateBps')::integer and f.fixed_millimes is not distinct from (p_input->>'fixedMillimes')::bigint then f.accepted_at end)
      returning * into t;
    if t.accepted_at is null then v_notice := 'commission_proposed'; end if;
  elsif p_action = 'accept' then
    -- Le Client accepte ce qu'il a lu : une proposition changée entre-temps fait recharger la page.
    if t.id is distinct from (p_input->>'termsId')::uuid or t.accepted_at is not null then
      raise exception using errcode='23514', message='Commission modifiée', hint='commission_changed'; end if;
    update dao_private.commission_terms set accepted_at = clock_timestamp(), accepted_by = u where id = t.id;
  elsif p_action = 'declare' then
    v_amount := (p_input->>'amountMillimes')::bigint;
    -- Une commission fixe en cours de changement ne se paie pas : le Client répond d'abord à la nouvelle proposition.
    if v_amount > (select b.remaining from dao_private.commission_balance(v_project) b) or (f.mode = 'fixed' and t.accepted_at is null) then
      raise exception using errcode='23514', message='Montant à revoir', hint='commission_changed'; end if;
    insert into dao_private.commission_transfers(project_id, amount_millimes, declared_by) values (v_project, v_amount, u) returning * into x;
  else
    update dao_private.commission_transfers set state = case p_action when 'confirm' then 'confirmed' else 'rejected' end, decided_at = now(), decided_by = u,
      reason = case when p_action = 'reject' then btrim(p_input->>'reason') end where id = (p_input->>'transferId')::uuid and state = 'declared' returning * into x;
    if not found then raise exception using errcode='23514', message='Virement déjà traité', hint='commission_changed'; end if;
    v_notice := 'commission_' || x.state;
  end if;

  insert into dao_private.commission_events(id, actor_id, idempotency_key, action, project_id, detail) values (v_event, u, p_key, p_action, v_project,
    p_input || jsonb_strip_nulls(jsonb_build_object('termsId', case when p_action in ('set','accept') then t.id end, 'transferId', x.id)));
  if v_notice is not null then
    select client_id into v_client from public.projects where id = v_project;
    perform dao_private.emit_internal_notification(v_client, v_notice, v_notice || ':' || v_event, jsonb_build_object('project_id', v_project, 'workspace', 'client'));
  end if;
  return case when p_action in ('confirm','reject') then dao_private.commission_admin_v1() else dao_private.commission_json(v_project, v_role) end;
end; $$;

do $$
declare d text; a text;
begin
  d := pg_get_functiondef('dao_private.notification_visible(public.notifications)'::regprocedure);
  a := $a$  if n.payload->>'workspace' is distinct from workspace then return false; end if;$a$;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'notification_visible: anchor count changed'; end if;
  execute replace(d, a, a || $b$
  if n.kind in ('commission_proposed','commission_due','commission_confirmed','commission_rejected') then return workspace='client' and dao_private.owner(pid); end if;$b$);
  -- D.A.O. signe le contrat une fois la commission fixe reçue ; demander une correction reste toujours possible.
  d := pg_get_functiondef('dao_private.work_contract_dao_command_v1(text,jsonb,text)'::regprocedure);
  a := $a$    insert into public.work_contract_events(contract_id, actor_id, actor_role, event_type, document_id) values (v_id, actor, 'dao', 'dao_signed', v_doc);$a$;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'work_contract_dao_command_v1: anchor count changed'; end if;
  execute replace(d, a, $b$    if not dao_private.commission_signature_ready(v_contract.project_id) then
      raise exception using errcode='23514', message='the fixed commission is not received', hint='contract_commission_due'; end if;
$b$ || a);
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'dao_private'::regnamespace and p.proname like 'commission\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function dao_private.commission_v1(uuid), dao_private.commission_command_v1(text, jsonb, text), dao_private.commission_admin_v1() to authenticated, service_role;

create function public.commission_v1(p_project_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$ select dao_private.commission_v1($1); $$;
create function public.commission_admin_v1() returns jsonb language sql stable security invoker set search_path='' as $$ select dao_private.commission_admin_v1(); $$;
create function public.commission_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.commission_command_v1($1, $2, $3); $$;
revoke all on function public.commission_v1(uuid), public.commission_admin_v1(), public.commission_command_v1(text, jsonb, text) from public, anon;
grant execute on function public.commission_v1(uuid), public.commission_admin_v1(), public.commission_command_v1(text, jsonb, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
