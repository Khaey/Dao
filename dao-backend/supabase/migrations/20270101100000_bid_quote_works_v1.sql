-- Devis par ouvrage : une ligne peut citer un ouvrage du lot publié et dire ce que son prix comprend.
-- Tout est facultatif : une ligne libre et un prix global restent valables, les devis existants ne changent pas.
begin;

alter table public.bid_quote_lines
  add column work_item_id uuid references public.project_work_items,
  add column work_code text,
  add column unit_code text references public.btp_units,
  add column price_tax text check (price_tax in ('ht','ttc')),
  add column supply text check (supply in ('included','labour_only')),
  add column quality text check (quality in ('economy','standard','premium')),
  add column delivery text check (delivery in ('included','extra')),
  add constraint bid_quote_lines_work_check check (work_item_id is not null or (work_code is null and unit_code is null));
create unique index bid_quote_lines_work_uidx on public.bid_quote_lines(bid_item_id,work_item_id) where work_item_id is not null;
create index bid_quote_lines_work_item_idx on public.bid_quote_lines(work_item_id) where work_item_id is not null;

-- Même contrat et mêmes droits qu'avant. L'ouvrage est relu dans la version publiée du lot (`works_scope`) :
-- son intitulé, son code et son unité ne viennent jamais du navigateur.
create or replace function dao_private.replace_bid_quote_lines(p_bid_item_id uuid,p_lines jsonb)
returns setof public.bid_quote_lines
language plpgsql security definer set search_path='' as $$
declare v_item public.bid_items; entry jsonb; n integer; pos integer:=0; qty bigint; price bigint;
  v_scope jsonb; v_work jsonb; v_unit public.btp_units;
begin
  if jsonb_typeof(p_lines)<>'array' then raise exception using errcode='22023',message='quote lines must be an array'; end if;
  n:=jsonb_array_length(p_lines);
  if n>200 then raise exception using errcode='22023',message='too many quote lines'; end if;
  select bi.* into v_item from public.bid_items bi join public.bid_versions bv on bv.id=bi.bid_version_id
  where bi.id=p_bid_item_id and bv.status='draft' and dao_private.pro(bv.contractor_id) for update of bv;
  if v_item.id is null then raise exception using errcode='42501',message='bid item is not an owned draft'; end if;
  select pr.works_scope into v_scope from public.bid_versions bv
    join public.publication_requests pr on pr.publication_id=bv.publication_id and pr.request_version_id=v_item.request_version_id
    where bv.id=v_item.bid_version_id;
  delete from public.bid_quote_lines where bid_item_id=v_item.id;
  for entry in select value from jsonb_array_elements(p_lines) loop
    pos:=pos+1; v_work:=null; v_unit:=null;
    begin qty:=(entry->>'quantity_milli')::bigint; price:=(entry->>'unit_price_millimes')::bigint;
    exception when others then raise exception using errcode='22023',message='invalid quote amount'; end;
    if nullif(entry->>'work_item_id','') is not null then
      select w into v_work from jsonb_array_elements(coalesce(v_scope,'[]'::jsonb)) w where w->>'id'=entry->>'work_item_id';
      if v_work is null then raise exception using errcode='22023',message='work is not in the published lot'; end if;
      select * into v_unit from public.btp_units where code=v_work->>'unitCode';
    end if;
    insert into public.bid_quote_lines(bid_version_id,bid_item_id,position,section,designation,unit,quantity_milli,unit_price_millimes,
      work_item_id,work_code,unit_code,price_tax,supply,quality,delivery)
    values(v_item.bid_version_id,v_item.id,pos,coalesce(nullif(entry->>'section',''),'other'),
      trim(coalesce(v_work->>'label',entry->>'designation')),trim(coalesce(v_unit.symbol,entry->>'unit')),qty,price,
      (v_work->>'id')::uuid,v_work->>'workCode',v_unit.code,nullif(entry->>'price_tax',''),nullif(entry->>'supply',''),
      nullif(entry->>'quality',''),nullif(entry->>'delivery',''));
  end loop;
  return query select * from public.bid_quote_lines where bid_item_id=v_item.id order by position;
end $$;

commit;
