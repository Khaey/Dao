-- #915, décision d'Ahmed du 25/12/2026 : valider un nouveau chantier crée aussi son premier lot.
-- Des lots saisis : ce sont eux. Aucun lot saisi : un lot est créé depuis les informations du projet.
-- Tout tient dans une transaction ; l'identifiant choisi par l'écran rend une nouvelle tentative sans doublon.
-- Les commandes existantes (create_project_draft, add_project_request) et leurs droits sont inchangés.
begin;

create function dao_private.create_project_with_lots_v1(p_project_id uuid, p_project jsonb, p_lots jsonb default '[]'::jsonb)
returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  v_owner uuid; v_title text; v_description text; v_start date; v_end date; v_budget bigint; v_surface numeric;
  v_governorate uuid; v_type text; v_usage text; v_scale text; v_lots jsonb := coalesce(p_lots, '[]'::jsonb);
  v_lot jsonb; v_trade public.trades; v_trade_id uuid; v_count integer := 0;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  if not exists(select 1 from public.user_roles where user_id = auth.uid() and role = 'client') then
    raise exception using errcode='42501', message='client role required';
  end if;
  if p_project_id is null or jsonb_typeof(p_project) is distinct from 'object' or jsonb_typeof(v_lots) <> 'array' then
    raise exception using errcode='22023', message='project and lots are required';
  end if;
  if jsonb_array_length(v_lots) > 50 then
    raise exception using errcode='22023', message='too many lots';
  end if;

  v_title := btrim(coalesce(p_project->>'title', ''));
  v_description := btrim(coalesce(p_project->>'description', ''));
  v_type := coalesce(nullif(p_project->>'project_type', ''), 'other');
  v_usage := coalesce(nullif(p_project->>'usage_code', ''), 'unspecified');
  v_scale := coalesce(nullif(p_project->>'scale_code', ''), 'unspecified');
  v_surface := nullif(p_project->>'surface_m2', '')::numeric;
  v_start := nullif(p_project->>'desired_start_date', '')::date;
  v_end := nullif(p_project->>'desired_end_date', '')::date;
  v_budget := nullif(p_project->>'indicative_budget_millimes', '')::bigint;
  v_governorate := nullif(p_project->>'governorate_id', '')::uuid;
  if v_title = '' or v_governorate is null then
    raise exception using errcode='23514', message='title and governorate are required';
  end if;
  if v_end < v_start then
    raise exception using errcode='23514', message='desired end date must be on or after start date';
  end if;
  perform dao_private.require_project_profile_codes(v_usage, v_scale);

  -- Une seconde demande simultanée attend ici la première, puis reçoit le chantier déjà créé.
  insert into public.projects(id, client_id, project_type, surface_m2, desired_start_date, desired_end_date,
    indicative_budget_millimes, usage_code, scale_code)
  values(p_project_id, auth.uid(), v_type, v_surface, v_start, v_end, v_budget, v_usage, v_scale)
  on conflict (id) do nothing;
  if not found then
    select client_id into v_owner from public.projects where id = p_project_id;
    if v_owner is distinct from auth.uid() then
      raise exception using errcode='42501', message='project ownership required';
    end if;
    return jsonb_build_object('id', p_project_id, 'created', false);
  end if;

  insert into public.project_versions(project_id, version_no, title, description, governorate_id, delegation_id,
    locality_id, project_type, surface_m2, desired_start_date, desired_end_date, indicative_budget_millimes,
    usage_code, scale_code)
  values(p_project_id, 1, v_title, v_description, v_governorate, nullif(p_project->>'delegation_id', '')::uuid,
    nullif(p_project->>'locality_id', '')::uuid, v_type, v_surface, v_start, v_end, v_budget, v_usage, v_scale);

  if nullif(btrim(p_project->>'exact_address'), '') is not null then
    perform dao_private.upsert_project_private_details(p_project_id, btrim(p_project->>'exact_address'), null, null, null);
  end if;

  if jsonb_array_length(v_lots) = 0 then
    v_lots := jsonb_build_array(jsonb_build_object('trade_id', p_project->>'trade_id', 'title', v_title,
      'scope', v_description, 'budget_millimes', v_budget));
  end if;
  for v_lot in select value from jsonb_array_elements(v_lots) loop
    v_trade_id := nullif(v_lot->>'trade_id', '')::uuid;
    -- Métier inconnu du Client : « Entreprise générale », modifiable ensuite dans Travaux.
    select * into v_trade from public.trades
      where active and case when v_trade_id is null then code = 'general_contractor' else id = v_trade_id end;
    if v_trade.id is null then raise exception using errcode='23514', message='trade unavailable'; end if;
    if nullif(v_lot->>'budget_millimes', '')::bigint < 0 then
      raise exception using errcode='23514', message='lot budget must be positive';
    end if;
    perform dao_private.add_project_request(p_project_id, v_trade.id,
      coalesce(nullif(btrim(v_lot->>'title'), ''), v_trade.name_fr),
      coalesce(nullif(btrim(v_lot->>'scope'), ''), nullif(btrim(v_lot->>'title'), ''), v_trade.name_fr),
      nullif(v_lot->>'budget_millimes', '')::bigint);
    v_count := v_count + 1;
  end loop;
  return jsonb_build_object('id', p_project_id, 'created', true, 'lots', v_count);
end;
$$;

create function public.create_project_with_lots_v1(p_project_id uuid, p_project jsonb, p_lots jsonb default '[]'::jsonb)
returns jsonb language sql security invoker set search_path=''
as $$ select dao_private.create_project_with_lots_v1($1, $2, $3); $$;

revoke all on function dao_private.create_project_with_lots_v1(uuid, jsonb, jsonb),
  public.create_project_with_lots_v1(uuid, jsonb, jsonb) from public, anon;
grant execute on function dao_private.create_project_with_lots_v1(uuid, jsonb, jsonb),
  public.create_project_with_lots_v1(uuid, jsonb, jsonb) to authenticated;

commit;
