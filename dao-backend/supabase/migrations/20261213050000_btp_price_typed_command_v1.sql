-- #629 T3b: typed tariffs use the existing btp_price_items register, not a new
-- price book. This command handles non-work tariff types only; the established
-- v1 command remains the sole writer for work-unit tariffs during convergence.
-- No typed tariff becomes public through this migration.
begin;

alter table dao_private.btp_price_command_receipts
  drop constraint btp_price_command_receipts_scope_check;
alter table dao_private.btp_price_command_receipts
  add constraint btp_price_command_receipts_scope_check
  check (scope in ('price','typed_price','estimate'));

-- Guard existing work-unit writer against typed price identity changes.
-- Legacy v1 must not verify/retire a benchmark or share through weaker checks.
create or replace function dao_private.btp_price_command_v1(p_action text,p_input jsonb,p_key text) returns jsonb
language plpgsql security definer set search_path='' as $
declare actor uuid:=auth.uid(); v_hash text; prior dao_private.btp_price_command_receipts; result jsonb;
  v_item public.btp_price_items; v_source public.btp_price_sources; v_work record; v_rev public.btp_price_item_revisions;
  v_kind text; v_project uuid; v_gov uuid; v_min bigint; v_max bigint; v_expected integer; v_note text; v_new integer;
  v_includes text[]; v_id uuid;
begin
  if actor is null then raise exception using errcode='42501',message='authentication required'; end if;
  if p_action not in ('register_source','record','verify','reject','retire') then raise exception using errcode='22023',message='unknown price action'; end if;
  if p_input is null or jsonb_typeof(p_input)<>'object' then raise exception using errcode='22023',message='invalid payload'; end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9._:-]{8,100}p_action text,p_input jsonb,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  v_hash text; prior dao_private.btp_price_command_receipts;
  v_item public.btp_price_items; v_rev public.btp_price_item_revisions;
  v_source public.btp_price_sources; v_parent public.btp_price_items;
  v_type text; v_parent_id uuid; v_new integer; v_expected integer;
  v_note text; v_min bigint; v_max bigint; v_smin integer; v_smax integer;
  v_includes text[]; v_included text[]; v_excluded text[];
  v_total_min bigint; v_total_max bigint;
  v_result jsonb;
