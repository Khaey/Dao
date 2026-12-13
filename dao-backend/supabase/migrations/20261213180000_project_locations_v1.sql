-- #619 S1 — Axe « Où » des chantiers : emplacements sans limite de niveaux (refonte métier CLAUDE 2).
--
-- Décision d'Ahmed (10/12/2026) : axe FACULTATIF, hiérarchie générique (site → bâtiment/zone → niveau
-- → espace → …) sans limite fixe de niveaux, invisible tant qu'on ne s'en sert pas. Il ne détourne pas
-- les sous-lots : un emplacement dit OÙ se trouve un ouvrage, le lot et le sous-lot disent QUI le fait.
--
-- Choix de schéma :
-- * `project_locations` : arbre par chantier. `path` = chemin matérialisé (uuid des ancêtres puis de
--   l'emplacement lui-même) indexé en GIN : un sous-arbre se lit par `path @> array[id]`. Un déplacement
--   réécrit les chemins du sous-arbre dans la même transaction. Un retrait est un état tracé, jamais un
--   effacement. Garde technique anti-abus : 100 niveaux (aucune limite métier).
-- * `project_location_levels` : nom des niveaux renommable par chantier (« Bâtiment », « Aile »…) ;
--   sans ligne, un nom par défaut est proposé.
-- * `project_location_events` : historique APPEND-ONLY de chaque changement (instantané complet).
-- * `project_work_items.location_id` : FACULTATIF. Il suit la règle des ouvrages (#577) : modifiable
--   seulement tant que le lot n'a jamais été publié ni attribué. À la publication, le chemin des
--   emplacements (noms figés) est copié dans `publication_requests.works_scope`.
--
-- Droits (exigence PILOT 14 S1 : l'axe spatial n'étend JAMAIS les droits) :
-- * lecture de l'arbre : Client propriétaire, gestionnaire affecté, Admin (= `btp_estimate_access`,
--   mêmes droits que les ouvrages) ; écriture de l'arbre : Client propriétaire et gestionnaire affecté ;
--   classement des ouvrages : Client propriétaire seul (même règle que les autres commandes d'ouvrage).
-- * Artisan : AUCUNE lecture nouvelle. Il ne voit que les emplacements portés par les ouvrages de la
--   version publiée qu'il lit déjà (`publication_requests.works_scope`, RLS inchangée).
--
-- Lecture rétrocompatible : `project_work_items_page_v1` accepte une nouvelle clé facultative
-- `locationId` (sous-arbre, ou 'none') ; chaque occurrence expose `locationId`. Rien d'autre ne change.
begin;

create table public.project_locations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  project_id uuid not null references public.projects,
  parent_id uuid,
  path uuid[] not null,
  depth integer generated always as (cardinality(path) - 1) stored,
  name text not null check (length(btrim(name)) between 1 and 120),
  ordinal integer not null default 0 check (ordinal >= 0),
  status text not null default 'active' check (status in ('active', 'retired')),
  revision integer not null default 1 check (revision > 0),
  created_by uuid references auth.users,
  retired_at timestamptz,
  retired_by uuid references auth.users,
  unique (id, project_id),
  foreign key (parent_id, project_id) references public.project_locations(id, project_id),
  check (cardinality(path) between 1 and 100),
  check (path[cardinality(path)] = id),
  check ((parent_id is null) = (cardinality(path) = 1)),
  check ((status = 'retired') = (retired_at is not null))
);
create index project_locations_path_gin on public.project_locations using gin (path);
create index project_locations_children_idx on public.project_locations(project_id, parent_id, ordinal, created_at, id) where status = 'active';
create index project_locations_parent_idx on public.project_locations(parent_id) where parent_id is not null;

create table public.project_location_levels (
  project_id uuid not null references public.projects,
  depth integer not null check (depth between 0 and 99),
  label text not null check (length(btrim(label)) between 1 and 60),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users,
  primary key (project_id, depth)
);

create table public.project_location_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  project_id uuid not null references public.projects,
  location_id uuid,
  event_type text not null check (event_type in ('created', 'renamed', 'moved', 'reordered', 'retired', 'level_renamed', 'items_assigned')),
  revision integer check (revision is null or revision > 0),
  actor_id uuid references auth.users,
  snapshot jsonb check (snapshot is null or jsonb_typeof(snapshot) = 'object'),
  detail jsonb,
  foreign key (location_id, project_id) references public.project_locations(id, project_id)
);
create index project_location_events_location_idx on public.project_location_events(location_id, created_at, id) where location_id is not null;
create index project_location_events_project_idx on public.project_location_events(project_id, created_at desc);
create trigger project_location_events_append_only before update or delete on public.project_location_events
  for each row execute function dao_private.append_only();

