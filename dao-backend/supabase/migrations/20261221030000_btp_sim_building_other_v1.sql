-- Simulateur à 4 types (21/12/2026) : « bâtiment » et « autre construction ».
-- * widens btp_sim_rates.project_kind ; * the legacy cost writer stays disabled for house/renovation (#629 T10)
--   and is allowed ONLY for these two new kinds, which have no canonical benchmark ;
-- * btp_sim_catalog_v1 serves their verified cost values (the house benchmark stays canonical-only).
begin;
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid='public.btp_sim_rates'::regclass and contype='c' and pg_get_constraintdef(oid) ilike '%project_kind%' loop
    execute format('alter table public.btp_sim_rates drop constraint %I',c); end loop; end $$;
alter table public.btp_sim_rates add constraint btp_sim_rates_project_kind_check check (project_kind in ('construction','renovation','building','other'));

create or replace function public.btp_sim_admin_v1(p_action text,p_input jsonb default '{}'::jsonb) returns jsonb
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
    -- #629 T10: price observations are edited only in the canonical typed register.
    if coalesce(p_input->>'rateId','')='' and coalesce(p_input->>'measure','')<>'duration' and coalesce(p_input->>'projectKind','') not in ('building','other') then
      raise exception using errcode='22023',message='Legacy cost writer is disabled; use canonical tariff register';
    end if;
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
      if v_rate.measure='cost' and v_rate.project_kind not in ('building','other') then
        raise exception using errcode='22023',message='Legacy cost writer is disabled; use canonical tariff register';
      end if;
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
    if v_rate.measure='cost' and v_rate.project_kind not in ('building','other') then
      raise exception using errcode='22023',message='Legacy cost verification is disabled; qualify the canonical tariff instead';
    end if;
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

create or replace function public.btp_sim_catalog_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_snapshot jsonb; v_lots jsonb; v_rates jsonb; v_sources jsonb; v_priced jsonb;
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
    into v_rates from public.btp_sim_rates r where r.status='verified' and (r.measure='duration' or r.project_kind in ('building','other'));
  select coalesce(jsonb_agg(dao_private.btp_sim_source_json(s) order by s.code),'[]'::jsonb) into v_sources
    from public.btp_sim_sources s where exists(select 1 from public.btp_sim_rates r join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.verified_revision
      where r.status='verified' and (r.measure='duration' or r.project_kind in ('building','other')) and v.source_id=s.id);
  v_priced:=dao_private.btp_public_qualified_benchmark_v1();
  v_rates:=v_rates || coalesce(v_priced->'rates','[]'::jsonb);
  v_sources:=v_sources || coalesce(v_priced->'sources','[]'::jsonb);
  return jsonb_build_object('catalogVersion',jsonb_build_object('code',v_snapshot->'catalogVersion'->>'code','countryCode',v_snapshot->'catalogVersion'->>'countryCode',
      'effectiveFrom',v_snapshot->'catalogVersion'->>'effectiveFrom'),
    'lots',v_lots,'rates',v_rates,'sources',v_sources);
end; $$;



-- Valeurs FACTICES (demande d'Ahmed, 21/12/2026) : elles rendent le parcours complet visible en attendant
-- des fourchettes sourcées. Source unique « valeur-factice-dao » ; l'Admin les repère et les remplace
-- par une révision sourcée (qui repasse « à vérifier »). Millimes TND (coût) ou jours (durée).
insert into public.btp_sim_sources(code,title,publisher,source_kind,uri,published_on,accessed_on,note)
values ('valeur-factice-dao','Valeur factice de démonstration, à remplacer','D.A.O.','dao_rule',null,null,current_date,
 'Fourchette saisie pour la démonstration : ce n''est ni un relevé de marché ni un devis. À remplacer par une valeur sourcée.');
create temporary table _sim_seed(code text,measure text,kind text,scope text,variant text,basis text,label text,vmin bigint,vmax bigint) on commit drop;
insert into _sim_seed values
('cost.building.housing.standard.factice','cost','building','housing','standard','m2','Immeuble de logements — gamme standard',1000000,1450000),
('cost.building.housing.confort.factice','cost','building','housing','confort','m2','Immeuble de logements — gamme confort',1100000,1600000),
('cost.building.housing.premium.factice','cost','building','housing','premium','m2','Immeuble de logements — gamme premium',1450000,2100000),
('cost.building.commercial.standard.factice','cost','building','commercial','standard','m2','Bâtiment commercial — gamme standard',900000,1350000),
('cost.building.commercial.confort.factice','cost','building','commercial','confort','m2','Bâtiment commercial — gamme confort',1000000,1500000),
('cost.building.commercial.premium.factice','cost','building','commercial','premium','m2','Bâtiment commercial — gamme premium',1300000,1950000),
('cost.building.office.standard.factice','cost','building','office','standard','m2','Immeuble de bureaux — gamme standard',1150000,1700000),
('cost.building.office.confort.factice','cost','building','office','confort','m2','Immeuble de bureaux — gamme confort',1300000,1900000),
('cost.building.office.premium.factice','cost','building','office','premium','m2','Immeuble de bureaux — gamme premium',1700000,2500000),
('cost.building.mixed.standard.factice','cost','building','mixed','standard','m2','Bâtiment mixte — gamme standard',1050000,1550000),
('cost.building.mixed.confort.factice','cost','building','mixed','confort','m2','Bâtiment mixte — gamme confort',1200000,1700000),
('cost.building.mixed.premium.factice','cost','building','mixed','premium','m2','Bâtiment mixte — gamme premium',1550000,2200000),
('cost.building.basement.park.factice','cost','building','basement','park','m2','Parking en sous-sol (par m² d’emprise)',1000000,1400000),
('cost.building.basement.full.factice','cost','building','basement','full','m2','Sous-sol complet (par m² d’emprise)',1150000,1600000),
('cost.other.extension.standard.factice','cost','other','extension','standard','m2','Extension — gamme standard',1100000,1550000),
('cost.other.extension.confort.factice','cost','other','extension','confort','m2','Extension — gamme confort',1300000,1800000),
('cost.other.extension.premium.factice','cost','other','extension','premium','m2','Extension — gamme premium',1700000,2350000),
('cost.other.pool.concrete.factice','cost','other','pool','concrete','m2','Piscine béton (par m² de bassin)',1800000,2600000),
('cost.other.pool.shell.factice','cost','other','pool','shell','m2','Piscine coque (par m² de bassin)',1500000,2200000),
('cost.other.hangar.metal.factice','cost','other','hangar','metal','m2','Hangar à charpente métallique',450000,750000),
('cost.other.hangar.precast.factice','cost','other','hangar','precast','m2','Hangar en béton préfabriqué',800000,1200000),
('cost.other.fence_mesh.low.factice','cost','other','fence_mesh','low','unit','Clôture grillagée de 1,2 m (par mètre linéaire)',55000,100000),
('cost.other.fence_mesh.medium.factice','cost','other','fence_mesh','medium','unit','Clôture grillagée de 2 m (par mètre linéaire)',90000,160000),
('cost.other.fence_mesh.tall.factice','cost','other','fence_mesh','tall','unit','Clôture grillagée de 2,5 m (par mètre linéaire)',120000,210000),
('cost.other.fence_wall.low.factice','cost','other','fence_wall','low','unit','Mur de clôture enduit de 1,2 m (par mètre linéaire)',160000,260000),
('cost.other.fence_wall.medium.factice','cost','other','fence_wall','medium','unit','Mur de clôture enduit de 2 m (par mètre linéaire)',260000,420000),
('cost.other.fence_wall.tall.factice','cost','other','fence_wall','tall','unit','Mur de clôture enduit de 2,5 m (par mètre linéaire)',330000,520000),
('cost.other.fence_stone.low.factice','cost','other','fence_stone','low','unit','Clôture en pierre ou béton décoratif de 1,2 m (par mètre linéaire)',280000,450000),
('cost.other.fence_stone.medium.factice','cost','other','fence_stone','medium','unit','Clôture en pierre ou béton décoratif de 2 m (par mètre linéaire)',450000,750000),
('cost.other.fence_stone.tall.factice','cost','other','fence_stone','tall','unit','Clôture en pierre ou béton décoratif de 2,5 m (par mètre linéaire)',560000,920000),
('duration.building.housing.factice','duration','building','housing','all','project','Construction d’un immeuble de logements',540,900),
('duration.building.commercial.factice','duration','building','commercial','all','project','Construction d’un bâtiment commercial',450,780),
('duration.building.office.factice','duration','building','office','all','project','Construction d’un immeuble de bureaux',540,900),
('duration.building.mixed.factice','duration','building','mixed','all','project','Construction d’un bâtiment mixte',600,960),
('duration.other.extension.factice','duration','other','extension','all','project','Réalisation d’une extension',90,210),
('duration.other.pool.factice','duration','other','pool','all','project','Réalisation d’une piscine',60,150),
('duration.other.hangar.factice','duration','other','hangar','all','project','Réalisation d’un hangar',90,240),
('duration.other.fence.factice','duration','other','fence','all','project','Réalisation d’une clôture',15,60);
with ins as (
  insert into public.btp_sim_rates(code,measure,project_kind,scope,variant,basis,label_fr,position,status,current_revision,verified_revision,verified_at)
  select code,measure,kind,scope,variant,basis,label,(row_number() over(order by code))::int,'verified',1,1,now() from _sim_seed returning id,code)
, rev as (
  insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,source_id,source_locator,note)
  select i.id,1,s.vmin,s.vmax,(select id from public.btp_sim_sources where code='valeur-factice-dao'),
   'Valeur factice saisie le 21/12/2026 à la demande d''Ahmed','FACTICE : à remplacer par une valeur sourcée'
  from ins i join _sim_seed s on s.code=i.code returning rate_id)
insert into public.btp_sim_rate_events(rate_id,revision,event_type,note) select rate_id,1,'imported','Valeur factice de démonstration' from rev;

commit;
