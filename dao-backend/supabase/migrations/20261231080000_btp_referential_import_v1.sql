-- #836 — Import Excel des ouvrages du référentiel et de leurs prix estimés (demande d'Ahmed, 26/12/2026).
-- Tout ou rien. Les prix rejoignent la liste unique (effet immédiat) ; les ouvrages ajoutés ou renommés vont dans le brouillon
-- du référentiel, créé au besoin : une version publiée ne change jamais et la publication reste un geste séparé de l'Admin.

-- 1. Écriture d'un prix, commune à l'écran (price_set) et à l'import. p_expected null = premier prix de cet ouvrage.
create function dao_private.btp_dao_price_write_v1(p_actor uuid,p_code text,p_expected integer,p_unit text,p_label text,p_avg bigint,p_min bigint,p_max bigint,
  p_conditions text,p_reason text,p_locator text) returns void
language plpgsql set search_path='' as $$
declare v_rate public.btp_sim_rates; v_last public.btp_sim_rate_revisions; v_note text:=nullif(btrim(coalesce(p_conditions,'')),''); v_revision integer:=1;
begin
  if p_avg is null or p_min is null or p_max is null or p_min<=0 or p_avg not between p_min and p_max then
    raise exception using errcode='22023',message='amount outside its range'; end if;
  if length(p_reason)>300 or length(v_note)>300 then raise exception using errcode='22023',message='reason too long'; end if;
  select * into v_rate from public.btp_sim_rates where code=p_code and measure='work_price' for update;
  if p_expected is null then
    if v_rate.id is not null then raise exception using errcode='40001',message='stale price revision'; end if;
    insert into public.btp_sim_rates(code,measure,project_kind,scope,variant,basis,label_fr,work_codes,position,status,current_revision,verified_revision,verified_by,verified_at)
      values(p_code,'work_price','price_list','work','w'||substr(md5(p_code),1,16),p_unit,p_label,array[p_code],5000,'verified',1,1,p_actor,now()) returning * into v_rate;
    select id into v_last.source_id from public.btp_sim_sources where code='liste-prix-dao';
  else
    if v_rate.id is null then raise exception using errcode='P0002',message='price not found'; end if;
    if p_expected<>v_rate.current_revision then raise exception using errcode='40001',message='stale price revision'; end if;
    select * into v_last from public.btp_sim_rate_revisions where rate_id=v_rate.id and revision=v_rate.current_revision;
    if (v_last.value_avg,v_last.value_min,v_last.value_max,v_last.note)=(p_avg,p_min,p_max,coalesce(v_note,v_last.note)) then
      raise exception using errcode='22023',message='price unchanged'; end if;
    v_revision:=v_rate.current_revision+1;
  end if;
  insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,value_avg,source_id,source_locator,note,created_by)
    values(v_rate.id,v_revision,p_min,p_max,p_avg,v_last.source_id,p_locator,coalesce(v_note,v_last.note,'Sans précision'),p_actor);
  if v_revision>1 then
    update public.btp_sim_rates set current_revision=v_revision,verified_revision=v_revision,status='verified',verified_by=p_actor,verified_at=now(),updated_at=now() where id=v_rate.id;
  end if;
  insert into public.btp_sim_rate_events(rate_id,revision,event_type,actor_id,note) values(v_rate.id,v_revision,case when v_revision=1 then 'recorded' else 'revised' end,p_actor,p_reason);
end; $$;
revoke all on function dao_private.btp_dao_price_write_v1(uuid,text,integer,text,text,bigint,bigint,bigint,text,text,text) from public,anon,authenticated;

create or replace function public.btp_dao_price_admin_v1(p_action text,p_input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); k text;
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
    if not exists(select 1 from public.btp_sim_rates where code=p_input->>'code' and measure='work_price') then raise exception using errcode='P0002',message='price not found'; end if;
    if coalesce(p_input->>'expectedRevision','') !~ '^[1-9][0-9]{0,8}$' then raise exception using errcode='40001',message='stale price revision'; end if;
    perform dao_private.btp_dao_price_write_v1(actor,p_input->>'code',(p_input->>'expectedRevision')::integer,null,null,(p_input->>'amount')::bigint,(p_input->>'min')::bigint,
      (p_input->>'max')::bigint,null,nullif(btrim(coalesce(p_input->>'reason','')),''),'Prix modifié dans le référentiel');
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

