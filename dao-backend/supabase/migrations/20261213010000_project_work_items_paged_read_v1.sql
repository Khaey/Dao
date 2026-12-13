-- #619 F2 — Lecture paginée des ouvrages d'un chantier (refonte métier CLAUDE 2).
--
-- La lecture historique `project_work_items_snapshot_v1` renvoie tous les ouvrages de tous les lots
-- en un seul document (≈ 15 Mo et plus de 2 s à 20 000 ouvrages). Cette migration AJOUTE trois
-- lectures rétrocompatibles ; l'ancienne fonction est conservée telle quelle et les écrans migrent
-- un par un (exigence PILOT 14) :
--   * project_work_items_summary_v1(project) : lots, sous-lots et compteurs, sans les ouvrages ;
--   * project_work_items_page_v1(project, query) : une page filtrée (lot, sous-lot, confirmation,
--     origine, texte) avec curseur stable ;
--   * project_work_item_v1(item) : une occurrence, pour rafraîchir une ligne après une commande.
-- Mêmes droits que l'instantané (dao_private.btp_estimate_access) : mêmes refus pour un autre Client,
-- un Artisan ou un gestionnaire non affecté. Lecture seule : aucune donnée modifiée.

begin;

create index if not exists project_work_items_page_idx
  on public.project_work_items(project_id, request_id, ordinal, created_at, id) where status = 'active';
create index if not exists btp_takeoffs_work_item_idx
  on public.btp_takeoffs(project_work_item_id) where project_work_item_id is not null;

-- Compteurs par lot et par sous-lot, en une passe sur les occurrences actives du chantier.
create function dao_private.project_work_items_summary_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_catalog jsonb;
begin
  if auth.uid() is null or p_project_id is null or not dao_private.btp_estimate_access(p_project_id) then
    raise exception using errcode='42501', message='project work items access required';
  end if;
  select jsonb_build_object('id', v.id, 'code', v.code) into v_catalog from public.btp_catalog_versions v
    where v.status = 'published' and v.country_code = 'TN' order by v.effective_from desc limit 1;
  return (
    with tk as (
      select x.project_work_item_id as id, count(*) as n, count(*) filter (where x.validated_revision is not null) as validated
      from public.btp_takeoffs x where x.project_id = p_project_id and x.project_work_item_id is not null
      group by x.project_work_item_id
    ), items as (
      select i.request_id, i.sub_lot_id, i.confirmation, i.work_id,
             coalesce(t.n, 0) as takeoffs, coalesce(t.validated, 0) as validated
      from public.project_work_items i
      left join tk t on t.id = i.id
      where i.project_id = p_project_id and i.status = 'active'
        and exists (select 1 from public.project_requests r where r.id = i.request_id and r.status <> 'withdrawn')
    ), per_lot as (
      select request_id, count(*) as n, count(*) filter (where confirmation = 'to_confirm') as to_confirm,
             count(*) filter (where work_id is null) as custom, count(*) filter (where takeoffs > 0) as measured,
             count(*) filter (where validated > 0) as validated
      from items group by request_id
    ), per_sub as (
      select request_id, sub_lot_id, count(*) as n from items group by request_id, sub_lot_id
    )
    select jsonb_build_object(
      'projectId', p_project_id,
      'canEdit', dao_private.owner(p_project_id),
      'catalogVersion', v_catalog,
      'totals', jsonb_build_object(
        'items', coalesce((select sum(n) from per_lot), 0), 'toConfirm', coalesce((select sum(to_confirm) from per_lot), 0),
        'custom', coalesce((select sum(custom) from per_lot), 0), 'measured', coalesce((select sum(measured) from per_lot), 0),
        'validated', coalesce((select sum(validated) from per_lot), 0)),
      'lots', (select coalesce(jsonb_agg(jsonb_build_object(
          'requestId', r.id, 'requestVersionId', rv.id, 'requestVersion', rv.version_no, 'title', rv.title, 'tradeId', rv.trade_id,
          'status', r.status, 'lockReason', dao_private.project_work_item_lock_reason(r.id),
          'awarded', exists (select 1 from public.award_items ai where ai.request_id = r.id and ai.active),
          'itemCount', coalesce(pl.n, 0), 'toConfirmCount', coalesce(pl.to_confirm, 0), 'customCount', coalesce(pl.custom, 0),
          'measuredCount', coalesce(pl.measured, 0), 'validatedCount', coalesce(pl.validated, 0),
          'withoutSubLotCount', coalesce((select ps.n from per_sub ps where ps.request_id = r.id and ps.sub_lot_id is null), 0),
          'subLots', (select coalesce(jsonb_agg(jsonb_build_object('id', s.sub_lot_id, 'title', s.title, 'ordinal', s.ordinal,
                'itemCount', coalesce((select ps.n from per_sub ps where ps.request_id = r.id and ps.sub_lot_id = s.sub_lot_id), 0))
              order by s.ordinal), '[]'::jsonb)
            from public.request_sub_lot_versions s where s.request_version_id = rv.id)
        ) order by r.created_at, r.id), '[]'::jsonb)
        from public.project_requests r
        join lateral (select x.* from public.project_request_versions x where x.request_id = r.id order by x.version_no desc limit 1) rv on true
        left join per_lot pl on pl.request_id = r.id
        where r.project_id = p_project_id and r.status <> 'withdrawn'),
      'removedCount', (select count(*) from public.project_work_items i where i.project_id = p_project_id and i.status = 'removed'))
  );
