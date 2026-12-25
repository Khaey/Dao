-- #926 — Carnet de chantier sur téléphone : photo directe, réponse du Client, alertes sur le téléphone.
-- Le carnet (#289) n'acceptait qu'un document déjà approuvé et partagé. L'Artisan titulaire envoie maintenant ses photos depuis
-- le carnet. Son lot attribué est la seule autorité : aucun droit de chantier n'est ajouté. Le serveur contrôle la taille et le vrai
-- type du fichier avant de le montrer au Client ; aucune validation humaine n'est simulée.
-- « J'ai vu », une question ou un signalement n'ont aucun effet juridique ou financier.
begin;

-- 1. Le carnet : « Où » en quelques mots. L'Artisan ne reçoit jamais l'arbre des emplacements ni ses identifiants.
alter table public.site_log_events add column place text
  constraint site_log_events_place_check check (place is null or (event_kind in ('progress','intervention') and length(btrim(place)) between 1 and 80));
grant select(place) on public.site_log_events to authenticated;

-- 2. Photos : une ligne par photo préparée, pour rejouer un envoi interrompu sans doublon.
create table dao_private.site_photo_uploads (
  document_id uuid primary key references public.documents on delete cascade,
  created_at timestamptz not null default now(),
  award_item_id uuid not null references public.award_items,
  actor_id uuid not null references auth.users,
  upload_key text not null,
  unique(actor_id,upload_key)
);
create index site_photo_uploads_recent_idx on dao_private.site_photo_uploads(actor_id,created_at desc);
revoke all on dao_private.site_photo_uploads from public,anon,authenticated;

-- Une photo du carnet reste privée : son auteur et le Client du chantier la lisent, jamais les autres professionnels du chantier.
create or replace function dao_private.site_can_read_document(p_document_id uuid,p_project_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.documents d
    where d.id=p_document_id and d.project_id=p_project_id and d.status='approved'
      and ((d.share_scope='project_members' and dao_private.project_member(d.project_id))
        or (exists(select 1 from dao_private.site_photo_uploads u where u.document_id=d.id)
          and (d.owner_id=auth.uid() or dao_private.site_client_project(d.project_id))))
  );
$$;

create function dao_private.site_photo_upload_v1(p_award_item_id uuid,p_mime_type text,p_size_bytes bigint,p_upload_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v_project uuid; v_prior dao_private.site_photo_uploads; v_doc public.documents;
begin
  if not dao_private.site_contractor_award_item(p_award_item_id) then
    raise exception using errcode='42501',message='active awarded contractor required'; end if;
  if coalesce(p_upload_key,'') !~ '^[A-Za-z0-9._:-]{8,100}$' or p_mime_type is null
     or p_mime_type not in ('image/jpeg','image/png','image/webp') or p_size_bytes is null or p_size_bytes not between 1 and 10485760 then
    raise exception using errcode='22023',message='invalid site photo',hint='photo_file'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text||':site-photo',0));
  select * into v_prior from dao_private.site_photo_uploads where actor_id=actor and upload_key=p_upload_key;
  if found then
    select * into v_doc from public.documents where id=v_prior.document_id;
    if v_prior.award_item_id<>p_award_item_id or v_doc.mime_type<>p_mime_type or v_doc.size_bytes<>p_size_bytes then
      raise exception using errcode='22023',message='upload key reused with a different photo'; end if;
    return jsonb_build_object('documentId',v_doc.id,'path',v_doc.object_path,'status',v_doc.status);
  end if;
  if (select count(*) from dao_private.site_photo_uploads where actor_id=actor and created_at>now()-interval '1 day')>=300 then
    raise exception using errcode='23514',message='daily photo limit reached',hint='photo_limit'; end if;
  select project_id into v_project from public.award_items where id=p_award_item_id;
  insert into public.documents(project_id,owner_id,object_path,original_name,mime_type,size_bytes)
    values(v_project,actor,'project/'||v_project::text||'/'||gen_random_uuid()::text||'-carnet.'
        ||case p_mime_type when 'image/jpeg' then 'jpg' when 'image/png' then 'png' else 'webp' end,
      'Photo du '||to_char(now() at time zone 'Africa/Tunis','DD-MM-YYYY HH24"h"MI')
        ||case p_mime_type when 'image/jpeg' then '.jpg' when 'image/png' then '.png' else '.webp' end,p_mime_type,p_size_bytes)
    returning * into v_doc;
  insert into dao_private.site_photo_uploads(document_id,award_item_id,actor_id,upload_key) values(v_doc.id,p_award_item_id,actor,p_upload_key);
  return jsonb_build_object('documentId',v_doc.id,'path',v_doc.object_path,'status',v_doc.status);
