-- #836 — Une seule liste de prix estimés D.A.O., modifiable dans Admin › Référentiel › Ouvrages (décision d'Ahmed, 26/12/2026).
-- Lue par l'estimation d'un chantier (btp_estimate_compute) ET par le simulateur public (btp_sim_catalog_v1).
-- Tables existantes btp_sim_* réutilisées (révisions, auteur, événements append-only) : aucune nouvelle table.
-- Ce sont des estimations HT, jamais des tarifs vérifiés : elles restent hors du registre btp_price_*, qui passe toujours avant.
-- Montants initiaux : ceux déjà en ligne, sans aucun changement (scripts/btp_work_estimates.py). Ensuite, seule cette liste fait foi.

-- 1. Nouvelle mesure « work_price » : prix unitaire HT d'un ouvrage, en millimes.
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid='public.btp_sim_rates'::regclass and contype='c'
    and (pg_get_constraintdef(oid) like '%measure%' or pg_get_constraintdef(oid) like '%basis%' or pg_get_constraintdef(oid) like '%project_kind%') loop
    execute format('alter table public.btp_sim_rates drop constraint %I',c); end loop; end $$;
alter table public.btp_sim_rates
  add constraint btp_sim_rates_measure_check check (measure in ('cost','duration','work_price')),
  add constraint btp_sim_rates_project_kind_check check (project_kind in ('construction','renovation','building','other','price_list')),
  add constraint btp_sim_rates_basis_check check (
    case when measure='work_price' then basis in ('m','m2','m3','unit','package') else basis in ('m2','unit','share_bp','project') end),
  add constraint btp_sim_rates_duration_basis_check check (measure<>'duration' or basis in ('project','unit')),
  add constraint btp_sim_rates_share_basis_check check (basis<>'share_bp' or measure='cost'),
  add constraint btp_sim_rates_price_list_check check ((measure='work_price')=(project_kind='price_list'));
-- Prix moyen : base des calculs du simulateur ; value_min et value_max restent la fourchette de l'estimation d'un chantier.
alter table public.btp_sim_rate_revisions add column value_avg bigint
  constraint btp_sim_rate_revisions_avg_check check (value_avg is null or (value_avg>0 and value_min>0 and value_avg between value_min and value_max));

-- 2. Valeurs initiales.
insert into public.btp_sim_sources(code,title,publisher,source_kind,uri,accessed_on,note) values
  ('liste-prix-dao','Prix estimés par D.A.O., à ajuster par un professionnel','D.A.O.','dao_rule',null,'2026-12-26',
   'Comparaison Maroc / France avec la Tunisie. Ni relevé de marché, ni tarif vérifié.');