begin
  if actor is null then raise exception using errcode='42501',message='authentication required'; end if;
  if p_action not in ('record','verify','reject','retire') then
    raise exception using errcode='22023',message='unknown typed price action'; end if;
  if p_input is null or jsonb_typeof(p_input)<>'object' then
    raise exception using errcode='22023',message='invalid typed price payload'; end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9._:-]{8,100}$' then
    raise exception using errcode='22023',message='invalid idempotency key'; end if;
  v_hash:=dao_private.btp_sha256(jsonb_build_object('action',p_action,'input',p_input));
  select * into prior from dao_private.btp_price_command_receipts
    where actor_id=actor and scope='typed_price' and idempotency_key=p_key;
  if found then
    if prior.payload_sha256<>v_hash or prior.action<>p_action then
      raise exception using errcode='22023',message='idempotency key reused with other payload'; end if;
    return prior.result;
  end if;
  v_note:=nullif(btrim(coalesce(p_input->>'note','')),'');
  if v_note is not null and length(v_note)>1000 then raise exception using errcode='22023',message='note too long'; end if;

  if p_action='record' then
    if not dao_private.staff() then raise exception using errcode='42501',message='staff required'; end if;
    if exists(select 1 from jsonb_object_keys(p_input) k
      where k not in ('itemId','expectedRevision','tariffType','sourceId','countryCode','governorateId',
      'projectKind','buildingUsage','scopeCode','variant','basis','surfaceDefinition',
      'inclusionRelation','parentId','amountMinMinor','amountMaxMinor','currency','taxBasis','vatRateBp',
      'shareMinBp','shareMaxBp','includes','includedScopeCodes','excludedScopeCodes',
      'observedOn','validFrom','validTo','sourceLocator','conditions','note')) then
      raise exception using errcode='22023',message='unexpected typed price field'; end if;

    -- Parent first, then item: consistent lock order for concurrent edits.
    if p_input->>'itemId' is not null then
      select parent_id into v_parent_id from public.btp_price_items where id=(p_input->>'itemId')::uuid;
    else
      v_parent_id:=nullif(p_input->>'parentId','')::uuid;
    end if;
    if v_parent_id is not null then
      select * into v_parent from public.btp_price_items where id=v_parent_id for update;
      if not found then raise exception using errcode='23514',message='benchmark parent not found'; end if;
    end if;
    if p_input->>'itemId' is not null then
      select * into v_item from public.btp_price_items where id=(p_input->>'itemId')::uuid for update;
      if not found then raise exception using errcode='P0002',message='typed price not found'; end if;
      if v_item.tariff_type='work_unit' or v_item.status='retired' then
        raise exception using errcode='22023',message='not an editable typed price'; end if;
      if (p_input->>'expectedRevision')::integer is distinct from v_item.current_revision then
        raise exception using errcode='40001',message='stale typed price revision'; end if;
      if exists(select 1 from jsonb_object_keys(p_input) k where k in
        ('tariffType','sourceId','countryCode','governorateId','projectKind','buildingUsage',
         'scopeCode','variant','basis','surfaceDefinition','inclusionRelation','parentId')) then
        raise exception using errcode='22023',message='typed price identity is immutable'; end if;
      v_new:=v_item.current_revision+1;
      update public.btp_price_items set current_revision=v_new,status='pending',updated_at=now()
        where id=v_item.id returning * into v_item;
    else
      v_type:=p_input->>'tariffType';
      if v_type not in ('project_benchmark','allowance','breakdown_share') or v_type is null then
        raise exception using errcode='22023',message='invalid typed tariff type'; end if;
      select * into v_source from public.btp_price_sources where id=(p_input->>'sourceId')::uuid;
      if not found then raise exception using errcode='22023',message='unknown price source'; end if;
      insert into public.btp_price_items
        (price_kind,source_id,tariff_type,project_kind,building_usage,scope_code,variant,
        basis,surface_definition,inclusion_relation,parent_id,parent_type,
        country_code,governorate_id,status,current_revision,created_by)
      values ('observed',v_source.id,v_type,p_input->>'projectKind',p_input->>'buildingUsage',
        p_input->>'scopeCode',p_input->>'variant',p_input->>'basis',
        nullif(p_input->>'surfaceDefinition',''),p_input->>'inclusionRelation',
        v_parent_id,case when v_parent_id is not null then 'project_benchmark' end,
        coalesce(p_input->>'countryCode','TN'),nullif(p_input->>'governorateId','')::uuid,
        'pending',1,actor) returning * into v_item;
      v_new:=1;
    end if;
    if v_item.parent_id is not null and v_parent.id is null then
      select * into v_parent from public.btp_price_items where id=v_item.parent_id for update;
    end if;
    select * into v_source from public.btp_price_sources where id=v_item.source_id;
    if v_source.source_kind='human_entry' and v_source.data_nature='real'
      and length(btrim(coalesce(p_input->>'sourceLocator','')))<10 then
      raise exception using errcode='22023',message='human entry requires a precise source locator'; end if;

    v_includes:='{}';v_included:='{}';v_excluded:='{}';
    if (p_input ? 'includes' and jsonb_typeof(p_input->'includes')<>'array')
      or (p_input ? 'includedScopeCodes' and jsonb_typeof(p_input->'includedScopeCodes')<>'array')
      or (p_input ? 'excludedScopeCodes' and jsonb_typeof(p_input->'excludedScopeCodes')<>'array') then
      raise exception using errcode='22023',message='expected arrays'; end if;
    select coalesce(array_agg(distinct value order by value),'{}') into v_includes
      from jsonb_array_elements_text(coalesce(p_input->'includes','[]'::jsonb)) value;
    select coalesce(array_agg(distinct value order by value),'{}') into v_included
      from jsonb_array_elements_text(coalesce(p_input->'includedScopeCodes','[]'::jsonb)) value;
    select coalesce(array_agg(distinct value order by value),'{}') into v_excluded
      from jsonb_array_elements_text(coalesce(p_input->'excludedScopeCodes','[]'::jsonb)) value;
    if cardinality(v_included)>60 or cardinality(v_excluded)>60
      or exists(select 1 from unnest(v_included||v_excluded) as v(code) where code !~ '^[a-z][a-z0-9_]{1,39}$') then
      raise exception using errcode='22023',message='invalid scope inclusion codes'; end if;

    v_min:=null;v_max:=null;v_smin:=null;v_smax:=null;
    if v_item.tariff_type='breakdown_share' then
      if jsonb_typeof(p_input->'shareMinBp')<>'number' or jsonb_typeof(p_input->'shareMaxBp')<>'number' then
        raise exception using errcode='22023',message='share bounds must be integer basis points'; end if;
      v_smin:=(p_input->>'shareMinBp')::integer;v_smax:=(p_input->>'shareMaxBp')::integer;
      if (p_input->>'shareMinBp')::numeric<>v_smin or (p_input->>'shareMaxBp')::numeric<>v_smax
        or p_input ? 'amountMinMinor' or p_input ? 'amountMaxMinor' or p_input ? 'vatRateBp'
        or p_input ? 'currency' or p_input ? 'taxBasis' then
        raise exception using errcode='22023',message='share requires only integer percentages, no money'; end if;
    else
      if jsonb_typeof(p_input->'amountMinMinor')<>'number' or jsonb_typeof(p_input->'amountMaxMinor')<>'number' then
        raise exception using errcode='22023',message='monetary tariff bounds required'; end if;
      v_min:=(p_input->>'amountMinMinor')::bigint;v_max:=(p_input->>'amountMaxMinor')::bigint;
      if (p_input->>'amountMinMinor')::numeric<>v_min or (p_input->>'amountMaxMinor')::numeric<>v_max
        or p_input ? 'shareMinBp' or p_input ? 'shareMaxBp' then
        raise exception using errcode='22023',message='money requires integer minor units, no share'; end if;
    end if;
    insert into public.btp_price_item_revisions
      (item_id,revision,tariff_type,amount_min_minor,amount_max_minor,
       currency,tax_basis,vat_rate_bp,share_min_bp,share_max_bp,includes,
       included_scope_codes,excluded_scope_codes,observed_on,valid_from,valid_to,
       source_locator,conditions_fr,recorded_by)
    values (v_item.id,v_new,v_item.tariff_type,v_min,v_max,
      case when v_item.tariff_type='breakdown_share' then null else coalesce(p_input->>'currency','TND') end,
      case when v_item.tariff_type='breakdown_share' then null else p_input->>'taxBasis' end,
      case when v_item.tariff_type='breakdown_share' then null else (p_input->>'vatRateBp')::integer end,
      v_smin,v_smax,v_includes,v_included,v_excluded,
      dao_private.btp_parse_date(p_input->>'observedOn'),
      dao_private.btp_parse_date(p_input->>'validFrom'),
      dao_private.btp_parse_date(p_input->>'validTo'),
      btrim(coalesce(p_input->>'sourceLocator','')),coalesce(btrim(p_input->>'conditions'),''),actor);
    insert into public.btp_price_events(item_id,revision,event_type,actor_id,note)
      values (v_item.id,v_new,case when v_new=1 then 'recorded' else 'revised' end,actor,v_note);

  else
    if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('itemId','expectedRevision','note')) then
      raise exception using errcode='22023',message='unexpected review field'; end if;
    select parent_id into v_parent_id from public.btp_price_items where id=(p_input->>'itemId')::uuid;
    if v_parent_id is not null then
      select * into v_parent from public.btp_price_items where id=v_parent_id for update;
      if not found then raise exception using errcode='23514',message='benchmark parent missing'; end if;
    end if;
    select * into v_item from public.btp_price_items where id=(p_input->>'itemId')::uuid for update;
    if not found then raise exception using errcode='P0002',message='typed price not found'; end if;
    if v_item.tariff_type='work_unit' then raise exception using errcode='22023',message='use work-unit price command'; end if;
    if (p_input->>'expectedRevision')::integer is distinct from v_item.current_revision then
      raise exception using errcode='40001',message='stale typed price revision'; end if;
    if not dao_private.admin() then raise exception using errcode='42501',message='admin required'; end if;
    if p_action in ('verify','reject') then
      if v_item.status<>'pending' then raise exception using errcode='22023',message='not pending'; end if;
      select * into v_rev from public.btp_price_item_revisions
        where item_id=v_item.id and revision=v_item.current_revision;
      if v_rev.recorded_by=actor then raise exception using errcode='42501',message='author cannot verify own price'; end if;
      if p_action='reject' and v_note is null then
        raise exception using errcode='22023',message='rejection reason required'; end if;
      if p_action='verify' then
        select * into v_source from public.btp_price_sources where id=v_item.source_id;
        if v_source.data_nature<>'real' then
          raise exception using errcode='23514',message='test fixtures cannot be verified typed market tariffs'; end if;
        if v_rev.valid_from>current_date or (v_rev.valid_to is not null and v_rev.valid_to<current_date) then
          raise exception using errcode='23514',message='tariff not currently valid'; end if;
        if v_item.parent_id is not null and
          (v_parent.status<>'verified' or v_parent.verified_revision is null) then
          raise exception using errcode='23514',message='verify benchmark before attached tariff'; end if;
        if v_item.tariff_type='breakdown_share' then
          select coalesce(sum(r.share_min_bp),0),coalesce(sum(r.share_max_bp),0)
            into v_total_min,v_total_max
          from public.btp_price_items c join public.btp_price_item_revisions r
            on r.item_id=c.id and r.revision=c.verified_revision
          where c.parent_id=v_item.parent_id and c.tariff_type='breakdown_share'
            and c.status='verified' and c.id<>v_item.id;
          if v_total_min+v_rev.share_min_bp>10000 or v_total_max+v_rev.share_max_bp>10000 then
            raise exception using errcode='23514',message='inside-base shares exceed 100 percent'; end if;
        end if;
      end if;
      update public.btp_price_items set
        status=case when p_action='verify' then 'verified' else 'rejected' end,
        verified_revision=case when p_action='verify' then current_revision else verified_revision end,updated_at=now()
        where id=v_item.id;
      insert into public.btp_price_events(item_id,revision,event_type,actor_id,note)
        values (v_item.id,v_item.current_revision,
          case when p_action='verify' then 'verified' else 'rejected' end,actor,v_note);
    else
      if v_item.status='retired' then raise exception using errcode='22023',message='already retired'; end if;
      if v_note is null then raise exception using errcode='22023',message='retirement reason required'; end if;
      update public.btp_price_items set status='retired',updated_at=now() where id=v_item.id;
      insert into public.btp_price_events(item_id,revision,event_type,actor_id,note)
        values (v_item.id,v_item.current_revision,'retired',actor,v_note);
    end if;
  end if;
  v_result:=jsonb_build_object('item',dao_private.btp_price_item_json(v_item.id,true));
  insert into dao_private.btp_price_command_receipts
    (actor_id,idempotency_key,scope,action,payload_sha256,result)
    values (actor,p_key,'typed_price',p_action,v_hash,v_result);
  return v_result;
