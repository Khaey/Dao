-- Abonnements par profil : formules, virement confirmé par l'Admin, essai, rappel et limites de la formule gratuite.
-- Désactivé à la livraison : tant que l'Admin n'active rien, aucune limite ne s'applique et rien ne change pour personne.
-- Aucun prélèvement ni renouvellement automatique. Une échéance dépassée est signalée ; seul l'Admin repasse un compte en gratuit.
-- Les limites portent uniquement sur une nouvelle action (chantier, offre, mission) ; l'existant reste toujours accessible.
begin;

create table dao_private.subscription_rules (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  trial_days integer not null default 30 check (trial_days between 0 and 90),
  reminder_days integer not null default 7 check (reminder_days between 0 and 60),
  grace_days integer not null default 15 check (grace_days between 0 and 90),
  account_holder text check (length(btrim(account_holder)) between 2 and 120),
  rib text check (rib is null or dao_private.valid_tunisian_rib(rib)),
  check (not enabled or (account_holder is not null and rib is not null))
);
insert into dao_private.subscription_rules default values;

-- `ready` : l'espace ou les fonctions existent dans D.A.O. ; ce qui n'est pas construit ne peut pas être vendu.
create table dao_private.subscription_profiles (
  profile text primary key check (profile in ('contractor','client','engineering','supplier')),
  position integer not null,
  charged boolean not null default false,
  ready boolean not null,
  check (ready or not charged)
);
insert into dao_private.subscription_profiles(profile, position, ready) values ('contractor',1,true), ('client',2,true), ('engineering',3,true), ('supplier',4,false);

-- `use_limit` : offres publiques par mois (Artisan), chantiers en cours (Client), missions en même temps (technique) ; null = illimité.
create table dao_private.subscription_plans (
  profile text not null references dao_private.subscription_profiles,
  plan text not null check (plan in ('free','pro','company')),
  price_millimes bigint not null check (price_millimes between 0 and 10000000),
  use_limit integer check (use_limit between 0 and 1000),
  ready boolean not null,
  primary key (profile, plan),
  check ((plan = 'free') = (price_millimes = 0)),
  check (plan = 'free' or use_limit is null)
);
insert into dao_private.subscription_plans(profile, plan, price_millimes, use_limit, ready) values
  ('contractor','free',0,3,true), ('contractor','pro',39000,null,true), ('contractor','company',99000,null,false),
  ('client','free',0,1,true), ('client','pro',29000,null,true),
  ('engineering','free',0,2,true), ('engineering','pro',59000,null,true),
  ('supplier','free',0,null,false), ('supplier','pro',49000,null,false);

create table dao_private.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users,
  profile text not null,
  plan text not null check (plan <> 'free'),
  kind text not null check (kind in ('trial','paid')),
  started_at timestamptz not null default now(),
  ends_on date not null,
  ended_at timestamptz,
  foreign key (profile, plan) references dao_private.subscription_plans
);
create unique index subscriptions_one_live on dao_private.subscriptions(user_id, profile) where ended_at is null;

create table dao_private.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users,
  profile text not null,
  plan text not null check (plan <> 'free'),
  months integer not null check (months in (1,3,12)),
  amount_millimes bigint not null check (amount_millimes > 0),
  reference text not null unique check (reference ~ '^ABO-[0-9A-F]{8}$'),
  state text not null default 'pending' check (state in ('pending','confirmed','rejected','cancelled')),
  declared_at timestamptz not null default clock_timestamp(),
  decided_at timestamptz,
  decided_by uuid references auth.users,
  reason text,
  foreign key (profile, plan) references dao_private.subscription_plans
);
create unique index subscription_payments_one_pending on dao_private.subscription_payments(user_id, profile) where state = 'pending';
create index subscription_payments_user on dao_private.subscription_payments(user_id, profile, declared_at desc);