with seed(pos,code,unit,label,vavg,vmin,vmax,conditions) as (values
  (10,'btp_work_architectural_plans','package','Plans architecturaux',7000000::bigint,5500000::bigint,8500000::bigint,'Maison jusqu’à 200 m², plans et permis, sans suivi du chantier'),
  (20,'btp_work_soil_study','package','Étude de sol',2500000,2000000,3000000,'Maison individuelle, deux sondages'),
  (30,'btp_work_demolition_surface','m2','Dépose ou démolition',18000,14000,22000,'Cloison ou revêtement, évacuation comprise'),
  (40,'btp_work_earthworks','m3','Fouilles et terrassement',22000,18000,31000,'Terrain ordinaire, évacuation proche'),
  (50,'btp_work_foundations','m3','Fondations en béton armé',750000,600000,900000,'Béton, acier et coffrage compris'),
  (60,'btp_work_structure','m3','Ossature et planchers en béton armé',1075000,860000,1300000,'Béton, acier et coffrage compris'),
  (70,'btp_work_masonry','m2','Maçonnerie et cloisons',50000,40000,60000,'Brique ou bloc, sans enduit'),
  (80,'btp_work_waterproofing','m2','Étanchéité',47000,37000,56000,'Membrane bitumineuse, sans isolation'),
  (90,'btp_work_roof_waterproofing_surface','m2','Étanchéité de toiture ou terrasse',47000,37000,56000,'Membrane bitumineuse, sans isolation'),
  (100,'btp_work_external_insulation','m2','Isolation extérieure',88000,70000,105000,'Isolant et enduit de finition'),
  (110,'btp_work_facade_render','m2','Enduit de façade',30000,24000,39000,'Enduit ciment, échafaudage simple'),
  (120,'dao_price_inner_plaster','m2','Enduit intérieur',20000,16000,24000,'Mur ou plafond, prêt à peindre'),
  (130,'btp_work_floor_screed_surface','m2','Chape',22000,18000,26000,'Environ 5 cm'),
  (140,'btp_work_tiling','m2','Carrelage et faïence',75000,48000,90000,'Carrelage courant, pose et colle comprises'),
  (150,'btp_work_painting','m2','Préparation et peinture',14000,11000,19000,'Support sain, deux couches'),
  (160,'btp_work_opening_count','unit','Porte ou fenêtre',700000,560000,840000,'Porte intérieure ou fenêtre d’environ 1,5 m²'),
  (170,'dao_price_aluminium_window','m2','Fenêtre en aluminium',500000,400000,600000,'Double vitrage, sans rupture de pont thermique'),
  (180,'dao_price_inner_door','unit','Porte intérieure',650000,520000,780000,'Porte courante, pose et quincaillerie comprises'),
  (190,'btp_work_electrical_point_count','unit','Point électrique',60000,48000,72000,'Prise, interrupteur ou point lumineux, câblage compris'),
  (200,'btp_work_water_network','m','Réseaux d’eau et d’évacuation',35000,28000,42000,'Tube courant, pose et raccords compris'),
  (210,'btp_work_verified_pipe_route','m','Canalisation',35000,28000,42000,'Tube courant, pose et raccords compris'),
  (220,'btp_work_sanitary_fixture_count','unit','Équipement sanitaire',750000,600000,900000,'Un appareil courant (WC, lavabo ou douche), robinetterie comprise'),
  (230,'btp_work_kitchen','package','Cuisine et agencement',9800000,8000000,12000000,'Environ 4 m linéaires, hors électroménager'),
  (240,'btp_work_terrace','m2','Terrasse extérieure',130000,105000,155000,'Dallage en béton et carrelage'),
  (250,'btp_work_garden','m2','Aménagement du jardin',25000,20000,30000,'Terre végétale, gazon et plantations simples'),
  (260,'btp_work_garage','unit','Garage',16000000,13000000,19000000,'Une voiture, environ 18 m², porte comprise'),
  (270,'btp_work_pool','unit','Piscine',48000000,36500000,57500000,'Bassin en béton de 8 x 4 m, filtration comprise'),
  (280,'dao_price_misc','unit','Petits travaux et fournitures divers',100000,80000,120000,'Pour 100 dinars de travaux divers en décembre 2026 : réparations, ferronnerie, ascenseur, évacuation')
), src as (select id from public.btp_sim_sources where code='liste-prix-dao'),
rates as (
  insert into public.btp_sim_rates(code,measure,project_kind,scope,variant,basis,label_fr,work_codes,position,status,current_revision,verified_revision,verified_at)
  select code,'work_price','price_list','work','all',unit,label,case when code like 'btp\_work\_%' then array[code] else '{}'::text[] end,pos,'verified',1,1,now() from seed
  returning id,code
), revisions as (
  insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,value_avg,source_id,source_locator,note)
  select r.id,1,s.vmin,s.vmax,s.vavg,src.id,'Estimation D.A.O. du 26/12/2026',s.conditions from rates r join seed s using(code) cross join src
)
insert into public.btp_sim_rate_events(rate_id,revision,event_type,note) select id,1,'imported','Prix de départ, déjà en ligne' from rates;
-- Aucun montant déjà utilisé par l'estimation d'un chantier ne change.
do $$ begin
  if exists(select 1 from dao_private.btp_dao_work_estimates_v1() e left join public.btp_sim_rates r on r.code=e.work_code and r.basis=e.unit_code
      left join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=1
    where (v.value_min,v.value_max,v.note) is distinct from (e.amount_min_minor,e.amount_max_minor,e.conditions_fr)) then
    raise exception 'price list differs from the amounts already in use'; end if;
