-- #629 T3: the existing administration read contract includes all typed
-- identities while preserving work-unit fields for older consumers.
begin;

create or replace function dao_private.btp_revision_json(p_item_id uuid,p_revision integer) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('revision',r.revision,'tariffType',r.tariff_type,
    'amountMinMinor',r.amount_min_minor,'amountMaxMinor',r.amount_max_minor,
    'shareMinBp',r.share_min_bp,'shareMaxBp',r.share_max_bp,
    'currency',r.currency,'taxBasis',r.tax_basis,'vatRateBp',r.vat_rate_bp,'includes',to_jsonb(r.includes),
    'includedScopeCodes',to_jsonb(r.included_scope_codes),'excludedScopeCodes',to_jsonb(r.excluded_scope_codes),
    'observedOn',r.observed_on,'validFrom',r.valid_from,'validTo',r.valid_to,'sourceLocator',r.source_locator,
    'conditions',r.conditions_fr,'recordedBy',r.recorded_by,'recordedAt',r.recorded_at)
  from public.btp_price_item_revisions r where r.item_id=p_item_id and r.revision=p_revision;
$$;

create or replace function dao_private.btp_price_item_json(p_item_id uuid,p_full boolean) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',i.id,'priceKind',i.price_kind,'tariffType',i.tariff_type,
    'projectId',i.project_id,'sourceId',i.source_id,
    'catalogVersionId',i.catalog_version_id,'workId',i.work_id,'workCode',w.code,'workLabel',w.label_fr,'unitCode',i.unit_code,
    'component',i.component,'countryCode',i.country_code,'governorateId',i.governorate_id,'governorate',g.name_fr,
    'projectKind',i.project_kind,'buildingUsage',i.building_usage,'scopeCode',i.scope_code,
    'variant',i.variant,'basis',i.basis,'surfaceDefinition',i.surface_definition,
    'inclusionRelation',i.inclusion_relation,'parentId',i.parent_id,
    'status',i.status,'currentRevision',i.current_revision,'verifiedRevision',i.verified_revision,
    'createdBy',i.created_by,'createdAt',i.created_at,'updatedAt',i.updated_at,
    'verified',case when i.verified_revision is null then null else dao_private.btp_revision_json(i.id,i.verified_revision) end,
    'current',case when p_full or i.price_kind='private_assumption' then dao_private.btp_revision_json(i.id,i.current_revision) else null end,
    'events',case when p_full or i.price_kind='private_assumption' then (select coalesce(jsonb_agg(jsonb_build_object('type',e.event_type,'revision',e.revision,'actorId',e.actor_id,'note',e.note,'at',e.created_at) order by e.created_at,e.id),'[]'::jsonb)
      from public.btp_price_events e where e.item_id=i.id) else null end)
  from public.btp_price_items i
  left join public.btp_works w on w.id=i.work_id and w.catalog_version_id=i.catalog_version_id
  left join public.governorates g on g.id=i.governorate_id
  where i.id=p_item_id;
$$;

-- No new public endpoint, table grant or mutation path.
commit;