end; $$;

-- Contrôle réservé au serveur : lire le chemin, puis approuver la photo une fois son contenu vérifié. Elle reste privée.
create function dao_private.site_photo_check_v1(p_document_id uuid,p_actor uuid,p_step text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_photo dao_private.site_photo_uploads; v_doc public.documents;
begin
  if p_step is null or p_step not in ('read','approve') then raise exception using errcode='22023',message='invalid check step'; end if;
  if p_actor is null or not dao_private.account_active(p_actor) then
    raise exception using errcode='42501',message='active authentication required'; end if;
  select * into v_photo from dao_private.site_photo_uploads where document_id=p_document_id and actor_id=p_actor;
  if not found then raise exception using errcode='42501',message='photo is not authorized'; end if;
  select * into v_doc from public.documents where id=p_document_id for update;
  if p_step='approve' and v_doc.status='quarantined' then
    if not exists(select 1 from public.award_items ai join public.awards a on a.id=ai.award_id
        join public.contractor_profiles cp on cp.id=ai.contractor_id
        where ai.id=v_photo.award_item_id and ai.active and a.status<>'cancelled' and cp.user_id=p_actor and cp.verification_status<>'suspended') then
      raise exception using errcode='42501',message='active awarded contractor required'; end if;
    update public.documents set status='approved' where id=v_doc.id returning * into v_doc;
    insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
      values(p_actor,'site_photo_checked','document',v_doc.id,jsonb_build_object('project_id',v_doc.project_id,'award_item_id',v_photo.award_item_id,'automatic',true));
  end if;
  return jsonb_build_object('status',v_doc.status,'path',v_doc.object_path,'mime',v_doc.mime_type,'size',v_doc.size_bytes);
end; $$;

-- 3. L'entrée du carnet : une à dix photos, une phrase, et au besoin l'endroit et l'avancement.
create function dao_private.site_photo_entry_v1(p_award_item_id uuid,p_note text,p_place text,p_percent integer,p_document_ids uuid[],p_idempotency_key text)
returns public.site_log_events language plpgsql security definer set search_path='' as $$
declare item public.award_items; payload jsonb; v public.site_log_events; v_kind text:=case when p_percent is null then 'intervention' else 'progress' end;
  v_note text:=btrim(coalesce(p_note,'')); v_place text:=nullif(btrim(coalesce(p_place,'')),'');
begin
  payload:=jsonb_build_object('source','photo','award_item_id',p_award_item_id,'note',v_note,'place',v_place,'percent',p_percent,
    'document_ids',to_jsonb(coalesce(p_document_ids,array[]::uuid[])));
  v:=dao_private.site_existing_event(p_idempotency_key,v_kind,payload);
  if v.id is not null then return v; end if;
  if not dao_private.site_contractor_award_item(p_award_item_id) then
    raise exception using errcode='42501',message='active awarded contractor required'; end if;
  if length(v_note) not between 3 and 1000 or length(coalesce(v_place,''))>80 or (p_percent is not null and p_percent not between 0 and 100)
     or coalesce(cardinality(p_document_ids),0) not between 1 and 10 then
    raise exception using errcode='22023',message='invalid site photo entry'; end if;
  if (select count(distinct u.document_id) from dao_private.site_photo_uploads u join public.documents d on d.id=u.document_id
      where u.document_id=any(p_document_ids) and u.actor_id=auth.uid() and u.award_item_id=p_award_item_id and d.status='approved')<>cardinality(p_document_ids) then
    raise exception using errcode='42501',message='photo is not authorized'; end if;
  perform 1 from public.award_items where id=p_award_item_id for update;
  if not dao_private.site_contractor_award_item(p_award_item_id) then
    raise exception using errcode='42501',message='active awarded contractor required'; end if;
  select * into item from public.award_items where id=p_award_item_id;
  insert into public.site_log_events(project_id,award_item_id,request_id,actor_id,event_kind,declared_status,progress_percent,work_date,note,place,idempotency_key,command_payload)
  values(item.project_id,item.id,item.request_id,auth.uid(),v_kind,
    case when p_percent is null then null when p_percent=0 then 'not_started' when p_percent=100 then 'completed' else 'in_progress' end,
    p_percent,case when p_percent is null then (now() at time zone 'Africa/Tunis')::date end,v_note,v_place,p_idempotency_key,payload)
  returning * into v;
  insert into public.site_log_evidence(event_id,project_id,document_id,actor_id) select v.id,v.project_id,x,auth.uid() from unnest(p_document_ids) x;
  insert into public.document_grants(document_id,user_id) select x,p.client_id from unnest(p_document_ids) x, public.projects p where p.id=v.project_id
    on conflict do nothing;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),'site_photo_entry_recorded','project',v.project_id,jsonb_build_object('event_id',v.id,'award_item_id',v.award_item_id,'photos',cardinality(p_document_ids)));
  perform dao_private.emit_internal_notification((select client_id from public.projects where id=v.project_id),'site_photo','site_photo:'||v.id,
    jsonb_build_object('project_id',v.project_id,'event_id',v.id,'workspace','client'));
  return v;