create table dao_private.subscription_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  actor_id uuid not null references auth.users,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  action text not null,
  user_id uuid references auth.users,
  profile text,
  detail jsonb not null default '{}'::jsonb,
  unique (actor_id, idempotency_key)
);
create index subscription_events_user on dao_private.subscription_events(user_id, profile, action);
create function dao_private.subscription_events_append_only() returns trigger
language plpgsql set search_path='' as $$
begin raise exception using errcode='42501', message='Historique des abonnements en ajout seul'; end; $$;
create trigger subscription_events_append_only before update or delete on dao_private.subscription_events
  for each row execute function dao_private.subscription_events_append_only();

alter table dao_private.subscription_rules enable row level security;
alter table dao_private.subscription_profiles enable row level security;
alter table dao_private.subscription_plans enable row level security;
alter table dao_private.subscriptions enable row level security;
alter table dao_private.subscription_payments enable row level security;
alter table dao_private.subscription_events enable row level security;
revoke all on dao_private.subscription_rules, dao_private.subscription_profiles, dao_private.subscription_plans, dao_private.subscriptions,
  dao_private.subscription_payments, dao_private.subscription_events from public, anon, authenticated;

create function dao_private.subscription_today() returns date
language sql stable set search_path='' as $$ select (now() at time zone 'Africa/Tunis')::date; $$;

create function dao_private.subscription_has_profile(p_user uuid, p_profile text) returns boolean
language sql stable security definer set search_path='' as $$
  select case p_profile
    when 'contractor' then exists(select 1 from public.contractor_profiles where user_id = p_user)
    when 'client' then exists(select 1 from public.user_roles where user_id = p_user and role = 'client')
    when 'engineering' then exists(select 1 from public.engineering_qualifications where user_id = p_user)
    else false end;
$$;

-- Une offre publique est une réponse à un DAO ouvert à tous, sans invitation. Sa révision ne compte pas une seconde fois.
create function dao_private.subscription_counts_bid(p_publication uuid, p_contractor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.publications p where p.id = p_publication and p.visibility = 'public'
    and not exists(select 1 from public.publication_recipients r where r.publication_id = p.id and r.contractor_id = p_contractor));
$$;

create function dao_private.subscription_used(p_user uuid, p_profile text) returns integer
language sql stable security definer set search_path='' as $$
  select case p_profile
    when 'client' then (select count(*)::int from public.projects p where p.client_id = p_user and p.status in ('draft','open')
      and coalesce((select e.event_type from public.project_closure_events e where e.project_id = p.id order by e.seq desc limit 1), 'reopened') <> 'closed')
    when 'contractor' then (select count(*)::int from (
      select v.bid_id from public.bid_versions v join public.contractor_profiles c on c.id = v.contractor_id
      where c.user_id = p_user and v.submitted_at is not null and dao_private.subscription_counts_bid(v.publication_id, v.contractor_id)
      group by v.bid_id having date_trunc('month', min(v.submitted_at) at time zone 'Africa/Tunis') = date_trunc('month', now() at time zone 'Africa/Tunis')) b)
    when 'engineering' then (select count(*)::int from public.engineering_mandates m where m.professional_id = p_user and m.status = 'active'
      and m.mandate_kind <> 'local_representative' and (m.ends_at is null or m.ends_at > now()))
    else 0 end;
$$;

-- Aucune limite si les abonnements ou le profil sont éteints. Une formule en retard reste ouverte jusqu'à la décision de l'Admin.
create function dao_private.subscription_limit(p_user uuid, p_profile text) returns integer
language sql stable security definer set search_path='' as $$
  select l.use_limit from dao_private.subscription_rules r
    join dao_private.subscription_profiles f on f.profile = p_profile and f.charged
    join dao_private.subscription_plans l on l.profile = f.profile and l.plan = coalesce(
      (select s.plan from dao_private.subscriptions s where s.user_id = p_user and s.profile = p_profile and s.ended_at is null), 'free')
  where r.enabled;
$$;

