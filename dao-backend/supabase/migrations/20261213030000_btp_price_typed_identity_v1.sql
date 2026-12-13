-- #629 T2: additive type constraints for the existing price register.
-- No rate is imported or published. Existing work prices keep their composite
-- foreign key and their non-null work identity through a discriminating CHECK.
begin;

alter table public.btp_price_items
  add column tariff_type text not null default 'work_unit'
    check (tariff_type in ('work_unit','project_benchmark','allowance','breakdown_share')),
  add column project_kind text check (project_kind in ('construction','renovation')),
  add column building_usage text check (building_usage in ('house','apartment')),
  add column scope_code text check (scope_code ~ '^[a-z][a-z0-9_]{1,39}$'),
  add column variant text check (variant ~ '^[a-z][a-z0-9_]{1,39}$'),
  add column basis text check (basis in ('m2','project','room','share_bp')),
  add column surface_definition text check (surface_definition in ('habitable','constructed','plan_water','room_floor','facade')),
  add column inclusion_relation text check (inclusion_relation in ('inside_base','outside_base','standalone','unknown')),
  add column parent_id uuid,
  add column parent_type text check (parent_type='project_benchmark');

-- Composite FK remains in force for work_unit; the other types have no work.
alter table public.btp_price_items
  alter column work_id drop not null,
  alter column catalog_version_id drop not null,
  alter column unit_code drop not null,
  alter column component drop not null;

alter table public.btp_price_items add constraint btp_price_identity_by_type check ((
  (tariff_type='work_unit'
    and work_id is not null and catalog_version_id is not null and unit_code is not null and component is not null
    and project_kind is null and building_usage is null and scope_code is null and variant is null and basis is null
    and surface_definition is null and inclusion_relation is null and parent_id is null and parent_type is null)
  or (tariff_type='project_benchmark' and price_kind='observed'
    and work_id is null and catalog_version_id is null and unit_code is null and component is null
    and project_kind is not null and building_usage is not null and scope_code is not null and variant is not null
    and basis='m2' and surface_definition in ('habitable','constructed')
    and inclusion_relation is null and parent_id is null and parent_type is null)
  or (tariff_type='allowance' and price_kind='observed'
    and work_id is null and catalog_version_id is null and unit_code is null and component is null
    and project_kind is not null and building_usage is not null and scope_code is not null and variant is not null
    and basis in ('m2','project','room')
    and ((basis='m2' and surface_definition is not null) or (basis<>'m2' and surface_definition is null))
    and inclusion_relation in ('outside_base','standalone','unknown')
    and ((parent_id is null and parent_type is null and inclusion_relation in ('standalone','unknown'))
      or (parent_id is not null and parent_type='project_benchmark' and inclusion_relation in ('outside_base','unknown'))))
  or (tariff_type='breakdown_share' and price_kind='observed'
    and work_id is null and catalog_version_id is null and unit_code is null and component is null
    and project_kind is not null and building_usage is not null and scope_code is not null and variant is not null
    and basis='share_bp' and surface_definition in ('habitable','constructed')
    and inclusion_relation='inside_base' and parent_id is not null and parent_type='project_benchmark' and parent_id<>id)
) is true);

alter table public.btp_price_items add constraint btp_price_identity_type_unique unique(id,tariff_type);
alter table public.btp_price_items add constraint btp_price_parent_type_fk
  foreign key(parent_id,parent_type) references public.btp_price_items(id,tariff_type) deferrable initially immediate;

-- Only one active identity for a benchmark, allowance or share; NULLs are not
-- loopholes. Work-unit prices remain many-to-one observations by source.
create unique index btp_price_global_identity_unique on public.btp_price_items
  (tariff_type,country_code,governorate_id,project_kind,building_usage,scope_code,variant,basis,surface_definition,parent_id)
  nulls not distinct where tariff_type<>'work_unit' and status<>'retired';
create index btp_price_global_lookup on public.btp_price_items
  (tariff_type,project_kind,building_usage,variant,country_code,governorate_id,status)
  where tariff_type<>'work_unit';
create index btp_price_parent_scope on public.btp_price_items(parent_id,scope_code)
  where parent_id is not null and status<>'retired';
