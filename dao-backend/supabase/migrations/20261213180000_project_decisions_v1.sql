-- #619 C3 : boîte « Décisions » du chantier. Lecture agrégée, en lecture seule, de tout ce qui attend
-- une acceptation ou une validation : modifications de périmètre, métrés soumis, situations de travaux,
-- réserves. Aucune table, aucun effet juridique ou financier, aucune extension de droits : chaque ligne
-- n'est visible que si l'appelant voit déjà l'objet source, et `mine` reprend la règle de la commande
-- source (la décision elle-même reste prise par les RPC existantes).
begin;

create function dao_private.project_decisions_v1(p_project_id uuid, p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 200);
  v_owner boolean; v_manager boolean; v_client_validates boolean; v_result jsonb;
begin
  if v_uid is null or not dao_private.account_active(v_uid) then
    raise exception using errcode = '42501', message = 'authentication required';
  end if;
  if not dao_private.can_view_project(p_project_id) then
    raise exception using errcode = '42501', message = 'project access required';
  end if;
  v_owner := dao_private.owner(p_project_id);
  v_manager := dao_private.manages_project(p_project_id);
  v_client_validates := v_owner and coalesce((dao_private.resolve_setting('takeoffs.client_validation', v_uid, 'client', p_project_id)->>'value')::boolean, false);

  with rows as (
    -- Modifications de périmètre : décision de la partie qui n'a pas proposé.
    select 'scope_change'::text as kind, c.id, c.award_item_id, ('Modification de périmètre')::text as title,
           c.reason as detail, c.created_at as since, p.party as party,
           (p.party is not null and p.party <> c.proposer_role) as mine, 'scope'::text as target
    from public.lot_scope_changes c
    cross join lateral (select dao_private.lot_scope_party(c.award_item_id) as party) p
    where c.project_id = p_project_id and c.state = 'pending' and (p.party is not null or v_manager)
    union all
    -- Métrés soumis : validation par le gestionnaire ou, si le réglage l'autorise, par le Client.
    select 'takeoff', t.id, null, t.label, null, t.updated_at,
           case when v_owner then 'client' else 'manager' end, (v_manager or v_client_validates), 'takeoffs'
    from public.btp_takeoffs t
    where t.project_id = p_project_id and t.status = 'submitted' and (v_owner or v_manager)
    union all
    -- Situations de travaux : revue puis validation technique par le Client ; revue aussi par le gestionnaire.
    select 'situation', s.id, null, 'Situation du ' || s.period_start || ' au ' || s.period_end, null, s.updated_at,
           case when v_owner then 'client' when v_manager then 'manager' else 'contractor' end,
           ((v_owner and s.status in ('submitted','under_review')) or (v_manager and s.status = 'submitted')), 'situations'
    from public.site_work_situations s
    where s.project_id = p_project_id and s.status in ('submitted','under_review')
      and (v_owner or v_manager or exists(select 1 from public.contractor_profiles cp where cp.id = s.contractor_id and cp.user_id = v_uid))
    union all
    -- Réserves : correction déclarée à confirmer par le Client ; correction à déclarer par l'Artisan.
    select 'reserve', r.id, r.award_item_id, r.title, r.description, r.updated_at, a.role,
           ((a.role = 'client' and r.status = 'correction_declared')
            or (a.role = 'contractor' and r.status in ('open','reopened','recheck_requested'))), 'reserves'
    from public.site_technical_reserves r
    cross join lateral (select dao_private.site_technical_actor_role(r.project_id, r.award_item_id) as role) a
    where r.project_id = p_project_id and r.status in ('open','reopened','recheck_requested','correction_declared')
      and a.role is not null
  ), ranked as (
    select *, row_number() over (order by mine desc, since asc, id) as rn from rows
  )
  select jsonb_build_object(
    'projectId', p_project_id,
    'viewerRole', case when v_owner then 'client' when v_manager then 'manager' else 'contractor' end,
    'total', (select count(*) from ranked),
    'mineCount', (select count(*) from ranked where mine),
    'byKind', coalesce((select jsonb_object_agg(kind, jsonb_build_object('total', n, 'mine', m))
                        from (select kind, count(*) n, count(*) filter (where mine) m from ranked group by kind) k), '{}'::jsonb),
    'limit', v_limit,
    'truncated', (select count(*) from ranked) > v_limit,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', kind, 'id', id, 'awardItemId', award_item_id, 'title', title, 'detail', detail,
        'since', since, 'mine', mine, 'target', target) order by rn)
      from ranked where rn <= v_limit), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function dao_private.project_decisions_v1(uuid, integer) from public, anon, authenticated;
grant execute on function dao_private.project_decisions_v1(uuid, integer) to authenticated, service_role;

create function public.project_decisions_v1(p_project_id uuid, p_limit integer default 100) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.project_decisions_v1($1, $2); $$;
revoke all on function public.project_decisions_v1(uuid, integer) from public, anon;
grant execute on function public.project_decisions_v1(uuid, integer) to authenticated, service_role;

commit;