create function dao_private.subscription_require_room(p_user uuid, p_profile text) returns void
language plpgsql security definer set search_path='' as $$
declare v_limit integer := dao_private.subscription_limit(p_user, p_profile);
begin
  if v_limit is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('subscription:' || p_profile || ':' || p_user, 0));
  if dao_private.subscription_used(p_user, p_profile) < v_limit then return; end if;
  raise exception using errcode='P0001', hint='subscription_limit', message = case p_profile
    when 'client' then 'Votre formule gratuite est déjà utilisée par un chantier en cours. Clôturez-le ou choisissez une formule dans Mon abonnement.'
    when 'contractor' then 'Vous avez envoyé toutes les offres publiques gratuites de ce mois. Vos invitations restent ouvertes ; pour les autres DAO, voyez Mon abonnement.'
    else 'Vous suivez déjà toutes les missions de la formule gratuite. Terminez-en une ou choisissez une formule dans Mon abonnement.' end;
end; $$;

-- Seul le Client qui crée lui-même un chantier est concerné : ni un import technique, ni un chantier ouvert par quelqu'un d'autre.
create function dao_private.subscription_guard_project() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.client_id is not null and new.client_id = auth.uid() then perform dao_private.subscription_require_room(new.client_id, 'client'); end if;
  return new;
end; $$;
create trigger subscription_guard_project before insert on public.projects for each row execute function dao_private.subscription_guard_project();

create function dao_private.subscription_guard_bid() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if dao_private.subscription_counts_bid(new.publication_id, new.contractor_id)
     and not exists(select 1 from public.bid_versions v where v.bid_id = new.bid_id and v.id <> new.id and v.submitted_at is not null) then
    perform dao_private.subscription_require_room(dao_private.contractor_user(new.contractor_id), 'contractor');
  end if;
  return new;
end; $$;
create trigger subscription_guard_bid before update of status on public.bid_versions
  for each row when (old.status = 'draft' and new.status = 'submitted') execute function dao_private.subscription_guard_bid();

create function dao_private.subscription_guard_mandate() returns trigger
language plpgsql security definer set search_path='' as $$
begin perform dao_private.subscription_require_room(new.professional_id, 'engineering'); return new; end; $$;
create trigger subscription_guard_mandate before update of status on public.engineering_mandates
  for each row when (old.status = 'proposed' and new.status = 'active' and new.mandate_kind <> 'local_representative')
  execute function dao_private.subscription_guard_mandate();

create function dao_private.subscription_amount(p_price bigint, p_months integer) returns bigint
language sql immutable set search_path='' as $$ select p_price * case p_months when 12 then 10 else p_months end; $$;

create function dao_private.subscription_reference(p_user uuid, p_profile text) returns text
language sql stable security definer set search_path='' as $$
  select 'ABO-' || upper(substr(md5(p_user::text || ':' || p_profile || ':' ||
    (select count(*) from dao_private.subscription_payments where user_id = p_user and profile = p_profile)), 1, 8));
$$;

create function dao_private.subscription_trial_open(p_user uuid, p_profile text) returns boolean
language sql stable security definer set search_path='' as $$
  select (select trial_days > 0 from dao_private.subscription_rules)
    and not exists(select 1 from dao_private.subscriptions where user_id = p_user and profile = p_profile)
    and not exists(select 1 from dao_private.subscription_payments where user_id = p_user and profile = p_profile and state = 'pending');
$$;

create function dao_private.subscription_json(p_user uuid, p_profile text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('plan', s.plan, 'kind', s.kind, 'endsOn', s.ends_on, 'state', case
      when s.ends_on >= t.d and s.ends_on <= t.d + r.reminder_days then 'ending' when s.ends_on >= t.d then s.kind
      when s.ends_on + r.grace_days >= t.d then 'grace' else 'late' end)
  from dao_private.subscriptions s cross join dao_private.subscription_rules r cross join (select dao_private.subscription_today() d) t
  where s.user_id = p_user and s.profile = p_profile and s.ended_at is null;
$$;

create function dao_private.subscription_payment_json(p dao_private.subscription_payments) returns jsonb
language sql immutable set search_path='' as $$
  select jsonb_build_object('id', p.id, 'plan', p.plan, 'months', p.months, 'amountMillimes', p.amount_millimes::text, 'reference', p.reference,
    'state', p.state, 'declaredAt', p.declared_at, 'decidedAt', p.decided_at, 'reason', p.reason);
$$;

create function dao_private.subscription_plans_json(p_profile text, p_all boolean) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('plan', plan, 'priceMillimes', price_millimes::text, 'limit', use_limit, 'ready', ready) order by price_millimes), '[]'::jsonb)
  from dao_private.subscription_plans where profile = p_profile and (ready or p_all);
