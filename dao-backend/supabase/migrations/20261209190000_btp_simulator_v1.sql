-- #601 — Simulateur public D.A.O. : barème sourcé, façade publique en lecture seule,
-- demandes de rapport PDF (données personnelles avec consentement explicite).
--
-- Règles (décision d'Ahmed du 09/12/2026) :
-- * aucun prix inventé : chaque valeur cite une source (URL + extrait) ;
-- * le barème est importé « à vérifier » (pending) ; seule une valeur vérifiée par un
--   Admin D.A.O. est servie au public ; toute révision repasse « à vérifier » ;
-- * le public ne lit jamais les tables : une seule RPC de lecture, limitée au
--   référentiel publié et aux valeurs vérifiées ;
-- * les demandes de rapport vivent dans dao_private, écrites uniquement par le serveur
--   (service_role) après consentement explicite.

-- 1. Sources du barème (append-only).
create table public.btp_sim_sources (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9][a-z0-9_.-]{2,79}$'),
  title text not null check (length(btrim(title)) between 3 and 300),
  publisher text not null check (length(btrim(publisher)) between 2 and 160),
  source_kind text not null check (source_kind in ('market_survey','official_publication','professional_body','supplier_catalog','dao_rule')),
  uri text check (uri is null or (uri ~ '^https://[^[:space:]]+$' and length(uri) between 12 and 500)),
  published_on date,
  accessed_on date not null,
  note text not null default '' check (length(note)<=1000),
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  check (source_kind='dao_rule' or uri is not null)
);

-- 2. Barème : identité stable + révisions append-only + événements append-only.
--    measure=cost     : basis m2/unit → millimes TND ; basis share_bp → points de base d'un coût de référence.
--    measure=duration : basis project → jours pour la phase ; basis unit → jours par pièce.
create table public.btp_sim_rates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9][a-z0-9_.-]{2,99}$'),
  measure text not null check (measure in ('cost','duration')),
  project_kind text not null check (project_kind in ('construction','renovation')),
  scope text not null check (scope ~ '^[a-z][a-z0-9_]{1,39}$'),
  variant text not null default 'all' check (variant ~ '^[a-z][a-z0-9_]{1,39}$'),
  basis text not null check (basis in ('m2','unit','share_bp','project')),
  label_fr text not null check (length(btrim(label_fr)) between 2 and 160),
  lot_codes text[] not null default '{}',
  work_codes text[] not null default '{}',
  position integer not null default 0 check (position between 0 and 10000),
  status text not null check (status in ('pending','verified','rejected','retired')),
  current_revision integer not null check (current_revision>0),
  verified_revision integer check (verified_revision is null or (verified_revision>0 and verified_revision<=current_revision)),
  verified_by uuid references auth.users,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status='verified')=(verified_revision is not null and verified_revision=current_revision and verified_at is not null)),
  check (measure='cost' or basis in ('project','unit')),
  check (basis<>'share_bp' or measure='cost')
);
create unique index btp_sim_rates_key on public.btp_sim_rates(measure,project_kind,scope,variant,label_fr) where status<>'retired';

create table public.btp_sim_rate_revisions (
  rate_id uuid not null references public.btp_sim_rates,
  revision integer not null check (revision>0),
  value_min bigint not null check (value_min between 0 and 1000000000000),
  value_max bigint not null check (value_max between 0 and 1000000000000),
  source_id uuid not null references public.btp_sim_sources,
  source_locator text not null check (length(btrim(source_locator)) between 2 and 600),
  note text not null default '' check (length(note)<=1000),
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  primary key (rate_id,revision),
  check (value_max>=value_min)
);