end;
$$;

create function public.btp_price_typed_command_v1(p_action text,p_input jsonb,p_idempotency_key text)
returns jsonb language sql security invoker set search_path='' as $$
  select dao_private.btp_price_typed_command_v1($1,$2,$3);
$$;
revoke all on function dao_private.btp_price_typed_command_v1(text,jsonb,text),
  public.btp_price_typed_command_v1(text,jsonb,text) from public,anon,authenticated;
grant execute on function dao_private.btp_price_typed_command_v1(text,jsonb,text) to authenticated,service_role;
grant execute on function public.btp_price_typed_command_v1(text,jsonb,text) to authenticated,service_role;
commit;
 then raise exception using errcode='22023',message='invalid idempotency key'; end if;
  v_hash:=dao_private.btp_sha256(jsonb_build_object('action',p_action,'input',p_input));
  select * into prior from dao_private.btp_price_command_receipts where actor_id=actor and scope='price' and idempotency_key=p_key;
  if found then
    if prior.payload_sha256<>v_hash or prior.action<>p_action then raise exception using errcode='22023',message='idempotency key reused with another payload'; end if;
    return prior.result;
  end if;
  v_note:=nullif(btrim(coalesce(p_input->>'note','')),'');
  if v_note is not null and length(v_note)>1000 then raise exception using errcode='22023',message='note too long'; end if;

  if p_action='register_source' then
    if not dao_private.admin() then raise exception using errcode='42501',message='admin required to register a price source'; end if;
    if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('code','name','publisher','sourceKind','dataNature','uri','licenseNote')) then
      raise exception using errcode='22023',message='unexpected source field'; end if;
    insert into public.btp_price_sources(code,name,publisher,source_kind,data_nature,uri,license_note,created_by)
    values (p_input->>'code',btrim(p_input->>'name'),btrim(p_input->>'publisher'),p_input->>'sourceKind',p_input->>'dataNature',
      nullif(p_input->>'uri',''),btrim(p_input->>'licenseNote'),actor) returning * into v_source;
    result:=jsonb_build_object('source',to_jsonb(v_source));

  elsif p_action='record' then
    if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('itemId','expectedRevision','priceKind','projectId','sourceId','workId','component','governorateId',
      'amountMinMinor','amountMaxMinor','currency','taxBasis','vatRateBp','includes','observedOn','validFrom','validTo','sourceLocator','conditions','note')) then
      raise exception using errcode='22023',message='unexpected price field'; end if;
    if jsonb_typeof(p_input->'amountMinMinor')<>'number' or (p_input ? 'amountMaxMinor' and jsonb_typeof(p_input->'amountMaxMinor') not in ('number','null')) then
      raise exception using errcode='22023',message='amounts must be integer millimes'; end if;
    v_min:=(p_input->>'amountMinMinor')::bigint; v_max:=coalesce((p_input->>'amountMaxMinor')::bigint,v_min);
    if (p_input->>'amountMinMinor')::numeric<>v_min or (p_input->>'amountMaxMinor' is not null and (p_input->>'amountMaxMinor')::numeric<>v_max) then
      raise exception using errcode='22023',message='amounts must be integer millimes'; end if;
    if p_input ? 'includes' and jsonb_typeof(p_input->'includes')<>'array' then raise exception using errcode='22023',message='includes must be an array'; end if;
    select coalesce(array_agg(distinct x order by x),'{}') into v_includes from jsonb_array_elements_text(coalesce(p_input->'includes','[]'::jsonb)) x;

    if nullif(p_input->>'itemId','') is not null then
      select * into v_item from public.btp_price_items where id=(p_input->>'itemId')::uuid for update;
      if not found then raise exception using errcode='P0002',message='price item not found'; end if;
      if v_item.tariff_type<>'work_unit' then raise exception using errcode='22023',message='use typed tariff command'; end if;
      if v_item.status='retired' then raise exception using errcode='22023',message='retired price item'; end if;
      if v_item.price_kind='observed' and not dao_private.staff() then raise exception using errcode='42501',message='staff required'; end if;
      if v_item.price_kind='private_assumption' and not dao_private.btp_estimate_access(v_item.project_id) then raise exception using errcode='42501',message='project access required'; end if;
      v_expected:=(p_input->>'expectedRevision')::integer;
      if v_expected is distinct from v_item.current_revision then raise exception using errcode='40001',message='stale price revision'; end if;
      if exists(select 1 from jsonb_object_keys(p_input) k where k in ('priceKind','projectId','sourceId','workId','component','governorateId')) then
        raise exception using errcode='22023',message='price identity is immutable; record a new item instead'; end if;
      v_new:=v_item.current_revision+1;
      update public.btp_price_items set current_revision=v_new,
        status=case when price_kind='observed' then 'pending' else 'declared' end,updated_at=now() where id=v_item.id returning * into v_item;
    else
      v_kind:=coalesce(p_input->>'priceKind','observed');
      select w.id,w.catalog_version_id,w.unit_code into v_work from public.btp_works w join public.btp_catalog_versions v on v.id=w.catalog_version_id
        where w.id=(p_input->>'workId')::uuid and w.active and v.status='published' and v.country_code='TN';
      if not found then raise exception using errcode='22023',message='work is not in the published catalogue'; end if;
      if v_kind='observed' then
        if not dao_private.staff() then raise exception using errcode='42501',message='staff required to record an observed price'; end if;
        if p_input ? 'projectId' then raise exception using errcode='22023',message='observed prices are not project-scoped'; end if;
        select * into v_source from public.btp_price_sources where id=(p_input->>'sourceId')::uuid;
        if not found then raise exception using errcode='22023',message='unknown price source'; end if;
        if v_source.source_kind='human_entry' and v_source.data_nature='real' and length(btrim(coalesce(p_input->>'sourceLocator','')))<10 then
          raise exception using errcode='22023',message='human entry requires a precise locator'; end if;
        v_gov:=nullif(p_input->>'governorateId','')::uuid;
      elsif v_kind='private_assumption' then
        v_project:=(p_input->>'projectId')::uuid;
        if v_project is null or not dao_private.btp_estimate_access(v_project) then raise exception using errcode='42501',message='project access required'; end if;
        if p_input ? 'sourceId' or p_input ? 'governorateId' then raise exception using errcode='22023',message='private assumptions carry no public source or zone'; end if;
      else raise exception using errcode='22023',message='invalid price kind'; end if;
      insert into public.btp_price_items(price_kind,project_id,source_id,catalog_version_id,work_id,unit_code,component,governorate_id,status,current_revision,created_by)
      values (v_kind,v_project,v_source.id,v_work.catalog_version_id,v_work.id,v_work.unit_code,coalesce(p_input->>'component','composite'),v_gov,
        case when v_kind='observed' then 'pending' else 'declared' end,1,actor) returning * into v_item;
      v_new:=1;
    end if;
    insert into public.btp_price_item_revisions(item_id,revision,amount_min_minor,amount_max_minor,currency,tax_basis,vat_rate_bp,includes,observed_on,valid_from,valid_to,source_locator,conditions_fr,recorded_by)
    values (v_item.id,v_new,v_min,v_max,coalesce(p_input->>'currency','TND'),p_input->>'taxBasis',(p_input->>'vatRateBp')::integer,v_includes,
      dao_private.btp_parse_date(p_input->>'observedOn'),dao_private.btp_parse_date(p_input->>'validFrom'),dao_private.btp_parse_date(p_input->>'validTo'),
      btrim(coalesce(p_input->>'sourceLocator','')),coalesce(btrim(p_input->>'conditions'),''),actor);
    if (p_input->>'vatRateBp') is not null and (p_input->>'vatRateBp')::numeric<>(p_input->>'vatRateBp')::integer then
      raise exception using errcode='22023',message='vat rate must be integer basis points'; end if;
    insert into public.btp_price_events(item_id,revision,event_type,actor_id,note)
    values (v_item.id,v_new,case when v_item.price_kind='private_assumption' then 'declared' when v_new=1 then 'recorded' else 'revised' end,actor,v_note);
    result:=jsonb_build_object('item',dao_private.btp_price_item_json(v_item.id,true));

  else
    if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('itemId','expectedRevision','note')) then
      raise exception using errcode='22023',message='unexpected field'; end if;
    select * into v_item from public.btp_price_items where id=(p_input->>'itemId')::uuid for update;
    if not found then raise exception using errcode='P0002',message='price item not found'; end if;
    if v_item.tariff_type<>'work_unit' then raise exception using errcode='22023',message='use typed tariff command'; end if;
    v_expected:=(p_input->>'expectedRevision')::integer;
    if v_expected is distinct from v_item.current_revision then raise exception using errcode='40001',message='stale price revision'; end if;
    if p_action in ('verify','reject') then
      if v_item.price_kind<>'observed' then raise exception using errcode='22023',message='private assumptions are never verified'; end if;
      if not dao_private.admin() then raise exception using errcode='42501',message='admin required to verify prices'; end if;
      if v_item.status<>'pending' then raise exception using errcode='22023',message='only a pending revision can be reviewed'; end if;
      select * into v_rev from public.btp_price_item_revisions where item_id=v_item.id and revision=v_item.current_revision;
      if v_rev.recorded_by=actor then raise exception using errcode='42501',message='the author of a price cannot verify it'; end if;
      if p_action='reject' and v_note is null then raise exception using errcode='22023',message='a rejection reason is required'; end if;
      update public.btp_price_items set status=case when p_action='verify' then 'verified' else 'rejected' end,
        verified_revision=case when p_action='verify' then current_revision else verified_revision end,updated_at=now() where id=v_item.id;
      insert into public.btp_price_events(item_id,revision,event_type,actor_id,note) values (v_item.id,v_item.current_revision,case when p_action='verify' then 'verified' else 'rejected' end,actor,v_note);
    else
      if v_item.status='retired' then raise exception using errcode='22023',message='already retired'; end if;
      if v_item.price_kind='observed' and not dao_private.admin() then raise exception using errcode='42501',message='admin required'; end if;
      if v_item.price_kind='private_assumption' and not dao_private.btp_estimate_access(v_item.project_id) then raise exception using errcode='42501',message='project access required'; end if;
      if v_note is null then raise exception using errcode='22023',message='a retirement reason is required'; end if;
      update public.btp_price_items set status='retired',updated_at=now() where id=v_item.id;
      insert into public.btp_price_events(item_id,revision,event_type,actor_id,note) values (v_item.id,v_item.current_revision,'retired',actor,v_note);
    end if;
    result:=jsonb_build_object('item',dao_private.btp_price_item_json(v_item.id,true));
  end if;

  insert into dao_private.btp_price_command_receipts(actor_id,idempotency_key,scope,action,payload_sha256,result) values (actor,p_key,'price',p_action,v_hash,result);
  return result;