end; $$;

-- 4. Le Client peut poser une question sur une entrée ; l'Artisan répond une fois, dans le carnet.
alter table public.site_client_observations
  drop constraint site_client_observations_outcome_check,
  drop constraint site_client_observations_check,
  add constraint site_client_observations_outcome_check check(outcome in ('acknowledged','disputed','technical_validated','question')),
  add constraint site_client_observations_check check (
    (outcome in ('acknowledged','technical_validated') and (reason is null or length(btrim(reason)) between 1 and 1000))
    or (outcome in ('disputed','question') and length(btrim(coalesce(reason,''))) between 3 and 1000));

create or replace function dao_private.record_site_observation(
  p_event_id uuid,p_outcome text,p_reason text,p_idempotency_key text
) returns public.site_client_observations language plpgsql security definer set search_path='' as $$
declare event public.site_log_events; payload jsonb; v public.site_client_observations;
begin
  if auth.uid() is null or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100 then
    raise exception using errcode='22023',message='valid idempotency key required';
  end if;
  payload:=jsonb_build_object('event_id',p_event_id,'outcome',p_outcome,
    'reason',nullif(btrim(coalesce(p_reason,'')),''));
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':site-observation:'||p_idempotency_key,0));
  select * into v from public.site_client_observations where actor_id=auth.uid() and idempotency_key=p_idempotency_key;
  if v.id is not null then
    if v.command_payload<>payload then raise exception using errcode='22023',message='idempotency key reused with different command'; end if;
    return v;
  end if;
  select * into event from public.site_log_events where id=p_event_id;
  if event.id is null or not dao_private.site_client_project(event.project_id)
    or not dao_private.site_can_read_award_item(event.award_item_id) then
    raise exception using errcode='42501',message='confirmed project client required';
  end if;
  if p_outcome is null or p_outcome not in ('acknowledged','disputed','technical_validated','question')
    or (p_outcome in ('disputed','question') and length(btrim(coalesce(p_reason,''))) not between 3 and 1000)
    or (p_outcome in ('acknowledged','technical_validated') and length(btrim(coalesce(p_reason,'')))>1000) then
    raise exception using errcode='22023',message='invalid client observation';
  end if;
  insert into public.site_client_observations(event_id,project_id,award_item_id,actor_id,
    outcome,reason,idempotency_key,command_payload)
  values(event.id,event.project_id,event.award_item_id,auth.uid(),p_outcome,
    nullif(btrim(coalesce(p_reason,'')),''),p_idempotency_key,payload) returning * into v;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),'site_observation_recorded','project',v.project_id,
      jsonb_build_object('observation_id',v.id,'event_id',v.event_id,'outcome',v.outcome));
  if p_outcome in ('question','disputed') and event.event_kind in ('progress','intervention') then
    perform dao_private.emit_internal_notification(event.actor_id,case p_outcome when 'question' then 'site_photo_question' else 'site_photo_reported' end,
      'site_observation:'||v.id,jsonb_build_object('project_id',v.project_id,'event_id',event.id,'workspace','contractor'));
  end if;
  return v;