end $$;

-- 3. Lecteur unique, commun aux deux moteurs.
create function dao_private.btp_dao_price_list_v1()
returns table(work_code text,unit_code text,amount_avg_minor bigint,amount_min_minor bigint,amount_max_minor bigint,conditions_fr text,revision integer,priced_on date)
language sql stable set search_path='' as $$
  select r.code,r.basis,v.value_avg,v.value_min,v.value_max,v.note,v.revision,(v.created_at at time zone 'Africa/Tunis')::date
  from public.btp_sim_rates r join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.verified_revision
  where r.measure='work_price' and r.status='verified' order by r.position;
$$;
revoke all on function dao_private.btp_dao_price_list_v1() from public,anon,authenticated;

-- 4. Administration : Admin D.A.O. seul, un prix à la fois, historique et auteur conservés, effet immédiat.
create function public.btp_dao_price_admin_v1(p_action text,p_input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v_rate public.btp_sim_rates; v_last public.btp_sim_rate_revisions; k text; v_reason text; v_avg bigint; v_min bigint; v_max bigint;
begin
  if actor is null or not dao_private.admin() then raise exception using errcode='42501',message='admin required'; end if;
  if p_input is null or jsonb_typeof(p_input)<>'object' then raise exception using errcode='22023',message='invalid payload'; end if;
  if p_action='price_set' then
    if exists(select 1 from jsonb_object_keys(p_input) x where x not in ('code','expectedRevision','amount','min','max','reason')) then
      raise exception using errcode='22023',message='unexpected price field'; end if;
    foreach k in array array['amount','min','max'] loop
      if coalesce(jsonb_typeof(p_input->k),'')<>'number' or (p_input->>k) !~ '^[1-9][0-9]{0,11}$' then
        raise exception using errcode='22023',message='positive integer amounts expected'; end if;
    end loop;
    v_avg:=(p_input->>'amount')::bigint; v_min:=(p_input->>'min')::bigint; v_max:=(p_input->>'max')::bigint;
    if v_avg not between v_min and v_max then raise exception using errcode='22023',message='amount outside its range'; end if;
    v_reason:=nullif(btrim(coalesce(p_input->>'reason','')),'');
    if length(v_reason)>300 then raise exception using errcode='22023',message='reason too long'; end if;
    select * into v_rate from public.btp_sim_rates where code=p_input->>'code' and measure='work_price' for update;
    if not found then raise exception using errcode='P0002',message='price not found'; end if;
    if coalesce(p_input->>'expectedRevision','')<>v_rate.current_revision::text then raise exception using errcode='40001',message='stale price revision'; end if;
    select * into v_last from public.btp_sim_rate_revisions where rate_id=v_rate.id and revision=v_rate.current_revision;
    if (v_last.value_avg,v_last.value_min,v_last.value_max)=(v_avg,v_min,v_max) then raise exception using errcode='22023',message='price unchanged'; end if;
    insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,value_avg,source_id,source_locator,note,created_by)
      values(v_rate.id,v_rate.current_revision+1,v_min,v_max,v_avg,v_last.source_id,'Prix modifié dans le référentiel',v_last.note,actor);
    update public.btp_sim_rates set current_revision=current_revision+1,verified_revision=current_revision+1,status='verified',
      verified_by=actor,verified_at=now(),updated_at=now() where id=v_rate.id;
    insert into public.btp_sim_rate_events(rate_id,revision,event_type,actor_id,note) values(v_rate.id,v_rate.current_revision+1,'revised',actor,v_reason);
  elsif p_action is distinct from 'price_list' then raise exception using errcode='22023',message='unknown action';
  end if;
  return jsonb_build_object('prices',(select coalesce(jsonb_agg(jsonb_build_object('code',r.code,'unitCode',r.basis,'label',r.label_fr,'conditions',v.note,
      'revision',v.revision,'amount',v.value_avg,'min',v.value_min,'max',v.value_max,
      'history',(select jsonb_agg(jsonb_build_object('revision',h.revision,'amount',h.value_avg,'min',h.value_min,'max',h.value_max,'at',h.created_at,
          'actor',(select p.display_name from public.profiles p where p.user_id=h.created_by),
          'reason',(select e.note from public.btp_sim_rate_events e where e.rate_id=r.id and e.revision=h.revision order by e.created_at limit 1)) order by h.revision desc)
        from public.btp_sim_rate_revisions h where h.rate_id=r.id)) order by r.position,r.code),'[]'::jsonb)
    from public.btp_sim_rates r join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.current_revision where r.measure='work_price'));
