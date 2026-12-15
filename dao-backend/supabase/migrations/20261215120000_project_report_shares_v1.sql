-- #619 C8 — Lien partageable du rapport de situation. Décision d'Ahmed (15/12/2026) : lien et e-mail AVEC montants.
--
-- Le lien donne une lecture seule d'un instantané du rapport : titre du chantier, attribué, modifications acceptées,
-- attribué révisé, lots (titre, attribué, révisé) et reports de dates avec cause. Jamais l'estimation privée, les noms
-- des titulaires, les commentaires ni les documents. Jeton aléatoire de 64 caractères, seul son hash est stocké, expiration
-- (14 jours par défaut, 30 au plus), révocation immédiate, 5 liens actifs au plus par chantier. Aucun effet contractuel.

create table public.project_report_shares (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  project_id uuid not null references public.projects,
  created_by uuid not null references auth.users,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);
create index project_report_shares_project_idx on public.project_report_shares(project_id, created_at desc);
alter table public.project_report_shares enable row level security;
revoke all on public.project_report_shares from public, anon, authenticated;
grant select, insert, update on public.project_report_shares to service_role;

-- Seule la révocation (revoked_at : null -> date) est permise ; aucune suppression, aucune autre modification.
create function dao_private.project_report_shares_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op = 'DELETE' then raise exception using errcode='42501', message='project report shares are append-only'; end if;
  if old.revoked_at is not null or new.revoked_at is null
     or (new.id, new.created_at, new.project_id, new.created_by, new.token_hash, new.expires_at)
        is distinct from (old.id, old.created_at, old.project_id, old.created_by, old.token_hash, old.expires_at) then
    raise exception using errcode='42501', message='project report shares are append-only';
  end if;
  return new;
end; $$;
revoke all on function dao_private.project_report_shares_guard() from public, anon, authenticated;
create trigger project_report_shares_guard before update or delete on public.project_report_shares
  for each row execute function dao_private.project_report_shares_guard();

-- Gestion des liens : Client propriétaire ou gestionnaire affecté. Le jeton n'est renvoyé qu'à la création.
create function dao_private.project_report_share_command_v1(p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_action text; v_project uuid; v_days integer; v_token text; v_share public.project_report_shares; v_id uuid;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_input) k where k not in ('action','projectId','shareId','days')) then
    raise exception using errcode='22023', message='invalid report share command'; end if;
  v_action := p_input->>'action';
  begin
    v_project := (p_input->>'projectId')::uuid; v_id := (p_input->>'shareId')::uuid;
  exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
  if v_action = 'revoke' then
    select project_id into v_project from public.project_report_shares where id = v_id;
  end if;
  if v_project is null or v_action not in ('create','revoke','list')
     or not (dao_private.owner(v_project) or dao_private.manages_project(v_project)) then
    raise exception using errcode='42501', message='report share access required'; end if;
  if v_action = 'create' then
    v_days := coalesce((p_input->>'days')::integer, 14);
    if v_days not between 1 and 30 then raise exception using errcode='22023', message='invalid expiry'; end if;
    perform pg_advisory_xact_lock(hashtextextended(v_project::text || ':report-share', 0));
    if (select count(*) from public.project_report_shares where project_id = v_project and revoked_at is null and expires_at > now()) >= 5 then
      raise exception using errcode='23514', message='too many active links', hint='report_share_limit'; end if;
    v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    insert into public.project_report_shares(project_id, created_by, token_hash, expires_at)
    values (v_project, actor, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), now() + make_interval(days => v_days)) returning * into v_share;
  elsif v_action = 'revoke' then
    update public.project_report_shares set revoked_at = now() where id = v_id and revoked_at is null;
  end if;
  return jsonb_build_object('projectId', v_project, 'token', v_token, 'shareId', v_share.id,
    'shares', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'createdAt', s.created_at, 'expiresAt', s.expires_at,
        'active', s.revoked_at is null and s.expires_at > now()) order by s.created_at desc), '[]'::jsonb)
      from public.project_report_shares s where s.project_id = v_project and s.created_at > now() - interval '90 days'));
end; $$;

-- Lecture publique par jeton : exécute les lectures existantes (budget C6, retards C5) au nom du Client propriétaire,
-- puis réduit le résultat aux champs partageables. Le contexte d'identité est restauré avant le retour.
create function dao_private.project_report_by_token_v1(p_token text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_share public.project_report_shares; v_owner uuid; v_prev text; v_budget jsonb; v_delays jsonb; v_title text; v_result jsonb;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;
  select * into v_share from public.project_report_shares
    where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and revoked_at is null and expires_at > now();
  if v_share.id is null then return null; end if;
  select p.client_id into v_owner from public.projects p where p.id = v_share.project_id and p.status <> 'archived';
  if v_owner is null then return null; end if;
  select current_setting('request.jwt.claim.sub', true) into v_prev;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  begin
    v_budget := dao_private.project_budget_v1(v_share.project_id);
    v_delays := dao_private.schedule_delays_v1(v_share.project_id);
  exception when others then
    perform set_config('request.jwt.claim.sub', coalesce(v_prev, ''), true);
    return null;
  end;
  perform set_config('request.jwt.claim.sub', coalesce(v_prev, ''), true);
  select coalesce((select pv.title from public.project_versions pv where pv.project_id = v_share.project_id order by pv.version_no desc limit 1), 'Chantier') into v_title;
  v_result := jsonb_build_object('title', v_title, 'generatedAt', now(), 'expiresAt', v_share.expires_at, 'nonContractual', true, 'currency', 'TND',
    'awarded', v_budget->'awarded', 'acceptedChanges', v_budget->'acceptedChanges', 'revisedAwardedMillimes', v_budget->'revisedAwardedMillimes',
    'lots', (select coalesce(jsonb_agg(jsonb_build_object('title', l->>'title',
        'awardedMillimes', l->'awarded'->>'amountMillimes', 'revisedMillimes', l->'awarded'->>'revisedMillimes')), '[]'::jsonb)
      from jsonb_array_elements(v_budget->'lots') l where l->'awarded' is not null and l->'awarded' <> 'null'::jsonb),
    'delays', (select coalesce(jsonb_agg(jsonb_build_object('title', d->>'title', 'kind', d->>'subjectKind', 'previousDate', d->>'previousDate',
        'newDate', d->>'newDate', 'daysLate', (d->>'daysLate')::int, 'cause', d->>'cause', 'at', d->>'at') order by d->>'at' desc), '[]'::jsonb)
      from jsonb_array_elements(v_delays->'items') d));
  return v_result;
end; $$;

revoke all on function dao_private.project_report_shares_guard() from public, anon, authenticated;
revoke all on function dao_private.project_report_share_command_v1(jsonb), dao_private.project_report_by_token_v1(text) from public, anon, authenticated;
grant execute on function dao_private.project_report_share_command_v1(jsonb) to authenticated, service_role;
grant execute on function dao_private.project_report_by_token_v1(text) to anon, authenticated, service_role;

create function public.project_report_share_command_v1(p_input jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.project_report_share_command_v1($1); $$;
create function public.project_report_by_token_v1(p_token text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.project_report_by_token_v1($1); $$;
revoke all on function public.project_report_share_command_v1(jsonb), public.project_report_by_token_v1(text) from public, anon;
grant execute on function public.project_report_share_command_v1(jsonb) to authenticated, service_role;
grant execute on function public.project_report_by_token_v1(text) to anon, authenticated, service_role;
