-- #619 E2 — Commandes groupées sur les ouvrages du chantier (refonte métier CLAUDE 2).
--
-- Une seule commande JWT `project_work_item_bulk_v1(action, input, clé)` pour agir sur jusqu'à
-- 500 occurrences à la fois, sans recharger l'instantané complet :
--   * add_many    : ajout d'ouvrages du référentiel publié ou libres (unité connue facultative),
--                   origine « manual » ou « import » (collage, CSV) avec la ligne source tracée ;
--   * move_many   : changement de sous-lot dans le même lot, ou déplacement vers un autre lot du
--                   chantier. L'identité d'une occurrence (lot, ouvrage) reste immuable : un
--                   déplacement entre lots retire l'occurrence d'origine et en crée une nouvelle,
--                   les deux événements se citant mutuellement. Refusé si l'occurrence a des métrés ;
--   * remove_many : retrait tracé (jamais de suppression), refusé si une occurrence a des métrés ;
--   * duplicate   : copie d'occurrences (sans métrés), dans leur lot ou dans un lot cible.
-- Règles identiques à la commande unitaire `project_work_item_command_v1` (conservée) : Client
-- propriétaire seulement, lots modifiables uniquement s'ils n'ont jamais été publiés ni attribués,
-- verrou commun avec la publication. Tout ou rien, rejouable par clé d'idempotence (même table de
-- reçus), un événement d'historique append-only par occurrence touchée. La réponse renvoie les
-- occurrences modifiées et les compteurs des lots touchés.

begin;

create function dao_private.project_work_item_bulk_lot_counts(p_request_ids uuid[]) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'requestId', r.id,
      'itemCount', (select count(*) from public.project_work_items i where i.request_id = r.id and i.status = 'active'),
      'withoutSubLotCount', (select count(*) from public.project_work_items i where i.request_id = r.id and i.status = 'active' and i.sub_lot_id is null),
      'subLots', (select coalesce(jsonb_agg(jsonb_build_object('id', s.sub_lot_id,
            'itemCount', (select count(*) from public.project_work_items i where i.request_id = r.id and i.status = 'active' and i.sub_lot_id = s.sub_lot_id))
          order by s.ordinal), '[]'::jsonb)
        from public.request_sub_lot_versions s
        where s.request_version_id = (select x.id from public.project_request_versions x where x.request_id = r.id order by x.version_no desc limit 1))
    ) order by r.created_at, r.id), '[]'::jsonb)
  from public.project_requests r where r.id = any(p_request_ids);
$$;