create unique index btp_price_share_parent_scope_unique on public.btp_price_items(parent_id,scope_code)
  where tariff_type='breakdown_share' and status<>'retired';

-- The parent guard must also reject updating a child to an incompatible
-- status/identity even when parent_id is unchanged.
-- The parent is an actual benchmark with the same project/zone/surface. The
-- lock serializes changes to its attached parts against concurrent writes.
create function dao_private.btp_price_parent_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare parent public.btp_price_items;
begin
  if new.parent_id is null then return new; end if;
  -- Active child requires a compatible active benchmark; historical rows persist.
  select * into parent from public.btp_price_items where id=new.parent_id for update;
  if parent.id is null or parent.tariff_type<>'project_benchmark' or (new.status<>'retired' and parent.status='retired')
    or parent.country_code<>new.country_code or parent.governorate_id is distinct from new.governorate_id
    or parent.project_kind<>new.project_kind or parent.building_usage<>new.building_usage
    or parent.variant is distinct from new.variant
    or ((new.tariff_type='breakdown_share' or new.basis='m2')
      and parent.surface_definition is distinct from new.surface_definition) then
    raise exception using errcode='23514',message='Incompatible parent benchmark';
  end if;
  return new;
end; $$;
create trigger btp_price_parent_guard before insert or update of parent_id,parent_type,project_kind,building_usage,country_code,governorate_id,surface_definition,basis,tariff_type,status,variant
  on public.btp_price_items for each row execute function dao_private.btp_price_parent_guard();
revoke all on function dao_private.btp_price_parent_guard() from public,anon,authenticated;

-- A published child cannot outlive or disagree with its benchmark. Retire
-- children first in the same transaction before retiring/changing the parent.
create function dao_private.btp_price_parent_update_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.tariff_type='project_benchmark' and (
    new.tariff_type is distinct from old.tariff_type or (new.status='retired' and old.status<>'retired') or new.country_code is distinct from old.country_code
    or new.governorate_id is distinct from old.governorate_id
    or new.project_kind is distinct from old.project_kind
    or new.building_usage is distinct from old.building_usage
    or new.surface_definition is distinct from old.surface_definition
    or new.variant is distinct from old.variant
  ) and exists(select 1 from public.btp_price_items c where c.parent_id=old.id and c.status<>'retired') then
    raise exception using errcode='23514',message='Retire attached tariffs before changing benchmark';
  end if;
  return new;
end; $$;
create trigger btp_price_parent_update_guard before update of status,country_code,governorate_id,project_kind,building_usage,surface_definition,tariff_type,variant
  on public.btp_price_items for each row execute function dao_private.btp_price_parent_update_guard();
revoke all on function dao_private.btp_price_parent_update_guard() from public,anon,authenticated;

alter table public.btp_price_item_revisions
  add column tariff_type text not null default 'work_unit'
    check (tariff_type in ('work_unit','project_benchmark','allowance','breakdown_share')),
  add column share_min_bp integer,
  add column share_max_bp integer,
  add column included_scope_codes text[] not null default '{}',
  add column excluded_scope_codes text[] not null default '{}';
alter table public.btp_price_item_revisions
  alter column amount_min_minor drop not null,
  alter column amount_max_minor drop not null,
  alter column currency drop not null,
  alter column tax_basis drop not null;
alter table public.btp_price_item_revisions add constraint btp_price_revision_type_fk
  foreign key(item_id,tariff_type) references public.btp_price_items(id,tariff_type);
alter table public.btp_price_item_revisions add constraint btp_price_revision_value_by_type check ((
  not (included_scope_codes && excluded_scope_codes)
  and (tariff_type='breakdown_share'
    and amount_min_minor is null and amount_max_minor is null and currency is null and tax_basis is null and vat_rate_bp is null
    and share_min_bp between 0 and 10000 and share_max_bp between share_min_bp and 10000
    or tariff_type<>'breakdown_share'
    and amount_min_minor is not null and amount_max_minor is not null and currency is not null and tax_basis is not null
    and share_min_bp is null and share_max_bp is null)
) is true);

-- No new direct table rights or anon grants. The existing price command keeps
-- inserting work_unit only; typed write/publish commands follow after review.
commit;