create table dao_private.project_location_command_receipts (
  actor_id uuid not null,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  action text not null,
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_id, idempotency_key)
);

-- Chemin calculé à l'insertion (parent actif du même chantier) ; identité immuable ; jamais d'effacement.
create function dao_private.project_location_guard() returns trigger
language plpgsql set search_path='' as $$
declare v_parent public.project_locations;
begin
  if TG_OP = 'DELETE' then raise exception using errcode='23514', message='Emplacement : retrait tracé uniquement'; end if;
  if TG_OP = 'INSERT' then
    NEW.id := coalesce(NEW.id, gen_random_uuid());
    if NEW.parent_id is null then
      NEW.path := array[NEW.id];
    else
      select * into v_parent from public.project_locations where id = NEW.parent_id;
      if v_parent.id is null or v_parent.project_id <> NEW.project_id or v_parent.status <> 'active' then
        raise exception using errcode='22023', message='parent location must be an active location of the same project';
      end if;
      if cardinality(v_parent.path) >= 100 then raise exception using errcode='22023', message='location tree too deep'; end if;
      NEW.path := v_parent.path || NEW.id;
    end if;
    return NEW;
  end if;
  -- Un emplacement retiré reste figé (nom, état, révision) ; il suit seulement un déplacement de son ancêtre.
  if NEW.id <> OLD.id or NEW.project_id <> OLD.project_id or NEW.created_at <> OLD.created_at
     or (OLD.status = 'retired' and (NEW.status <> 'retired' or NEW.name <> OLD.name or NEW.revision <> OLD.revision)) then
    raise exception using errcode='23514', message='Emplacement : identité immuable';
  end if;
  return NEW;
end; $$;
create trigger project_locations_guard before insert or update or delete on public.project_locations
  for each row execute function dao_private.project_location_guard();

alter table public.project_locations enable row level security;
alter table public.project_location_levels enable row level security;
alter table public.project_location_events enable row level security;
revoke all on public.project_locations, public.project_location_levels, public.project_location_events from public, anon, authenticated;
grant select, insert, update, delete on public.project_locations, public.project_location_levels, public.project_location_events to service_role;
revoke all on dao_private.project_location_command_receipts from public, anon, authenticated;
-- Lecture directe et RPC : mêmes droits que les ouvrages du chantier. Écriture uniquement par commande.
create policy project_locations_private_read on public.project_locations for select to authenticated
  using (dao_private.btp_estimate_access(project_id));
create policy project_location_levels_private_read on public.project_location_levels for select to authenticated
  using (dao_private.btp_estimate_access(project_id));
create policy project_location_events_private_read on public.project_location_events for select to authenticated
  using (dao_private.btp_estimate_access(project_id));

-- Emplacement facultatif d'une occurrence d'ouvrage.
alter table public.project_work_items add column location_id uuid;
alter table public.project_work_items add constraint project_work_items_location_fk
  foreign key (location_id, project_id) references public.project_locations(id, project_id);
create index project_work_items_location_idx on public.project_work_items(location_id) where location_id is not null and status = 'active';

-- ---------------------------------------------------------------------------------------------
-- Lecture
-- ---------------------------------------------------------------------------------------------

create function dao_private.project_location_default_label(p_depth integer) returns text
language sql immutable set search_path='' as $$
  select case p_depth when 0 then 'Site' when 1 then 'Bâtiment ou zone' when 2 then 'Niveau' when 3 then 'Espace'
    else 'Niveau ' || (p_depth + 1) end;