$$;

create function dao_private.subscription_mine_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid := auth.uid(); r dao_private.subscription_rules;
begin
  if u is null or not dao_private.account_active(u) then raise exception using errcode='42501', message='Compte actif requis'; end if;
  select * into r from dao_private.subscription_rules;
  return jsonb_build_object('trialDays', r.trial_days, 'profiles', coalesce((select jsonb_agg(jsonb_build_object(
      'profile', f.profile, 'charged', r.enabled and f.charged, 'plans', dao_private.subscription_plans_json(f.profile, false),
      'current', dao_private.subscription_json(u, f.profile), 'used', dao_private.subscription_used(u, f.profile),
      'canTry', r.enabled and f.charged and dao_private.subscription_trial_open(u, f.profile),
      'account', case when r.enabled and f.charged then jsonb_build_object('holder', r.account_holder, 'rib', r.rib, 'reference', dao_private.subscription_reference(u, f.profile)) end,
      'payments', coalesce((select jsonb_agg(dao_private.subscription_payment_json(p) order by p.declared_at desc)
        from (select * from dao_private.subscription_payments x where x.user_id = u and x.profile = f.profile and x.state <> 'cancelled' order by x.declared_at desc limit 12) p), '[]'::jsonb)
    ) order by f.position) from dao_private.subscription_profiles f where f.ready and dao_private.subscription_has_profile(u, f.profile)), '[]'::jsonb));
end; $$;

-- Entrée de menu : absente tant que rien ne concerne la personne.
create function dao_private.subscription_menu_v1() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from dao_private.subscriptions where user_id = auth.uid() and ended_at is null)
    or exists(select 1 from dao_private.subscription_rules r join dao_private.subscription_profiles f on f.charged
      where r.enabled and dao_private.subscription_has_profile(auth.uid(), f.profile));
$$;

