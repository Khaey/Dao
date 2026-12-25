-- #936 — Choix des matériaux par le Client (maquette validée par le propriétaire le 25/12/2026).
--
--   1. L'Artisan titulaire d'un lot montre deux options ou plus : nom, photo et supplément facultatifs, date limite facultative.
--   2. Le Client touche celle qu'il préfère. Il change d'avis tant que l'Artisan n'a pas confirmé la commande,
--      ou demande d'autres options (nouvelle série ; les précédentes restent conservées).
--   3. La décision attendue entre dans `project_decisions_v1` : aucune file concurrente.
--
-- Le supplément est une information donnée par l'Artisan : aucun effet sur l'attribution, le montant du lot, le contrat
-- ou les versements. Tables lues et écrites uniquement par RPC JWT ; un concurrent ne voit rien ; historique append-only.
begin;

create table public.material_choices (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  project_id uuid not null references public.projects,
  award_item_id uuid not null references public.award_items,
  created_by uuid not null references auth.users,
  title text not null check (length(btrim(title)) between 3 and 120),
  deadline date,
  round_no integer not null default 1 check (round_no between 1 and 50),
  state text not null default 'open' check (state in ('open','chosen','ordered','more','withdrawn')),
  chosen_option_id uuid,
  request text check (request is null or length(btrim(request)) between 3 and 500),
  check (state not in ('chosen','ordered') or chosen_option_id is not null),
  check (state not in ('open','more') or chosen_option_id is null),
  check ((state = 'more') = (request is not null))
);
create index material_choices_project_idx on public.material_choices(project_id, created_at desc);
create index material_choices_award_item_idx on public.material_choices(award_item_id);

-- Une option montrée au Client ne change plus : une correction passe par une nouvelle série.
create table public.material_choice_options (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  choice_id uuid not null references public.material_choices,
  round_no integer not null check (round_no >= 1),
  ordinal integer not null check (ordinal between 1 and 6),
  name text not null check (length(btrim(name)) between 1 and 80),
  supplement_millimes bigint not null default 0 check (abs(supplement_millimes) <= 1000000000000),
  document_id uuid references public.documents,
  advised boolean not null default false,
  unique (choice_id, round_no, ordinal),
  unique (id, choice_id)
);
create unique index material_choice_options_advised_uidx on public.material_choice_options(choice_id, round_no) where advised;
create index material_choice_options_document_idx on public.material_choice_options(document_id) where document_id is not null;
alter table public.material_choices add constraint material_choices_chosen_fk
  foreign key (chosen_option_id, id) references public.material_choice_options(id, choice_id);

create table public.material_choice_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  choice_id uuid not null references public.material_choices,
  project_id uuid not null references public.projects,
  actor_id uuid not null references auth.users,
  actor_role text not null check (actor_role in ('client','contractor')),
  event_type text not null check (event_type in ('proposed','reproposed','chosen','reopened','more_requested','ordered','order_undone','withdrawn')),
  round_no integer not null,
  option_id uuid references public.material_choice_options,
  detail text
);
create index material_choice_events_choice_idx on public.material_choice_events(choice_id, created_at, id);

create trigger material_choice_options_append_only before update or delete on public.material_choice_options
  for each row execute function dao_private.append_only();
create trigger material_choice_events_append_only before update or delete on public.material_choice_events
  for each row execute function dao_private.append_only();

create table dao_private.material_choice_receipts (
  actor_id uuid not null,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  choice_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (actor_id, idempotency_key)
);
-- Une ligne par photo préparée, pour rejouer un envoi interrompu sans doublon.
create table dao_private.material_photo_uploads (
  document_id uuid primary key references public.documents on delete cascade,
  created_at timestamptz not null default now(),
  award_item_id uuid not null references public.award_items,
  actor_id uuid not null references auth.users,
  upload_key text not null,
  unique (actor_id, upload_key)
);
create index material_photo_uploads_recent_idx on dao_private.material_photo_uploads(actor_id, created_at desc);