end;
$$;

create table public.site_observation_replies (
  observation_id uuid primary key references public.site_client_observations,
  created_at timestamptz not null default now(),
  project_id uuid not null references public.projects,
  event_id uuid not null references public.site_log_events,
  actor_id uuid not null references auth.users,
  body text not null check(length(btrim(body)) between 2 and 1000)
);
create index site_observation_replies_event_idx on public.site_observation_replies(event_id);
create trigger site_observation_replies_append_only before update or delete on public.site_observation_replies
  for each row execute function dao_private.append_only();
alter table public.site_observation_replies enable row level security;
revoke all on public.site_observation_replies from public,anon,authenticated;
grant all on public.site_observation_replies to service_role;

create function dao_private.site_observation_reply_v1(p_observation_id uuid,p_body text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o public.site_client_observations; r public.site_observation_replies; v_body text:=btrim(coalesce(p_body,''));
begin
  select * into o from public.site_client_observations where id=p_observation_id for share;
  if o.id is null or not dao_private.site_contractor_award_item(o.award_item_id) then
    raise exception using errcode='42501',message='active awarded contractor required'; end if;
  if o.outcome not in ('question','disputed') or length(v_body) not between 2 and 1000 then
    raise exception using errcode='22023',message='invalid reply'; end if;
  insert into public.site_observation_replies(observation_id,project_id,event_id,actor_id,body)
    values(o.id,o.project_id,o.event_id,auth.uid(),v_body) on conflict(observation_id) do nothing;
  select * into r from public.site_observation_replies where observation_id=o.id;
  if r.body<>v_body then raise exception using errcode='23514',message='reply already sent',hint='reply_exists'; end if;
  perform dao_private.emit_internal_notification(o.actor_id,'site_photo_reply','site_reply:'||o.id,
    jsonb_build_object('project_id',o.project_id,'event_id',o.event_id,'workspace','client'));
  return jsonb_build_object('observationId',r.observation_id,'eventId',r.event_id,'createdAt',r.created_at,'body',r.body);
end; $$;

-- 5. Lecture : le Client du chantier et l'Artisan titulaire, chacun pour les lots qu'il lit déjà dans le carnet.
create function dao_private.site_photo_journal_v1(p_project_id uuid,p_event_id uuid,p_before_created_at timestamptz,p_before_id uuid,p_limit integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare page_size integer:=least(greatest(coalesce(p_limit,20),1),50); v_client boolean; v_lots uuid[];
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='active account required'; end if;
  if (p_before_created_at is null)<>(p_before_id is null) then
    raise exception using errcode='22023',message='complete execution cursor required'; end if;
  v_client:=dao_private.site_client_project(p_project_id);
  select array_agg(ai.id) into v_lots from public.award_items ai
    where ai.project_id=p_project_id and ai.active and dao_private.site_can_read_award_item(ai.id);
  if not v_client and v_lots is null then raise exception using errcode='42501',message='site execution access denied'; end if;
  return jsonb_build_object(
    'projectId',p_project_id,'role',case when v_client then 'client' else 'contractor' end,
    'projectTitle',coalesce((select title from public.project_versions where project_id=p_project_id order by version_no desc limit 1),'Chantier'),
    'lots',coalesce((select jsonb_agg(jsonb_build_object(
        'awardItemId',ai.id,'title',coalesce(rv.title,'Lot attribué'),'contractorName',cp.business_name,
        'canWrite',dao_private.site_contractor_award_item(ai.id),
        'percent',coalesce((select e.progress_percent from public.site_log_events e where e.award_item_id=ai.id and e.event_kind='progress' order by e.created_at desc,e.id desc limit 1),0),
        -- Endroits déjà cités dans le carnet du lot, puis noms des emplacements déjà rattachés à ce lot.
        'places',coalesce((select jsonb_agg(q.name order by q.rank,q.name) from (
          select p.name,min(p.rank) rank from (
            select btrim(e.place) as name,1 rank from public.site_log_events e where e.award_item_id=ai.id and e.place is not null
            union all
            select l.name,2 from public.project_location_links k join public.project_locations l on l.id=k.location_id and l.status='active'
              where k.project_id=p_project_id and k.subject_kind<>'takeoff' and length(l.name)<=80
                and dao_private.project_location_subject_award_item(k.subject_kind,k.subject_id)=ai.id
          ) p group by p.name order by min(p.rank),p.name limit 12) q),'[]'::jsonb)
      ) order by ai.created_at,ai.id)
      from public.award_items ai join public.contractor_profiles cp on cp.id=ai.contractor_id
      left join lateral (select v.title from public.project_request_versions v where v.request_id=ai.request_id order by v.version_no desc limit 1) rv on true
      where ai.id=any(v_lots)),'[]'::jsonb),
    'entries',coalesce((select jsonb_agg(jsonb_build_object(
        'id',e.id,'createdAt',e.created_at,'awardItemId',e.award_item_id,'note',e.note,'place',e.place,'percent',e.progress_percent,
        'previousPercent',case when e.event_kind='progress' then coalesce((select x.progress_percent from public.site_log_events x
          where x.award_item_id=e.award_item_id and x.event_kind='progress' and (x.created_at,x.id)<(e.created_at,e.id)
          order by x.created_at desc,x.id desc limit 1),0) end,
        'photos',coalesce((select jsonb_agg(jsonb_build_object('documentId',d.id,'mime',d.mime_type,'name',d.original_name) order by x.created_at,x.id)
          from public.site_log_evidence x join public.documents d on d.id=x.document_id
          where x.event_id=e.id and dao_private.site_can_read_document(d.id,e.project_id)),'[]'::jsonb),
        'observations',coalesce((select jsonb_agg(jsonb_build_object('id',o.id,'createdAt',o.created_at,'outcome',o.outcome,'reason',o.reason,
            'reply',(select jsonb_build_object('body',r.body,'createdAt',r.created_at) from public.site_observation_replies r where r.observation_id=o.id)) order by o.created_at,o.id)
          from public.site_client_observations o where o.event_id=e.id),'[]'::jsonb)
      ) order by e.created_at desc,e.id desc)
      from (select * from public.site_log_events e where e.award_item_id=any(v_lots) and e.event_kind in ('progress','intervention')
        and (p_event_id is null or e.id=p_event_id)
        and (p_before_created_at is null or (e.created_at,e.id)<(p_before_created_at,p_before_id))
        order by e.created_at desc,e.id desc limit page_size) e),'[]'::jsonb));
end; $$;

-- 6. Notifications : une seule branche ajoutée à la fonction en place, quelle que soit la version qu'une autre livraison y a mise.
do $patch$
declare v_def text:=pg_get_functiondef('dao_private.notification_visible(public.notifications)'::regprocedure);
  v_anchor constant text:=$a$  elsif n.kind='decision_expected' then$a$;
  v_branch constant text:=$b$  elsif n.kind in ('site_photo','site_photo_question','site_photo_reported','site_photo_reply') then
    return workspace in ('client','contractor') and exists(select 1 from public.site_log_events e
      where e.id=dao_private.notification_uuid(n.payload->>'event_id') and e.project_id=pid
        and dao_private.site_can_read_award_item(e.award_item_id));
$b$;
begin
  if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>1 then
    raise exception 'notification_visible: anchor not found exactly once'; end if;
  execute replace(v_def,v_anchor,v_branch||v_anchor);
end $patch$;

-- Le détail s'ouvre sur l'entrée concernée : son identifiant devient la source de la notification.
do $patch$
declare v_def text:=pg_get_functiondef('dao_private.my_notifications_s2(integer,timestamptz,uuid,boolean,boolean)'::regprocedure);
  v_anchor constant text:=$a$        when n.kind='decision_expected' then dao_private.notification_uuid(n.payload->>'decision_id')$a$;
  v_branch constant text:=$b$        when n.kind like 'site_photo%' then dao_private.notification_uuid(n.payload->>'event_id')
$b$;
begin
  if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor)<>1 then
    raise exception 'my_notifications_s2: anchor not found exactly once'; end if;
  execute replace(v_def,v_anchor,v_branch||v_anchor);
end $patch$;

-- 7. Alertes sur le téléphone (Web Push) : abonnements privés, lus par le serveur seul.
create table dao_private.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null references auth.users on delete cascade,
  endpoint text not null unique check(endpoint ~ '^https://' and length(endpoint)<=1000),
  p256dh text not null check(p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check(auth ~ '^[A-Za-z0-9_-]{20,30}$'),
  language text not null check(language in ('fr','ar'))
);
create index push_subscriptions_user_idx on dao_private.push_subscriptions(user_id,created_at desc);
-- Identité d'envoi du serveur (clés VAPID), créée par lui au premier usage : jamais dans le dépôt, jamais lisible par un compte.
create table dao_private.push_identity (
  only_one boolean primary key default true check(only_one),
  created_at timestamptz not null default now(),
  public_key text not null,
  private_key text not null
);
revoke all on dao_private.push_subscriptions,dao_private.push_identity from public,anon,authenticated;

create function dao_private.push_subscribe_v1(p_endpoint text,p_p256dh text,p_auth text,p_language text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='active authentication required'; end if;
  -- Un téléphone n'alerte que le dernier compte qui s'y est abonné.
  insert into dao_private.push_subscriptions(user_id,endpoint,p256dh,auth,language) values(auth.uid(),p_endpoint,p_p256dh,p_auth,p_language)
    on conflict(endpoint) do update set user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,language=excluded.language,created_at=now();
  delete from dao_private.push_subscriptions where id in (select id from dao_private.push_subscriptions where user_id=auth.uid() order by created_at desc,id offset 10);
end; $$;
create function dao_private.push_unsubscribe_v1(p_endpoint text) returns void
language sql security definer set search_path='' as $$
  delete from dao_private.push_subscriptions where endpoint=p_endpoint and user_id=auth.uid();
$$;
create function dao_private.push_identity_v1(p_public_key text,p_private_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if p_public_key is not null and p_private_key is not null then
    insert into dao_private.push_identity(public_key,private_key) values(p_public_key,p_private_key) on conflict do nothing;
  end if;
  return (select jsonb_build_object('publicKey',public_key,'privateKey',private_key) from dao_private.push_identity);
end; $$;
create function dao_private.push_forget_v1(p_ids uuid[]) returns void
language sql security definer set search_path='' as $$ delete from dao_private.push_subscriptions where id=any(p_ids); $$;

create index notifications_site_photo_key_idx on public.notifications(event_key) where kind like 'site_photo%';

-- Destinataire et contenu d'une alerte, d'après la notification que l'action vient de créer.
create function dao_private.push_alert_v1(p_event_key text,p_actor uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('kind',n.kind,'projectId',e.project_id,'eventId',e.id,'note',e.note,
    'projectTitle',coalesce((select title from public.project_versions where project_id=e.project_id order by version_no desc limit 1),'Chantier'),
    'contractorName',cp.business_name,'photos',(select count(*) from public.site_log_evidence x where x.event_id=e.id),
    'text',case when n.kind='site_photo_reply' then (select r.body from public.site_observation_replies r where r.event_id=e.id and 'site_reply:'||r.observation_id=p_event_key)
      when n.kind<>'site_photo' then (select o.reason from public.site_client_observations o where o.event_id=e.id and 'site_observation:'||o.id=p_event_key) end,
    'subscriptions',(select jsonb_agg(jsonb_build_object('id',s.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,'language',s.language))
      from dao_private.push_subscriptions s where s.user_id=n.user_id))
  from public.notifications n
  join public.site_log_events e on e.id=dao_private.notification_uuid(n.payload->>'event_id')
  join public.award_items ai on ai.id=e.award_item_id
  join public.contractor_profiles cp on cp.id=ai.contractor_id
  where n.event_key=p_event_key and n.kind like 'site_photo%' and n.read_at is null and n.user_id<>p_actor
    and n.created_at>now()-interval '10 minutes' and dao_private.account_active(n.user_id)
    and exists(select 1 from dao_private.push_subscriptions s where s.user_id=n.user_id)
  limit 1;
$$;

-- 8. Façades et droits.
create function public.site_photo_upload_v1(p_award_item_id uuid,p_mime_type text,p_size_bytes bigint,p_upload_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.site_photo_upload_v1($1,$2,$3,$4); $$;
create function public.site_photo_entry_v1(p_award_item_id uuid,p_note text,p_place text,p_percent integer,p_document_ids uuid[],p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select jsonb_build_object('id',x.id,'projectId',x.project_id,'createdAt',x.created_at) from dao_private.site_photo_entry_v1($1,$2,$3,$4,$5,$6) x; $$;
create function public.site_observation_reply_v1(p_observation_id uuid,p_body text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.site_observation_reply_v1($1,$2); $$;
create function public.site_photo_journal_v1(p_project_id uuid,p_event_id uuid,p_before_created_at timestamptz,p_before_id uuid,p_limit integer) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.site_photo_journal_v1($1,$2,$3,$4,$5); $$;
create function public.push_subscribe_v1(p_endpoint text,p_p256dh text,p_auth text,p_language text) returns void
language sql security invoker set search_path='' as $$ select dao_private.push_subscribe_v1($1,$2,$3,$4); $$;
create function public.push_unsubscribe_v1(p_endpoint text) returns void
language sql security invoker set search_path='' as $$ select dao_private.push_unsubscribe_v1($1); $$;
create function public.site_photo_check_v1(p_document_id uuid,p_actor uuid,p_step text) returns jsonb
language sql security definer set search_path='' as $$ select dao_private.site_photo_check_v1($1,$2,$3); $$;
create function public.push_identity_v1(p_public_key text,p_private_key text) returns jsonb
language sql security definer set search_path='' as $$ select dao_private.push_identity_v1($1,$2); $$;
create function public.push_alert_v1(p_event_key text,p_actor uuid) returns jsonb
language sql stable security definer set search_path='' as $$ select dao_private.push_alert_v1($1,$2); $$;
create function public.push_forget_v1(p_ids uuid[]) returns void
language sql security definer set search_path='' as $$ select dao_private.push_forget_v1($1); $$;

revoke all on function
  dao_private.site_photo_upload_v1(uuid,text,bigint,text),dao_private.site_photo_check_v1(uuid,uuid,text),
  dao_private.site_photo_entry_v1(uuid,text,text,integer,uuid[],text),dao_private.site_observation_reply_v1(uuid,text),
  dao_private.site_photo_journal_v1(uuid,uuid,timestamptz,uuid,integer),dao_private.push_subscribe_v1(text,text,text,text),
  dao_private.push_unsubscribe_v1(text),dao_private.push_identity_v1(text,text),dao_private.push_forget_v1(uuid[]),dao_private.push_alert_v1(text,uuid),
  public.site_photo_upload_v1(uuid,text,bigint,text),public.site_photo_check_v1(uuid,uuid,text),
  public.site_photo_entry_v1(uuid,text,text,integer,uuid[],text),public.site_observation_reply_v1(uuid,text),
  public.site_photo_journal_v1(uuid,uuid,timestamptz,uuid,integer),public.push_subscribe_v1(text,text,text,text),
  public.push_unsubscribe_v1(text),public.push_identity_v1(text,text),public.push_forget_v1(uuid[]),public.push_alert_v1(text,uuid)
  from public,anon,authenticated;
grant execute on function
  dao_private.site_photo_upload_v1(uuid,text,bigint,text),dao_private.site_photo_entry_v1(uuid,text,text,integer,uuid[],text),
  dao_private.site_observation_reply_v1(uuid,text),dao_private.site_photo_journal_v1(uuid,uuid,timestamptz,uuid,integer),
  dao_private.push_subscribe_v1(text,text,text,text),dao_private.push_unsubscribe_v1(text),
  public.site_photo_upload_v1(uuid,text,bigint,text),public.site_photo_entry_v1(uuid,text,text,integer,uuid[],text),
  public.site_observation_reply_v1(uuid,text),public.site_photo_journal_v1(uuid,uuid,timestamptz,uuid,integer),
  public.push_subscribe_v1(text,text,text,text),public.push_unsubscribe_v1(text) to authenticated;
grant execute on function public.site_photo_check_v1(uuid,uuid,text),public.push_identity_v1(text,text),
  public.push_forget_v1(uuid[]),public.push_alert_v1(text,uuid) to service_role;

notify pgrst,'reload schema';
commit;