create table public.btp_sim_rate_events (
  id uuid primary key default gen_random_uuid(),
  rate_id uuid not null references public.btp_sim_rates,
  revision integer not null,
  event_type text not null check (event_type in ('imported','recorded','revised','verified','rejected','retired')),
  actor_id uuid references auth.users,
  note text check (note is null or length(btrim(note)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index btp_sim_rate_events_rate_idx on public.btp_sim_rate_events(rate_id,created_at);

alter table public.btp_sim_sources enable row level security;
alter table public.btp_sim_rates enable row level security;
alter table public.btp_sim_rate_revisions enable row level security;
alter table public.btp_sim_rate_events enable row level security;
revoke all on public.btp_sim_sources,public.btp_sim_rates,public.btp_sim_rate_revisions,public.btp_sim_rate_events from public,anon,authenticated;

create trigger btp_sim_sources_append_only before update or delete on public.btp_sim_sources for each row execute function dao_private.append_only();
create trigger btp_sim_rate_revisions_append_only before update or delete on public.btp_sim_rate_revisions for each row execute function dao_private.append_only();
create trigger btp_sim_rate_events_append_only before update or delete on public.btp_sim_rate_events for each row execute function dao_private.append_only();
create function dao_private.btp_sim_no_delete() returns trigger language plpgsql set search_path='' as $$
begin raise exception using errcode='23514',message='Le barème ne se supprime pas : retirez la valeur'; end; $$;
create trigger btp_sim_rates_no_delete before delete on public.btp_sim_rates for each row execute function dao_private.btp_sim_no_delete();

-- 3. Demandes de rapport (données personnelles) : schéma privé, serveur uniquement.
create table dao_private.simulator_report_requests (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique check (reference ~ '^SIM-[0-9]{6}-[A-Z0-9]{5}$'),
  first_name text not null check (length(btrim(first_name)) between 1 and 80),
  last_name text not null check (length(btrim(last_name)) between 1 and 80),
  phone text not null check (phone ~ '^\+?[0-9 ]{8,20}$'),
  email text not null check (email ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$' and length(email)<=254),
  consent_version text not null check (length(consent_version) between 1 and 40),
  consented_at timestamptz not null,
  answers jsonb not null check (jsonb_typeof(answers)='object'),
  report jsonb not null check (jsonb_typeof(report)='object'),
  report_sha256 text not null check (report_sha256 ~ '^[0-9a-f]{64}$'),
  catalog_version text,
  client_hash text check (client_hash is null or client_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  attempts integer not null default 0 check (attempts between 0 and 10),
  last_error text check (last_error is null or length(last_error)<=300),
  sent_at timestamptz,
  claimed_by uuid references auth.users,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
create index simulator_report_requests_email_idx on dao_private.simulator_report_requests(lower(email),created_at);
create index simulator_report_requests_client_idx on dao_private.simulator_report_requests(client_hash,created_at);
alter table dao_private.simulator_report_requests enable row level security;
revoke all on dao_private.simulator_report_requests from public,anon,authenticated;

-- 4. Lecture interne commune.
create function dao_private.btp_sim_rate_json(p_rate public.btp_sim_rates,p_revision integer) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',p_rate.id,'code',p_rate.code,'measure',p_rate.measure,'projectKind',p_rate.project_kind,'scope',p_rate.scope,
    'variant',p_rate.variant,'basis',p_rate.basis,'label',p_rate.label_fr,'lotCodes',to_jsonb(p_rate.lot_codes),'workCodes',to_jsonb(p_rate.work_codes),
    'position',p_rate.position,'revision',r.revision,'min',r.value_min,'max',r.value_max,'sourceCode',s.code,'sourceLocator',r.source_locator,
    'note',r.note,'verifiedAt',p_rate.verified_at)
  from public.btp_sim_rate_revisions r join public.btp_sim_sources s on s.id=r.source_id
  where r.rate_id=p_rate.id and r.revision=p_revision;
$$;
create function dao_private.btp_sim_source_json(p_source public.btp_sim_sources) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',p_source.id,'code',p_source.code,'title',p_source.title,'publisher',p_source.publisher,'kind',p_source.source_kind,
    'uri',p_source.uri,'publishedOn',p_source.published_on,'accessedOn',p_source.accessed_on,'note',p_source.note);
$$;

-- 5. Façade publique en lecture seule : référentiel publié (lots, sous-lots, ouvrages)
--    et barème VÉRIFIÉ uniquement. Aucune donnée privée, aucun identifiant d'utilisateur.
create function public.btp_sim_catalog_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_snapshot jsonb; v_lots jsonb; v_rates jsonb; v_sources jsonb;
begin
  v_snapshot:=public.btp_catalog_snapshot(null,'TN');
  if v_snapshot->'catalogVersion' is null then
    return jsonb_build_object('catalogVersion',null,'lots','[]'::jsonb,'rates','[]'::jsonb,'sources','[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',l->>'id','code',l->>'code','label',l->>'label','relevance',l->>'relevance','projectTypes',l->'projectTypes',
    'subLots',(select coalesce(jsonb_agg(jsonb_build_object('id',s->>'id','code',s->>'code','label',s->>'label','relevance',s->>'relevance','projectTypes',s->'projectTypes',
      'works',(select coalesce(jsonb_agg(jsonb_build_object('id',w->>'id','code',w->>'code','label',w->>'label','unitCode',w->>'unitCode','relevance',w->>'relevance',
        'projectTypes',w->'projectTypes','aliases',w->'aliases') order by wi),'[]'::jsonb) from jsonb_array_elements(s->'works') with ordinality wx(w,wi))) order by si),'[]'::jsonb)
      from jsonb_array_elements(l->'subLots') with ordinality sx(s,si))) order by li),'[]'::jsonb)
    into v_lots from jsonb_array_elements(v_snapshot->'lots') with ordinality lx(l,li);
  select coalesce(jsonb_agg(dao_private.btp_sim_rate_json(r,r.verified_revision) order by r.measure,r.project_kind,r.position,r.code),'[]'::jsonb)
    into v_rates from public.btp_sim_rates r where r.status='verified';
  select coalesce(jsonb_agg(dao_private.btp_sim_source_json(s) order by s.code),'[]'::jsonb) into v_sources
    from public.btp_sim_sources s where exists(select 1 from public.btp_sim_rates r join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.verified_revision
      where r.status='verified' and v.source_id=s.id);
  return jsonb_build_object('catalogVersion',jsonb_build_object('code',v_snapshot->'catalogVersion'->>'code','countryCode',v_snapshot->'catalogVersion'->>'countryCode',
      'effectiveFrom',v_snapshot->'catalogVersion'->>'effectiveFrom'),
    'lots',v_lots,'rates',v_rates,'sources',v_sources);
end; $$;

-- 6. Administration du barème (Admin D.A.O. uniquement).
create function public.btp_sim_admin_v1(p_action text,p_input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v_rate public.btp_sim_rates; v_source public.btp_sim_sources; v_new integer; v_min bigint; v_max bigint;
  v_note text; v_locator text; v_source_id uuid; v_lots text[]; v_works text[];
begin
  if actor is null or not dao_private.admin() then raise exception using errcode='42501',message='admin required'; end if;
  if p_action not in ('list','register_source','record','verify','reject','retire') then raise exception using errcode='22023',message='unknown action'; end if;
  if p_input is null or jsonb_typeof(p_input)<>'object' then raise exception using errcode='22023',message='invalid payload'; end if;
  v_note:=nullif(btrim(coalesce(p_input->>'note','')),'');
  if v_note is not null and length(v_note)>1000 then raise exception using errcode='22023',message='note too long'; end if;

  if p_action='list' then
    return jsonb_build_object(
      'rates',(select coalesce(jsonb_agg(dao_private.btp_sim_rate_json(r,r.current_revision)||jsonb_build_object('status',r.status,'verifiedRevision',r.verified_revision,
        'verifiedValue',case when r.verified_revision is not null and r.verified_revision<>r.current_revision then dao_private.btp_sim_rate_json(r,r.verified_revision) end,
        'events',(select coalesce(jsonb_agg(jsonb_build_object('type',e.event_type,'revision',e.revision,'note',e.note,'at',e.created_at,
          'actor',(select p.display_name from public.profiles p where p.user_id=e.actor_id)) order by e.created_at),'[]'::jsonb) from public.btp_sim_rate_events e where e.rate_id=r.id))
        order by r.measure,r.project_kind,r.position,r.code),'[]'::jsonb) from public.btp_sim_rates r),
      'sources',(select coalesce(jsonb_agg(dao_private.btp_sim_source_json(s) order by s.code),'[]'::jsonb) from public.btp_sim_sources s));
  end if;

  if p_action='register_source' then
    if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('code','title','publisher','kind','uri','publishedOn','note')) then
      raise exception using errcode='22023',message='unexpected source field'; end if;
    insert into public.btp_sim_sources(code,title,publisher,source_kind,uri,published_on,accessed_on,note,created_by)
    values (p_input->>'code',btrim(p_input->>'title'),btrim(p_input->>'publisher'),p_input->>'kind',nullif(p_input->>'uri',''),
      nullif(p_input->>'publishedOn','')::date,current_date,coalesce(v_note,''),actor) returning * into v_source;
    return jsonb_build_object('source',dao_private.btp_sim_source_json(v_source));
  end if;

  if p_action='record' then
    if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('rateId','expectedRevision','code','measure','projectKind','scope','variant','basis',
      'label','lotCodes','workCodes','position','min','max','sourceId','sourceLocator','note')) then
      raise exception using errcode='22023',message='unexpected rate field'; end if;
    if jsonb_typeof(p_input->'min')<>'number' or jsonb_typeof(p_input->'max')<>'number' then raise exception using errcode='22023',message='integer values expected'; end if;
    v_min:=(p_input->>'min')::bigint; v_max:=(p_input->>'max')::bigint;
    if (p_input->>'min')::numeric<>v_min or (p_input->>'max')::numeric<>v_max then raise exception using errcode='22023',message='integer values expected'; end if;
    v_locator:=btrim(coalesce(p_input->>'sourceLocator',''));
    if coalesce(p_input->>'sourceId','') !~ '^[0-9a-fA-F-]{36}$' then raise exception using errcode='22023',message='source required'; end if;
    v_source_id:=(p_input->>'sourceId')::uuid;
    if not exists(select 1 from public.btp_sim_sources where id=v_source_id) then raise exception using errcode='22023',message='unknown source'; end if;
    if nullif(p_input->>'rateId','') is not null then
      select * into v_rate from public.btp_sim_rates where id=(p_input->>'rateId')::uuid for update;
      if not found then raise exception using errcode='P0002',message='rate not found'; end if;
      if v_rate.status='retired' then raise exception using errcode='22023',message='retired rate'; end if;
      if (p_input->>'expectedRevision')::integer is distinct from v_rate.current_revision then raise exception using errcode='40001',message='stale rate revision'; end if;
      v_new:=v_rate.current_revision+1;
      insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,source_id,source_locator,note,created_by)
        values (v_rate.id,v_new,v_min,v_max,v_source_id,v_locator,coalesce(v_note,''),actor);
      -- une révision n'est jamais servie tant qu'elle n'est pas vérifiée
      update public.btp_sim_rates set current_revision=v_new,status='pending',verified_revision=null,
        verified_at=null,verified_by=null,updated_at=now() where id=v_rate.id returning * into v_rate;
      insert into public.btp_sim_rate_events(rate_id,revision,event_type,actor_id,note) values (v_rate.id,v_new,'revised',actor,v_note);
    else
      select coalesce(array_agg(distinct btrim(x) order by btrim(x)),'{}') into v_lots from jsonb_array_elements_text(coalesce(p_input->'lotCodes','[]'::jsonb)) x;
      select coalesce(array_agg(distinct btrim(x) order by btrim(x)),'{}') into v_works from jsonb_array_elements_text(coalesce(p_input->'workCodes','[]'::jsonb)) x;
      insert into public.btp_sim_rates(code,measure,project_kind,scope,variant,basis,label_fr,lot_codes,work_codes,position,status,current_revision)
        values (p_input->>'code',p_input->>'measure',p_input->>'projectKind',p_input->>'scope',coalesce(nullif(p_input->>'variant',''),'all'),p_input->>'basis',
          btrim(p_input->>'label'),v_lots,v_works,coalesce((p_input->>'position')::integer,0),'pending',1) returning * into v_rate;
      insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,source_id,source_locator,note,created_by)
        values (v_rate.id,1,v_min,v_max,v_source_id,v_locator,coalesce(v_note,''),actor);
      insert into public.btp_sim_rate_events(rate_id,revision,event_type,actor_id,note) values (v_rate.id,1,'recorded',actor,v_note);
    end if;
    return jsonb_build_object('rate',dao_private.btp_sim_rate_json(v_rate,v_rate.current_revision)||jsonb_build_object('status',v_rate.status));
  end if;

  -- verify / reject / retire
  if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('rateId','expectedRevision','note')) then
    raise exception using errcode='22023',message='unexpected field'; end if;
  select * into v_rate from public.btp_sim_rates where id=(p_input->>'rateId')::uuid for update;
  if not found then raise exception using errcode='P0002',message='rate not found'; end if;
  if (p_input->>'expectedRevision')::integer is distinct from v_rate.current_revision then raise exception using errcode='40001',message='stale rate revision'; end if;
  if p_action='verify' then
    if v_rate.status<>'pending' then raise exception using errcode='22023',message='only a pending value can be verified'; end if;
    update public.btp_sim_rates set status='verified',verified_revision=current_revision,verified_by=actor,verified_at=now(),updated_at=now() where id=v_rate.id returning * into v_rate;
  elsif p_action='reject' then
    if v_rate.status<>'pending' then raise exception using errcode='22023',message='only a pending value can be rejected'; end if;
    if v_note is null then raise exception using errcode='22023',message='a reason is required'; end if;
    update public.btp_sim_rates set status='rejected',updated_at=now() where id=v_rate.id returning * into v_rate;
  else
    if v_rate.status='retired' then raise exception using errcode='22023',message='already retired'; end if;
    update public.btp_sim_rates set status='retired',verified_revision=null,verified_at=null,verified_by=null,updated_at=now() where id=v_rate.id returning * into v_rate;
  end if;
  insert into public.btp_sim_rate_events(rate_id,revision,event_type,actor_id,note)
    values (v_rate.id,v_rate.current_revision,case p_action when 'verify' then 'verified' when 'reject' then 'rejected' else 'retired' end,actor,v_note);
  return jsonb_build_object('rate',dao_private.btp_sim_rate_json(v_rate,v_rate.current_revision)||jsonb_build_object('status',v_rate.status));