alter table public.material_choices enable row level security;
alter table public.material_choice_options enable row level security;
alter table public.material_choice_events enable row level security;
revoke all on public.material_choices, public.material_choice_options, public.material_choice_events from public, anon, authenticated;
grant select, insert, update on public.material_choices to service_role;
grant select, insert on public.material_choice_options, public.material_choice_events to service_role;
revoke all on dao_private.material_choice_receipts, dao_private.material_photo_uploads from public, anon, authenticated;

-- Réglage « choix des matériaux » pour ce chantier.
create function dao_private.material_choices_enabled(p_project_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select dao_private.resolve_setting('materials.client_choice', auth.uid(), 'contractor', p_project_id)->>'state' = 'available';
$$;
create function dao_private.material_max_options(p_project_id uuid) returns integer
language sql stable security definer set search_path='' as $$
  select (dao_private.resolve_setting('materials.max_options', auth.uid(), 'contractor', p_project_id)->>'value')::integer;
$$;

create function dao_private.material_choice_json(p_choice public.material_choices, p_party text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id', p_choice.id, 'awardItemId', p_choice.award_item_id, 'title', p_choice.title, 'deadline', p_choice.deadline,
    'state', p_choice.state, 'round', p_choice.round_no, 'chosenOptionId', p_choice.chosen_option_id, 'request', p_choice.request,
    'createdAt', p_choice.created_at, 'updatedAt', p_choice.updated_at,
    'options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'supplementMillimes', o.supplement_millimes::text,
        'documentId', o.document_id, 'advised', o.advised) order by o.ordinal), '[]'::jsonb)
      from public.material_choice_options o where o.choice_id = p_choice.id and o.round_no = p_choice.round_no),
    'canChoose', p_choice.state = 'open' and p_party is not distinct from 'client',
    'canReopen', p_choice.state = 'chosen' and p_party is not distinct from 'client',
    'canOrder', p_choice.state = 'chosen' and p_party is not distinct from 'contractor',
    'canUndoOrder', p_choice.state = 'ordered' and p_party is not distinct from 'contractor',
    'canRepropose', p_choice.state = 'more' and p_party is not distinct from 'contractor',
    'canWithdraw', p_choice.state in ('open','more') and p_party is not distinct from 'contractor');
$$;

create function dao_private.material_choices_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_observer boolean; v_lots jsonb; v_choices jsonb; v_enabled boolean;
begin
  if auth.uid() is null or p_project_id is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501', message='material choice access required'; end if;
  v_observer := dao_private.owner(p_project_id) or dao_private.manages_project(p_project_id);
  with lots as (
    select ai.id, ai.created_at, dao_private.lot_scope_party(ai.id) as party,
      (select v.title from public.project_request_versions v where v.request_id = ai.request_id order by v.version_no desc limit 1) as title
    from public.award_items ai join public.awards a on a.id = ai.award_id and a.status <> 'cancelled'
    where ai.project_id = p_project_id and ai.active
  ), visible as (select * from lots where v_observer or party is not null)
  select coalesce((select jsonb_agg(jsonb_build_object('awardItemId', v.id, 'title', v.title, 'viewerRole', coalesce(v.party, 'observer')) order by v.created_at, v.id) from visible v), '[]'::jsonb),
    coalesce((select jsonb_agg(dao_private.material_choice_json(c, v.party) || jsonb_build_object('lotTitle', v.title) order by c.created_at desc, c.id)
      from public.material_choices c join visible v on v.id = c.award_item_id where c.state <> 'withdrawn'), '[]'::jsonb)
    into v_lots, v_choices;
  if not v_observer and jsonb_array_length(v_lots) = 0 then
    raise exception using errcode='42501', message='material choice access required'; end if;
  v_enabled := dao_private.material_choices_enabled(p_project_id);
  return jsonb_build_object('projectId', p_project_id, 'lots', v_lots, 'choices', v_choices,
    'maxOptions', dao_private.material_max_options(p_project_id),
    'canPropose', v_enabled and exists (select 1 from jsonb_array_elements(v_lots) l where l->>'viewerRole' = 'contractor'));