end; $$;

-- Une page d'occurrences actives. Ordre stable identique à l'instantané :
-- lot (création, id), puis ordre, création et id de l'occurrence. Curseur opaque côté client.
create function dao_private.project_work_items_page_v1(p_project_id uuid, p_query jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  q jsonb := coalesce(p_query, '{}'::jsonb);
  v_limit integer; v_request uuid; v_sub text; v_conf text; v_origin text; v_text text; c jsonb;
  v_items jsonb; v_total bigint; v_next jsonb; v_more boolean; v_like text;
begin
  if auth.uid() is null or p_project_id is null or not dao_private.btp_estimate_access(p_project_id) then
    raise exception using errcode='42501', message='project work items access required';
  end if;
  if jsonb_typeof(q) <> 'object' then raise exception using errcode='22023', message='query must be an object'; end if;
  v_limit := coalesce((q->>'limit')::integer, 200);
  if v_limit < 1 or v_limit > 500 then raise exception using errcode='22023', message='limit must be between 1 and 500'; end if;
  v_request := nullif(q->>'requestId', '')::uuid;
  v_sub := nullif(q->>'subLotId', '');          -- uuid, ou 'none' pour les ouvrages sans sous-lot
  if v_sub is not null and v_sub <> 'none' then perform v_sub::uuid; end if;
  v_conf := nullif(q->>'confirmation', '');
  if v_conf is not null and v_conf not in ('selected', 'to_confirm') then raise exception using errcode='22023', message='invalid confirmation'; end if;
  v_origin := nullif(q->>'origin', '');
  v_text := nullif(btrim(q->>'q'), '');
  if v_text is not null and length(v_text) > 100 then raise exception using errcode='22023', message='search text too long'; end if;
  c := q->'cursor';
  if c is not null and jsonb_typeof(c) not in ('object', 'null') then raise exception using errcode='22023', message='invalid cursor'; end if;
  if jsonb_typeof(c) = 'null' then c := null; end if;

  if v_text is not null then
    v_like := '%' || replace(replace(replace(v_text, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  select count(*) into v_total
  from public.project_work_items i
  join public.project_requests r on r.id = i.request_id and r.status <> 'withdrawn'
  where i.project_id = p_project_id and i.status = 'active'
    and (v_request is null or i.request_id = v_request)
    and (v_sub is null or (v_sub = 'none' and i.sub_lot_id is null) or (v_sub <> 'none' and i.sub_lot_id = v_sub::uuid))
    and (v_conf is null or i.confirmation = v_conf)
    and (v_origin is null or i.origin = v_origin)
    and (v_like is null or i.label ilike v_like or i.work_code ilike v_like);

  with cur as (  -- sous-lots de la version courante de chaque lot du chantier
    select s.sub_lot_id from public.project_requests r
    join lateral (select x.id from public.project_request_versions x where x.request_id = r.id order by x.version_no desc limit 1) rv on true
    join public.request_sub_lot_versions s on s.request_version_id = rv.id
    where r.project_id = p_project_id
  )
  select coalesce(jsonb_agg(dao_private.project_work_item_json(p.id) || jsonb_build_object('subLotCurrent',
           p.sub_lot_id is null or exists (select 1 from cur where cur.sub_lot_id = p.sub_lot_id))
         order by p.rn) filter (where p.rn <= v_limit), '[]'::jsonb),
         count(*) > v_limit,
         (array_agg(jsonb_build_object('rc', p.rc, 'rid', p.rid, 'ord', p.ord, 'ic', p.ic, 'id', p.id)) filter (where p.rn = v_limit))[1]
    into v_items, v_more, v_next
  from (
    select l.*, row_number() over (order by l.rc, l.rid, l.ord, l.ic, l.id) as rn from (
    select r.created_at as rc, r.id as rid, i.ordinal as ord, i.created_at as ic, i.id, i.request_id, i.sub_lot_id
    from public.project_work_items i
    join public.project_requests r on r.id = i.request_id and r.status <> 'withdrawn'
    where i.project_id = p_project_id and i.status = 'active'
    and (v_request is null or i.request_id = v_request)
    and (v_sub is null or (v_sub = 'none' and i.sub_lot_id is null) or (v_sub <> 'none' and i.sub_lot_id = v_sub::uuid))
    and (v_conf is null or i.confirmation = v_conf)
    and (v_origin is null or i.origin = v_origin)
    and (v_like is null or i.label ilike v_like or i.work_code ilike v_like)
      and (c is null or (r.created_at, r.id, i.ordinal, i.created_at, i.id)
           > ((c->>'rc')::timestamptz, (c->>'rid')::uuid, (c->>'ord')::integer, (c->>'ic')::timestamptz, (c->>'id')::uuid))
    order by r.created_at, r.id, i.ordinal, i.created_at, i.id
    limit v_limit + 1
    ) l
  ) p;

  return jsonb_build_object(
    'projectId', p_project_id,
    'total', v_total,
    'limit', v_limit,
    'items', v_items,
    'nextCursor', case when v_more then v_next end);
end; $$;

-- Une occurrence (active ou retirée), avec les mêmes droits que le chantier.
create function dao_private.project_work_item_v1(p_item_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_project uuid; v_request uuid; v_sub uuid;
begin
  select i.project_id, i.request_id, i.sub_lot_id into v_project, v_request, v_sub from public.project_work_items i where i.id = p_item_id;
  if auth.uid() is null or v_project is null or not dao_private.btp_estimate_access(v_project) then
    raise exception using errcode='42501', message='project work items access required';
  end if;
  return dao_private.project_work_item_json(p_item_id) || jsonb_build_object('projectId', v_project, 'subLotCurrent',
    v_sub is null or exists (select 1 from public.request_sub_lot_versions s where s.sub_lot_id = v_sub and s.request_version_id = (
      select x.id from public.project_request_versions x where x.request_id = v_request order by x.version_no desc limit 1)));
end; $$;

create function public.project_work_items_summary_v1(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.project_work_items_summary_v1($1); $$;
create function public.project_work_items_page_v1(p_project_id uuid, p_query jsonb default '{}'::jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.project_work_items_page_v1($1, $2); $$;
create function public.project_work_item_v1(p_item_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.project_work_item_v1($1); $$;

revoke all on function dao_private.project_work_items_summary_v1(uuid), dao_private.project_work_items_page_v1(uuid, jsonb),
  dao_private.project_work_item_v1(uuid) from public, anon, authenticated;
grant execute on function dao_private.project_work_items_summary_v1(uuid), dao_private.project_work_items_page_v1(uuid, jsonb),
  dao_private.project_work_item_v1(uuid) to authenticated, service_role;
revoke all on function public.project_work_items_summary_v1(uuid), public.project_work_items_page_v1(uuid, jsonb),
  public.project_work_item_v1(uuid) from public, anon;
grant execute on function public.project_work_items_summary_v1(uuid), public.project_work_items_page_v1(uuid, jsonb),
  public.project_work_item_v1(uuid) to authenticated, service_role;

commit;