$$;

-- Noms du chemin (racine → emplacement), pour l'affichage et pour la version publiée figée.
create function dao_private.project_location_names(p_location_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_agg(a.name order by x.n)
  from public.project_locations l
  cross join lateral unnest(l.path) with ordinality as x(id, n)
  join public.project_locations a on a.id = x.id
  where l.id = p_location_id;
$$;

create function dao_private.project_location_json(p public.project_locations) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id', p.id, 'parentId', p.parent_id, 'depth', p.depth, 'name', p.name, 'ordinal', p.ordinal,
    'status', p.status, 'revision', p.revision, 'createdAt', p.created_at, 'updatedAt', p.updated_at);
$$;

-- Un niveau de l'arbre : enfants d'un parent (ou racines), avec nombre d'enfants et cumul des ouvrages
-- de chaque sous-arbre en UNE passe (regroupement par l'ancêtre au rang suivant). Recherche par nom.
create function dao_private.project_locations_v1(p_project_id uuid, p_query jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  q jsonb := coalesce(p_query, '{}'::jsonb);
  v_parent public.project_locations; v_parent_id uuid; v_depth integer; v_text text; v_like text; v_retired boolean;
  v_children jsonb; v_matches jsonb; v_levels jsonb; v_max integer;
begin
  if auth.uid() is null or p_project_id is null or not dao_private.btp_estimate_access(p_project_id) then
    raise exception using errcode='42501', message='project locations access required';
  end if;
  if jsonb_typeof(q) <> 'object' or exists (select 1 from jsonb_object_keys(q) k where k not in ('parentId', 'q', 'includeRetired')) then
    raise exception using errcode='22023', message='invalid locations query';
  end if;
  v_parent_id := nullif(q->>'parentId', '')::uuid;
  v_retired := coalesce((q->>'includeRetired')::boolean, false);
  v_text := nullif(btrim(q->>'q'), '');
  if v_text is not null and length(v_text) > 100 then raise exception using errcode='22023', message='search text too long'; end if;
  if v_parent_id is not null then
    select * into v_parent from public.project_locations where id = v_parent_id and project_id = p_project_id;
    if v_parent.id is null then raise exception using errcode='P0002', message='location not found'; end if;
  end if;
  v_depth := coalesce(v_parent.depth, -1);

  with cum as (  -- ouvrages actifs de chaque sous-arbre, regroupés par l'enfant concerné
    select x.path[v_depth + 2] as child, count(*) as n, count(*) filter (where cardinality(x.path) = v_depth + 2) as direct
    from public.project_work_items i
    join public.project_locations x on x.id = i.location_id
    where i.project_id = p_project_id and i.status = 'active' and cardinality(x.path) >= v_depth + 2
      and (v_parent_id is null or x.path @> array[v_parent_id])
    group by 1
  ), sub as (
    select c.parent_id, count(*) as n from public.project_locations c
    where c.project_id = p_project_id and c.parent_id is not null and (v_retired or c.status = 'active')
      and c.parent_id in (select k.id from public.project_locations k where k.project_id = p_project_id
                          and k.parent_id is not distinct from v_parent_id)
    group by c.parent_id
  )
  select coalesce(jsonb_agg(dao_private.project_location_json(k) || jsonb_build_object(
      'childCount', coalesce(s.n, 0), 'itemCount', coalesce(cu.direct, 0), 'subtreeItemCount', coalesce(cu.n, 0))
    order by k.status, k.ordinal, k.created_at, k.id), '[]'::jsonb)
  into v_children
  from public.project_locations k left join sub s on s.parent_id = k.id left join cum cu on cu.child = k.id
  where k.project_id = p_project_id and k.parent_id is not distinct from v_parent_id and (v_retired or k.status = 'active');

  if v_text is not null then
    v_like := '%' || replace(replace(replace(v_text, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    select coalesce(jsonb_agg(dao_private.project_location_json(m) || jsonb_build_object('pathNames', dao_private.project_location_names(m.id), 'pathIds', to_jsonb(m.path))
      order by m.depth, m.name), '[]'::jsonb) into v_matches
    from public.project_locations m where m.id in (select l.id from public.project_locations l
      where l.project_id = p_project_id and l.status = 'active' and l.name ilike v_like order by l.depth, l.name limit 50);
  end if;

  select coalesce(max(depth), -1) into v_max from public.project_locations where project_id = p_project_id and status = 'active';
  select jsonb_agg(jsonb_build_object('depth', d, 'label', coalesce(lv.label, dao_private.project_location_default_label(d)),
      'custom', lv.label is not null, 'revision', coalesce(lv.revision, 0)) order by d) into v_levels
  from generate_series(0, greatest(v_max + 1, 3)) d
  left join public.project_location_levels lv on lv.project_id = p_project_id and lv.depth = d;

  return jsonb_build_object(
    'projectId', p_project_id,
    'canEdit', dao_private.owner(p_project_id) or dao_private.manages_project(p_project_id),
    'canAssign', dao_private.owner(p_project_id),
    'levels', v_levels,
    'totals', jsonb_build_object(
      'locations', (select count(*) from public.project_locations where project_id = p_project_id and status = 'active'),
      'items', (select count(*) from public.project_work_items where project_id = p_project_id and status = 'active'),
      'locatedItems', (select count(*) from public.project_work_items where project_id = p_project_id and status = 'active' and location_id is not null)),
    'parent', case when v_parent.id is null then null else dao_private.project_location_json(v_parent)
      || jsonb_build_object('pathNames', dao_private.project_location_names(v_parent.id), 'pathIds', to_jsonb(v_parent.path)) end,
    'children', v_children,
    'matches', v_matches);
end; $$;

-- Historique d'un emplacement (conservé après retrait).
create function dao_private.project_location_history_v1(p_location_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_project uuid;
begin
  select project_id into v_project from public.project_locations where id = p_location_id;
  if auth.uid() is null or v_project is null or not dao_private.btp_estimate_access(v_project) then
    raise exception using errcode='42501', message='project locations access required';
  end if;
  return jsonb_build_object('location', (select dao_private.project_location_json(l) from public.project_locations l where l.id = p_location_id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'type', e.event_type, 'revision', e.revision, 'actorId', e.actor_id,
      'snapshot', e.snapshot, 'detail', e.detail, 'createdAt', e.created_at) order by e.created_at, e.id), '[]'::jsonb)
      from public.project_location_events e where e.location_id = p_location_id));
end; $$;

-- ---------------------------------------------------------------------------------------------
-- Écriture
-- ---------------------------------------------------------------------------------------------

create function dao_private.project_location_event(p public.project_locations, p_type text, p_actor uuid, p_detail jsonb default null)
returns void language sql security definer set search_path='' as $$
  insert into public.project_location_events(project_id, location_id, event_type, revision, actor_id, snapshot, detail)
  values (p.project_id, p.id, p_type, p.revision, p_actor, to_jsonb(p), p_detail);
$$;

create function dao_private.project_location_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_hash text; prior dao_private.project_location_command_receipts; result jsonb;
  v_project uuid; v_loc public.project_locations; v_parent public.project_locations; v_new_parent uuid; v_name text; v_names jsonb;
  v_next integer; v_created uuid[] := '{}'; v_ids uuid[]; v_expected integer; v_count integer; v_old_depth integer; v_max_depth integer;
  v_depth integer; v_label text; v_item public.project_work_items; v_reason text; v_target uuid; v_i integer; v_row public.project_locations;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  if p_action not in ('create', 'rename', 'move', 'reorder', 'retire', 'rename_level', 'assign_items')
     or p_input is null or jsonb_typeof(p_input) <> 'object' or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$' then
    raise exception using errcode='22023', message='invalid location command';
  end if;
  v_hash := encode(sha256(convert_to(p_action || ':' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':location:' || p_idempotency_key, 0));
  select * into prior from dao_private.project_location_command_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.action <> p_action or prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    return prior.result;
  end if;

  begin
    -- Chantier visé : directement, ou par l'emplacement désigné.
    if p_action in ('rename', 'move', 'retire') then
      select project_id into v_project from public.project_locations where id = (p_input->>'locationId')::uuid;
      if v_project is null then raise exception using errcode='P0002', message='location not found'; end if;
    else
      v_project := (p_input->>'projectId')::uuid;
      if v_project is null or not exists (select 1 from public.projects where id = v_project) then
        raise exception using errcode='P0002', message='project not found'; end if;
    end if;
  exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;

  if p_action = 'assign_items' then
    if not dao_private.owner(v_project) then raise exception using errcode='42501', message='project owner required'; end if;
  elsif not (dao_private.owner(v_project) or dao_private.manages_project(v_project)) then
    raise exception using errcode='42501', message='project locations write access required';
  end if;
  -- Une seule mutation de l'arbre à la fois par chantier : chemins et ordres restent cohérents.
  perform pg_advisory_xact_lock(hashtextextended('project-locations:' || v_project::text, 0));

  if p_action = 'create' then
    if exists (select 1 from jsonb_object_keys(p_input) k where k not in ('projectId', 'parentId', 'names'))
       or jsonb_typeof(p_input->'names') is distinct from 'array' or jsonb_array_length(p_input->'names') not between 1 and 200 then
      raise exception using errcode='22023', message='invalid location list'; end if;
    begin v_new_parent := nullif(p_input->>'parentId', '')::uuid;
    exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
    select coalesce(max(ordinal), -1) + 1 into v_next from public.project_locations
      where project_id = v_project and parent_id is not distinct from v_new_parent and status = 'active';
    for v_names in select value from jsonb_array_elements(p_input->'names') loop
      if jsonb_typeof(v_names) <> 'string' or length(btrim(v_names #>> '{}')) not between 1 and 120 then
        raise exception using errcode='22023', message='invalid location name'; end if;
      insert into public.project_locations(project_id, parent_id, path, name, ordinal, created_by)
      values (v_project, v_new_parent, '{}', btrim(v_names #>> '{}'), v_next, actor) returning * into v_row;
      perform dao_private.project_location_event(v_row, 'created', actor);
      v_created := v_created || v_row.id; v_next := v_next + 1;
    end loop;

  elsif p_action in ('rename', 'move', 'retire') then
    if exists (select 1 from jsonb_object_keys(p_input) k where k not in ('locationId', 'expectedRevision', 'name', 'parentId'))
       or (p_action <> 'rename' and p_input ? 'name') or (p_action <> 'move' and p_input ? 'parentId')
       or jsonb_typeof(p_input->'expectedRevision') is distinct from 'number' then
      raise exception using errcode='22023', message='invalid location command'; end if;
    v_expected := (p_input->>'expectedRevision')::integer;
    select * into v_loc from public.project_locations where id = (p_input->>'locationId')::uuid for update;
    if v_loc.status <> 'active' then raise exception using errcode='23514', message='location retired'; end if;
    if v_loc.revision <> v_expected then raise exception using errcode='40001', message='location changed meanwhile'; end if;

    if p_action = 'rename' then
      v_name := btrim(coalesce(p_input->>'name', ''));
      if length(v_name) not between 1 and 120 then raise exception using errcode='22023', message='invalid location name'; end if;
      update public.project_locations set name = v_name, revision = revision + 1, updated_at = now() where id = v_loc.id returning * into v_row;
      perform dao_private.project_location_event(v_row, 'renamed', actor, jsonb_build_object('previousName', v_loc.name));

    elsif p_action = 'move' then
      begin v_new_parent := nullif(p_input->>'parentId', '')::uuid;
      exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
      if v_new_parent is not distinct from v_loc.parent_id then raise exception using errcode='22023', message='location already there'; end if;
      if v_new_parent is not null then
        select * into v_parent from public.project_locations where id = v_new_parent;
        if v_parent.id is null or v_parent.project_id <> v_project or v_parent.status <> 'active' then
          raise exception using errcode='22023', message='parent location must be an active location of the same project'; end if;
        if v_parent.path @> array[v_loc.id] then raise exception using errcode='22023', message='a location cannot move under itself'; end if;
      end if;
      v_old_depth := v_loc.depth;
      select max(depth) into v_max_depth from public.project_locations where path @> array[v_loc.id];
      if v_max_depth - v_old_depth + coalesce(cardinality(v_parent.path), 0) + 1 > 100 then
        raise exception using errcode='22023', message='location tree too deep'; end if;
      select coalesce(max(ordinal), -1) + 1 into v_next from public.project_locations
        where project_id = v_project and parent_id is not distinct from v_new_parent and status = 'active';
      -- Tout le sous-arbre (y compris les emplacements retirés) suit, en une seule instruction.
      update public.project_locations l
        set path = coalesce(v_parent.path, '{}'::uuid[]) || l.path[v_old_depth + 1:cardinality(l.path)],
            parent_id = case when l.id = v_loc.id then v_new_parent else l.parent_id end,
            ordinal = case when l.id = v_loc.id then v_next else l.ordinal end,
            revision = case when l.id = v_loc.id then l.revision + 1 else l.revision end,
            updated_at = now()
        where l.path @> array[v_loc.id] and l.project_id = v_project;
      get diagnostics v_count = row_count;
      select * into v_row from public.project_locations where id = v_loc.id;
      perform dao_private.project_location_event(v_row, 'moved', actor,
        jsonb_build_object('fromParentId', v_loc.parent_id, 'toParentId', v_new_parent, 'movedLocations', v_count));

    else -- retire : l'emplacement et tout son sous-arbre actif ; les ouvrages gardent leur rattachement (historique).
      with r as (
        update public.project_locations l set status = 'retired', retired_at = now(), retired_by = actor, revision = l.revision + 1, updated_at = now()
        where l.path @> array[v_loc.id] and l.project_id = v_project and l.status = 'active' returning l.*)
      insert into public.project_location_events(project_id, location_id, event_type, revision, actor_id, snapshot, detail)
        select r.project_id, r.id, 'retired', r.revision, actor, to_jsonb(r), jsonb_build_object('retiredWith', v_loc.id)
        from r;
      get diagnostics v_count = row_count;
      select * into v_row from public.project_locations where id = v_loc.id;
    end if;

  elsif p_action = 'reorder' then
    if exists (select 1 from jsonb_object_keys(p_input) k where k not in ('projectId', 'parentId', 'orderedIds'))
       or jsonb_typeof(p_input->'orderedIds') is distinct from 'array' or jsonb_array_length(p_input->'orderedIds') not between 1 and 1000 then
      raise exception using errcode='22023', message='invalid location order'; end if;
    begin
      v_new_parent := nullif(p_input->>'parentId', '')::uuid;
      select array_agg(value::uuid order by n) into v_ids from jsonb_array_elements_text(p_input->'orderedIds') with ordinality as t(value, n);
    exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
    if cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x)
       or (select array_agg(id order by id) from public.project_locations
           where project_id = v_project and parent_id is not distinct from v_new_parent and status = 'active')
          is distinct from (select array_agg(x order by x) from unnest(v_ids) x) then
      raise exception using errcode='40001', message='location children changed meanwhile'; end if;
    update public.project_locations l set ordinal = t.n - 1, revision = l.revision + 1, updated_at = now()
      from unnest(v_ids) with ordinality as t(id, n) where l.id = t.id and l.ordinal <> t.n - 1;
    insert into public.project_location_events(project_id, location_id, event_type, actor_id, detail)
      values (v_project, v_new_parent, 'reordered', actor, jsonb_build_object('parentId', v_new_parent, 'orderedIds', to_jsonb(v_ids)));

  elsif p_action = 'rename_level' then
    if exists (select 1 from jsonb_object_keys(p_input) k where k not in ('projectId', 'depth', 'label'))
       or jsonb_typeof(p_input->'depth') is distinct from 'number' then
      raise exception using errcode='22023', message='invalid level'; end if;
    v_depth := (p_input->>'depth')::integer;
    v_label := nullif(btrim(coalesce(p_input->>'label', '')), '');
    if v_depth not between 0 and 99 or (v_label is not null and length(v_label) > 60) then
      raise exception using errcode='22023', message='invalid level'; end if;
    if v_label is null then
      delete from public.project_location_levels where project_id = v_project and depth = v_depth;
    else
      insert into public.project_location_levels(project_id, depth, label, updated_by) values (v_project, v_depth, v_label, actor)
      on conflict (project_id, depth) do update set label = excluded.label, revision = public.project_location_levels.revision + 1,
        updated_at = now(), updated_by = actor;
    end if;
    insert into public.project_location_events(project_id, event_type, actor_id, detail)
      values (v_project, 'level_renamed', actor, jsonb_build_object('depth', v_depth, 'label', v_label));

  else -- assign_items : classer des ouvrages (ou les déclasser) ; même verrou que toute modification d'ouvrage.
    if exists (select 1 from jsonb_object_keys(p_input) k where k not in ('projectId', 'itemIds', 'locationId'))
       or jsonb_typeof(p_input->'itemIds') is distinct from 'array' or jsonb_array_length(p_input->'itemIds') not between 1 and 500 then
      raise exception using errcode='22023', message='invalid item list'; end if;
    begin
      v_target := nullif(p_input->>'locationId', '')::uuid;
      select array_agg(distinct value::uuid) into v_ids from jsonb_array_elements_text(p_input->'itemIds');
    exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
    if v_target is not null and not exists (select 1 from public.project_locations where id = v_target and project_id = v_project and status = 'active') then
      raise exception using errcode='22023', message='location must be an active location of the same project'; end if;
    v_count := 0;
    for v_item in select * from public.project_work_items where id = any(v_ids) order by id for update loop
      if v_item.project_id <> v_project or v_item.status <> 'active' then
        raise exception using errcode='22023', message='work item not in this project'; end if;
      v_reason := dao_private.project_work_item_lock_reason(v_item.request_id);
      if v_reason is not null then
        raise exception using errcode='23514', message='published, awarded or submitted lots cannot change their works', hint='work_items_locked:' || v_reason;
      end if;
      if v_item.location_id is distinct from v_target then
        update public.project_work_items set location_id = v_target, revision = revision + 1, updated_at = now() where id = v_item.id returning * into v_item;
        perform dao_private.project_work_item_event(v_item, 'updated', actor, jsonb_build_object('locationId', v_target, 'source', 'locations'));
        v_count := v_count + 1;
      end if;
    end loop;
    if (select count(*) from public.project_work_items where id = any(v_ids)) <> cardinality(v_ids) then
      raise exception using errcode='P0002', message='work item not found'; end if;
    insert into public.project_location_events(project_id, location_id, event_type, actor_id, detail)
      values (v_project, v_target, 'items_assigned', actor, jsonb_build_object('itemIds', to_jsonb(v_ids), 'changed', v_count));
  end if;

  result := jsonb_build_object('projectId', v_project, 'action', p_action)
    || case when p_action = 'create' then jsonb_build_object('createdIds', to_jsonb(v_created)) else '{}'::jsonb end
    || case when v_row.id is not null then jsonb_build_object('location', dao_private.project_location_json(v_row)) else '{}'::jsonb end
    || case when p_action in ('move', 'retire', 'assign_items') then jsonb_build_object('affected', v_count) else '{}'::jsonb end;
  insert into dao_private.project_location_command_receipts(actor_id, idempotency_key, action, payload_sha256, result)
  values (actor, p_idempotency_key, p_action, v_hash, result);
  return result;
end; $$;

-- ---------------------------------------------------------------------------------------------
-- Ouvrages : `locationId` exposé, filtre par sous-arbre, chemin figé dans la version publiée.
-- Modifications par ancre (comme #587) : le reste des fonctions est conservé à l'identique.
-- ---------------------------------------------------------------------------------------------
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('dao_private.project_work_item_json(uuid)'::regprocedure);
  n := replace(d, $a$'subLotId', i.sub_lot_id,$a$, $b$'subLotId', i.sub_lot_id, 'locationId', i.location_id,$b$);
  if n = d then raise exception 'project_work_item_json: anchor not found'; end if;
  execute n;

  d := pg_get_functiondef('dao_private.project_work_items_page_v1(uuid,jsonb)'::regprocedure);
  n := replace(d, $a$v_items jsonb; v_total bigint;$a$, $b$v_items jsonb; v_total bigint; v_loc text;$b$);
  n := replace(n, $a$v_origin := nullif(q->>'origin', '');$a$,
    $b$v_origin := nullif(q->>'origin', '');
  v_loc := nullif(q->>'locationId', '');        -- #619 S1 : uuid (sous-arbre) ou 'none' pour les ouvrages non classés
  if v_loc is not null and v_loc <> 'none' then perform v_loc::uuid; end if;$b$);
  n := replace(n, $a$and (v_origin is null or i.origin = v_origin)$a$,
    $b$and (v_origin is null or i.origin = v_origin)
    and (v_loc is null or (v_loc = 'none' and i.location_id is null) or (v_loc <> 'none' and i.location_id in (
      select l.id from public.project_locations l where l.project_id = p_project_id and l.path @> array[v_loc::uuid])))$b$);
  if n = d or position('v_loc text;' in n) = 0 or position('perform v_loc::uuid' in n) = 0
     or (length(n) - length(replace(n, 'l.path @> array[v_loc::uuid]', ''))) / length('l.path @> array[v_loc::uuid]') <> 2 then
    raise exception 'project_work_items_page_v1: anchor not found';
  end if;
  execute n;
end $$;

-- Version commerciale publiée : seuls les NOMS du chemin sont figés (jamais d'identifiant), et seulement
-- pour un ouvrage classé : la forme des ouvrages sans emplacement reste strictement identique.
create or replace function dao_private.publication_works_snapshot() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_request uuid;
begin
  select request_id into v_request from public.project_request_versions where id = NEW.request_version_id;
  NEW.works_scope := (select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'label', i.label, 'unitCode', i.unit_code, 'workCode', i.work_code, 'custom', i.work_id is null,
      'toConfirm', i.confirmation = 'to_confirm',
      'subLotId', case when exists (select 1 from public.request_sub_lot_versions s where s.request_version_id = NEW.request_version_id and s.sub_lot_id = i.sub_lot_id) then i.sub_lot_id end)
      || case when i.location_id is not null then jsonb_build_object('location', dao_private.project_location_names(i.location_id)) else '{}'::jsonb end
    order by i.ordinal, i.created_at, i.id), '[]'::jsonb)
    from public.project_work_items i where i.request_id = v_request and i.status = 'active');
  return NEW;
end; $$;

revoke all on function dao_private.project_location_guard(), dao_private.project_location_default_label(integer),
  dao_private.project_location_names(uuid), dao_private.project_location_json(public.project_locations),
  dao_private.project_locations_v1(uuid, jsonb), dao_private.project_location_history_v1(uuid),
  dao_private.project_location_event(public.project_locations, text, uuid, jsonb),
  dao_private.project_location_command_v1(text, jsonb, text) from public, anon, authenticated;
grant execute on function dao_private.project_locations_v1(uuid, jsonb), dao_private.project_location_history_v1(uuid),
  dao_private.project_location_command_v1(text, jsonb, text) to authenticated, service_role;

create function public.project_locations_v1(p_project_id uuid, p_query jsonb default '{}'::jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.project_locations_v1($1, $2); $$;
create function public.project_location_history_v1(p_location_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.project_location_history_v1($1); $$;
create function public.project_location_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.project_location_command_v1($1, $2, $3); $$;
revoke all on function public.project_locations_v1(uuid, jsonb), public.project_location_history_v1(uuid),
  public.project_location_command_v1(text, jsonb, text) from public, anon;
grant execute on function public.project_locations_v1(uuid, jsonb), public.project_location_history_v1(uuid),
  public.project_location_command_v1(text, jsonb, text) to authenticated, service_role;

commit;