create function dao_private.project_work_item_bulk_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid(); v_hash text; prior dao_private.project_work_item_command_receipts; result jsonb;
  v_project uuid; v_target uuid; v_target_sub uuid; v_has_target boolean := false; v_origin text; v_source jsonb;
  v_requests uuid[]; v_reason text; v_req uuid; v_version uuid; v_bad integer; v_n integer;
  v_created uuid[] := '{}'; v_updated uuid[] := '{}'; v_removed uuid[] := '{}'; v_unchanged integer := 0;
  v_ids uuid[]; v_expected integer[];
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  if p_action not in ('add_many','move_many','remove_many','duplicate') or p_input is null or jsonb_typeof(p_input) <> 'object'
     or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$'
     or jsonb_typeof(p_input->'items') is distinct from 'array' or jsonb_array_length(p_input->'items') not between 1 and 500
     or exists (select 1 from jsonb_array_elements(p_input->'items') e where jsonb_typeof(e) <> 'object') then
    raise exception using errcode='22023', message='invalid bulk work item command';
  end if;
  v_hash := encode(sha256(convert_to(p_action || ':' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':work-item:' || p_idempotency_key, 0));
  select * into prior from dao_private.project_work_item_command_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.action <> p_action or prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    return prior.result;
  end if;

  -- Champs autorisés par action.
  if exists (select 1 from jsonb_object_keys(p_input) k where k <> all(case p_action
        when 'add_many' then array['requestId','items','origin','source']
        when 'remove_many' then array['items']
        else array['items','requestId','subLotId'] end)) then
    raise exception using errcode='22023', message='unexpected field'; end if;
  if exists (select 1 from jsonb_array_elements(p_input->'items') e, jsonb_object_keys(e) k where k <> all(case p_action
        when 'add_many' then array['subLotId','workId','label','unitCode','confirmation','line']
        when 'duplicate' then array['itemId']
        else array['itemId','expectedRevision'] end)) then
    raise exception using errcode='22023', message='unexpected item field'; end if;

  begin
    if p_input ? 'requestId' then v_target := (p_input->>'requestId')::uuid; v_has_target := true; end if;
    if p_input ? 'subLotId' then v_target_sub := nullif(p_input->>'subLotId', '')::uuid; end if;
    if p_action <> 'add_many' then
      select array_agg((e->>'itemId')::uuid order by o), array_agg((e->>'expectedRevision')::integer order by o)
        into v_ids, v_expected from jsonb_array_elements(p_input->'items') with ordinality x(e, o);
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception using errcode='22023', message='invalid identifier';
  end;
  if p_action = 'move_many' and not v_has_target then raise exception using errcode='22023', message='target lot required'; end if;
  if p_action = 'add_many' and not v_has_target then raise exception using errcode='22023', message='target lot required'; end if;
  if p_action <> 'add_many' and (array_position(v_ids, null) is not null
     or (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids)) then
    raise exception using errcode='22023', message='duplicate or missing work item'; end if;
  if p_action in ('move_many','remove_many') and array_position(v_expected, null) is not null then
    raise exception using errcode='22023', message='expected revision required'; end if;
  if p_action = 'duplicate' and p_input ? 'subLotId' and not v_has_target then
    raise exception using errcode='22023', message='target lot required'; end if;

  -- Chantier, droits et verrous (même ordre de verrouillage que la publication et la commande unitaire).
  if v_has_target then
    select project_id into v_project from public.project_requests where id = v_target;
    if v_project is null then raise exception using errcode='P0002', message='request not found'; end if;
  end if;
  if p_action <> 'add_many' then
    if (select count(*) from public.project_work_items where id = any(v_ids)) <> cardinality(v_ids) then
      raise exception using errcode='P0002', message='work item not found'; end if;
    if (select count(distinct project_id) from public.project_work_items where id = any(v_ids)) <> 1
       or (v_project is not null and exists (select 1 from public.project_work_items where id = any(v_ids) and project_id <> v_project)) then
      raise exception using errcode='22023', message='work items must belong to the same project'; end if;
    select project_id into v_project from public.project_work_items where id = v_ids[1];
  end if;
  if not dao_private.owner(v_project) then raise exception using errcode='42501', message='project owner required'; end if;
  perform 1 from public.projects where id = v_project for update;
  select array_agg(distinct x order by x) into v_requests from (
    select request_id as x from public.project_work_items where id = any(coalesce(v_ids, '{}'))
    union select v_target where v_target is not null) s;
  perform 1 from public.project_requests where id = any(v_requests) order by id for update;
  foreach v_req in array v_requests loop
    v_reason := dao_private.project_work_item_lock_reason(v_req);
    if v_reason is not null then
      raise exception using errcode='23514', message='published, awarded or submitted lots cannot change their works',
        hint='work_items_locked:' || v_reason, detail=v_req::text;
    end if;
  end loop;
  if v_target_sub is not null and not exists (
      select 1 from public.request_sub_lot_versions s where s.sub_lot_id = v_target_sub and s.request_id = v_target
        and s.request_version_id = (select x.id from public.project_request_versions x where x.request_id = v_target order by x.version_no desc limit 1)) then
    raise exception using errcode='22023', message='sub-lot is not part of this lot'; end if;

  if p_action <> 'add_many' then
    perform 1 from public.project_work_items where id = any(v_ids) order by id for update;
    if exists (select 1 from public.project_work_items where id = any(v_ids) and status <> 'active') then
      raise exception using errcode='23514', message='work item already removed'; end if;
    if p_action in ('move_many','remove_many') and exists (
        select 1 from unnest(v_ids, v_expected) u(id, rev) join public.project_work_items i on i.id = u.id where i.revision <> u.rev) then
      raise exception using errcode='40001', message='work item changed'; end if;
  end if;

  if p_action = 'add_many' then
    v_origin := coalesce(nullif(p_input->>'origin', ''), 'manual');
    if v_origin not in ('manual','import') then raise exception using errcode='22023', message='invalid origin'; end if;
    v_source := p_input->'source';
    if v_source is not null and (v_origin <> 'import' or jsonb_typeof(v_source) <> 'object'
        or exists (select 1 from jsonb_object_keys(v_source) k where k not in ('kind','name'))
        or coalesce(v_source->>'kind', '') not in ('paste','csv') or length(coalesce(v_source->>'name', '')) > 120) then
      raise exception using errcode='22023', message='invalid import source'; end if;
    select id into v_version from public.btp_catalog_versions where status = 'published' and country_code = 'TN' order by effective_from desc limit 1;

    create temporary table if not exists pg_temp.bulk_work_items(
      line_no integer, sub_lot_id uuid, work_id uuid, label text, unit_code text, confirmation text, src_line integer,
      w_code text, w_label text, w_unit text) on commit drop;
    truncate pg_temp.bulk_work_items;
    begin
      insert into pg_temp.bulk_work_items(line_no, sub_lot_id, work_id, label, unit_code, confirmation, src_line)
      select o, nullif(e->>'subLotId', '')::uuid, nullif(e->>'workId', '')::uuid,
             case when e ? 'label' then btrim(regexp_replace(coalesce(e->>'label', ''), '\s+', ' ', 'g')) end,
             nullif(e->>'unitCode', ''), coalesce(nullif(e->>'confirmation', ''), 'selected'),
             case when e ? 'line' then (e->>'line')::integer end
      from jsonb_array_elements(p_input->'items') with ordinality x(e, o);
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception using errcode='22023', message='invalid identifier';
    end;
    update pg_temp.bulk_work_items b set w_code = w.code, w_label = w.label_fr, w_unit = w.unit_code
      from public.btp_works w where w.id = b.work_id and w.catalog_version_id = v_version and w.active;
    select min(line_no) into v_bad from pg_temp.bulk_work_items where confirmation not in ('selected','to_confirm')
      or (src_line is not null and src_line < 1);
    if v_bad is not null then raise exception using errcode='22023', message='invalid confirmation or line', detail='item:' || v_bad; end if;
    select min(line_no) into v_bad from pg_temp.bulk_work_items where work_id is not null and (w_code is null or label is not null or unit_code is not null);
    if v_bad is not null then raise exception using errcode='22023', message='work is not in the published catalogue or keeps its catalogue label and unit', detail='item:' || v_bad; end if;
    select min(line_no) into v_bad from pg_temp.bulk_work_items where work_id is null and (label is null or length(label) not between 2 and 200 or label ~ '[<>{}]');
    if v_bad is not null then raise exception using errcode='22023', message='custom work label required (2 to 200 characters)', detail='item:' || v_bad; end if;
    select min(line_no) into v_bad from pg_temp.bulk_work_items b where unit_code is not null
      and not exists (select 1 from public.btp_units u where u.code = b.unit_code and u.active);
    if v_bad is not null then raise exception using errcode='22023', message='unknown unit', hint='unknown_unit', detail='item:' || v_bad; end if;
    select min(line_no) into v_bad from pg_temp.bulk_work_items b where sub_lot_id is not null and not exists (
      select 1 from public.request_sub_lot_versions s where s.sub_lot_id = b.sub_lot_id and s.request_id = v_target
        and s.request_version_id = (select x.id from public.project_request_versions x where x.request_id = v_target order by x.version_no desc limit 1));
    if v_bad is not null then raise exception using errcode='22023', message='sub-lot is not part of this lot', detail='item:' || v_bad; end if;

    with base as (select coalesce(max(ordinal), -1) + 1 as o from public.project_work_items where request_id = v_target),
    ins as (
      insert into public.project_work_items(project_id, request_id, sub_lot_id, catalog_version_id, work_id, work_code, label, unit_code,
        confirmation, origin, ordinal, created_by)
      select v_project, v_target, b.sub_lot_id, case when b.work_id is null then null else v_version end, b.work_id, b.w_code,
        coalesce(b.w_label, b.label), coalesce(b.w_unit, b.unit_code), b.confirmation, v_origin, base.o + b.line_no - 1, actor
      from pg_temp.bulk_work_items b cross join base order by b.line_no
      returning *
    ), ev as (
      insert into public.project_work_item_events(work_item_id, project_id, request_id, request_version_id, event_type, item_revision, actor_id, snapshot, detail)
      select ins.id, ins.project_id, ins.request_id,
        (select x.id from public.project_request_versions x where x.request_id = ins.request_id order by x.version_no desc limit 1),
        case when v_origin = 'import' then 'imported' else 'created' end, ins.revision, actor, to_jsonb(ins),
        jsonb_strip_nulls(jsonb_build_object('command', 'add_many', 'origin', v_origin, 'source', v_source,
          'line', (select b.src_line from pg_temp.bulk_work_items b where b.line_no = ins.ordinal - (select o from base) + 1)))
      from ins
      returning work_item_id
    )
    select array_agg(i.id order by i.ordinal) into v_created from ins i;

  elsif p_action = 'remove_many' then
    if exists (select 1 from public.btp_takeoffs t where t.project_work_item_id = any(v_ids)) then
      raise exception using errcode='23514', message='work item has takeoffs', hint='work_item_has_takeoffs',
        detail=(select string_agg(distinct t.project_work_item_id::text, ',') from public.btp_takeoffs t where t.project_work_item_id = any(v_ids));
    end if;
    with up as (
      update public.project_work_items set status = 'removed', removed_at = now(), removed_by = actor, revision = revision + 1, updated_at = now()
      where id = any(v_ids) returning *
    ), ev as (
      insert into public.project_work_item_events(work_item_id, project_id, request_id, request_version_id, event_type, item_revision, actor_id, snapshot, detail)
      select up.id, up.project_id, up.request_id,
        (select x.id from public.project_request_versions x where x.request_id = up.request_id order by x.version_no desc limit 1),
        'removed', up.revision, actor, to_jsonb(up), jsonb_build_object('command', 'remove_many')
      from up returning work_item_id
    )
    select array_agg(id) into v_removed from up;

  elsif p_action = 'move_many' then
    -- Même lot : seul le sous-lot change (occurrence conservée, métrés compris).
    select count(*) into v_unchanged from public.project_work_items where id = any(v_ids) and request_id = v_target and sub_lot_id is not distinct from v_target_sub;
    with up as (
      update public.project_work_items i set sub_lot_id = v_target_sub, revision = revision + 1, updated_at = now()
      where i.id = any(v_ids) and i.request_id = v_target and i.sub_lot_id is distinct from v_target_sub
      returning i.*
    ), ev as (
      insert into public.project_work_item_events(work_item_id, project_id, request_id, request_version_id, event_type, item_revision, actor_id, snapshot, detail)
      select up.id, up.project_id, up.request_id,
        (select x.id from public.project_request_versions x where x.request_id = up.request_id order by x.version_no desc limit 1),
        'updated', up.revision, actor, to_jsonb(up), jsonb_build_object('command', 'move_many')
      from up returning work_item_id
    )
    select coalesce(array_agg(id), '{}') into v_updated from up;

    -- Autre lot : l'identité (lot, ouvrage) est immuable, l'occurrence est retirée et recréée dans le lot cible.
    select array_agg(id order by ordinal, created_at, id) into v_ids from public.project_work_items
      where id = any(v_ids) and request_id <> v_target;
    if v_ids is not null then
      if exists (select 1 from public.btp_takeoffs t where t.project_work_item_id = any(v_ids)) then
        raise exception using errcode='23514', message='work item has takeoffs', hint='work_item_has_takeoffs',
          detail=(select string_agg(distinct t.project_work_item_id::text, ',') from public.btp_takeoffs t where t.project_work_item_id = any(v_ids));
      end if;
      create temporary table if not exists pg_temp.bulk_work_item_moves(old_id uuid, new_id uuid, pos integer) on commit drop;
      truncate pg_temp.bulk_work_item_moves;
      insert into pg_temp.bulk_work_item_moves(old_id, new_id, pos) select u.id, gen_random_uuid(), u.o from unnest(v_ids) with ordinality u(id, o);
      with base as (select coalesce(max(ordinal), -1) + 1 as o from public.project_work_items where request_id = v_target),
      ins as (
        insert into public.project_work_items(id, project_id, request_id, sub_lot_id, catalog_version_id, work_id, work_code, label, unit_code,
          confirmation, origin, ordinal, created_by)
        select m.new_id, i.project_id, v_target, v_target_sub, i.catalog_version_id, i.work_id, i.work_code, i.label, i.unit_code,
          i.confirmation, i.origin, base.o + m.pos - 1, actor
        from pg_temp.bulk_work_item_moves m join public.project_work_items i on i.id = m.old_id cross join base
        returning *
      )
      insert into public.project_work_item_events(work_item_id, project_id, request_id, request_version_id, event_type, item_revision, actor_id, snapshot, detail)
      select ins.id, ins.project_id, ins.request_id,
        (select x.id from public.project_request_versions x where x.request_id = ins.request_id order by x.version_no desc limit 1),
        'created', ins.revision, actor, to_jsonb(ins),
        jsonb_build_object('command', 'move_many', 'movedFrom', (select m.old_id from pg_temp.bulk_work_item_moves m where m.new_id = ins.id))
      from ins;
      with up as (
        update public.project_work_items i set status = 'removed', removed_at = now(), removed_by = actor, revision = revision + 1, updated_at = now()
        where i.id = any(v_ids) returning i.*
      )
      insert into public.project_work_item_events(work_item_id, project_id, request_id, request_version_id, event_type, item_revision, actor_id, snapshot, detail)
      select up.id, up.project_id, up.request_id,
        (select x.id from public.project_request_versions x where x.request_id = up.request_id order by x.version_no desc limit 1),
        'removed', up.revision, actor, to_jsonb(up),
        jsonb_build_object('command', 'move_many', 'movedTo', (select m.new_id from pg_temp.bulk_work_item_moves m where m.old_id = up.id))
      from up;
      select array_agg(new_id order by pos), array_agg(old_id order by pos) into v_created, v_removed from pg_temp.bulk_work_item_moves;
    end if;
    if cardinality(v_updated) + cardinality(v_created) = 0 then
      raise exception using errcode='22023', message='nothing to change'; end if;

  else -- duplicate
    create temporary table if not exists pg_temp.bulk_work_item_copies(old_id uuid, new_id uuid, pos integer) on commit drop;
    truncate pg_temp.bulk_work_item_copies;
    insert into pg_temp.bulk_work_item_copies(old_id, new_id, pos) select u.id, gen_random_uuid(), u.o from unnest(v_ids) with ordinality u(id, o);
    with base as (select r.id as request_id, coalesce(max(i.ordinal), -1) + 1 as o
        from public.project_requests r left join public.project_work_items i on i.request_id = r.id
        where r.id = any(v_requests) group by r.id),
    src as (
      select c.new_id, c.pos, i.*, coalesce(v_target, i.request_id) as dest,
        row_number() over (partition by coalesce(v_target, i.request_id) order by c.pos) as rn
      from pg_temp.bulk_work_item_copies c join public.project_work_items i on i.id = c.old_id
    ),
    ins as (
      insert into public.project_work_items(id, project_id, request_id, sub_lot_id, catalog_version_id, work_id, work_code, label, unit_code,
        confirmation, origin, ordinal, created_by)
      select s.new_id, s.project_id, s.dest,
        case when v_has_target then v_target_sub
             when s.sub_lot_id is not null and exists (select 1 from public.request_sub_lot_versions sv where sv.sub_lot_id = s.sub_lot_id
               and sv.request_version_id = (select x.id from public.project_request_versions x where x.request_id = s.request_id order by x.version_no desc limit 1))
             then s.sub_lot_id end,
        s.catalog_version_id, s.work_id, s.work_code, s.label, s.unit_code, s.confirmation,
        case when s.origin = 'import' then 'import' else 'manual' end, b.o + s.rn - 1, actor
      from src s join base b on b.request_id = s.dest
      returning *
    )
    insert into public.project_work_item_events(work_item_id, project_id, request_id, request_version_id, event_type, item_revision, actor_id, snapshot, detail)
    select ins.id, ins.project_id, ins.request_id,
      (select x.id from public.project_request_versions x where x.request_id = ins.request_id order by x.version_no desc limit 1),
      'created', ins.revision, actor, to_jsonb(ins),
      jsonb_build_object('command', 'duplicate', 'duplicatedFrom', (select c.old_id from pg_temp.bulk_work_item_copies c where c.new_id = ins.id))
    from ins;
    select array_agg(new_id order by pos) into v_created from pg_temp.bulk_work_item_copies;
  end if;

  select array_agg(distinct x) into v_requests from (
    select request_id as x from public.project_work_items where id = any(v_created || v_updated || v_removed)) s;
  v_n := cardinality(v_created) + cardinality(v_updated);
  result := jsonb_build_object(
    'projectId', v_project,
    'action', p_action,
    'counts', jsonb_build_object('created', cardinality(v_created), 'updated', cardinality(v_updated),
      'removed', cardinality(v_removed), 'unchanged', v_unchanged),
    'createdIds', to_jsonb(v_created),
    'updatedIds', to_jsonb(v_updated),
    'removedIds', to_jsonb(v_removed),
    'items', (select coalesce(jsonb_agg(dao_private.project_work_item_json(i.id) || jsonb_build_object('subLotCurrent',
          i.sub_lot_id is null or exists (select 1 from public.request_sub_lot_versions s where s.sub_lot_id = i.sub_lot_id and s.request_version_id = (
            select x.id from public.project_request_versions x where x.request_id = i.request_id order by x.version_no desc limit 1)))
        order by i.request_id, i.ordinal, i.id), '[]'::jsonb)
      from public.project_work_items i where v_n > 0 and i.id = any(v_created || v_updated)),
    'lots', dao_private.project_work_item_bulk_lot_counts(v_requests),
    'totals', jsonb_build_object('items', (select count(*) from public.project_work_items i
        join public.project_requests r on r.id = i.request_id and r.status <> 'withdrawn'
        where i.project_id = v_project and i.status = 'active'),
      'removed', (select count(*) from public.project_work_items i where i.project_id = v_project and i.status = 'removed')));
  insert into dao_private.project_work_item_command_receipts(actor_id, idempotency_key, action, payload_sha256, result)
  values (actor, p_idempotency_key, p_action, v_hash, result);
  return result;
end; $$;

create function public.project_work_item_bulk_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.project_work_item_bulk_v1($1, $2, $3); $$;

revoke all on function dao_private.project_work_item_bulk_lot_counts(uuid[]), dao_private.project_work_item_bulk_v1(text, jsonb, text)
  from public, anon, authenticated;
grant execute on function dao_private.project_work_item_bulk_v1(text, jsonb, text) to authenticated, service_role;
grant execute on function dao_private.project_work_item_bulk_lot_counts(uuid[]) to service_role;
revoke all on function public.project_work_item_bulk_v1(text, jsonb, text) from public, anon;
grant execute on function public.project_work_item_bulk_v1(text, jsonb, text) to authenticated, service_role;

commit;