create function dao_private.subscription_command_v1(p_action text, p_input jsonb, p_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid := auth.uid(); r dao_private.subscription_rules; v_profile text := p_input->>'profile'; l dao_private.subscription_plans;
  v_months integer; v_amount bigint; pay dao_private.subscription_payments;
begin
  if u is null or not dao_private.account_active(u) then raise exception using errcode='42501', message='Compte actif requis'; end if;
  if v_profile is null or not dao_private.subscription_has_profile(u, v_profile) then raise exception using errcode='42501', message='Profil non autorisé'; end if;
  perform pg_advisory_xact_lock(hashtextextended('subscription:' || v_profile || ':' || u, 0));
  if exists(select 1 from dao_private.subscription_events where actor_id = u and idempotency_key = p_key) then return dao_private.subscription_mine_v1(); end if;
  if p_action = 'cancel_payment' then
    update dao_private.subscription_payments set state = 'cancelled', decided_at = now(), decided_by = u
      where user_id = u and profile = v_profile and state = 'pending' returning * into pay;
    if not found then raise exception using errcode='23514', message='Aucun virement en attente', hint='subscription_changed'; end if;
  elsif p_action in ('start_trial','declare_payment') then
    select * into r from dao_private.subscription_rules;
    if not r.enabled or not exists(select 1 from dao_private.subscription_profiles where profile = v_profile and charged) then
      raise exception using errcode='23514', message='Abonnements non ouverts', hint='subscription_closed'; end if;
    select * into l from dao_private.subscription_plans where profile = v_profile and plan = p_input->>'plan' and plan <> 'free' and ready;
    if not found then raise exception using errcode='22023', message='Formule invalide'; end if;
    if p_action = 'start_trial' then
      if not dao_private.subscription_trial_open(u, v_profile) then raise exception using errcode='23514', message='Essai déjà utilisé', hint='subscription_trial_used'; end if;
      insert into dao_private.subscriptions(user_id, profile, plan, kind, ends_on) values (u, v_profile, l.plan, 'trial', dao_private.subscription_today() + r.trial_days);
    else
      v_months := (p_input->>'months')::integer;
      v_amount := dao_private.subscription_amount(l.price_millimes, v_months);
      -- Le montant vu à l'écran est celui qui a été viré : un prix changé entre-temps fait recharger la page.
      if v_amount is distinct from (p_input->>'amountMillimes')::bigint then raise exception using errcode='23514', message='Prix modifié', hint='subscription_changed'; end if;
      if exists(select 1 from dao_private.subscription_payments where user_id = u and profile = v_profile and state = 'pending') then
        raise exception using errcode='23514', message='Virement déjà signalé', hint='subscription_changed'; end if;
      insert into dao_private.subscription_payments(user_id, profile, plan, months, amount_millimes, reference)
        values (u, v_profile, l.plan, v_months, v_amount, dao_private.subscription_reference(u, v_profile)) returning * into pay;
    end if;
  else raise exception using errcode='22023', message='Action inconnue'; end if;
  insert into dao_private.subscription_events(actor_id, idempotency_key, action, user_id, profile, detail)
    values (u, p_key, p_action, u, v_profile, jsonb_strip_nulls(jsonb_build_object('plan', coalesce(l.plan, pay.plan), 'paymentId', pay.id, 'amountMillimes', pay.amount_millimes::text)));
  return dao_private.subscription_mine_v1();
end; $$;

create function dao_private.subscription_admin_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r dao_private.subscription_rules;
begin
  perform dao_private.settings_require_admin();
  select * into r from dao_private.subscription_rules;
  return jsonb_build_object(
    'rules', jsonb_build_object('enabled', r.enabled, 'trialDays', r.trial_days, 'reminderDays', r.reminder_days, 'graceDays', r.grace_days, 'accountHolder', r.account_holder, 'rib', r.rib),
    'profiles', (select jsonb_agg(jsonb_build_object('profile', f.profile, 'charged', f.charged, 'ready', f.ready, 'plans', dao_private.subscription_plans_json(f.profile, true)) order by f.position) from dao_private.subscription_profiles f),
    'receivedMillimes', (select coalesce(sum(amount_millimes), 0)::text from dao_private.subscription_payments
      where state = 'confirmed' and date_trunc('year', decided_at at time zone 'Africa/Tunis') = date_trunc('year', now() at time zone 'Africa/Tunis')),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('userId', k.user_id, 'profile', k.profile,
        'name', coalesce(case when k.profile = 'contractor' then (select c.business_name from public.contractor_profiles c where c.user_id = k.user_id limit 1) end,
          (select d.display_name from public.profiles d where d.user_id = k.user_id), a.email, 'Compte'),
        'current', dao_private.subscription_json(k.user_id, k.profile),
        'pending', (select dao_private.subscription_payment_json(p) from dao_private.subscription_payments p where p.user_id = k.user_id and p.profile = k.profile and p.state = 'pending'),
        'last', (select dao_private.subscription_payment_json(p) from dao_private.subscription_payments p where p.user_id = k.user_id and p.profile = k.profile and p.state = 'confirmed' order by p.decided_at desc limit 1)))
      from (select user_id, profile from dao_private.subscriptions where ended_at is null union select user_id, profile from dao_private.subscription_payments where state = 'pending') k
      join auth.users a on a.id = k.user_id), '[]'::jsonb));
end; $$;