end; $$;
revoke all on function public.btp_dao_price_admin_v1(text,jsonb) from public,anon,authenticated;
grant execute on function public.btp_dao_price_admin_v1(text,jsonb) to authenticated,service_role;

-- 5. Les deux moteurs lisent la liste ; l'ancien barème ne peut ni la modifier, ni recréer un repère D.A.O. à la main.
create function pg_temp.dao_patch(p_function regprocedure,p_pairs text[]) returns void language plpgsql as $$
declare d text:=pg_get_functiondef(p_function); pair text[];
begin
  foreach pair slice 1 in array p_pairs loop
    if (length(d)-length(replace(d,pair[1],'')))<>length(pair[1]) then
      raise exception '%: anchor must match once: %',p_function,left(pair[1],70); end if;
    d:=replace(d,pair[1],pair[2]);
  end loop;
  execute d;
end $$;
select pg_temp.dao_patch('dao_private.btp_estimate_compute(uuid,jsonb)',array[
  ['from dao_private.btp_dao_work_estimates_v1() e where','from dao_private.btp_dao_price_list_v1() e where'],
  [$a$'dao-estimate:'||v_est.work_code,'revision',1,$a$,$b$'dao-estimate:'||v_est.work_code,'revision',v_est.revision,$b$],
  [$a$'observedOn','2026-12-26','validFrom','2026-12-26',$a$,$b$'observedOn',v_est.priced_on,'validFrom',v_est.priced_on,$b$]]);
-- Les montants des repères maison et rénovation de cette façade ne servent plus qu'aux pages ouvertes avant la mise à jour :
-- le simulateur les recalcule avec la liste.
select pg_temp.dao_patch('public.btp_sim_catalog_v1()',array[
  [$a$'guides',v_guides,'lots',v_lots,$a$,$b$'guides',v_guides,'workPrices',(select coalesce(jsonb_agg(jsonb_build_object('code',p.work_code,'unitCode',p.unit_code,
      'amount',p.amount_avg_minor)),'[]'::jsonb) from dao_private.btp_dao_price_list_v1() p),'lots',v_lots,$b$]]);
select pg_temp.dao_patch('public.btp_sim_admin_v1(text,jsonb)',array[
  [$a$'[]'::jsonb) from public.btp_sim_rates r),$a$,$b$'[]'::jsonb) from public.btp_sim_rates r where r.measure<>'work_price'),$b$],
  [$a$if v_note is not null and length(v_note)>1000 then$a$,$b$if p_input->>'measure'='work_price' or exists(select 1 from public.btp_sim_rates where id::text=lower(p_input->>'rateId') and measure='work_price') then
    raise exception using errcode='22023',message='work prices are edited in the price list'; end if;
  if p_action='record' and exists(select 1 from public.btp_sim_sources where id::text=lower(p_input->>'sourceId') and code in ('valeur-factice-dao','liste-prix-dao'))
    and (p_input->>'measure'='cost' or exists(select 1 from public.btp_sim_rates where id::text=lower(p_input->>'rateId') and measure='cost')) then
    raise exception using errcode='22023',message='D.A.O. costs are computed from the price list'; end if;
  if v_note is not null and length(v_note)>1000 then$b$]]);
drop function pg_temp.dao_patch(regprocedure,text[]);
drop function dao_private.btp_dao_work_estimates_v1();
