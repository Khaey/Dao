-- #619 C8 (suite) — Décision d'Ahmed (15/12/2026) : le propriétaire choisit les destinataires, peut masquer les montants,
-- définit la durée de validité et révoque à tout moment. Un lien PAR destinataire (révocable individuellement) ;
-- sans destinataire, un lien à copier. Les engins existants sont réutilisés : même table, mêmes lectures C5/C6.

alter table public.project_report_shares
  add column hide_amounts boolean not null default false,
  add column recipient_email text check (recipient_email is null or (length(recipient_email) <= 254 and recipient_email ~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$'));

create or replace function dao_private.project_report_shares_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op = 'DELETE' then raise exception using errcode='42501', message='project report shares are append-only'; end if;
  if old.revoked_at is not null or new.revoked_at is null
     or (new.id, new.created_at, new.project_id, new.created_by, new.token_hash, new.expires_at, new.hide_amounts, new.recipient_email)
        is distinct from (old.id, old.created_at, old.project_id, old.created_by, old.token_hash, old.expires_at, old.hide_amounts, old.recipient_email) then
    raise exception using errcode='42501', message='project report shares are append-only';
  end if;
  return new;
end; $$;

create or replace function dao_private.project_report_share_command_v1(p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_action text; v_project uuid; v_days integer; v_hide boolean; v_id uuid; v_recipients jsonb; v_email text; v_n integer;
  v_token text; v_share public.project_report_shares; v_created jsonb := '[]'::jsonb; v_title text;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_input) k where k not in ('action','projectId','shareId','days','hideAmounts','recipients')) then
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
    if p_input ? 'hideAmounts' and jsonb_typeof(p_input->'hideAmounts') <> 'boolean' then raise exception using errcode='22023', message='invalid hideAmounts'; end if;
    v_hide := coalesce((p_input->>'hideAmounts')::boolean, false);
    v_recipients := coalesce(p_input->'recipients', '[]'::jsonb);
    if jsonb_typeof(v_recipients) <> 'array' or jsonb_array_length(v_recipients) > 5 then raise exception using errcode='22023', message='invalid recipients'; end if;
    perform pg_advisory_xact_lock(hashtextextended(v_project::text || ':report-share', 0));
    v_n := greatest(jsonb_array_length(v_recipients), 1);
    if (select count(*) from public.project_report_shares where project_id = v_project and revoked_at is null and expires_at > now()) + v_n > 5 then
      raise exception using errcode='23514', message='too many active links', hint='report_share_limit'; end if;
    select coalesce((select pv.title from public.project_versions pv where pv.project_id = v_project order by pv.version_no desc limit 1), 'Chantier') into v_title;
    for v_email in select case when jsonb_array_length(v_recipients) = 0 then null else lower(btrim(r)) end
        from (select jsonb_array_elements_text(v_recipients) r union all select null where jsonb_array_length(v_recipients) = 0) x loop
      if v_email is not null and v_email !~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$' then raise exception using errcode='22023', message='invalid recipient'; end if;
      v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
      insert into public.project_report_shares(project_id, created_by, token_hash, expires_at, hide_amounts, recipient_email)
      values (v_project, actor, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), now() + make_interval(days => v_days), v_hide, v_email) returning * into v_share;
      v_created := v_created || jsonb_build_array(jsonb_build_object('shareId', v_share.id, 'token', v_token, 'recipientEmail', v_email, 'expiresAt', v_share.expires_at));
    end loop;
  elsif v_action = 'revoke' then
    update public.project_report_shares set revoked_at = now() where id = v_id and revoked_at is null;
  end if;
  return jsonb_build_object('projectId', v_project, 'title', v_title, 'hideAmounts', v_hide, 'created', v_created,
    'shares', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'createdAt', s.created_at, 'expiresAt', s.expires_at,
        'active', s.revoked_at is null and s.expires_at > now(), 'hideAmounts', s.hide_amounts, 'recipientEmail', s.recipient_email)
        order by s.created_at desc), '[]'::jsonb)
      from public.project_report_shares s where s.project_id = v_project and s.created_at > now() - interval '90 days'));
end; $$;

create or replace function dao_private.project_report_by_token_v1(p_token text) returns jsonb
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
    'amountsHidden', v_share.hide_amounts,
    'awarded', case when v_share.hide_amounts then jsonb_build_object('count', v_budget->'awarded'->'count') else v_budget->'awarded' end,
    'acceptedChanges', case when v_share.hide_amounts then jsonb_build_object('acceptedCount', v_budget->'acceptedChanges'->'acceptedCount') else v_budget->'acceptedChanges' end,
    'revisedAwardedMillimes', case when v_share.hide_amounts then null else v_budget->'revisedAwardedMillimes' end,
    'lots', (select coalesce(jsonb_agg(case when v_share.hide_amounts then jsonb_build_object('title', l->>'title')
        else jsonb_build_object('title', l->>'title', 'awardedMillimes', l->'awarded'->>'amountMillimes', 'revisedMillimes', l->'awarded'->>'revisedMillimes') end), '[]'::jsonb)
      from jsonb_array_elements(v_budget->'lots') l where l->'awarded' is not null and l->'awarded' <> 'null'::jsonb),
    'delays', (select coalesce(jsonb_agg(jsonb_build_object('title', d->>'title', 'kind', d->>'subjectKind', 'previousDate', d->>'previousDate',
        'newDate', d->>'newDate', 'daysLate', (d->>'daysLate')::int, 'cause', d->>'cause', 'at', d->>'at') order by d->>'at' desc), '[]'::jsonb)
      from jsonb_array_elements(v_delays->'items') d));
  return v_result;
end; $$;