create function dao_private.subscription_admin_command_v1(p_action text, p_input jsonb, p_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := dao_private.settings_require_admin(); r dao_private.subscription_rules; pay dao_private.subscription_payments; s dao_private.subscriptions;
  v_reason text := nullif(btrim(p_input->>'reason'), ''); v_user uuid := (p_input->>'userId')::uuid; v_profile text := p_input->>'profile'; v_event uuid := gen_random_uuid();
begin
  perform 1 from dao_private.subscription_rules for update;
  if exists(select 1 from dao_private.subscription_events where actor_id = actor and idempotency_key = p_key) then return dao_private.subscription_admin_v1(); end if;
  if p_action in ('reject','end') and (v_reason is null or length(v_reason) not between 5 and 500) then
    raise exception using errcode='22023', message='Motif obligatoire (5 à 500 caractères)'; end if;

  if p_action = 'set_rules' then
    update dao_private.subscription_rules set enabled = (p_input->>'enabled')::boolean, trial_days = (p_input->>'trialDays')::integer, reminder_days = (p_input->>'reminderDays')::integer,
      grace_days = (p_input->>'graceDays')::integer, account_holder = nullif(btrim(p_input->>'accountHolder'), ''), rib = nullif(regexp_replace(p_input->>'rib', '\s', '', 'g'), '');
  elsif p_action = 'set_profile' then
    update dao_private.subscription_profiles set charged = (p_input->>'charged')::boolean where profile = v_profile;
    if not found then raise exception using errcode='22023', message='Profil inconnu'; end if;
  elsif p_action = 'set_plan' then
    update dao_private.subscription_plans set price_millimes = case when plan = 'free' then 0 else (p_input->>'priceMillimes')::bigint end,
      use_limit = case when plan = 'free' then (p_input->>'limit')::integer end where profile = v_profile and plan = p_input->>'plan';
    if not found then raise exception using errcode='22023', message='Formule inconnue'; end if;
  elsif p_action in ('confirm','reject') then
    select * into pay from dao_private.subscription_payments where id = (p_input->>'paymentId')::uuid;
    if not found then raise exception using errcode='22023', message='Virement introuvable'; end if;
    v_user := pay.user_id; v_profile := pay.profile;
    perform pg_advisory_xact_lock(hashtextextended('subscription:' || v_profile || ':' || v_user, 0));
    update dao_private.subscription_payments set state = case p_action when 'confirm' then 'confirmed' else 'rejected' end, decided_at = now(), decided_by = actor, reason = v_reason
      where id = pay.id and state = 'pending';
    if not found then raise exception using errcode='23514', message='Virement déjà traité', hint='subscription_changed'; end if;
    if p_action = 'confirm' then
      -- Les jours déjà acquis ne sont jamais perdus.
      update dao_private.subscriptions set plan = pay.plan, kind = 'paid', ends_on = (greatest(ends_on, dao_private.subscription_today()) + make_interval(months => pay.months))::date
        where user_id = v_user and profile = v_profile and ended_at is null;
      if not found then insert into dao_private.subscriptions(user_id, profile, plan, kind, ends_on)
        values (v_user, v_profile, pay.plan, 'paid', (dao_private.subscription_today() + make_interval(months => pay.months))::date); end if;
    end if;
  elsif p_action in ('extend','end') then
    perform pg_advisory_xact_lock(hashtextextended('subscription:' || v_profile || ':' || v_user, 0));
    if p_action = 'extend' then
      if coalesce((p_input->>'days')::integer, 0) not between 1 and 365 then raise exception using errcode='22023', message='Durée invalide'; end if;
      update dao_private.subscriptions set ends_on = greatest(ends_on, dao_private.subscription_today()) + (p_input->>'days')::integer
        where user_id = v_user and profile = v_profile and ended_at is null returning * into s;
    else
      update dao_private.subscriptions set ended_at = now() where user_id = v_user and profile = v_profile and ended_at is null returning * into s;
    end if;
    if not found then raise exception using errcode='23514', message='Abonnement déjà terminé', hint='subscription_changed'; end if;
  else raise exception using errcode='22023', message='Action inconnue'; end if;

  insert into dao_private.subscription_events(id, actor_id, idempotency_key, action, user_id, profile, detail) values (v_event, actor, p_key, p_action, v_user, v_profile, p_input);
  if p_action in ('confirm','reject') then
    perform dao_private.emit_internal_notification(v_user, 'subscription_' || case p_action when 'confirm' then 'confirmed' else 'rejected' end, 'subscription_payment:' || pay.id,
      jsonb_build_object('subscription_ref', pay.id, 'workspace', case v_profile when 'contractor' then 'contractor' else 'client' end));
  end if;
  return dao_private.subscription_admin_v1();
end; $$;

create function public.send_subscription_reminders() returns integer
language plpgsql security definer set search_path='' as $$
declare r record; sent integer := 0;
begin
  for r in select s.id, s.user_id, s.profile, s.ends_on from dao_private.subscriptions s join dao_private.subscription_rules q on q.enabled
    where s.ended_at is null and s.ends_on between dao_private.subscription_today() and dao_private.subscription_today() + q.reminder_days
      and not exists(select 1 from public.notifications n where n.user_id = s.user_id and n.event_key = 'subscription_ending:' || s.id || ':' || s.ends_on)
    order by s.ends_on limit 200
  loop
    perform dao_private.emit_internal_notification(r.user_id, 'subscription_ending', 'subscription_ending:' || r.id || ':' || r.ends_on,
      jsonb_build_object('subscription_ref', r.id, 'ends_on', r.ends_on, 'workspace', case r.profile when 'contractor' then 'contractor' else 'client' end));
    sent := sent + 1;
  end loop;
  return sent;
end; $$;

-- Notifications sans chantier, comme celle de l'assurance ; le rappel disparaît dès que la date change.
do $$
declare d text; a text;
begin
  d := pg_get_functiondef('dao_private.notification_visible(public.notifications)'::regprocedure);
  a := $a$  pid:=dao_private.notification_uuid(n.payload->>'project_id');$a$;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'notification_visible: anchor count changed'; end if;
  execute replace(d, a, $b$  if n.kind in ('subscription_confirmed','subscription_rejected') then return exists(select 1 from dao_private.subscription_payments p
    where p.id=dao_private.notification_uuid(n.payload->>'subscription_ref') and p.user_id=auth.uid());
  elsif n.kind='subscription_ending' then return exists(select 1 from dao_private.subscriptions s
    where s.id=dao_private.notification_uuid(n.payload->>'subscription_ref') and s.user_id=auth.uid() and s.ended_at is null and s.ends_on::text=n.payload->>'ends_on'); end if;
$b$ || a);
  d := pg_get_functiondef('dao_private.my_notifications_s2(integer,timestamptz,uuid,boolean,boolean)'::regprocedure);
  a := $a$        else dao_private.notification_uuid(n.payload->>'project_id') end target_id$a$;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'my_notifications_s2: anchor count changed'; end if;
  execute replace(d, a, $b$        when n.kind like 'subscription\_%' then dao_private.notification_uuid(n.payload->>'subscription_ref')
$b$ || a);
end $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'dao_private'::regnamespace and p.proname like 'subscription\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
grant execute on function dao_private.subscription_mine_v1(), dao_private.subscription_menu_v1(), dao_private.subscription_command_v1(text, jsonb, text),
  dao_private.subscription_admin_v1(), dao_private.subscription_admin_command_v1(text, jsonb, text) to authenticated, service_role;
revoke all on function public.send_subscription_reminders() from public, anon, authenticated;
grant execute on function public.send_subscription_reminders() to service_role;

create function public.subscription_mine_v1() returns jsonb language sql stable security invoker set search_path='' as $$ select dao_private.subscription_mine_v1(); $$;
create function public.subscription_menu_v1() returns boolean language sql stable security invoker set search_path='' as $$ select dao_private.subscription_menu_v1(); $$;
create function public.subscription_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.subscription_command_v1($1, $2, $3); $$;
create function public.subscription_admin_v1() returns jsonb language sql stable security invoker set search_path='' as $$ select dao_private.subscription_admin_v1(); $$;
create function public.subscription_admin_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.subscription_admin_command_v1($1, $2, $3); $$;
revoke all on function public.subscription_mine_v1(), public.subscription_menu_v1(), public.subscription_command_v1(text, jsonb, text),
  public.subscription_admin_v1(), public.subscription_admin_command_v1(text, jsonb, text) from public, anon;
grant execute on function public.subscription_mine_v1(), public.subscription_menu_v1(), public.subscription_command_v1(text, jsonb, text),
  public.subscription_admin_v1(), public.subscription_admin_command_v1(text, jsonb, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