end; $$;

create function dao_private.material_photo_upload_v1(p_award_item_id uuid, p_mime_type text, p_size_bytes bigint, p_upload_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_project uuid; v_prior dao_private.material_photo_uploads; v_doc public.documents; v_ext text;
begin
  if actor is null or dao_private.lot_scope_party(p_award_item_id) is distinct from 'contractor' then
    raise exception using errcode='42501', message='active awarded contractor required'; end if;
  v_ext := case p_mime_type when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end;
  if coalesce(p_upload_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$' or v_ext is null or p_size_bytes is null or p_size_bytes not between 1 and 10485760 then
    raise exception using errcode='22023', message='invalid photo', hint='photo_file'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':material-photo', 0));
  select * into v_prior from dao_private.material_photo_uploads where actor_id = actor and upload_key = p_upload_key;
  if found then
    select * into v_doc from public.documents where id = v_prior.document_id;
    if v_prior.award_item_id <> p_award_item_id or v_doc.mime_type <> p_mime_type or v_doc.size_bytes <> p_size_bytes then
      raise exception using errcode='22023', message='upload key reused with a different photo'; end if;
    return jsonb_build_object('documentId', v_doc.id, 'path', v_doc.object_path, 'status', v_doc.status);
  end if;
  select project_id into v_project from public.award_items where id = p_award_item_id;
  if not dao_private.material_choices_enabled(v_project) then
    raise exception using errcode='42501', message='material choices disabled', hint='material_disabled'; end if;
  if (select count(*) from dao_private.material_photo_uploads where actor_id = actor and created_at > now() - interval '1 day') >= 100 then
    raise exception using errcode='23514', message='daily photo limit reached', hint='photo_limit'; end if;
  insert into public.documents(project_id, owner_id, object_path, original_name, mime_type, size_bytes)
    values (v_project, actor, 'project/' || v_project::text || '/' || gen_random_uuid()::text || '-materiau.' || v_ext, 'Photo d''un matériau.' || v_ext, p_mime_type, p_size_bytes)
    returning * into v_doc;
  insert into dao_private.material_photo_uploads(document_id, award_item_id, actor_id, upload_key) values (v_doc.id, p_award_item_id, actor, p_upload_key);
  return jsonb_build_object('documentId', v_doc.id, 'path', v_doc.object_path, 'status', v_doc.status);
end; $$;

