-- #836 — Quatre prix corrigés et quatorze ouvrages ajoutés d'après les devis d'un chantier réel et des listes de prix, septembre à décembre 2026 (accord d'Ahmed, 29/12/2026).
-- Main-d'œuvre et matériaux compris, HT ; ce sont des estimations (matériaux du gravietto et du mastic : hypothèses). Un prix changé entre-temps dans l'Admin est gardé.
-- Les ouvrages vont dans une nouvelle version publiée du référentiel, copie de la version en cours : rien n'est retiré. Ils ne sont ajoutés
-- que si l'Admin a déjà importé les ouvrages tirés de devis et n'a aucun brouillon en cours. Rejouée, la migration ne change rien.
do $$
declare v_mark constant text:='Devis d’un chantier réel, septembre à novembre 2026'; v_reason constant text:='Ouvrages tirés de devis réels, accord du propriétaire (29/12/2026)';
  t record; base public.btp_catalog_versions; v_draft uuid; v_code text; report jsonb; n integer:=0;
begin
  for t in select x.*,r.current_revision revision from (values
      ('btp_work_tiling',60000::bigint,65000::bigint,80000::bigint,105000::bigint),('btp_work_marche_en_marbre',115000,120000,150000,200000),
      ('btp_work_mur_de_cloture_enduit',230000,260000,310000,370000),('dao_price_inner_door',455000,500000,650000,900000)) x(code,was,low,average,high)
    join public.btp_sim_rates r on r.code=x.code and r.measure='work_price' and r.status='verified' and r.verified_revision=r.current_revision
    join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.current_revision and v.value_avg=x.was loop
    perform dao_private.btp_dao_price_write_v1(null,t.code,t.revision,null,null,t.average,t.low,t.high,null,v_mark,v_mark);
    n:=n+1;
  end loop;
  raise notice 'quote prices applied: % of 4',n;

  perform pg_advisory_xact_lock(hashtext('btp_admin_import_works'));
  select * into base from public.btp_catalog_versions where country_code='TN' and status='published' for update;
  if base.id is null or exists(select 1 from public.btp_catalog_versions where country_code='TN' and status='draft')
    or not exists(select 1 from public.btp_works where catalog_version_id=base.id and code='btp_work_mur_de_cloture_enduit')
    or exists(select 1 from public.btp_works where code='btp_work_wc_exterieur') then
    raise notice 'quote works skipped'; return; end if;

  select 'TN-'||y||'.'||(coalesce(max(split_part(x.code,'.',2)::integer),0)+1) into v_code from (select to_char(now() at time zone 'Africa/Tunis','YYYY') y) d
    left join public.btp_catalog_versions x on x.code ~ ('^TN-'||y||'\.[0-9]+$') group by y;
  insert into public.btp_catalog_versions(id,code,country_code,region_code,status,effective_from,provenance,based_on_version_id)
    values(gen_random_uuid(),v_code,'TN',base.region_code,'draft',current_date,base.provenance||jsonb_build_object('based_on',base.code),base.id) returning id into v_draft;
  insert into dao_private.btp_catalog_events(version_id,action,before,after,reason)
    values(v_draft,'draft_create',jsonb_build_object('basedOn',base.code),jsonb_build_object('code',v_code),v_reason);
  insert into public.btp_lots(id,catalog_version_id,code,trade_id,label_fr,description_fr,default_relevance,project_types,position,source_ref,active)
    select id,v_draft,code,trade_id,label_fr,description_fr,default_relevance,project_types,position,source_ref,active from public.btp_lots where catalog_version_id=base.id;
  insert into public.btp_sub_lots(id,catalog_version_id,lot_id,code,label_fr,description_fr,default_relevance,project_types,position,source_ref,active)
    select id,v_draft,lot_id,code,label_fr,description_fr,default_relevance,project_types,position,source_ref,active from public.btp_sub_lots where catalog_version_id=base.id;
  insert into public.btp_works(id,catalog_version_id,sub_lot_id,code,label_fr,description_fr,unit_code,default_relevance,project_types,aliases_fr,required_inputs,measurement_note,position,source_ref,active)
    select id,v_draft,sub_lot_id,code,label_fr,description_fr,unit_code,default_relevance,project_types,aliases_fr,required_inputs,measurement_note,position,source_ref,active from public.btp_works where catalog_version_id=base.id;
  insert into public.btp_rules(id,catalog_version_id,code,rule_type,severity,subject_codes,condition,effect,explanation_fr,source_ref,active)
    select id,v_draft,code,rule_type,severity,subject_codes,condition,effect,explanation_fr,source_ref,active from public.btp_rules where catalog_version_id=base.id;
  insert into public.btp_work_dependencies(id,catalog_version_id,predecessor_work_id,successor_work_id,relation_type,applicability,mandatory,explanation_fr,source_ref)
    select id,v_draft,predecessor_work_id,successor_work_id,relation_type,applicability,mandatory,explanation_fr,source_ref from public.btp_work_dependencies where catalog_version_id=base.id;
  insert into public.btp_measurement_templates(id,catalog_version_id,work_id,output_unit_code,input_schema,formula_ast,rounding_scale,assumptions_fr,source_ref,active)
    select id,v_draft,work_id,output_unit_code,input_schema,formula_ast,rounding_scale,assumptions_fr,source_ref,active from public.btp_measurement_templates where catalog_version_id=base.id;

  for t in select x.*,s.id sub_lot_id,s.project_types from (values
      (1,'btp_work_wc_exterieur','btp_sub_outdoor','WC extérieur','unit',7000000::bigint,7900000::bigint,9000000::bigint,'Petit local d’environ 2 à 5 m² : maçonnerie, carrelage, appareils, porte et raccordements proches'),
      (2,'btp_work_portail_coulissant','btp_sub_outdoor','Portail coulissant','unit',1900000,2300000,2800000,'Environ 3 × 2,5 m avec portillon, acier galvanisé peint ; hors motorisation'),
      (3,'btp_work_volet_roulant_electrique','btp_sub_openings','Volet roulant électrique','unit',450000,600000,750000,'Une ouverture, en plus de la fenêtre ; hors alimentation électrique'),
      (4,'btp_work_porte_en_aluminium','btp_sub_openings','Porte en aluminium','unit',800000,900000,1000000,'Environ 1 × 2,2 m, cadre et serrure, pose comprise'),
      (5,'btp_work_plancher_en_hourdis','btp_sub_superstructure','Plancher en hourdis','m2',115000,145000,175000,'Hourdis 16+5 et dalle de compression armée ; hors poteaux et fondations'),
      (6,'btp_work_plinthe_de_carrelage','btp_sub_floor_walls','Plinthe de carrelage','m',7000,9000,11000,'Plinthe assortie d’environ 8 cm, pose comprise'),
      (7,'btp_work_plinthe_d_escalier_en_marbre','btp_sub_floor_walls','Plinthe d’escalier en marbre','m',25000,32000,40000,'Plinthe rampante, marbre courant et pose'),
      (8,'btp_work_finition_de_cage_d_escalier','btp_sub_floor_walls','Finition de cage d’escalier','m2',24000,30000,40000,'Rebouchage, enduit, arêtes et raccords ; hors peinture'),
      (9,'btp_work_arc_decoratif','btp_sub_floor_walls','Arc décoratif','unit',350000,400000,480000,'Brique et enduit ou staff, moulure comprise'),
      (10,'btp_work_corniche_en_platre','btp_sub_floor_walls','Corniche en plâtre','m',22000,28000,34000,'Corniche ou encadrement, pose comprise ; hors peinture'),
      (11,'btp_work_nettoyage_de_fin_de_chantier','btp_sub_floor_walls','Nettoyage de fin de chantier','unit',200000,250000,400000,'Un logement'),
      (12,'btp_work_evacuation_des_gravats','btp_sub_existing_interface','Évacuation des gravats','unit',250000,350000,500000,'Chargement et transport, petit chantier'),
      (13,'btp_work_enduit_gravietto','btp_sub_envelope_complements','Enduit gravietto','m2',24000,28000,33000,'Enduit décoratif de façade ; part des matériaux estimée'),
      (14,'btp_work_mastic_interieur','btp_sub_floor_walls','Mastic intérieur','m2',17000,20000,24000,'Mastic lissé avant peinture ; part des matériaux estimée')
    ) x(pos,code,sub_lot,label,unit,low,average,high,conditions) cross join lateral (
      select * from public.btp_sub_lots l where l.catalog_version_id=v_draft and l.code in (x.sub_lot,'btp_sub_floor_walls') order by l.code=x.sub_lot desc limit 1) s order by x.pos loop
    with w as (
      insert into public.btp_works(id,catalog_version_id,sub_lot_id,code,label_fr,description_fr,unit_code,default_relevance,project_types,aliases_fr,measurement_note,position,source_ref,active)
      select gen_random_uuid(),v_draft,t.sub_lot_id,t.code,t.label,'',t.unit,'optional',t.project_types,'{}','',coalesce(max(x.position),0)+1,v_mark,true
        from public.btp_works x where x.catalog_version_id=v_draft and x.sub_lot_id=t.sub_lot_id returning *)
    insert into dao_private.btp_catalog_events(version_id,action,entity_kind,entity_id,entity_code,after,reason)
      select v_draft,'item_create','work',w.id,w.code,to_jsonb(w)-'catalog_version_id',v_reason from w;
    if not exists(select 1 from public.btp_sim_rates where code=t.code and measure='work_price') then
      perform dao_private.btp_dao_price_write_v1(null,t.code,null,t.unit,t.label,t.average,t.low,t.high,t.conditions,v_mark,v_mark); end if;
  end loop;
  if (select count(*) from public.btp_works where catalog_version_id=v_draft)<>(select count(*)+14 from public.btp_works where catalog_version_id=base.id) then
    raise exception 'quote works incomplete'; end if;
  report:=dao_private.btp_validation_issues(v_draft);
  if not (report->>'ok')::boolean then raise exception 'invalid catalog version: %',report; end if;

  update public.btp_catalog_versions set status='retired',effective_to=greatest(current_date,base.effective_from),retired_at=now() where id=base.id;
  update public.btp_catalog_versions set status='published',published_at=now(),effective_from=greatest(current_date,base.effective_from) where id=v_draft;
  insert into dao_private.btp_catalog_events(version_id,action,before,after,reason) values
    (base.id,'version_retire',null,jsonb_build_object('replacedBy',v_code),v_reason),
    (v_draft,'draft_publish',jsonb_build_object('replaced',base.code),jsonb_build_object('warnings',report->'warnings'),v_reason);
  raise notice 'quote works published in %',v_code;
end $$;