-- 2. Import : { draftVersionId|null, prices:[…], works:[…] } préparé par l'aperçu de l'écran, entièrement revérifié ici.
create function public.btp_admin_import_works(p_input jsonb,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=dao_private.settings_require_admin(); why text:=dao_private.btp_reason(p_reason); item jsonb; price jsonb; v_draft uuid; v_code text; v_created boolean:=false;
  v_work public.btp_works; v_types text[]; v_new text; n integer; v_added integer:=0; v_changed integer:=0; v_prices integer:=0; v_year text:=to_char(now() at time zone 'Africa/Tunis','YYYY');
begin
  if coalesce(jsonb_typeof(p_input),'')<>'object' or coalesce(jsonb_typeof(p_input->'prices'),'')<>'array' or coalesce(jsonb_typeof(p_input->'works'),'')<>'array'
    or exists(select 1 from jsonb_object_keys(p_input) x where x not in ('draftVersionId','prices','works')) then
    raise exception using errcode='22023',message='Import invalide'; end if;
  if jsonb_array_length(p_input->'prices')+jsonb_array_length(p_input->'works') not between 1 and 500 then
    raise exception using errcode='22023',message='Import : de 1 à 500 lignes'; end if;
  if length(why)>300 then raise exception using errcode='22023',message='Motif : 300 caractères au maximum'; end if;
  -- Un import à la fois ; le brouillon doit être celui de l'aperçu.
  perform pg_advisory_xact_lock(hashtext('btp_admin_import_works'));
  select id,code into v_draft,v_code from public.btp_catalog_versions where country_code='TN' and status='draft';
  if v_draft is distinct from nullif(p_input->>'draftVersionId','')::uuid then
    raise exception using errcode='40001',message='Le référentiel a changé depuis l’aperçu : rechargez la page puis recommencez'; end if;

  for item in select value from jsonb_array_elements(p_input->'prices') loop
    if coalesce(item->>'expectedRevision','') !~ '^[1-9][0-9]{0,8}$' then raise exception using errcode='22023',message='Prix invalide'; end if;
    perform dao_private.btp_dao_price_write_v1(actor,item->>'code',(item->>'expectedRevision')::integer,null,null,(item->>'amount')::bigint,(item->>'min')::bigint,(item->>'max')::bigint,
      item->>'conditions',why,'Import Excel du référentiel');
    v_prices:=v_prices+1;
  end loop;

  for item in select value from jsonb_array_elements(p_input->'works') loop
    price:=nullif(item->'price','null'::jsonb); v_work:=null;
    -- Un brouillon seulement si un ouvrage est ajouté ou renommé ; un simple premier prix n'en demande pas.
    if v_draft is null and (item->>'id' is null or item ? 'label') then
      select v_country_code||'-'||v_year||'.'||(coalesce(max(split_part(x.code,'.',2)::integer),0)+1) into v_code
        from (select 'TN'::text v_country_code) c left join public.btp_catalog_versions x on x.code ~ ('^TN-'||v_year||'\.[0-9]+$') group by v_country_code;
      v_draft:=(dao_private.btp_admin_create_draft('TN',v_code,why)->>'versionId')::uuid; v_created:=true;
    end if;
    if item->>'id' is null then
      select project_types into v_types from public.btp_sub_lots where id=(item->>'subLotId')::uuid and catalog_version_id=v_draft;
      if v_types is null then raise exception using errcode='22023',message='Sous-lot introuvable dans le référentiel'; end if;
      -- Un code n'est jamais réutilisé, même s'il vient d'un brouillon abandonné.
      v_new:=item->>'code'; n:=2;
      while exists(select 1 from public.btp_works w where w.code=v_new) or exists(select 1 from public.btp_sim_rates r where r.code=v_new) loop
        v_new:=(item->>'code')||'_'||n; n:=n+1; end loop;
      -- Facultatif au départ : l'assistant ne l'ajoute pas de lui-même.
      perform dao_private.btp_admin_save_item(v_draft,'work',jsonb_build_object('code',v_new,'subLotId',item->>'subLotId','label',item->>'label','unitCode',item->>'unitCode',
        'relevance','optional','projectTypes',to_jsonb(v_types),'sourceRef','Import Excel du '||to_char(now() at time zone 'Africa/Tunis','DD/MM/YYYY')),why);
      select * into strict v_work from public.btp_works where code=v_new and catalog_version_id=v_draft; v_added:=v_added+1;
    else
      if item ? 'label' then
        perform dao_private.btp_admin_save_item(v_draft,'work',jsonb_build_object('id',item->>'id','label',item->>'label'),why); v_changed:=v_changed+1;
      end if;
      select w.* into v_work from public.btp_works w join public.btp_catalog_versions v on v.id=w.catalog_version_id
        where w.id=(item->>'id')::uuid and (w.catalog_version_id=v_draft or (v_draft is null and v.country_code='TN' and v.status='published'));
      if v_work.id is null then raise exception using errcode='22023',message='Ouvrage introuvable dans le référentiel'; end if;
    end if;
    if price is not null then
      perform dao_private.btp_dao_price_write_v1(actor,v_work.code,null,v_work.unit_code,v_work.label_fr,(price->>'amount')::bigint,(price->>'min')::bigint,(price->>'max')::bigint,
        price->>'conditions',why,'Import Excel du référentiel');
      v_prices:=v_prices+1;
    end if;
  end loop;
  return jsonb_build_object('added',v_added,'renamed',v_changed,'prices',v_prices,'draft',case when v_added+v_changed>0 then jsonb_build_object('id',v_draft,'code',v_code,'created',v_created) end);
end; $$;
revoke all on function public.btp_admin_import_works(jsonb,text) from public,anon,authenticated;
grant execute on function public.btp_admin_import_works(jsonb,text) to authenticated,service_role;
