-- #619 S3 — Emplacement (axe « Où », S1) sur métrés, justificatifs et événements du carnet, réserves, activités natives.
--
-- Choix de schéma : un RATTACHEMENT par sujet plutôt qu'une colonne `location_id` sur chaque table.
-- * Le carnet (`site_log_events`, `site_log_evidence`) est append-only : on ne peut pas y ajouter un emplacement
--   après coup. Aucune ligne historique, aucun `scope_key` de métré, aucune RPC existante n'est modifiée ;
--   un sujet sans rattachement reste valide (axe facultatif).
-- * `project_location_links` = état COURANT (un emplacement au plus par sujet) ;
--   `project_location_link_events` = historique APPEND-ONLY de chaque pose, changement ou retrait.
-- * Sujets pris en charge : métré (`takeoff`), événement du carnet (`site_log_event`), justificatif
--   (`site_log_evidence`), réserve technique (`technical_reserve`), activité native (`native_activity`).
--
-- Droits (PILOT 14 S1 : l'axe spatial n'étend JAMAIS les droits) :
-- * Écriture : Client propriétaire et gestionnaire affecté, seulement vers un emplacement ACTIF du même chantier.
-- * Lecture complète (identifiants d'emplacement, chemin, métrés) : mêmes acteurs que l'arbre.
-- * Artisan : jamais l'arbre ni les identifiants ; il reçoit seulement les NOMS du chemin des sujets de
--   SES lots attribués (carnet, justificatifs, réserves, activités), jamais les métrés (privés).
-- * Un métré reste privé (Client propriétaire, gestionnaire affecté, Admin) ; le rattacher ne change ni sa
--   valeur, ni sa validation, ni le gel des métrés prévisionnels après attribution.
begin;

create table public.project_location_links (
  project_id uuid not null references public.projects,
  subject_kind text not null check (subject_kind in ('takeoff', 'site_log_event', 'site_log_evidence', 'technical_reserve', 'native_activity')),
  subject_id uuid not null,
  location_id uuid not null,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users,
  primary key (subject_kind, subject_id),
  foreign key (location_id, project_id) references public.project_locations(id, project_id)
);
create index project_location_links_location_idx on public.project_location_links(location_id);
create index project_location_links_project_idx on public.project_location_links(project_id, subject_kind, subject_id);

create table public.project_location_link_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  project_id uuid not null references public.projects,
  subject_kind text not null,
  subject_id uuid not null,
  location_id uuid,
  previous_location_id uuid,
  actor_id uuid references auth.users,
  foreign key (location_id, project_id) references public.project_locations(id, project_id),
  foreign key (previous_location_id, project_id) references public.project_locations(id, project_id)
);
create index project_location_link_events_subject_idx on public.project_location_link_events(subject_kind, subject_id, created_at, id);
create index project_location_link_events_project_idx on public.project_location_link_events(project_id, created_at desc);
create trigger project_location_link_events_append_only before update or delete on public.project_location_link_events
  for each row execute function dao_private.append_only();

alter table public.project_location_links enable row level security;
alter table public.project_location_link_events enable row level security;
revoke all on public.project_location_links, public.project_location_link_events from public, anon, authenticated;
grant select, insert, update, delete on public.project_location_links, public.project_location_link_events to service_role;
create policy project_location_links_private_read on public.project_location_links for select to authenticated
  using (dao_private.btp_estimate_access(project_id));
create policy project_location_link_events_private_read on public.project_location_link_events for select to authenticated
  using (dao_private.btp_estimate_access(project_id));

-- Lot attribué d'un sujet (null pour un métré, privé du chantier).
create function dao_private.project_location_subject_award_item(p_kind text, p_subject_id uuid) returns uuid
language sql stable security definer set search_path='' as $$
  select case p_kind
    when 'site_log_event' then (select e.award_item_id from public.site_log_events e where e.id = p_subject_id)
    when 'site_log_evidence' then (select e.award_item_id from public.site_log_evidence v join public.site_log_events e on e.id = v.event_id where v.id = p_subject_id)
    when 'technical_reserve' then (select r.award_item_id from public.site_technical_reserves r where r.id = p_subject_id)
    when 'native_activity' then (select a.award_item_id from public.native_execution_activities a where a.id = p_subject_id)
  end;
$$;