end;
$;


create function dao_private.btp_price_typed_command_v1(p_action text,p_input jsonb,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  v_hash text; prior dao_private.btp_price_command_receipts;
  v_item public.btp_price_items; v_rev public.btp_price_item_revisions;
  v_source public.btp_price_sources; v_parent public.btp_price_items;
  v_type text; v_parent_id uuid; v_new integer; v_expected integer;
  v_note text; v_min bigint; v_max bigint; v_smin integer; v_smax integer;
  v_includes text[]; v_included text[]; v_excluded text[];
  v_total_min bigint; v_total_max bigint;
  v_result jsonb;
begin
  if actor is null then raise exception using errcode='42501',message='authentication required'; end if;
  if p_action not in ('record','verify','reject','retire') then
    raise exception using errcode='22023',message='unknown typed price action'; end if;
  if p_input is null or jsonb_typeof(p_input)<>'object' then
    raise exception using errcode='22023',message='invalid typed price payload'; end if;
  if p_key is null or p_key !~ '^[A-Za-z0-9._:-]{8,100}$' then
    raise exception using errcode='22023',message='invalid idempotency key'; end if;
  v_hash:=dao_private.btp_sha256(jsonb_build_object('action',p_action,'input',p_input));
  select * into prior from dao_private.btp_price_command_receipts
    where actor_id=actor and scope='typed_price' and idempotency_key=p_key;
  if found then
    if prior.payload_sha256<>v_hash or prior.action<>p_action then
      raise exception using errcode='22023',message='idempotency key reused with other payload'; end if;
    return prior.result;
  end if;
  v_note:=nullif(btrim(coalesce(p_input->>'note','')),'');
  if v_note is not null and length(v_note)>1000 then raise exception using errcode='22023',message='note too long'; end if;

  if p_action='record' then
    if not dao_private.staff() then raise exception using errcode='42501',message='staff required'; end if;
    if exists(select 1 from jsonb_object_keys(p_input) k
      where k not in ('itemId','expectedRevision','tariffType','sourceId','countryCode','governorateId',
      'projectKind','buildingUsage','scopeCode','variant','basis','surfaceDefinition',
      'inclusionRelation','parentId','amountMinMinor','amountMaxMinor','currency','taxBasis','vatRateBp',
      'shareMinBp','shareMaxBp','includes','includedScopeCodes','excludedScopeCodes',
      'observedOn','validFrom','validTo','sourceLocator','conditions','note')) then
      raise exception using errcode='22023',message='unexpected typed price field'; end if;

    -- Parent first, then item: consistent lock order for concurrent edits.
    if p_input->>'itemId' is not null then
      select parent_id into v_parent_id from public.btp_price_items where id=(p_input->>'itemId')::uuid;
    else
      v_parent_id:=nullif(p_input->>'parentId','')::uuid;
    end if;
    if v_parent_id is not null then
      select * into v_parent from public.btp_price_items where id=v_parent_id for update;
      if not found then raise exception using errcode='23514',message='benchmark parent not found'; end if;
    end if;
    if p_input->>'itemId' is not null then
      select * into v_item from public.btp_price_items where id=(p_input->>'itemId')::uuid for update;
      if not found then raise exception using errcode='P0002',message='typed price not found'; end if;
      if v_item.tariff_type='work_unit' or v_item.status='retired' then
        raise exception using errcode='22023',message='not an editable typed price'; end if;
      if (p_input->>'expectedRevision')::integer is distinct from v_item.current_revision then
        raise exception using errcode='40001',message='stale typed price revision'; end if;
      if exists(select 1 from jsonb_object_keys(p_input) k where k in
        ('tariffType','sourceId','countryCode','governorateId','projectKind','buildingUsage',
         'scopeCode','variant','basis','surfaceDefinition','inclusionRelation','parentId')) then
        raise exception using errcode='22023',message='typed price identity is immutable'; end if;
      v_new:=v_item.current_revision+1;
      update public.btp_price_items set current_revision=v_new,status='pending',updated_at=now()
        where id=v_item.id returning * into v_item;
    else
      v_type:=p_input->>'tariffType';
      if v_type not in ('project_benchmark','allowance','breakdown_share') or v_type is null then
        raise exception using errcode='22023',message='invalid typed tariff type'; end if;
      select * into v_source from public.btp_price_sources where id=(p_input->>'sourceId')::uuid;
      if not found then raise exception using errcode='22023',message='unknown price source'; end if;
      insert into public.btp_price_items
        (price_kind,source_id,tariff_type,project_kind,building_usage,scope_code,variant,
        basis,surface_definition,inclusion_relation,parent_id,parent_type,
        country_code,governorate_id,status,current_revision,created_by)
      values ('observed',v_source.id,v_type,p_input->>'projectKind',p_input->>'buildingUsage',
        p_input->>'scopeCode',p_input->>'variant',p_input->>'basis',
        nullif(p_input->>'surfaceDefinition',''),p_input->>'inclusionRelation',
        v_parent_id,case when v_parent_id is not null then 'project_benchmark' end,
        coalesce(p_input->>'countryCode','TN'),nullif(p_input->>'governorateId','')::uuid,
        'pending',1,actor) returning * into v_item;
      v_new:=1;
    end if;
    if v_item.parent_id is not null and v_parent.id is null then
      select * into v_parent from public.btp_price_items where id=v_item.parent_id for update;
    end if;
    select * into v_source from public.btp_price_sources where id=v_item.source_id;
    if v_source.source_kind='human_entry' and v_source.data_nature='real'
      and length(btrim(coalesce(p_input->>'sourceLocator','')))<10 then
      raise exception using errcode='22023',message='human entry requires a precise source locator'; end if;

    v_includes:='{}';v_included:='{}';v_excluded:='{}';
    if (p_input ? 'includes' and jsonb_typeof(p_input->'includes')<>'array')
      or (p_input ? 'includedScopeCodes' and jsonb_typeof(p_input->'includedScopeCodes')<>'array')
      or (p_input ? 'excludedScopeCodes' and jsonb_typeof(p_input->'excludedScopeCodes')<>'array') then
      raise exception using errcode='22023',message='expected arrays'; end if;
    select coalesce(array_agg(distinct value order by value),'{}') into v_includes
      from jsonb_array_elements_text(coalesce(p_input->'includes','[]'::jsonb)) value;
    select coalesce(array_agg(distinct value order by value),'{}') into v_included
      from jsonb_array_elements_text(coalesce(p_input->'includedScopeCodes','[]'::jsonb)) value;
    select coalesce(array_agg(distinct value order by value),'{}') into v_excluded
      from jsonb_array_elements_text(coalesce(p_input->'excludedScopeCodes','[]'::jsonb)) value;
    if cardinality(v_included)>60 or cardinality(v_excluded)>60
      or exists(select 1 from unnest(v_included||v_excluded) as v(code) where code !~ '^[a-z][a-z0-9_]{1,39}$') then
      raise exception using errcode='22023',message='invalid scope inclusion codes'; end if;

    v_min:=null;v_max:=null;v_smin:=null;v_smax:=null;
    if v_item.tariff_type='breakdown_share' then
      if jsonb_typeof(p_input->'shareMinBp')<>'number' or jsonb_typeof(p_input->'shareMaxBp')<>'number' then
        raise exception using errcode='22023',message='share bounds must be integer basis points'; end if;
      v_smin:=(p_input->>'shareMinBp')::integer;v_smax:=(p_input->>'shareMaxBp')::integer;
      if (p_input->>'shareMinBp')::numeric<>v_smin or (p_input->>'shareMaxBp')::numeric<>v_smax
        or p_input ? 'amountMinMinor' or p_input ? 'amountMaxMinor' or p_input ? 'vatRateBp'
        or p_input ? 'currency' or p_input ? 'taxBasis' then
        raise exception using errcode='22023',message='share requires only integer percentages, no money'; end if;
    else
      if jsonb_typeof(p_input->'amountMinMinor')<>'number' or jsonb_typeof(p_input->'amountMaxMinor')<>'number' then
        raise exception using errcode='22023',message='monetary tariff bounds required'; end if;
      v_min:=(p_input->>'amountMinMinor')::bigint;v_max:=(p_input->>'amountMaxMinor')::bigint;
      if (p_input->>'amountMinMinor')::numeric<>v_min or (p_input->>'amountMaxMinor')::numeric<>v_max
        or p_input ? 'shareMinBp' or p_input ? 'shareMaxBp' then
        raise exception using errcode='22023',message='money requires integer minor units, no share'; end if;
    end if;
    insert into public.btp_price_item_revisions
      (item_id,revision,tariff_type,amount_min_minor,amount_max_minor,
       currency,tax_basis,vat_rate_bp,share_min_bp,share_max_bp,includes,
       included_scope_codes,excluded_scope_codes,observed_on,valid_from,valid_to,
       source_locator,conditions_fr,recorded_by)
    values (v_item.id,v_new,v_item.tariff_type,v_min,v_max,
      case when v_item.tariff_type='breakdown_share' then null else coalesce(p_input->>'currency','TND') end,
      case when v_item.tariff_type='breakdown_share' then null else p_input->>'taxBasis' end,
      case when v_item.tariff_type='breakdown_share' then null else (p_input->>'vatRateBp')::integer end,
      v_smin,v_smax,v_includes,v_included,v_excluded,
      dao_private.btp_parse_date(p_input->>'observedOn'),
      dao_private.btp_parse_date(p_input->>'validFrom'),
      dao_private.btp_parse_date(p_input->>'validTo'),
      btrim(coalesce(p_input->>'sourceLocator','')),coalesce(btrim(p_input->>'conditions'),''),actor);
    insert into public.btp_price_events(item_id,revision,event_type,actor_id,note)
      values (v_item.id,v_new,case when v_new=1 then 'recorded' else 'revised' end,actor,v_note);

  else
    if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('itemId','expectedRevision','note')) then
      raise exception using errcode='22023',message='unexpected review field'; end if;
    select parent_id into v_parent_id from public.btp_price_items where id=(p_input->>'itemId')::uuid;
    if v_parent_id is not null then
      select * into v_parent from public.btp_price_items where id=v_parent_id for update;
      if not found then raise exception using errcode='23514',message='benchmark parent missing'; end if;
    end if;
    select * into v_item from public.btp_price_items where id=(p_input->>'itemId')::uuid for update;
    if not found then raise exception using errcode='P0002',message='typed price not found'; end if;
    if v_item.tariff_type='work_unit' then raise exception using errcode='22023',message='use work-unit price command'; end if;
    if (p_input->>'expectedRevision')::integer is distinct from v_item.current_revision then
      raise exception using errcode='40001',message='stale typed price revision'; end if;
    if not dao_private.admin() then raise exception using errcode='42501',message='admin required'; end if;
    if p_action in ('verify','reject') then
      if v_item.status<>'pending' then raise exception using errcode='22023',message='not pending'; end if;
      select * into v_rev from public.btp_price_item_revisions
        where item_id=v_item.id and revision=v_item.current_revision;
      if v_rev.recorded_by=actor then raise exception using errcode='42501',message='author cannot verify own price'; end if;
      if p_action='reject' and v_note is null then
        raise exception using errcode='22023',message='rejection reason required'; end if;
      if p_action='verify' then
        select * into v_source from public.btp_price_sources where id=v_item.source_id;
        if v_source.data_nature<>'real' then
          raise exception using errcode='23514',message='test fixtures cannot be verified typed market tariffs'; end if;
        if v_rev.valid_from>current_date or (v_rev.valid_to is not null and v_rev.valid_to<current_date) then
          raise exception using errcode='23514',message='tariff not currently valid'; end if;
        if v_item.parent_id is not null and
          (v_parent.status<>'verified' or v_parent.verified_revision is null) then
          raise exception using errcode='23514',message='verify benchmark before attached tariff'; end if;
        if v_item.tariff_type='breakdown_share' then
          select coalesce(sum(r.share_min_bp),0),coalesce(sum(r.share_max_bp),0)
            into v_total_min,v_total_max
          from public.btp_price_items c join public.btp_price_item_revisions r
            on r.item_id=c.id and r.revision=c.verified_revision
          where c.parent_id=v_item.parent_id and c.tariff_type='breakdown_share'
            and c.status='verified' and c.id<>v_item.id;
          if v_total_min+v_rev.share_min_bp>10000 or v_total_max+v_rev.share_max_bp>10000 then
            raise exception using errcode='23514',message='inside-base shares exceed 100 percent'; end if;
        end if;
      end if;
      update public.btp_price_items set
        status=case when p_action='verify' then 'verified' else 'rejected' end,
        verified_revision=case when p_action='verify' then current_revision else verified_revision end,updated_at=now()
        where id=v_item.id;
      insert into public.btp_price_events(item_id,revision,event_type,actor_id,note)
        values (v_item.id,v_item.current_revision,
          case when p_action='verify' then 'verified' else 'rejected' end,actor,v_note);
    else
      if v_item.status='retired' then raise exception using errcode='22023',message='already retired'; end if;
      if v_note is null then raise exception using errcode='22023',message='retirement reason required'; end if;
      update public.btp_price_items set status='retired',updated_at=now() where id=v_item.id;
      insert into public.btp_price_events(item_id,revision,event_type,actor_id,note)
        values (v_item.id,v_item.current_revision,'retired',actor,v_note);
    end if;
  end if;
  v_result:=jsonb_build_object('item',dao_private.btp_price_item_json(v_item.id,true));
  insert into dao_private.btp_price_command_receipts
    (actor_id,idempotency_key,scope,action,payload_sha256,result)
    values (actor,p_key,'typed_price',p_action,v_hash,v_result);
  return v_result;
end;
$$;

create function public.btp_price_typed_command_v1(p_action text,p_input jsonb,p_idempotency_key text)
returns jsonb language sql security invoker set search_path='' as $$
  select dao_private.btp_price_typed_command_v1($1,$2,$3);
$$;
revoke all on function dao_private.btp_price_typed_command_v1(text,jsonb,text),
  public.btp_price_typed_command_v1(text,jsonb,text) from public,anon,authenticated;
grant execute on function dao_private.btp_price_typed_command_v1(text,jsonb,text) to authenticated,service_role;
grant execute on function public.btp_price_typed_command_v1(text,jsonb,text) to authenticated,service_role;
commit;