end; $$;

-- 7. Demandes de rapport : serveur uniquement (service_role), limitées en fréquence.
create function public.simulator_report_request_v1(p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_row dao_private.simulator_report_requests; v_ref text; v_email text:=lower(btrim(coalesce(p_input->>'email','')));
  v_client text:=nullif(p_input->>'clientHash','');
begin
  if p_input is null or jsonb_typeof(p_input)<>'object' or exists(select 1 from jsonb_object_keys(p_input) k where k not in
    ('firstName','lastName','phone','email','consentVersion','consentedAt','answers','report','reportSha256','catalogVersion','clientHash')) then
    raise exception using errcode='22023',message='invalid report request'; end if;
  if (select count(*) from dao_private.simulator_report_requests where lower(email)=v_email and created_at>now()-interval '1 hour')>=3
    or (v_client is not null and (select count(*) from dao_private.simulator_report_requests where client_hash=v_client and created_at>now()-interval '1 hour')>=10) then
    raise exception using errcode='P0001',message='rate limited'; end if;
  v_ref:='SIM-'||to_char(now() at time zone 'Africa/Tunis','YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,5));
  insert into dao_private.simulator_report_requests(reference,first_name,last_name,phone,email,consent_version,consented_at,answers,report,report_sha256,catalog_version,client_hash)
  values (v_ref,btrim(p_input->>'firstName'),btrim(p_input->>'lastName'),btrim(p_input->>'phone'),v_email,p_input->>'consentVersion',
    (p_input->>'consentedAt')::timestamptz,p_input->'answers',p_input->'report',p_input->>'reportSha256',p_input->>'catalogVersion',v_client)
  returning * into v_row;
  return jsonb_build_object('id',v_row.id,'reference',v_row.reference);
end; $$;

create function public.simulator_report_mark_v1(p_id uuid,p_status text,p_error text default null) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_status not in ('sent','failed') then raise exception using errcode='22023',message='invalid status'; end if;
  update dao_private.simulator_report_requests set status=p_status,attempts=attempts+1,sent_at=case when p_status='sent' then now() else sent_at end,
    last_error=case when p_status='failed' then left(coalesce(p_error,'échec'),300) end where id=p_id;
  if not found then raise exception using errcode='P0002',message='report request not found'; end if;
end; $$;

-- Reprise sur un autre appareil : le titulaire d'un compte dont l'e-mail CONFIRMÉ est celui
-- de la demande récupère ses réponses (jamais le rapport d'un autre), et la demande est rattachée.
create function public.simulator_report_answers_v1(p_reference text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v_email text; v_row dao_private.simulator_report_requests;
begin
  if actor is null then raise exception using errcode='42501',message='authentication required'; end if;
  select lower(email) into v_email from auth.users where id=actor and email_confirmed_at is not null;
  select * into v_row from dao_private.simulator_report_requests where reference=upper(btrim(coalesce(p_reference,''))) for update;
  if v_email is null or not found or lower(v_row.email)<>v_email or (v_row.claimed_by is not null and v_row.claimed_by<>actor) then
    raise exception using errcode='P0002',message='simulation not found'; end if;
  update dao_private.simulator_report_requests set claimed_by=actor,claimed_at=coalesce(claimed_at,now()) where id=v_row.id;
  return v_row.answers;
end; $$;

revoke all on function dao_private.btp_sim_rate_json(public.btp_sim_rates,integer),dao_private.btp_sim_source_json(public.btp_sim_sources),
  dao_private.btp_sim_no_delete() from public,anon,authenticated;
revoke all on function public.btp_sim_catalog_v1(),public.btp_sim_admin_v1(text,jsonb),public.simulator_report_request_v1(jsonb),public.simulator_report_answers_v1(text),
  public.simulator_report_mark_v1(uuid,text,text) from public,anon,authenticated;
grant execute on function public.btp_sim_catalog_v1() to anon,authenticated,service_role;
grant execute on function public.btp_sim_admin_v1(text,jsonb),public.simulator_report_answers_v1(text) to authenticated,service_role;
grant execute on function public.simulator_report_request_v1(jsonb),public.simulator_report_mark_v1(uuid,text,text) to service_role;

-- 8. Import initial du barème, en statut « à vérifier » (aucune valeur servie au public
--    avant la vérification d'un Admin). Extraits relevés le 09/12/2026.
insert into public.btp_sim_sources(code,title,publisher,source_kind,uri,published_on,accessed_on,note) values
 ('limmobilier-2025-construction','Estimation du coût de construction d’une maison en Tunisie en 2025 : prix au m², électricité, plomberie et finitions','limmobilier.tn','market_survey',
  'https://limmobilier.tn/article/24/estimation-du-cout-de-construction-d-une-maison-en-tunisie-en-2025-prix-au-m2-electricite-plomberie-et-finitions.html','2025-11-13','2026-12-09',
  'Guide grand public. HT/TTC non précisé. Prix hors terrain.'),
 ('medina-renovation-maison','Coût d’une rénovation de maison en Tunisie : prix au m2','Medina Construction','market_survey',
  'https://www.medina-construction.tn/wiki/cout-renovation-maison-tunisie/',null,'2026-12-09','Entreprise du secteur. Date de publication non indiquée (titre 2026). HT/TTC non précisé.'),
 ('medina-renovation-appartement','Coût d’une rénovation d’appartement en Tunisie : prix au m² et détails des travaux','Medina Construction','market_survey',
  'https://www.medina-construction.tn/wiki/cout-renovation-appartement/',null,'2026-12-09','Entreprise du secteur. Matériaux et main-d’œuvre inclus, hors conception. Date non indiquée (titre 2026).'),
 ('protunisie-construction-2026','Prix au m² construction Tunisie 2026 : guide complet','ProTunisie','market_survey',
  'https://protunisie.com/architecte/prix-au-m2-de-la-construction-en-tunisie/','2026-09-23','2026-12-09','Annuaire de professionnels. Mis à jour le 23/09/2026. Prix hors terrain. Sert au recoupement des prix au m² et des forfaits.'),
 ('protunisie-piscine','Piscine hors-sol ou enterrée en Tunisie : prix, installation et guide','ProTunisie','market_survey',
  'https://protunisie.com/piscinistes/piscine-hors-sol-ou-enterree/','2025-06-10','2026-12-09','Annuaire de piscinistes. Le prix au m² figure dans l’article lié « piscine enterrée en béton » (04/11/2026).'),
 ('medina-peinture-2026','Travaux de peinture en Tunisie : prix 2026, intérieur et façade','Medina Construction','market_survey',
  'https://www.medina-construction.tn/travaux-de-peinture-interieur-et-exterieur/',null,'2026-12-09','Entreprise du secteur. « Prix indicatifs des travaux de peinture en Tunisie (2026) ». Fourniture et pose.'),
 ('tunisiapromo-construire-2026','Construire sa maison en Tunisie en 2026 : budget, étapes et démarches','Tunisiapromo','market_survey',
  'https://www.tunisiapromo.com/fr/blog/construire-maison-tunisie-2026-guide-complet',null,'2026-12-09','Portail immobilier. Seule source tunisienne trouvée avec des durées par phase. La page refuse la lecture automatique : extrait relevé via le moteur de recherche, à confirmer en ouvrant le lien.'),
 ('dao-regles-admin','Règles D.A.O. saisies et validées par l’Admin','D.A.O.','dao_rule',null,null,'2026-12-09','Pour les valeurs sans publication externe (ex. durées) : saisies par l’Admin, jamais servies avant sa vérification.');

with seed(code,measure,kind,scope,variant,basis,label,lots,works,pos,vmin,vmax,src,locator) as (values
 -- Construction : coût de référence au m² selon la gamme (hors terrain)
 ('cost.construction.house.standard','cost','construction','house','standard','m2','Coût de construction au m² — gamme standard','{}'::text[],'{}'::text[],10,800000,1200000,'limmobilier-2025-construction','Tableau « Prix au m² selon le standing » : « Économique / basique : 800 – 1 200 DT/m² » (finition simple, matériaux locaux).'),
 ('cost.construction.house.confort','cost','construction','house','confort','m2','Coût de construction au m² — gamme confort','{}','{}',11,1200000,1600000,'protunisie-construction-2026','« une finition standard clé en main autour de 1 200-1 600 DT/m² » (hors terrain). Recoupé : limmobilier 2025 « 1 200 – 1 500 DT/m² ».'),
 ('cost.construction.house.premium','cost','construction','house','premium','m2','Coût de construction au m² — gamme premium','{}','{}',12,1800000,3000000,'protunisie-construction-2026','« une finition haut standing dépasse souvent 1 800-3 000 DT/m² » (hors terrain). Recoupé : limmobilier 2025 « 1 500 – 2 500 DT/m² ».'),
 -- Construction : répartition du coût de référence par poste
 ('cost.construction.share.structure','cost','construction','house','all','share_bp','Gros œuvre (fondations, murs, toiture)','{btp_lot_earth_structure,btp_lot_roof_waterproofing}','{}',20,4500,4500,'limmobilier-2025-construction','Répartition du budget par poste : « Gros œuvre : 45 % (fondations, murs, toiture) ».'),
 ('cost.construction.share.second_work','cost','construction','house','all','share_bp','Second œuvre (cloisons, isolation, menuiseries)','{btp_lot_joinery,btp_lot_complements}','{}',21,2500,2500,'limmobilier-2025-construction','Répartition du budget par poste : « Second œuvre : 25 % (cloisons, isolation, menuiserie) ».'),
 ('cost.construction.share.plumbing','cost','construction','house','all','share_bp','Plomberie et sanitaires','{btp_lot_plumbing}','{}',22,800,800,'limmobilier-2025-construction','Répartition du budget par poste : « Plomberie : 8 % ».'),
 ('cost.construction.share.electrical','cost','construction','house','all','share_bp','Électricité','{btp_lot_electrical}','{}',23,700,700,'limmobilier-2025-construction','Répartition du budget par poste : « Électricité : 7 % ».'),
 ('cost.construction.share.finishes','cost','construction','house','all','share_bp','Finitions (carrelage, peinture, menuiserie intérieure)','{btp_lot_finishes}','{}',24,1000,1000,'limmobilier-2025-construction','Répartition du budget par poste : « Finitions : 10 % (carrelage, peinture, menuiserie intérieure) ».'),
 ('cost.construction.share.contingency','cost','construction','house','all','share_bp','Divers et imprévus','{}','{}',25,500,500,'limmobilier-2025-construction','Répartition du budget par poste : « Divers : 5 % (imprévus, petits ajustements) ».'),
 ('cost.construction.share.design','cost','construction','house','all','share_bp','Architecte et ingénieur','{btp_lot_studies}','{btp_work_architectural_plans}',30,500,1000,'limmobilier-2025-construction','Coûts additionnels : « Architecte / ingénieur : 5 à 10 % du budget ».'),
 -- Construction : forfaits additionnels
 ('cost.construction.permit','cost','construction','permit','all','unit','Permis de bâtir et étude de sol','{btp_lot_studies}','{}',31,3000000,10000000,'protunisie-construction-2026','« Permis de construire : 3 000 à 10 000 DT ». Recoupé : limmobilier 2025 « Permis et études de sol : 2 000 à 5 000 DT ».'),
 ('cost.construction.connections','cost','construction','connections','all','unit','Raccordements STEG, SONEDE, ONAS','{}','{}',32,1000000,3000000,'limmobilier-2025-construction','Coûts additionnels : « Raccordements (STEG, SONEDE, ONAS) : 1 000 à 3 000 DT ».'),
 ('cost.construction.outdoor','cost','construction','outdoor','all','unit','Aménagement extérieur (terrasse, jardin)','{btp_lot_outdoor}','{btp_work_terrace,btp_work_garden}',33,10000000,20000000,'limmobilier-2025-construction','Coûts additionnels : « Aménagement extérieur : 10 000 à 20 000 DT ».'),
 ('cost.construction.kitchen','cost','construction','kitchen','all','unit','Cuisine équipée','{btp_lot_kitchen}','{btp_work_kitchen}',34,4000000,12000000,'medina-renovation-appartement','Prix par pièce : « Cuisine équipée : 4 000 à 12 000 TND ».'),
 -- Rénovation : prix au m² selon l'état et le type de logement
 ('cost.renovation.house.refresh','cost','renovation','house','refresh','m2','Rénovation légère d’une maison, au m²','{}','{}',10,500000,900000,'medina-renovation-maison','« Une rénovation légère (peintures, sols, petits aménagements) coûte 500 à 900 TND/m². »'),
 ('cost.renovation.house.full','cost','renovation','house','full','m2','Rénovation complète d’une maison, au m²','{}','{}',11,900000,2000000,'medina-renovation-maison','« une rénovation complète (restructuration, isolation intégrale, mise aux normes) atteint 900 à 2 000 TND/m² ».'),
 ('cost.renovation.apartment.refresh','cost','renovation','apartment','refresh','m2','Rénovation partielle d’un appartement, au m²','{}','{}',12,400000,800000,'medina-renovation-appartement','« Rénovation partielle (peinture, sols, mise à jour électrique) : 400 à 800 TND/m² ».'),
 ('cost.renovation.apartment.full','cost','renovation','apartment','full','m2','Rénovation totale d’un appartement, au m²','{}','{}',13,800000,1500000,'medina-renovation-appartement','« Rénovation totale (réaménagement, sanitaires, isolation) : 800 à 1 500 TND/m² ».'),
 ('cost.renovation.kitchen','cost','renovation','kitchen','all','unit','Cuisine équipée','{btp_lot_kitchen}','{btp_work_kitchen}',20,4000000,12000000,'medina-renovation-appartement','Prix par pièce : « Cuisine équipée : 4 000 à 12 000 TND ».'),
 ('cost.renovation.bathroom','cost','renovation','bathroom','all','unit','Salle de bains complète','{btp_lot_plumbing,btp_lot_finishes}','{btp_work_bathroom_equipment}',21,5000000,15000000,'medina-renovation-appartement','Prix par pièce : « Salle de bains complète : 5 000 à 15 000 TND ».'),
 ('cost.renovation.facade','cost','renovation','facade','all','m2','Peinture et protection de façade, au m²','{}','{btp_work_facade_render}',22,30000,95000,'medina-peinture-2026','Tableau des prix : « Peinture façade : 30 – 95 TND/m² » (peinture extérieure et protection de façade).'),
 ('cost.construction.pool','cost','construction','pool','all','m2','Piscine enterrée en béton armé, au m² de bassin','{btp_lot_outdoor}','{btp_work_pool}',35,1600000,2100000,'protunisie-piscine','« entre 1 600 et 2 100 DT par m² de plan d’eau pour un bassin en béton armé » (avec équipements de base).'),
 -- Construction : durées par phase (jours, enchaînées)
 ('duration.construction.structure','duration','construction','house','all','project','Gros œuvre (fondations, structure, toiture)','{}','{}',10,120,240,'tunisiapromo-construire-2026','Étapes : gros œuvre « 4 à 8 mois » ; total réaliste « 12 à 24 mois », permis compris.'),
 ('duration.construction.second_work','duration','construction','house','all','project','Second œuvre et finitions','{}','{}',20,120,240,'tunisiapromo-construire-2026','Étapes : second œuvre « 4 à 8 mois ».')
), ins as (
  insert into public.btp_sim_rates(code,measure,project_kind,scope,variant,basis,label_fr,lot_codes,work_codes,position,status,current_revision)
  select code,measure,kind,scope,variant,basis,label,lots,works,pos,'pending',1 from seed returning id,code
), rev as (
  insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,source_id,source_locator,note)
  select ins.id,1,seed.vmin,seed.vmax,s.id,seed.locator,'Import initial du 09/12/2026 : valeur relevée dans la source, à vérifier par l’Admin.'
  from ins join seed on seed.code=ins.code join public.btp_sim_sources s on s.code=seed.src returning rate_id
)
insert into public.btp_sim_rate_events(rate_id,revision,event_type,note)
select rate_id,1,'imported','Import initial depuis une source publique citée ; non servi avant vérification.' from rev;