-- Commande : rattacher (ou détacher si locationId est nul) jusqu'à 500 sujets d'un même type.
create function dao_private.project_location_link_command_v1(p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_hash text; prior dao_private.project_location_command_receipts; result jsonb;
  v_project uuid; v_kind text; v_target uuid; v_ids uuid[]; v_found integer; v_changed integer := 0; l public.project_location_links;
  s uuid; v_prev uuid;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object' or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$'
     or exists (select 1 from jsonb_object_keys(p_input) k where k not in ('projectId', 'kind', 'subjectIds', 'locationId'))
     or jsonb_typeof(p_input->'subjectIds') is distinct from 'array' or jsonb_array_length(p_input->'subjectIds') not between 1 and 500 then
    raise exception using errcode='22023', message='invalid location link command';
  end if;
  v_hash := encode(sha256(convert_to('link:' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':location:' || p_idempotency_key, 0));
  select * into prior from dao_private.project_location_command_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if prior.action <> 'link' or prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    return prior.result;
  end if;
  begin
    v_project := (p_input->>'projectId')::uuid; v_kind := p_input->>'kind'; v_target := nullif(p_input->>'locationId', '')::uuid;
    select array_agg(distinct value::uuid) into v_ids from jsonb_array_elements_text(p_input->'subjectIds');
  exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
  if v_kind is null or v_kind not in ('takeoff', 'site_log_event', 'site_log_evidence', 'technical_reserve', 'native_activity') then
    raise exception using errcode='22023', message='invalid subject kind'; end if;
  if v_project is null or not exists (select 1 from public.projects where id = v_project) then
    raise exception using errcode='P0002', message='project not found'; end if;
  if not (dao_private.owner(v_project) or dao_private.manages_project(v_project)) then
    raise exception using errcode='42501', message='project locations write access required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('project-locations:' || v_project::text, 0));
  if v_target is not null and not exists (select 1 from public.project_locations where id = v_target and project_id = v_project and status = 'active') then
    raise exception using errcode='22023', message='location must be an active location of the same project'; end if;

  v_found := case v_kind
    when 'takeoff' then (select count(*) from public.btp_takeoffs where id = any(v_ids) and project_id = v_project)
    when 'site_log_event' then (select count(*) from public.site_log_events where id = any(v_ids) and project_id = v_project)
    when 'site_log_evidence' then (select count(*) from public.site_log_evidence where id = any(v_ids) and project_id = v_project)
    when 'technical_reserve' then (select count(*) from public.site_technical_reserves where id = any(v_ids) and project_id = v_project)
    when 'native_activity' then (select count(*) from public.native_execution_activities where id = any(v_ids) and project_id = v_project)
  end;
  if v_found <> cardinality(v_ids) then raise exception using errcode='P0002', message='subject not found in this project'; end if;

  foreach s in array v_ids loop
    select * into l from public.project_location_links where subject_kind = v_kind and subject_id = s for update;
    v_prev := l.location_id;
    if v_target is null then
      if l.location_id is not null then delete from public.project_location_links where subject_kind = v_kind and subject_id = s; end if;
    elsif l.location_id is null then
      insert into public.project_location_links(project_id, subject_kind, subject_id, location_id, updated_by) values (v_project, v_kind, s, v_target, actor);
    elsif l.location_id <> v_target then
      update public.project_location_links set location_id = v_target, revision = revision + 1, updated_at = now(), updated_by = actor
        where subject_kind = v_kind and subject_id = s;
    else continue;
    end if;
    if v_target is distinct from v_prev then
      insert into public.project_location_link_events(project_id, subject_kind, subject_id, location_id, previous_location_id, actor_id)
        values (v_project, v_kind, s, v_target, v_prev, actor);
      v_changed := v_changed + 1;
    end if;
  end loop;

  result := jsonb_build_object('projectId', v_project, 'kind', v_kind, 'locationId', v_target, 'affected', v_changed);
  insert into dao_private.project_location_command_receipts(actor_id, idempotency_key, action, payload_sha256, result)
  values (actor, p_idempotency_key, 'link', v_hash, result);
  return result;
end; $$;

-- Lecture filtrable par sous-arbre (Preuves, Planning) : sujets rattachés, curseur stable.
-- Acteurs complets : identifiant d'emplacement + chemin. Artisan : noms du chemin des sujets de SES lots, rien d'autre.
create function dao_private.project_location_links_v1(p_project_id uuid, p_query jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  q jsonb := coalesce(p_query, '{}'::jsonb); v_full boolean; v_kind text; v_loc uuid; v_limit integer; c jsonb;
  v_items jsonb; v_more boolean; v_next jsonb; v_total bigint;
begin
  if auth.uid() is null or p_project_id is null then raise exception using errcode='42501', message='project locations access required'; end if;
  v_full := dao_private.btp_estimate_access(p_project_id);
  if not v_full and not dao_private.site_technical_project_readable(p_project_id) then
    raise exception using errcode='42501', message='project locations access required'; end if;
  if jsonb_typeof(q) <> 'object' or exists (select 1 from jsonb_object_keys(q) k where k not in ('kind', 'locationId', 'limit', 'cursor')) then
    raise exception using errcode='22023', message='invalid links query'; end if;
  v_kind := nullif(q->>'kind', '');
  if v_kind is not null and v_kind not in ('takeoff', 'site_log_event', 'site_log_evidence', 'technical_reserve', 'native_activity') then
    raise exception using errcode='22023', message='invalid subject kind'; end if;
  v_loc := nullif(q->>'locationId', '')::uuid;
  v_limit := coalesce((q->>'limit')::integer, 200);
  if v_limit < 1 or v_limit > 500 then raise exception using errcode='22023', message='limit must be between 1 and 500'; end if;
  c := q->'cursor';
  if jsonb_typeof(c) = 'null' then c := null; end if;
  if c is not null and jsonb_typeof(c) <> 'object' then raise exception using errcode='22023', message='invalid cursor'; end if;

  with scope as (
    select k.subject_kind as kind, k.subject_id as id, k.location_id, l.path
    from public.project_location_links k join public.project_locations l on l.id = k.location_id
    where k.project_id = p_project_id and (v_kind is null or k.subject_kind = v_kind)
      and (v_loc is null or l.path @> array[v_loc])
      and (v_full or (k.subject_kind <> 'takeoff' and exists (select 1 from (select dao_private.project_location_subject_award_item(k.subject_kind, k.subject_id) as a) x
            where x.a is not null and dao_private.site_technical_can_read_award_item(x.a))))
  ), page as (
    select s.*, row_number() over (order by s.kind, s.id) as rn
    from scope s where c is null or (s.kind, s.id) > (c->>'kind', (c->>'id')::uuid)
    order by s.kind, s.id limit v_limit + 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', p.kind, 'subjectId', p.id, 'pathNames', dao_private.project_location_names(p.location_id))
           || case when v_full then jsonb_build_object('locationId', p.location_id, 'pathIds', to_jsonb(p.path)) else '{}'::jsonb end
         order by p.rn) filter (where p.rn <= v_limit), '[]'::jsonb),
         count(*) > v_limit,
         (array_agg(jsonb_build_object('kind', p.kind, 'id', p.id)) filter (where p.rn = v_limit))[1]
    into v_items, v_more, v_next
  from page p;
  select count(*) into v_total from public.project_location_links k join public.project_locations l on l.id = k.location_id
    where k.project_id = p_project_id and (v_kind is null or k.subject_kind = v_kind) and (v_loc is null or l.path @> array[v_loc])
      and (v_full or (k.subject_kind <> 'takeoff' and exists (select 1 from (select dao_private.project_location_subject_award_item(k.subject_kind, k.subject_id) as a) x
            where x.a is not null and dao_private.site_technical_can_read_award_item(x.a))));
  return jsonb_build_object('projectId', p_project_id, 'total', v_total, 'limit', v_limit, 'items', v_items, 'nextCursor', case when v_more then v_next end);
end; $$;

revoke all on function dao_private.project_location_subject_award_item(text, uuid),
  dao_private.project_location_link_command_v1(jsonb, text), dao_private.project_location_links_v1(uuid, jsonb) from public, anon, authenticated;
grant execute on function dao_private.project_location_link_command_v1(jsonb, text), dao_private.project_location_links_v1(uuid, jsonb) to authenticated, service_role;

create function public.project_location_link_command_v1(p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.project_location_link_command_v1($1, $2); $$;
create function public.project_location_links_v1(p_project_id uuid, p_query jsonb default '{}'::jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.project_location_links_v1($1, $2); $$;
revoke all on function public.project_location_link_command_v1(jsonb, text), public.project_location_links_v1(uuid, jsonb) from public, anon;
grant execute on function public.project_location_link_command_v1(jsonb, text), public.project_location_links_v1(uuid, jsonb) to authenticated, service_role;

commit;