-- Contrôle réservé au serveur : lire le chemin, puis approuver la photo une fois son contenu vérifié. Elle reste privée.
create function dao_private.material_photo_check_v1(p_document_id uuid, p_actor uuid, p_step text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_photo dao_private.material_photo_uploads; v_doc public.documents;
begin
  if p_step is null or p_step not in ('read','approve') then raise exception using errcode='22023', message='invalid check step'; end if;
  if p_actor is null or not dao_private.account_active(p_actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  select * into v_photo from dao_private.material_photo_uploads where document_id = p_document_id and actor_id = p_actor;
  if not found then raise exception using errcode='42501', message='photo is not authorized'; end if;
  select * into v_doc from public.documents where id = p_document_id for update;
  if p_step = 'approve' and v_doc.status = 'quarantined' then
    update public.documents set status = 'approved' where id = v_doc.id returning * into v_doc;
    insert into public.audit_events(actor_id, action, entity_type, entity_id, metadata)
      values (p_actor, 'material_photo_checked', 'document', v_doc.id, jsonb_build_object('project_id', v_doc.project_id, 'award_item_id', v_photo.award_item_id, 'automatic', true));
  end if;
  return jsonb_build_object('status', v_doc.status, 'path', v_doc.object_path, 'mime', v_doc.mime_type, 'size', v_doc.size_bytes);
end; $$;

create function dao_private.material_choice_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_hash text; v_prior dao_private.material_choice_receipts; v_choice public.material_choices;
  v_item uuid; v_project uuid; v_party text; v_event text; v_option uuid; v_text text; v_title text; v_deadline date;
  v_options jsonb; v_entry jsonb; v_name text; v_amount bigint; v_document uuid; v_ordinal integer := 0; v_advised integer := 0;
  v_allowed text[] := case p_action when 'propose' then array['awardItemId','title','deadline','options'] when 'repropose' then array['choiceId','title','deadline','options']
    when 'choose' then array['choiceId','optionId'] when 'more' then array['choiceId','request']
    when 'reopen' then array['choiceId'] when 'order' then array['choiceId'] when 'undo_order' then array['choiceId'] when 'withdraw' then array['choiceId'] end;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  if v_allowed is null or p_input is null or jsonb_typeof(p_input) <> 'object' or coalesce(p_idempotency_key, '') !~ '^[A-Za-z0-9._:-]{8,100}$'
     or exists (select 1 from jsonb_object_keys(p_input) k where k <> all(v_allowed)) then
    raise exception using errcode='22023', message='invalid material choice command'; end if;
  v_hash := encode(sha256(convert_to(p_action || ':' || p_input::text, 'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':material-choice:' || p_idempotency_key, 0));
  select * into v_prior from dao_private.material_choice_receipts where actor_id = actor and idempotency_key = p_idempotency_key;
  if found then
    if v_prior.payload_sha256 <> v_hash then raise exception using errcode='22023', message='idempotency key already used'; end if;
    select project_id into v_project from public.material_choices where id = v_prior.choice_id;
    return dao_private.material_choices_v1(v_project) || jsonb_build_object('choiceId', v_prior.choice_id);
  end if;

  begin
    v_item := (p_input->>'awardItemId')::uuid; v_option := (p_input->>'optionId')::uuid; v_deadline := (p_input->>'deadline')::date;
    if p_action <> 'propose' then
      select award_item_id into v_item from public.material_choices where id = (p_input->>'choiceId')::uuid;
    end if;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode='22023', message='invalid identifier or date'; end;
  -- Même ordre de verrou pour toutes les commandes : lot attribué, puis choix.
  select project_id into v_project from public.award_items where id = v_item for update;
  if v_project is null then raise exception using errcode='P0002', message='material choice not found'; end if;
  v_party := dao_private.lot_scope_party(v_item);
  if v_party is distinct from (case when p_action in ('choose','more','reopen') then 'client' else 'contractor' end) then
    raise exception using errcode='42501', message='awarded lot party required'; end if;
  if p_action <> 'propose' then
    select * into v_choice from public.material_choices where id = (p_input->>'choiceId')::uuid for update;
    if v_choice.state is distinct from (case p_action when 'choose' then 'open' when 'more' then 'open' when 'reopen' then 'chosen' when 'order' then 'chosen'
        when 'undo_order' then 'ordered' when 'repropose' then 'more' else case when v_choice.state in ('open','more') then v_choice.state end end) then
      raise exception using errcode='23514', message='material choice state changed', hint='material_state'; end if;
  end if;

  if p_action in ('propose','repropose') then
    if not dao_private.material_choices_enabled(v_project) then
      raise exception using errcode='42501', message='material choices disabled', hint='material_disabled'; end if;
    v_title := btrim(regexp_replace(coalesce(p_input->>'title', ''), '\s+', ' ', 'g'));
    v_options := p_input->'options';
    if length(v_title) not between 3 and 120 or jsonb_typeof(v_options) is distinct from 'array' then
      raise exception using errcode='22023', message='title and options required'; end if;
    if jsonb_array_length(v_options) not between 2 and dao_private.material_max_options(v_project) then
      raise exception using errcode='22023', message='unexpected number of options', hint='material_options'; end if;
    if v_deadline < (now() at time zone 'Africa/Tunis')::date then
      raise exception using errcode='22023', message='deadline is in the past', hint='material_deadline'; end if;
    if p_action = 'propose' then
      insert into public.material_choices(project_id, award_item_id, created_by, title, deadline)
        values (v_project, v_item, actor, v_title, v_deadline) returning * into v_choice;
      v_event := 'proposed';
    else
      update public.material_choices set title = v_title, deadline = v_deadline, round_no = round_no + 1, state = 'open', request = null, updated_at = now()
        where id = v_choice.id returning * into v_choice;
      v_event := 'reproposed';
    end if;
    for v_entry in select value from jsonb_array_elements(v_options) loop
      v_ordinal := v_ordinal + 1;
      if jsonb_typeof(v_entry) <> 'object' or exists (select 1 from jsonb_object_keys(v_entry) k where k not in ('name','supplementMillimes','documentId','advised'))
         or coalesce(jsonb_typeof(v_entry->'advised'), 'boolean') <> 'boolean' or coalesce(v_entry->>'supplementMillimes', '0') !~ '^-?[0-9]{1,13}$' then
        raise exception using errcode='22023', message='invalid option'; end if;
      v_name := btrim(regexp_replace(coalesce(v_entry->>'name', ''), '\s+', ' ', 'g'));
      v_amount := coalesce(v_entry->>'supplementMillimes', '0')::bigint;
      begin v_document := (v_entry->>'documentId')::uuid;
      exception when invalid_text_representation then raise exception using errcode='22023', message='invalid identifier'; end;
      if length(v_name) not between 1 and 80 or abs(v_amount) > 1000000000000 then
        raise exception using errcode='22023', message='invalid option'; end if;
      if v_document is not null and not exists (select 1 from dao_private.material_photo_uploads u join public.documents d on d.id = u.document_id
          where u.document_id = v_document and u.actor_id = actor and u.award_item_id = v_item and d.status = 'approved') then
        raise exception using errcode='22023', message='photo is not ready', hint='photo_file'; end if;
      if coalesce((v_entry->>'advised')::boolean, false) then v_advised := v_advised + 1; end if;
      if v_advised > 1 then raise exception using errcode='22023', message='only one option can be advised'; end if;
      insert into public.material_choice_options(choice_id, round_no, ordinal, name, supplement_millimes, document_id, advised)
        values (v_choice.id, v_choice.round_no, v_ordinal, v_name, v_amount, v_document, coalesce((v_entry->>'advised')::boolean, false));
    end loop;
  elsif p_action = 'choose' then
    if not exists (select 1 from public.material_choice_options o where o.id = v_option and o.choice_id = v_choice.id and o.round_no = v_choice.round_no) then
      raise exception using errcode='22023', message='option is not available', hint='material_state'; end if;
    update public.material_choices set state = 'chosen', chosen_option_id = v_option, updated_at = now() where id = v_choice.id;
    v_event := 'chosen';
  elsif p_action = 'more' then
    v_text := btrim(regexp_replace(coalesce(p_input->>'request', ''), '\s+', ' ', 'g'));
    if length(v_text) not between 3 and 500 then raise exception using errcode='22023', message='request required (3 to 500 characters)'; end if;
    update public.material_choices set state = 'more', request = v_text, updated_at = now() where id = v_choice.id;
    v_event := 'more_requested';
  elsif p_action = 'reopen' then
    v_option := v_choice.chosen_option_id;
    update public.material_choices set state = 'open', chosen_option_id = null, updated_at = now() where id = v_choice.id;
    v_event := 'reopened';
  elsif p_action = 'order' then
    v_option := v_choice.chosen_option_id;
    update public.material_choices set state = 'ordered', updated_at = now() where id = v_choice.id;
    v_event := 'ordered';
  elsif p_action = 'undo_order' then
    v_option := v_choice.chosen_option_id;
    update public.material_choices set state = 'chosen', updated_at = now() where id = v_choice.id;
    v_event := 'order_undone';
  else
    update public.material_choices set state = 'withdrawn', request = null, updated_at = now() where id = v_choice.id;
    v_event := 'withdrawn';
  end if;

  insert into public.material_choice_events(choice_id, project_id, actor_id, actor_role, event_type, round_no, option_id, detail)
    values (v_choice.id, v_project, actor, v_party, v_event, v_choice.round_no, v_option, v_text);
  insert into dao_private.material_choice_receipts(actor_id, idempotency_key, payload_sha256, choice_id) values (actor, p_idempotency_key, v_hash, v_choice.id);
  return dao_private.material_choices_v1(v_project) || jsonb_build_object('choiceId', v_choice.id);
end; $$;

-- Notifications personnelles : le Client doit choisir ; l'Artisan apprend la réponse.
create function dao_private.material_choice_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_kind text := case when new.event_type in ('proposed','reproposed') then 'material_choice_to_answer'
    when new.event_type in ('chosen','reopened','more_requested') then 'material_choice_answered' end; v_to uuid;
begin
  if v_kind is null then return new; end if;
  select case new.actor_role when 'client' then cp.user_id else p.client_id end into v_to
    from public.material_choices c join public.projects p on p.id = c.project_id join public.award_items ai on ai.id = c.award_item_id
    join public.contractor_profiles cp on cp.id = ai.contractor_id where c.id = new.choice_id;
  perform dao_private.emit_internal_notification(v_to, v_kind, v_kind || ':' || new.id,
    jsonb_build_object('project_id', new.project_id, 'event_id', new.id, 'choice_id', new.choice_id,
      'workspace', case when new.actor_role = 'client' then 'contractor' else 'client' end));
  return new;
end; $$;
create trigger material_choice_notification after insert on public.material_choice_events
  for each row execute function dao_private.material_choice_notification();

-- Les trois lectures partagées ci-dessous sont complétées, jamais recopiées : une branche ajoutée par une autre livraison est conservée.
create function dao_private.material_patch(p_function regprocedure, p_anchor text, p_added text) returns void
language plpgsql set search_path='' as $$
declare v_def text := pg_get_functiondef(p_function);
begin
  if (length(v_def) - length(replace(v_def, p_anchor, ''))) <> length(p_anchor) then
    raise exception 'material choices: anchor not found once in %', p_function; end if;
  execute replace(v_def, p_anchor, p_added || p_anchor);
end; $$;

select dao_private.material_patch('dao_private.notification_visible(public.notifications)', $a$  elsif n.kind='decision_expected' then
$a$, $b$  elsif n.kind in ('material_choice_to_answer','material_choice_answered') then return workspace in ('client','contractor') and exists(
    select 1 from public.material_choice_events e join public.material_choices c on c.id=e.choice_id
      where e.id=dao_private.notification_uuid(n.payload->>'event_id') and c.project_id=pid and e.actor_role<>workspace
        and c.state<>'withdrawn' and dao_private.lot_scope_party(c.award_item_id)=workspace);
$b$);

select dao_private.material_patch('dao_private.my_notifications_s2(integer,timestamptz,uuid,boolean,boolean)',
  $a$        when n.kind='decision_expected' then dao_private.notification_uuid(n.payload->>'decision_id')
$a$, $b$        when n.kind like 'material_choice_%' then dao_private.notification_uuid(n.payload->>'choice_id')
$b$);

select dao_private.material_patch('dao_private.project_decisions_v1(uuid,integer)', $a$  ), ranked as (
$a$, $b$    union all
    -- Choix des matériaux (#936) : le Client choisit, l'Artisan montre d'autres options ou confirme la commande.
    select 'material_choice', c.id, c.award_item_id, c.title,
           case c.state when 'more' then 'Le Client demande d’autres options' when 'chosen' then 'Choix du Client : ' || o.name
             else n.options || ' options' || coalesce(' · avant le ' || extract(day from c.deadline) || ' ' || (array['janvier','février','mars','avril','mai','juin',
               'juillet','août','septembre','octobre','novembre','décembre'])[extract(month from c.deadline)::integer], '') end,
           c.updated_at, p.party, p.party is not distinct from (case c.state when 'open' then 'client' else 'contractor' end), 'choice', null, null
    from public.material_choices c
    cross join lateral (select dao_private.lot_scope_party(c.award_item_id) as party) p
    cross join lateral (select count(*) as options from public.material_choice_options x where x.choice_id = c.id and x.round_no = c.round_no) n
    left join public.material_choice_options o on o.id = c.chosen_option_id
    where c.project_id = p_project_id and dao_private.lot_award_active(c.award_item_id)
      and (c.state in ('open','more') and (p.party is not null or v_manager) or c.state = 'chosen' and p.party is not distinct from 'contractor')
$b$);
drop function dao_private.material_patch(regprocedure, text, text);

-- settings-catalog:begin (generated by `npm run settings:sync`, do not edit)
select dao_private.sync_setting_definitions(7, '471d04b937103cb14519d1131528e3aee1bb4a863c30b46c82939c986af01a2c', '[{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"client.invite_professionals","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["client"]},{"conditions":[],"default":["public","targeted","invite_only"],"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"publication.visibility_modes","less_than":null,"max":null,"min":null,"min_items":1,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"normal","source":null,"type":"enum_set","values":["public","targeted","invite_only"],"workspaces":["client"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"bids.rfi","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"bids.counter_proposals","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":"pref.contractor.counter_offers_optin","requires":[],"scopes":["global","role","account","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"bids.multi_lot","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"moderation.portfolio_edit_review","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":["identity","activity"],"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"moderation.badge_pieces","less_than":null,"max":null,"min":null,"min_items":1,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":null,"type":"enum_set","values":["identity","activity","insurance"],"workspaces":["contractor"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"bids.quote_pdf","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"bids.quote_lines","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"bids.proposed_sub_lots","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":true,"delegable":true,"effect":"prospective","family":"capability","implemented":true,"key":"client.offer_comparison","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["client"]},{"conditions":["contract_runtime_enabled"],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"contract.preparation_after_award","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"sensitive","source":null,"type":"boolean","values":null,"workspaces":["client"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"contract.precontract_agreement","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","project"],"sensitivity":"sensitive","source":null,"type":"boolean","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":false,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"takeoffs.client_validation","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","project"],"sensitivity":"sensitive","source":null,"type":"boolean","values":null,"workspaces":["client"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"client.project_assistant","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","account"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["client"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"capability","implemented":true,"key":"materials.client_choice","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global","role","project"],"sensitivity":"normal","source":null,"type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":30,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"publication.default_submission_days","less_than":null,"max":90,"min":7,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"normal","source":null,"type":"int","values":null,"workspaces":["client"]},{"conditions":[],"default":7,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"invitations.ttl_days","less_than":null,"max":30,"min":1,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"normal","source":null,"type":"int","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":24,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"invitations.reminder_hours_before","less_than":{"factor":24,"key":"invitations.ttl_days"},"max":72,"min":1,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"normal","source":null,"type":"int","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":20,"delegable":false,"effect":"live","family":"value","implemented":true,"key":"messaging.max_per_minute","less_than":null,"max":60,"min":5,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":null,"type":"int","values":null,"workspaces":["client","contractor","staff"]},{"conditions":[],"default":4,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"materials.max_options","less_than":null,"max":6,"min":2,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"normal","source":null,"type":"int","values":null,"workspaces":["contractor"]},{"conditions":[],"default":20,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"uploads.max_file_mb","less_than":null,"max":20,"min":1,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":null,"type":"int","values":null,"workspaces":["client","contractor","staff"]},{"conditions":[],"default":30,"delegable":false,"effect":"prospective","family":"value","implemented":true,"key":"reviews.response_edit_days","less_than":null,"max":90,"min":0,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"normal","source":null,"type":"int","values":null,"workspaces":["contractor"]},{"conditions":[],"default":"claude-haiku-5-5","delegable":false,"effect":"live","family":"value","implemented":true,"key":"assistant.ai_model","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":null,"type":"enum","values":["rules","claude-haiku-5-5","claude-sonnet-5-5"],"workspaces":["staff"]},{"conditions":[],"default":true,"delegable":false,"effect":"prospective","family":"catalog","implemented":true,"key":"catalog.trades.active","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":["global"],"sensitivity":"sensitive","source":"public.trades.active","type":"boolean","values":null,"workspaces":["staff"]},{"conditions":[],"default":"client","delegable":false,"effect":"live","family":"federated","implemented":true,"key":"pref.workspace","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":[],"sensitivity":"normal","source":"public.profiles.last_workspace","type":"enum","values":["client","contractor"],"workspaces":["client","contractor"]},{"conditions":[],"default":true,"delegable":false,"effect":"live","family":"federated","implemented":true,"key":"pref.notify.invitation_expiring","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":[],"sensitivity":"normal","source":"public.notification_preferences.invitation_expiring","type":"boolean","values":null,"workspaces":["client","contractor"]},{"conditions":[],"default":false,"delegable":false,"effect":"live","family":"federated","implemented":true,"key":"pref.contractor.counter_offers_optin","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":[],"sensitivity":"normal","source":"public.contractor_profiles.allow_counter_offers","type":"boolean","values":null,"workspaces":["contractor"]},{"conditions":[],"default":{"email":false,"exact_address":false,"phone":false,"social_links":false,"website":false,"whatsapp":false},"delegable":false,"effect":"live","family":"federated","implemented":true,"key":"pref.contractor.contact_visibility","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":[],"sensitivity":"normal","source":"public.contractor_profile_details.show_*","type":"flags","values":["website","phone","whatsapp","email","social_links","exact_address"],"workspaces":["contractor"]},{"conditions":[],"default":false,"delegable":false,"effect":"live","family":"federated","implemented":true,"key":"project.contract_enabled","less_than":null,"max":null,"min":null,"min_items":null,"owner_choice":null,"requires":[],"scopes":[],"sensitivity":"normal","source":"public.project_contract_settings.enabled","type":"boolean","values":null,"workspaces":["client"]}]'::jsonb);
-- settings-catalog:end

create function public.material_choices_v1(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.material_choices_v1($1); $$;
create function public.material_choice_command_v1(p_action text, p_input jsonb, p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.material_choice_command_v1($1,$2,$3); $$;
create function public.material_photo_upload_v1(p_award_item_id uuid, p_mime_type text, p_size_bytes bigint, p_upload_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.material_photo_upload_v1($1,$2,$3,$4); $$;
create function public.material_photo_check_v1(p_document_id uuid, p_actor uuid, p_step text) returns jsonb
language sql security definer set search_path='' as $$ select dao_private.material_photo_check_v1($1,$2,$3); $$;

revoke all on function dao_private.material_choices_enabled(uuid), dao_private.material_max_options(uuid), dao_private.material_choice_json(public.material_choices, text),
  dao_private.material_choices_v1(uuid), dao_private.material_choice_command_v1(text, jsonb, text), dao_private.material_photo_upload_v1(uuid, text, bigint, text),
  dao_private.material_photo_check_v1(uuid, uuid, text), dao_private.material_choice_notification(),
  public.material_choices_v1(uuid), public.material_choice_command_v1(text, jsonb, text), public.material_photo_upload_v1(uuid, text, bigint, text),
  public.material_photo_check_v1(uuid, uuid, text) from public, anon, authenticated;
grant execute on function dao_private.material_choices_v1(uuid), dao_private.material_choice_command_v1(text, jsonb, text), dao_private.material_photo_upload_v1(uuid, text, bigint, text),
  public.material_choices_v1(uuid), public.material_choice_command_v1(text, jsonb, text), public.material_photo_upload_v1(uuid, text, bigint, text) to authenticated;
grant execute on function public.material_photo_check_v1(uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
