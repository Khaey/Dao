-- #629 T8/T9: audited authorisation of a *canonical* tariff revision for
-- public projection. NO amount/source/work writer and NO automatic approval.
-- A reviewed source licence is a human attestation, never inferred from a URL.
begin;
alter table dao_private.btp_price_command_receipts
  drop constraint btp_price_command_receipts_scope_check;
alter table dao_private.btp_price_command_receipts
  add constraint btp_price_command_receipts_scope_check
  check (scope in ('price','typed_price','estimate','public_price_review'));

create function public.btp_public_price_review_v1(p_action text, p_input jsonb, p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 previous dao_private.btp_price_command_receipts;
 v_hash text;
 v_item public.btp_price_items;
 v_rev public.btp_price_item_revisions;
 v_source public.btp_price_sources;
 v_catalog uuid;
 v_codes text[];
 v_revision integer;
 v_reason text;
 v_result jsonb;
begin
 if actor is null or not dao_private.admin() then
   raise exception using errcode='42501',message='admin required for public price review';
 end if;
 if p_action not in ('approve','revoke') or p_action is null then
   raise exception using errcode='22023',message='unknown public review action';
 end if;
 if p_input is null or jsonb_typeof(p_input)<>'object' then
   raise exception using errcode='22023',message='invalid review payload';
 end if;
 if p_key is null or p_key !~ '^[A-Za-z0-9._:-]{8,100}$' then
   raise exception using errcode='22023',message='invalid idempotency key';
 end if;
 if exists(select 1 from jsonb_object_keys(p_input) field
   where field not in ('itemId','expectedRevision','catalogVersionId','includedWorkCodes',
                       'sourceLicenseAttested','evidenceReason','reason')) then
   raise exception using errcode='22023',message='unexpected review field';
 end if;
 v_hash := dao_private.btp_sha256(jsonb_build_object('action',p_action,'input',p_input));
 if coalesce(p_input->>'itemId','') !~ '^[0-9a-fA-F-]{36}$'
    or jsonb_typeof(p_input->'expectedRevision')<>'number' then
   raise exception using errcode='22023',message='item and revision required';
 end if;
 v_revision:=(p_input->>'expectedRevision')::integer;
 if (p_input->>'expectedRevision')::numeric<>v_revision or v_revision<1 then
   raise exception using errcode='22023',message='invalid expected revision';
 end if;
 select * into v_item from public.btp_price_items
 where id=(p_input->>'itemId')::uuid for update;
 if not found then raise exception using errcode='P0002',message='price not found'; end if;
 -- The item row is the per-item transaction mutex. Check receipts only AFTER
 -- obtaining it, so two concurrent retries of one approval/revocation nonce
 -- both observe the first committed result, not a duplicate-key exception.
 select * into previous from dao_private.btp_price_command_receipts
 where actor_id=actor and scope='public_price_review' and idempotency_key=p_key;
 if found then
   if previous.payload_sha256<>v_hash or previous.action<>p_action then
     raise exception using errcode='22023',message='idempotency key reused';
   end if;
   return previous.result;
 end if;

 if p_action='approve' then
   if p_input ? 'reason' or not(p_input ? 'catalogVersionId')
       or not(p_input ? 'includedWorkCodes') or not(p_input ? 'evidenceReason')
       or p_input->'sourceLicenseAttested' is distinct from 'true'::jsonb then
     raise exception using errcode='22023',message='explicit licensed approval evidence required';
   end if;
   v_reason:=btrim(coalesce(p_input->>'evidenceReason',''));
   if length(v_reason) not between 30 and 2000 then
     raise exception using errcode='22023',message='approval evidence too short';
   end if;
   if v_item.current_revision<>v_revision or v_item.verified_revision<>v_revision
      or v_item.status<>'verified' or v_item.tariff_type<>'project_benchmark'
      or v_item.price_kind<>'observed' or v_item.country_code<>'TN'
      or v_item.governorate_id is not null
      or v_item.project_kind<>'construction' or v_item.building_usage<>'house'
      or v_item.scope_code<>'house' or v_item.basis<>'m2'
      or v_item.surface_definition<>'habitable'
      or v_item.variant not in ('standard','confort','premium') then
     raise exception using errcode='22023',message='not an eligible verified national house benchmark';
   end if;
   select * into v_rev from public.btp_price_item_revisions
     where item_id=v_item.id and revision=v_revision;
   select * into v_source from public.btp_price_sources where id=v_item.source_id;
   if v_rev.recorded_by=actor then
     raise exception using errcode='42501',message='author cannot publish own price revision';
   end if;
   if v_source.data_nature<>'real'
      or v_source.source_kind not in ('official_publication','professional_body','supplier_catalog')
      or coalesce(v_source.uri,'') !~ '^https://'
      or length(btrim(coalesce(v_source.license_note,'')))<15
      or v_rev.currency<>'TND' or v_rev.tax_basis<>'TTC'
      or v_rev.amount_min_minor is null or v_rev.amount_max_minor is null
      or v_rev.amount_min_minor<0 or v_rev.amount_min_minor>v_rev.amount_max_minor
      or v_rev.observed_on not between current_date-365 and current_date
      or v_rev.valid_from>current_date or (v_rev.valid_to is not null and v_rev.valid_to<current_date)
      or length(btrim(coalesce(v_rev.source_locator,'')))<10 then
     raise exception using errcode='22023',message='source, licence, currency, dates or inclusion evidence not qualified';
   end if;
   select id into v_catalog from public.btp_catalog_versions
    where country_code='TN' and status='published' order by effective_from desc limit 1;
   if v_catalog is null or coalesce(p_input->>'catalogVersionId','')<>v_catalog::text then
     raise exception using errcode='22023',message='approval must bind current published catalog';
   end if;
   if jsonb_typeof(p_input->'includedWorkCodes')<>'array'
      or jsonb_array_length(p_input->'includedWorkCodes') not between 1 and 200 then
     raise exception using errcode='22023',message='approved work coverage missing';
   end if;
   if exists(select 1 from jsonb_array_elements(p_input->'includedWorkCodes') elem
     where jsonb_typeof(elem)<>'string' or length(btrim(elem#>>'{}')) not between 2 and 120) then
     raise exception using errcode='22023',message='invalid work coverage';
   end if;
   select array_agg(distinct entry.value order by entry.value) into v_codes
     from jsonb_array_elements_text(p_input->'includedWorkCodes') as entry(value);
   if cardinality(v_codes)<>jsonb_array_length(p_input->'includedWorkCodes')
      or exists(select 1 from unnest(v_codes) as inc(value) where not exists(
        select 1 from public.btp_works w
        join public.btp_sub_lots sl on sl.id=w.sub_lot_id and sl.catalog_version_id=w.catalog_version_id
        join public.btp_lots l on l.id=sl.lot_id and l.catalog_version_id=w.catalog_version_id
        where w.catalog_version_id=v_catalog and w.active and sl.active and l.active
          and 'construction'=any(w.project_types) and 'construction'=any(sl.project_types)
          and 'construction'=any(l.project_types) and w.code=inc.value
      )) then
      raise exception using errcode='22023',message='duplicate or unknown included work';
   end if;
   insert into dao_private.btp_public_price_approvals
     (item_id,revision,catalog_version_id,included_work_codes,evidence_reason,source_license_attested,approved_by)
   values (v_item.id,v_revision,v_catalog,v_codes,v_reason,true,actor);
   v_result:=jsonb_build_object('itemId',v_item.id,'revision',v_revision,'status','approved',
      'catalogVersionId',v_catalog,'includedWorkCodes',to_jsonb(v_codes));
 else
   if exists(select 1 from jsonb_object_keys(p_input) field
      where field not in ('itemId','expectedRevision','reason')) then
     raise exception using errcode='22023',message='unexpected revoke field';
   end if;
   v_reason:=btrim(coalesce(p_input->>'reason',''));
   if length(v_reason) not between 8 and 1000 then
     raise exception using errcode='22023',message='revocation reason required';
   end if;
   if not exists(select 1 from dao_private.btp_public_price_approvals a
       where a.item_id=v_item.id and a.revision=v_revision) then
     raise exception using errcode='P0002',message='approval not found';
   end if;
   insert into dao_private.btp_public_price_revocations(item_id,revision,reason,revoked_by)
   values(v_item.id,v_revision,v_reason,actor);
   v_result:=jsonb_build_object('itemId',v_item.id,'revision',v_revision,'status','revoked');
 end if;
 insert into dao_private.btp_price_command_receipts
   (actor_id,idempotency_key,scope,action,payload_sha256,result)
 values(actor,p_key,'public_price_review',p_action,v_hash,v_result);
 return v_result;
end;
$$;
revoke all on function public.btp_public_price_review_v1(text,jsonb,text) from public,anon,authenticated;
grant execute on function public.btp_public_price_review_v1(text,jsonb,text) to authenticated,service_role;
commit;
