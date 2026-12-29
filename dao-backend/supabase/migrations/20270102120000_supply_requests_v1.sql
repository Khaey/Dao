-- #1088, étape 2 — Demander un prix à des fournisseurs et loueurs, comparer, commander, noter livraisons et paiements.
-- Deux entrées : l'Artisan prépare son devis (sans engagement) ou réalise le lot attribué ; le Client achète pour son chantier.
-- Le fournisseur ne devient jamais membre du chantier : il lit seulement sa demande (articles, quantités, lieu, date).
-- Les prix reçus n'appartiennent qu'au demandeur : ni le Client, ni l'Artisan, ni un autre fournisseur, ni D.A.O. ne les lisent.
-- Purement déclaratif : paiement direct, aucun argent ne bouge, aucune dette, aucune facture, aucune commission.
begin;

create or replace function pg_temp.patch(p_function regprocedure,p_from text,p_to text) returns void language plpgsql as $$
declare v_def text:=pg_get_functiondef(p_function);
begin
  if (length(v_def)-length(replace(v_def,p_from,'')))/length(p_from)<>1 then
    raise exception '%: anchor not found exactly once: %',p_function,p_from; end if;
  execute replace(v_def,p_from,p_to);
end $$;

create table dao_private.supply_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  project_id uuid not null references public.projects,
  buyer_id uuid not null references auth.users,
  buyer_role text not null check(buyer_role in ('client','contractor')),
  lot_id uuid,
  kind text not null check(kind in ('sale','rent')),
  title text not null check(length(title) between 1 and 160),
  governorate_id uuid not null references public.governorates,
  place text not null check(length(btrim(place)) between 1 and 160),
  needed_on date,
  rent_from date,
  rent_to date,
  note text check(length(btrim(note)) between 1 and 500),
  closed_at timestamptz,
  kept_quote_id uuid,
  foreign key(lot_id,project_id) references public.project_requests(id,project_id),
  check((kind='rent')=(rent_from is not null and rent_to is not null)),
  check(rent_to>=rent_from)
);
create index supply_requests_buyer_idx on dao_private.supply_requests(buyer_id,project_id,created_at desc);
create index supply_requests_project_idx on dao_private.supply_requests(project_id);
create index supply_requests_lot_idx on dao_private.supply_requests(lot_id,project_id);
create index supply_requests_governorate_idx on dao_private.supply_requests(governorate_id);

create table dao_private.supply_items (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references dao_private.supply_requests,
  position integer not null check(position between 1 and 40),
  label text not null check(length(btrim(label)) between 1 and 160),
  quantity_milli bigint not null check(quantity_milli between 1 and 1000000000000),
  unit text not null check(length(btrim(unit)) between 1 and 30),
  unique(request_id,position)
);

-- Un destinataire par ligne : un magasin connu, une adresse e-mail, ou un lien (seule son empreinte est gardée).
create table dao_private.supply_invitations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  request_id uuid not null references dao_private.supply_requests,
  supplier_id uuid references dao_private.supplier_profiles,
  email text check(email=lower(btrim(email)) and length(email) between 3 and 320),
  token_hash text,
  expires_at timestamptz not null default now()+interval '30 days',
  claimed_at timestamptz,
  check(supplier_id is not null or email is not null or token_hash is not null)
);
create unique index supply_invitations_supplier_idx on dao_private.supply_invitations(request_id,supplier_id) where supplier_id is not null;
create unique index supply_invitations_email_idx on dao_private.supply_invitations(request_id,email) where email is not null;
create unique index supply_invitations_token_idx on dao_private.supply_invitations(token_hash) where token_hash is not null;
create index supply_invitations_inbox_idx on dao_private.supply_invitations(supplier_id,created_at desc);
create index supply_invitations_waiting_idx on dao_private.supply_invitations(email) where supplier_id is null;

create table dao_private.supply_quotes (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  request_id uuid not null references dao_private.supply_requests,
  supplier_id uuid not null references dao_private.supplier_profiles,
  state text not null default 'sent' check(state in ('sent','declined','replaced')),
  depot_id uuid references dao_private.supplier_depots,
  vat_bps integer not null default 0 check(vat_bps between 0 and 3000),
  transport_millimes bigint not null default 0 check(transport_millimes between 0 and 100000000000000),
  deposit_millimes bigint not null default 0 check(deposit_millimes between 0 and 100000000000000),
  day_millimes bigint check(day_millimes between 1 and 100000000000000),
  total_millimes bigint not null default 0 check(total_millimes between 0 and 100000000000000),
  complete boolean not null default false,
  delivered_on date,
  rent_from date,
  rent_to date,
  valid_until date,
  check(state='declined' or (valid_until is not null and total_millimes>0)),
  check(rent_to>=rent_from)
);
create unique index supply_quotes_live_idx on dao_private.supply_quotes(request_id,supplier_id) where state<>'replaced';
create index supply_quotes_supplier_idx on dao_private.supply_quotes(supplier_id);
create index supply_quotes_depot_idx on dao_private.supply_quotes(depot_id);
alter table dao_private.supply_requests add foreign key(kept_quote_id) references dao_private.supply_quotes;
create index supply_requests_kept_idx on dao_private.supply_requests(kept_quote_id);
-- Montants saisis (prix) et toutes taxes comprises (amount), pour comparer à quantité égale.
create table dao_private.supply_quote_lines (
  quote_id uuid not null references dao_private.supply_quotes,
  item_id uuid not null references dao_private.supply_items,
  price_millimes bigint not null check(price_millimes between 1 and 100000000000000),
  amount_millimes bigint not null check(amount_millimes between 1 and 200000000000000),
  primary key(quote_id,item_id)
);
create index supply_quote_lines_item_idx on dao_private.supply_quote_lines(item_id);

create table dao_private.supply_orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  request_id uuid not null references dao_private.supply_requests,
  quote_id uuid not null unique references dao_private.supply_quotes,
  project_id uuid not null references public.projects,
  buyer_id uuid not null references auth.users,
  buyer_role text not null check(buyer_role in ('client','contractor')),
  supplier_id uuid not null references dao_private.supplier_profiles,
  kind text not null check(kind in ('sale','rent')),
  address text not null check(length(btrim(address)) between 3 and 300),
  total_millimes bigint not null check(total_millimes>=0),
  cancelled_at timestamptz
);
create index supply_orders_request_idx on dao_private.supply_orders(request_id);
create index supply_orders_supplier_idx on dao_private.supply_orders(supplier_id,created_at desc);
create index supply_orders_buyer_idx on dao_private.supply_orders(buyer_id);
create index supply_orders_project_idx on dao_private.supply_orders(project_id,buyer_role);
create table dao_private.supply_order_lines (
  order_id uuid not null references dao_private.supply_orders,
  item_id uuid not null references dao_private.supply_items,
  quantity_milli bigint not null check(quantity_milli>0),
  cancelled_milli bigint not null default 0,
  amount_millimes bigint not null check(amount_millimes>0),
  primary key(order_id,item_id),
  check(cancelled_milli between 0 and quantity_milli)
);
create index supply_order_lines_item_idx on dao_private.supply_order_lines(item_id);

create table dao_private.supply_deliveries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_id uuid not null references dao_private.supply_orders,
  delivered_on date not null,
  idempotency_key text not null check(idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  unique(order_id,idempotency_key)
);
create table dao_private.supply_delivery_lines (
  delivery_id uuid not null references dao_private.supply_deliveries,
  item_id uuid not null references dao_private.supply_items,
  delivered_milli bigint not null check(delivered_milli>0),
  refused_milli bigint not null default 0,
  primary key(delivery_id,item_id),
  check(refused_milli between 0 and delivered_milli)
);
create index supply_delivery_lines_item_idx on dao_private.supply_delivery_lines(item_id);

create table dao_private.supply_issues (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_id uuid not null references dao_private.supply_orders,
  opened_by text not null check(opened_by in ('buyer','supplier')),
  kind text not null check(kind in ('missing','damaged','price','cancel')),
  note text check(length(btrim(note)) between 1 and 500),
  state text not null default 'open' check(state in ('open','accepted','refused','answered','closed')),
  answer text check(length(btrim(answer)) between 1 and 500),
  answered_at timestamptz
);
create index supply_issues_order_idx on dao_private.supply_issues(order_id,created_at desc);
create unique index supply_issues_cancel_idx on dao_private.supply_issues(order_id) where kind='cancel' and state='open';

create table dao_private.supply_payments (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  order_id uuid not null references dao_private.supply_orders,
  amount_millimes bigint not null check(amount_millimes between 1 and 100000000000000),
  paid_on date not null,
  method text not null check(method in ('cash','transfer','cheque','other')),
  idempotency_key text not null check(idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  state text not null default 'declared' check(state in ('declared','confirmed','disputed','withdrawn')),
  answered_at timestamptz,
  unique(order_id,idempotency_key)
);

revoke all on dao_private.supply_requests,dao_private.supply_items,dao_private.supply_invitations,dao_private.supply_quotes,dao_private.supply_quote_lines,
  dao_private.supply_orders,dao_private.supply_order_lines,dao_private.supply_deliveries,dao_private.supply_delivery_lines,dao_private.supply_issues,dao_private.supply_payments
  from public,anon,authenticated;

-- Rien ne s'efface ; un prix envoyé, une livraison ou un paiement confirmé ne se réécrit pas.
create function dao_private.supply_frozen() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' or tg_nargs=0 or to_jsonb(new)-tg_argv<>to_jsonb(old)-tg_argv then
    raise exception using errcode='42501',message='supply history is append-only'; end if;
  return new;
end; $$;
create trigger supply_requests_frozen before update or delete on dao_private.supply_requests for each row execute function dao_private.supply_frozen('closed_at','kept_quote_id');
create trigger supply_items_frozen before update or delete on dao_private.supply_items for each row execute function dao_private.supply_frozen();
create trigger supply_quotes_frozen before update or delete on dao_private.supply_quotes for each row execute function dao_private.supply_frozen('state');
create trigger supply_quote_lines_frozen before update or delete on dao_private.supply_quote_lines for each row execute function dao_private.supply_frozen();
create trigger supply_orders_frozen before update or delete on dao_private.supply_orders for each row execute function dao_private.supply_frozen('total_millimes','cancelled_at');
create trigger supply_order_lines_frozen before update or delete on dao_private.supply_order_lines for each row execute function dao_private.supply_frozen('cancelled_milli');
create trigger supply_deliveries_frozen before update or delete on dao_private.supply_deliveries for each row execute function dao_private.supply_frozen();
create trigger supply_delivery_lines_frozen before update or delete on dao_private.supply_delivery_lines for each row execute function dao_private.supply_frozen();
create trigger supply_issues_frozen before update or delete on dao_private.supply_issues for each row execute function dao_private.supply_frozen('state','answer','answered_at');
create trigger supply_payments_frozen before update or delete on dao_private.supply_payments for each row execute function dao_private.supply_frozen('state','answered_at');

create function dao_private.supply_today() returns date language sql stable set search_path='' as $$ select (now() at time zone 'Africa/Tunis')::date; $$;

-- Lots où cet Artisan peut agir : attribués (il peut commander) ou publiés pour lui (il prépare son devis).
create function dao_private.supply_lots(p_project_id uuid) returns table(lot_id uuid,title text,awarded boolean)
language sql stable security definer set search_path='' as $$
  -- Avant l'attribution, seulement le texte publié : jamais le nom que le Client donne à son lot.
  select l.id,case when w.awarded then private_name.title else coalesce((select pr.safe_title from public.publication_requests pr join public.publications p on p.id=pr.publication_id
      join public.project_request_versions v on v.id=pr.request_version_id where v.request_id=l.id and p.status='published' and dao_private.publication(p.id) order by p.published_at desc limit 1),private_name.title) end,w.awarded
  from public.project_requests l join public.contractor_profiles cp on cp.user_id=auth.uid() and cp.verification_status<>'suspended'
  cross join lateral (select exists(select 1 from public.award_items ai where ai.request_id=l.id and ai.contractor_id=cp.id and dao_private.lot_award_active(ai.id)) awarded) w
  cross join lateral (select v.title from public.project_request_versions v where v.request_id=l.id order by v.version_no desc limit 1) private_name
  where l.project_id=p_project_id and l.status<>'withdrawn' and (w.awarded or (l.status='open' and exists(
      select 1 from public.publication_requests pr join public.publications p on p.id=pr.publication_id join public.project_request_versions v on v.id=pr.request_version_id
      where v.request_id=l.id and p.project_id=p_project_id and p.status='published' and dao_private.publication(p.id)))
    or (l.status='open' and exists(select 1 from public.bids b where b.project_id=p_project_id and b.contractor_id=cp.id and b.direct_request_id is not null
      and exists(select 1 from public.project_members m where m.project_id=p_project_id and m.user_id=cp.user_id and m.status='accepted'))));
$$;
create function dao_private.supply_role(p_project_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select case when auth.uid() is null or not dao_private.account_active(auth.uid()) or not exists(select 1 from public.projects where id=p_project_id and status<>'archived') then null
    when dao_private.owner(p_project_id) then 'client'
    when exists(select 1 from dao_private.supply_lots(p_project_id)) then 'contractor' end;
$$;
create function dao_private.supply_mine(p_request_id uuid) returns dao_private.supply_requests
language plpgsql security definer set search_path='' as $$
declare r dao_private.supply_requests;
begin
  select * into r from dao_private.supply_requests where id=p_request_id for update;
  if r.id is null or r.buyer_id is distinct from auth.uid() or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='buyer required'; end if;
  return r;
end; $$;
create function dao_private.supply_order_for(p_order_id uuid,p_side text) returns dao_private.supply_orders
language plpgsql security definer set search_path='' as $$
declare o dao_private.supply_orders;
begin
  select * into o from dao_private.supply_orders where id=p_order_id for update;
  if o.id is null or not dao_private.account_active(auth.uid()) or auth.uid() is distinct from (case p_side when 'buyer' then o.buyer_id when 'supplier' then o.supplier_id end) then
    raise exception using errcode='42501',message='order party required'; end if;
  return o;
end; $$;
create function dao_private.supply_notify(p_to uuid,p_workspace text,p_kind text,p_project uuid,p_source uuid,p_event uuid) returns void
language sql security definer set search_path='' as $$
  select dao_private.emit_internal_notification(p_to,p_kind,p_kind||':'||p_event,jsonb_build_object('project_id',p_project,'supply_id',p_source,'event_id',p_event,'workspace',p_workspace));
$$;

create function dao_private.supply_invite(r dao_private.supply_requests,p_supplier uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  if p_supplier=r.buyer_id then raise exception using errcode='22023',message='cannot ask yourself',hint='supply_self'; end if;
  insert into dao_private.supply_invitations(request_id,supplier_id,claimed_at) values(r.id,p_supplier,now()) on conflict do nothing returning id into v_id;
  if v_id is not null then perform dao_private.supply_notify(p_supplier,'contractor','supply_sale_request',r.project_id,r.id,v_id); end if;
end; $$;

-- Magasins qui livrent dans ce gouvernorat. Ceux déjà utilisés par ce demandeur viennent d'abord.
create function public.supply_suppliers_v1(p_project_id uuid,p_kind text,p_governorate_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if dao_private.supply_role(p_project_id) is null then raise exception using errcode='42501',message='project access required'; end if;
  if not public.supplier_open_v1() then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',x.user_id,'name',x.business_name,'depot',x.depot,'used',x.used) order by x.used desc,x.business_name,x.user_id) from (
    select s.user_id,s.business_name,min(d.name) depot,exists(select 1 from dao_private.supply_orders o where o.supplier_id=s.user_id and o.buyer_id=auth.uid()) used
    from dao_private.supplier_profiles s join dao_private.supplier_depots d on d.user_id=s.user_id and d.closed_at is null
      join dao_private.supplier_depot_zones z on z.depot_id=d.id and z.governorate_id=p_governorate_id
    where s.user_id<>auth.uid() and dao_private.account_active(s.user_id) and case p_kind when 'sale' then s.sells and d.sells when 'rent' then s.rents and d.rents else false end
    group by s.user_id,s.business_name order by 4 desc,2 limit 40) x),'[]'::jsonb);
end; $$;

create function public.supply_request_v1(p_input jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); r dao_private.supply_requests; v_role text; v_project uuid; v_lot uuid; v_item jsonb; v_n integer:=0; v_suppliers uuid[]; v_supplier uuid; v_title text; v_name text;
begin
  begin
    v_project:=(p_input->>'projectId')::uuid; v_lot:=(p_input->>'lotId')::uuid;
    r.governorate_id:=(p_input->>'governorateId')::uuid; r.needed_on:=(p_input->>'neededOn')::date; r.rent_from:=(p_input->>'from')::date; r.rent_to:=(p_input->>'to')::date;
    select array_agg(distinct s::uuid) into v_suppliers from jsonb_array_elements_text(coalesce(p_input->'supplierIds','[]'::jsonb)) s;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or invalid_parameter_value then
    raise exception using errcode='22023',message='invalid request',hint='supply_request'; end;
  v_role:=dao_private.supply_role(v_project);
  if v_role is null then raise exception using errcode='42501',message='project access required'; end if;
  if not public.supplier_open_v1() then raise exception using errcode='42501',message='suppliers are closed',hint='supplier_closed'; end if;
  if v_role='contractor' and not exists(select 1 from dao_private.supply_lots(v_project) l where l.lot_id=v_lot) then
    raise exception using errcode='42501',message='lot access required'; end if;
  if v_role='client' and v_lot is not null and not exists(select 1 from public.project_requests where id=v_lot and project_id=v_project) then
    raise exception using errcode='42501',message='lot access required'; end if;
  if coalesce(p_input->>'kind','') not in ('sale','rent') or r.governorate_id is null or not exists(select 1 from public.governorates where id=r.governorate_id)
     or length(btrim(coalesce(p_input->>'place',''))) not between 1 and 160 or length(btrim(coalesce(p_input->>'note','')))>500
     or coalesce(jsonb_typeof(p_input->'items'),'')<>'array' or jsonb_array_length(p_input->'items') not between 1 and 40 then
    raise exception using errcode='22023',message='invalid request',hint='supply_request'; end if;
  if p_input->>'kind'='sale' then r.rent_from:=null; r.rent_to:=null;
  elsif r.rent_from is null or r.rent_to is null or r.rent_to<r.rent_from or r.rent_from<dao_private.supply_today() or r.rent_to>r.rent_from+1095 then
    raise exception using errcode='22023',message='invalid dates',hint='supply_dates'; end if;
  if r.needed_on<dao_private.supply_today() then raise exception using errcode='22023',message='invalid dates',hint='supply_dates'; end if;
  if cardinality(v_suppliers)>10 then raise exception using errcode='22023',message='too many suppliers',hint='supply_limit'; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text||':supply-request',0));
  if (select count(*) from dao_private.supply_requests where buyer_id=me and created_at>now()-interval '1 day')>=40 then
    raise exception using errcode='23514',message='daily limit reached',hint='supply_limit'; end if;
  for v_item in select value from jsonb_array_elements(p_input->'items') loop
    if jsonb_typeof(v_item)<>'object' or length(btrim(coalesce(v_item->>'label',''))) not between 1 and 160 or coalesce(v_item->>'quantityMilli','') !~ '^[1-9][0-9]{0,11}$'
       or length(btrim(coalesce(v_item->>'unit',''))) not between 1 and 30 then
      raise exception using errcode='22023',message='invalid item',hint='supply_items'; end if;
    v_n:=v_n+1;
    -- « Ciment, Fer et Briques » : le nom de l'article, sans sa précision après la virgule.
    v_name:=coalesce(nullif(btrim(split_part(v_item->>'label',',',1)),''),btrim(v_item->>'label'));
    v_title:=case when v_n=1 then v_name when v_n<=3 then v_title||case when v_n=jsonb_array_length(p_input->'items') then ' et ' else ', ' end||v_name else v_title end;
  end loop;
  if v_n>3 then v_title:=left(v_title,140)||' et '||(v_n-3)||case when v_n=4 then ' autre' else ' autres' end; end if;
  insert into dao_private.supply_requests(project_id,buyer_id,buyer_role,lot_id,kind,title,governorate_id,place,needed_on,rent_from,rent_to,note)
    values(v_project,me,v_role,v_lot,p_input->>'kind',left(v_title,160),r.governorate_id,btrim(p_input->>'place'),r.needed_on,r.rent_from,r.rent_to,nullif(btrim(p_input->>'note'),''))
    returning * into r;
  insert into dao_private.supply_items(request_id,position,label,quantity_milli,unit)
    select r.id,ordinality,btrim(value->>'label'),(value->>'quantityMilli')::bigint,btrim(value->>'unit') from jsonb_array_elements(p_input->'items') with ordinality;
  foreach v_supplier in array coalesce(v_suppliers,'{}') loop
    if not exists(select 1 from jsonb_array_elements(public.supply_suppliers_v1(v_project,r.kind,r.governorate_id)) s where s->>'id'=v_supplier::text) then
      raise exception using errcode='22023',message='supplier unavailable',hint='supply_supplier'; end if;
    perform dao_private.supply_invite(r,v_supplier);
  end loop;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(me,'supply_requested','project',v_project,jsonb_build_object('supply_request_id',r.id));
  return r.id;
end; $$;

-- Inviter son fournisseur habituel : par e-mail, ou par un lien à envoyer soi-même. Le lien n'est rendu qu'une fois.
create function public.supply_invite_v1(p_request_id uuid,p_email text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r dao_private.supply_requests; v_email text:=nullif(lower(btrim(coalesce(p_email,''))),''); v_to uuid; v_id uuid; v_token text;
begin
  r:=dao_private.supply_mine(p_request_id);
  if r.closed_at is not null then raise exception using errcode='23514',message='request is closed',hint='supply_closed'; end if;
  if not public.supplier_open_v1() then raise exception using errcode='42501',message='suppliers are closed',hint='supplier_closed'; end if;
  if v_email is not null and (v_email !~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$' or length(v_email)>320) then
    raise exception using errcode='22023',message='invalid e-mail',hint='supply_email'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':supply-invite',0));
  if (select count(*) from dao_private.supply_invitations i join dao_private.supply_requests q on q.id=i.request_id
      where q.buyer_id=auth.uid() and (i.email is not null or i.token_hash is not null) and i.created_at>now()-interval '1 day')>=20
     or (select count(*) from dao_private.supply_invitations where request_id=r.id)>=20 then
    raise exception using errcode='23514',message='invitation limit reached',hint='supply_limit'; end if;
  if v_email is null then
    v_token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
    insert into dao_private.supply_invitations(request_id,token_hash) values(r.id,encode(sha256(convert_to(v_token,'UTF8')),'hex')) returning id into v_id;
    return jsonb_build_object('state','link','token',v_token);
  end if;
  select u.id into v_to from auth.users u join dao_private.supplier_profiles s on s.user_id=u.id where lower(u.email)=v_email and u.email_confirmed_at is not null and dao_private.account_active(u.id) limit 1;
  if v_to is not null then perform dao_private.supply_invite(r,v_to); return jsonb_build_object('state','sent'); end if;
  if v_email=(select lower(email) from auth.users where id=auth.uid()) then raise exception using errcode='22023',message='cannot ask yourself',hint='supply_self'; end if;
  insert into dao_private.supply_invitations(request_id,email) values(r.id,v_email) on conflict do nothing returning id into v_id;
  if v_id is null then raise exception using errcode='23514',message='already invited',hint='supply_invited'; end if;
  return jsonb_build_object('state','waiting','invitationId',v_id,'email',v_email,'title',r.title,
    'inviterName',coalesce(case when r.buyer_role='contractor' then (select business_name from public.contractor_profiles where user_id=r.buyer_id) end,(select display_name from public.profiles where user_id=r.buyer_id)));
end; $$;

-- À l'ouverture de son espace, le magasin retrouve les demandes envoyées à son adresse confirmée, et celle du lien reçu.
create function public.supply_claim_v1(p_token text default null) returns integer
language plpgsql security definer set search_path='' as $$
declare me uuid:=dao_private.require_supplier(); v_email text; i dao_private.supply_invitations; r dao_private.supply_requests; n integer:=0;
begin
  select lower(email) into v_email from auth.users where id=me and email_confirmed_at is not null;
  for i in select * from dao_private.supply_invitations x where x.supplier_id is null and x.claimed_at is null and x.expires_at>now()
      and (x.email=v_email or (length(p_token) between 20 and 100 and x.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex'))) order by x.created_at for update loop
    select * into r from dao_private.supply_requests where id=i.request_id;
    if r.buyer_id=me then continue; end if;
    if exists(select 1 from dao_private.supply_invitations where request_id=r.id and supplier_id=me) then
      update dao_private.supply_invitations set claimed_at=now() where id=i.id; continue; end if;
    update dao_private.supply_invitations set supplier_id=me,claimed_at=now() where id=i.id;
    perform dao_private.supply_notify(me,'contractor','supply_sale_request',r.project_id,r.id,i.id); n:=n+1;
  end loop;
  return n;
end; $$;

-- Le magasin répond : ses prix tels qu'il les écrit, et le total livré toutes taxes comprises calculé ici.
create function public.supply_quote_v1(p_input jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare me uuid:=dao_private.require_supplier(); r dao_private.supply_requests; q dao_private.supply_quotes; v_line jsonb; v_item uuid; v_price bigint; v_sum numeric:=0; v_priced integer:=0; v_items integer; v_lines jsonb:='{}';
begin
  begin
    select * into r from dao_private.supply_requests where id=(p_input->>'requestId')::uuid for update;
    q.depot_id:=(p_input->>'depotId')::uuid; q.delivered_on:=(p_input->>'deliveredOn')::date; q.valid_until:=(p_input->>'validUntil')::date; q.rent_from:=(p_input->>'from')::date; q.rent_to:=(p_input->>'to')::date;
    q.vat_bps:=coalesce((p_input->>'vatBps')::integer,0); q.transport_millimes:=coalesce((p_input->>'transportMillimes')::bigint,0);
    q.deposit_millimes:=coalesce((p_input->>'depositMillimes')::bigint,0); q.day_millimes:=(p_input->>'dayMillimes')::bigint;
  exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
    raise exception using errcode='22023',message='invalid quote',hint='supply_price'; end;
  if r.id is null or not exists(select 1 from dao_private.supply_invitations where request_id=r.id and supplier_id=me) then
    raise exception using errcode='42501',message='request unavailable'; end if;
  if r.closed_at is not null or exists(select 1 from dao_private.supply_orders o join dao_private.supply_quotes x on x.id=o.quote_id where x.request_id=r.id and x.supplier_id=me) then
    raise exception using errcode='23514',message='request is closed',hint='supply_closed'; end if;
  if p_input->'decline'='true'::jsonb then
    update dao_private.supply_quotes set state='replaced' where request_id=r.id and supplier_id=me and state<>'replaced';
    insert into dao_private.supply_quotes(request_id,supplier_id,state) values(r.id,me,'declined') returning id into q.id;
  else
    if q.valid_until is null or q.valid_until<dao_private.supply_today() or q.valid_until>dao_private.supply_today()+365 then
      raise exception using errcode='22023',message='invalid validity',hint='supply_validity'; end if;
    if q.vat_bps not between 0 and 3000 or q.transport_millimes not between 0 and 100000000000000 or q.deposit_millimes not between 0 and 100000000000000 then
      raise exception using errcode='22023',message='invalid quote',hint='supply_price'; end if;
    if q.depot_id is not null and not exists(select 1 from dao_private.supplier_depots where id=q.depot_id and user_id=me and closed_at is null) then
      raise exception using errcode='42501',message='depot unavailable'; end if;
    select count(*) into v_items from dao_private.supply_items where request_id=r.id;
    if r.kind='rent' then
      q.delivered_on:=null; q.rent_from:=coalesce(q.rent_from,r.rent_from); q.rent_to:=coalesce(q.rent_to,r.rent_to);
      if q.rent_to<q.rent_from or q.rent_from<dao_private.supply_today() or q.rent_to>q.rent_from+1095 then raise exception using errcode='22023',message='invalid dates',hint='supply_dates'; end if;
      if q.day_millimes is null or q.day_millimes not between 1 and 100000000000000 then raise exception using errcode='22023',message='price required',hint='supply_price'; end if;
      v_priced:=v_items;
    else
      q.rent_from:=null; q.rent_to:=null; q.day_millimes:=null; q.deposit_millimes:=0;
      if q.delivered_on is null or q.delivered_on<dao_private.supply_today() then raise exception using errcode='22023',message='delivery date required',hint='supply_dates'; end if;
    end if;
    update dao_private.supply_quotes set state='replaced' where request_id=r.id and supplier_id=me and state<>'replaced';
    if r.kind='rent' then
      -- Prix par jour pour l'ensemble du matériel demandé.
      v_price:=q.day_millimes*(q.rent_to-q.rent_from+1);
      v_sum:=round(v_price*(10000+q.vat_bps)/10000.0);
    else
      if coalesce(jsonb_typeof(p_input->'lines'),'')<>'array' then raise exception using errcode='22023',message='price required',hint='supply_price'; end if;
      for v_line in select value from jsonb_array_elements(p_input->'lines') loop
        if coalesce(v_line->>'priceMillimes','')='' then continue; end if;
        if v_line->>'priceMillimes' !~ '^[1-9][0-9]{0,13}$' or coalesce(v_line->>'itemId','') !~ '^[0-9a-f-]{36}$' then raise exception using errcode='22023',message='invalid price',hint='supply_price'; end if;
        v_item:=(v_line->>'itemId')::uuid; v_price:=(v_line->>'priceMillimes')::bigint;
        if not exists(select 1 from dao_private.supply_items where id=v_item and request_id=r.id) or v_lines ? v_item::text then
          raise exception using errcode='22023',message='invalid item',hint='supply_price'; end if;
        v_lines:=v_lines||jsonb_build_object(v_item::text,v_price);
        v_sum:=v_sum+round(v_price*(10000+q.vat_bps)/10000.0);
        v_priced:=v_priced+1;
      end loop;
      if v_priced=0 then raise exception using errcode='22023',message='price required',hint='supply_price'; end if;
    end if;
    v_sum:=v_sum+round(q.transport_millimes*(10000+q.vat_bps)/10000.0);
    if v_sum>100000000000000 then raise exception using errcode='22023',message='invalid price',hint='supply_price'; end if;
    insert into dao_private.supply_quotes(request_id,supplier_id,depot_id,vat_bps,transport_millimes,deposit_millimes,day_millimes,total_millimes,complete,delivered_on,rent_from,rent_to,valid_until)
      values(r.id,me,q.depot_id,q.vat_bps,q.transport_millimes,q.deposit_millimes,q.day_millimes,v_sum,v_priced=v_items,q.delivered_on,q.rent_from,q.rent_to,q.valid_until) returning id into q.id;
    insert into dao_private.supply_quote_lines(quote_id,item_id,price_millimes,amount_millimes) select q.id,l.key::uuid,l.value::bigint,round(l.value::bigint*(10000+q.vat_bps)/10000.0) from jsonb_each_text(v_lines) l;
  end if;
  update dao_private.supply_requests set kept_quote_id=null where id=r.id and kept_quote_id in (select id from dao_private.supply_quotes where request_id=r.id and supplier_id=me and state='replaced');
  perform dao_private.supply_notify(r.buyer_id,r.buyer_role,'supply_buy_quote',r.project_id,r.id,q.id);
  return q.id;
end; $$;

-- Garder un prix ne commande rien ; fermer une demande n'efface rien.
create function public.supply_keep_v1(p_request_id uuid,p_quote_id uuid default null,p_close boolean default false) returns void
language plpgsql security definer set search_path='' as $$
declare r dao_private.supply_requests;
begin
  r:=dao_private.supply_mine(p_request_id);
  if p_close then update dao_private.supply_requests set closed_at=coalesce(closed_at,now()) where id=r.id; return; end if;
  if r.closed_at is not null then raise exception using errcode='23514',message='request is closed',hint='supply_closed'; end if;
  if p_quote_id is not null and not exists(select 1 from dao_private.supply_quotes where id=p_quote_id and request_id=r.id and state='sent') then
    raise exception using errcode='23514',message='this price changed',hint='supply_changed'; end if;
  update dao_private.supply_requests set kept_quote_id=p_quote_id where id=r.id;
end; $$;

-- Commander au prix affiché, tant qu'il est valable. L'Artisan ne commande que pour un lot qui lui est attribué.
create function public.supply_order_v1(p_quote_id uuid,p_address text) returns uuid
language plpgsql security definer set search_path='' as $$
declare r dao_private.supply_requests; q dao_private.supply_quotes; v_id uuid;
begin
  select request_id into v_id from dao_private.supply_quotes where id=p_quote_id;
  r:=dao_private.supply_mine(v_id); v_id:=null;
  select * into q from dao_private.supply_quotes where id=p_quote_id for update;
  select id into v_id from dao_private.supply_orders where quote_id=q.id;
  if v_id is not null then return v_id; end if;
  if r.closed_at is not null then raise exception using errcode='23514',message='request is closed',hint='supply_closed'; end if;
  if dao_private.supply_role(r.project_id) is distinct from r.buyer_role then raise exception using errcode='42501',message='project access required'; end if;
  if r.buyer_role='contractor' and not exists(select 1 from dao_private.supply_lots(r.project_id) l where l.lot_id=r.lot_id and l.awarded) then
    raise exception using errcode='23514',message='the lot is not awarded to you',hint='supply_award'; end if;
  if q.state<>'sent' then raise exception using errcode='23514',message='this price changed',hint='supply_changed'; end if;
  if q.valid_until<dao_private.supply_today() then raise exception using errcode='23514',message='this price expired',hint='supply_expired'; end if;
  if not dao_private.account_active(q.supplier_id) then raise exception using errcode='23514',message='supplier unavailable',hint='supply_supplier'; end if;
  if length(btrim(coalesce(p_address,''))) not between 3 and 300 then raise exception using errcode='22023',message='address required',hint='supply_address'; end if;
  insert into dao_private.supply_orders(request_id,quote_id,project_id,buyer_id,buyer_role,supplier_id,kind,address,total_millimes)
    values(r.id,q.id,r.project_id,r.buyer_id,r.buyer_role,q.supplier_id,r.kind,btrim(p_address),q.total_millimes) returning id into v_id;
  insert into dao_private.supply_order_lines(order_id,item_id,quantity_milli,amount_millimes)
    select v_id,l.item_id,i.quantity_milli,l.amount_millimes from dao_private.supply_quote_lines l join dao_private.supply_items i on i.id=l.item_id where l.quote_id=q.id;
  update dao_private.supply_requests set kept_quote_id=q.id where id=r.id;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata) values(auth.uid(),'supply_ordered','project',r.project_id,jsonb_build_object('supply_order_id',v_id));
  perform dao_private.supply_notify(q.supplier_id,'contractor','supply_sale_order',r.project_id,v_id,v_id);
  return v_id;
end; $$;

-- Ce qui reste à livrer = commandé, moins annulé, moins livré et accepté.
create function dao_private.supply_progress(p_order_id uuid) returns table(item_id uuid,quantity_milli bigint,cancelled_milli bigint,delivered_milli bigint,refused_milli bigint,left_milli bigint)
language sql stable security definer set search_path='' as $$
  select l.item_id,l.quantity_milli,l.cancelled_milli,coalesce(d.got,0),coalesce(d.bad,0),l.quantity_milli-l.cancelled_milli-coalesce(d.got,0)+coalesce(d.bad,0)
  from dao_private.supply_order_lines l left join lateral (select sum(x.delivered_milli)::bigint got,sum(x.refused_milli)::bigint bad
    from dao_private.supply_delivery_lines x join dao_private.supply_deliveries v on v.id=x.delivery_id where v.order_id=l.order_id and x.item_id=l.item_id) d on true
  where l.order_id=p_order_id;
$$;

create function public.supply_delivery_v1(p_order_id uuid,p_delivered_on date,p_lines jsonb,p_key text) returns uuid
language plpgsql security definer set search_path='' as $$
declare o dao_private.supply_orders; v_id uuid; v_line jsonb; p record; v_got bigint; v_bad bigint; n integer:=0;
begin
  o:=dao_private.supply_order_for(p_order_id,'buyer');
  if coalesce(p_key,'') !~ '^[A-Za-z0-9._:-]{8,100}$' then raise exception using errcode='22023',message='invalid key'; end if;
  select id into v_id from dao_private.supply_deliveries where order_id=o.id and idempotency_key=p_key;
  if v_id is not null then return v_id; end if;
  if o.kind<>'sale' or o.cancelled_at is not null then raise exception using errcode='23514',message='order is closed',hint='supply_closed'; end if;
  if p_delivered_on is null or p_delivered_on>dao_private.supply_today() or p_delivered_on<(o.created_at at time zone 'Africa/Tunis')::date then
    raise exception using errcode='22023',message='invalid date',hint='supply_past'; end if;
  if coalesce(jsonb_typeof(p_lines),'')<>'array' then raise exception using errcode='22023',message='quantities required',hint='supply_quantity'; end if;
  insert into dao_private.supply_deliveries(order_id,delivered_on,idempotency_key) values(o.id,p_delivered_on,p_key) returning id into v_id;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    if coalesce(v_line->>'deliveredMilli','') !~ '^[0-9]{1,12}$' or coalesce(v_line->>'refusedMilli','0') !~ '^[0-9]{1,12}$' or coalesce(v_line->>'itemId','') !~ '^[0-9a-f-]{36}$' then
      raise exception using errcode='22023',message='invalid quantity',hint='supply_quantity'; end if;
    v_got:=(v_line->>'deliveredMilli')::bigint; v_bad:=coalesce(v_line->>'refusedMilli','0')::bigint;
    if v_got=0 and v_bad=0 then continue; end if;
    select * into p from dao_private.supply_progress(o.id) x where x.item_id=(v_line->>'itemId')::uuid;
    if p.item_id is null or v_bad>v_got or v_got-v_bad>p.left_milli then raise exception using errcode='22023',message='more than ordered',hint='supply_quantity'; end if;
    insert into dao_private.supply_delivery_lines(delivery_id,item_id,delivered_milli,refused_milli) values(v_id,p.item_id,v_got,v_bad); n:=n+1;
  end loop;
  if n=0 then raise exception using errcode='22023',message='quantities required',hint='supply_quantity'; end if;
  perform dao_private.supply_notify(o.supplier_id,'contractor','supply_sale_delivery',o.project_id,o.id,v_id);
  return v_id;
exception when unique_violation then raise exception using errcode='22023',message='item given twice',hint='supply_quantity';
end; $$;

create function public.supply_issue_v1(p_order_id uuid,p_side text,p_kind text,p_note text) returns uuid
language plpgsql security definer set search_path='' as $$
declare o dao_private.supply_orders; v_id uuid; v_note text:=nullif(btrim(coalesce(p_note,'')),'');
begin
  if coalesce(p_side,'') not in ('buyer','supplier') then raise exception using errcode='22023',message='invalid side'; end if;
  o:=dao_private.supply_order_for(p_order_id,p_side);
  if coalesce(p_kind,'') not in ('missing','damaged','price','cancel') or (p_side='supplier' and p_kind not in ('price','cancel')) then raise exception using errcode='22023',message='invalid issue',hint='supply_issue'; end if;
  if length(v_note)>500 or (v_note is null and p_kind<>'cancel') then raise exception using errcode='22023',message='explanation required',hint='supply_note'; end if;
  if o.cancelled_at is not null then raise exception using errcode='23514',message='order is closed',hint='supply_closed'; end if;
  if p_kind='cancel' and (exists(select 1 from dao_private.supply_issues where order_id=o.id and kind='cancel' and state='open')
     or (o.kind='sale' and not exists(select 1 from dao_private.supply_progress(o.id) where left_milli>0))) then
    raise exception using errcode='23514',message='nothing left to cancel',hint='supply_nothing'; end if;
  if (select count(*) from dao_private.supply_issues where order_id=o.id and state='open')>=10 then raise exception using errcode='23514',message='too many open issues',hint='supply_limit'; end if;
  insert into dao_private.supply_issues(order_id,opened_by,kind,note) values(o.id,p_side,p_kind,v_note) returning id into v_id;
  if p_side='buyer' then perform dao_private.supply_notify(o.supplier_id,'contractor','supply_sale_issue',o.project_id,o.id,v_id);
  else perform dao_private.supply_notify(o.buyer_id,o.buyer_role,'supply_buy_issue',o.project_id,o.id,v_id); end if;
  return v_id;
end; $$;

-- L'autre partie répond. Une annulation acceptée ne retire que ce qui n'est pas livré ; le total est recalculé sans rien inventer.
create function public.supply_issue_answer_v1(p_issue_id uuid,p_action text,p_answer text default null) returns void
language plpgsql security definer set search_path='' as $$
declare s dao_private.supply_issues; o dao_private.supply_orders; v_order uuid; v_opener text; v_answer text:=nullif(btrim(coalesce(p_answer,'')),''); v_total numeric; v_transport bigint; v_received boolean;
begin
  select order_id,opened_by into v_order,v_opener from dao_private.supply_issues where id=p_issue_id;
  o:=dao_private.supply_order_for(v_order,case when p_action='close' then v_opener when v_opener='buyer' then 'supplier' else 'buyer' end);
  select * into s from dao_private.supply_issues where id=p_issue_id for update;
  if length(v_answer)>500 then raise exception using errcode='22023',message='answer too long',hint='supply_note'; end if;
  if p_action='close' then
    if s.state in ('accepted','refused') and s.kind='cancel' then return; end if;
    update dao_private.supply_issues set state='closed' where id=s.id; return;
  end if;
  if s.state<>'open' then raise exception using errcode='23514',message='already answered',hint='supply_closed'; end if;
  if s.kind='cancel' then
    if coalesce(p_action,'') not in ('accept','refuse') then raise exception using errcode='22023',message='invalid action'; end if;
    if p_action='accept' then
      if o.kind='sale' then
        update dao_private.supply_order_lines l set cancelled_milli=l.cancelled_milli+x.left_milli from dao_private.supply_progress(o.id) x where l.order_id=o.id and l.item_id=x.item_id and x.left_milli>0;
        v_received:=exists(select 1 from dao_private.supply_order_lines where order_id=o.id and cancelled_milli<quantity_milli);
        select round(transport_millimes*(10000+vat_bps)/10000.0) into v_transport from dao_private.supply_quotes where id=o.quote_id;
        select coalesce(sum(round(amount_millimes::numeric*(quantity_milli-cancelled_milli)/quantity_milli)),0) into v_total from dao_private.supply_order_lines where order_id=o.id;
        update dao_private.supply_orders set total_millimes=case when v_received then v_total+v_transport else 0 end,cancelled_at=case when v_received then null else now() end where id=o.id;
      else update dao_private.supply_orders set total_millimes=0,cancelled_at=now() where id=o.id; end if;
    end if;
    update dao_private.supply_issues set state=case p_action when 'accept' then 'accepted' else 'refused' end,answer=v_answer,answered_at=now() where id=s.id;
  else
    if p_action is distinct from 'answer' or v_answer is null then raise exception using errcode='22023',message='answer required',hint='supply_note'; end if;
    update dao_private.supply_issues set state='answered',answer=v_answer,answered_at=now() where id=s.id;
  end if;
  if s.opened_by='buyer' then perform dao_private.supply_notify(o.buyer_id,o.buyer_role,'supply_buy_answer',o.project_id,o.id,s.id);
  else perform dao_private.supply_notify(o.supplier_id,'contractor','supply_sale_answer',o.project_id,o.id,s.id); end if;
end; $$;

create function public.supply_payment_v1(p_order_id uuid,p_amount_millimes bigint,p_paid_on date,p_method text,p_key text) returns uuid
language plpgsql security definer set search_path='' as $$
declare o dao_private.supply_orders; v_id uuid;
begin
  o:=dao_private.supply_order_for(p_order_id,'buyer');
  select id into v_id from dao_private.supply_payments where order_id=o.id and idempotency_key=p_key;
  if v_id is not null then return v_id; end if;
  if p_amount_millimes is null or p_amount_millimes not between 1 and 100000000000000 or coalesce(p_method,'') not in ('cash','transfer','cheque','other') or coalesce(p_key,'') !~ '^[A-Za-z0-9._:-]{8,100}$' then
    raise exception using errcode='22023',message='invalid payment',hint='supply_amount'; end if;
  if p_paid_on is null or p_paid_on>dao_private.supply_today() or p_paid_on<date '2020-01-01' then raise exception using errcode='22023',message='invalid date',hint='supply_past'; end if;
  if (select coalesce(sum(amount_millimes),0) from dao_private.supply_payments where order_id=o.id and state<>'withdrawn')+p_amount_millimes>o.total_millimes then
    raise exception using errcode='23514',message='more than what is due',hint='supply_over'; end if;
  insert into dao_private.supply_payments(order_id,amount_millimes,paid_on,method,idempotency_key) values(o.id,p_amount_millimes,p_paid_on,p_method,p_key) returning id into v_id;
  perform dao_private.supply_notify(o.supplier_id,'contractor','supply_sale_payment',o.project_id,o.id,v_id);
  return v_id;
end; $$;
create function public.supply_payment_answer_v1(p_payment_id uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
declare o dao_private.supply_orders; v dao_private.supply_payments; v_order uuid; v_to text:=case p_action when 'confirm' then 'confirmed' when 'dispute' then 'disputed' when 'withdraw' then 'withdrawn' end;
begin
  if v_to is null then raise exception using errcode='22023',message='invalid action'; end if;
  select order_id into v_order from dao_private.supply_payments where id=p_payment_id;
  o:=dao_private.supply_order_for(v_order,case when p_action='withdraw' then 'buyer' else 'supplier' end);
  select * into v from dao_private.supply_payments where id=p_payment_id for update;
  if v.state=v_to then return; end if;
  if v.state not in ('declared','disputed') then raise exception using errcode='23514',message='payment is closed',hint='supply_closed'; end if;
  update dao_private.supply_payments set state=v_to,answered_at=now() where id=v.id;
  if p_action='dispute' then perform dao_private.supply_notify(o.buyer_id,o.buyer_role,'supply_buy_payment',o.project_id,o.id,v.id); end if;
end; $$;

create function dao_private.supply_quote_json(q dao_private.supply_quotes) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',q.id,'state',q.state,'createdAt',q.created_at,'supplier',s.business_name,'depotId',q.depot_id,'depot',d.name,'vatBps',q.vat_bps,
    'transportMillimes',q.transport_millimes::text,'transportTtcMillimes',round(q.transport_millimes*(10000+q.vat_bps)/10000.0)::bigint::text,'depositMillimes',q.deposit_millimes::text,'dayMillimes',q.day_millimes::text,
    'totalMillimes',q.total_millimes::text,'complete',q.complete,'deliveredOn',q.delivered_on,'from',q.rent_from,'to',q.rent_to,'validUntil',q.valid_until,'expired',q.valid_until<dao_private.supply_today(),
    'lines',coalesce((select jsonb_object_agg(l.item_id,jsonb_build_object('priceMillimes',l.price_millimes::text,'amountMillimes',l.amount_millimes::text)) from dao_private.supply_quote_lines l where l.quote_id=q.id),'{}'::jsonb))
  from dao_private.supplier_profiles s left join dao_private.supplier_depots d on d.id=q.depot_id where s.user_id=q.supplier_id;
$$;
create function dao_private.supply_request_json(r dao_private.supply_requests) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',r.id,'kind',r.kind,'title',r.title,'place',r.place,'neededOn',r.needed_on,'from',r.rent_from,'to',r.rent_to,'note',r.note,'createdAt',r.created_at,'closed',r.closed_at is not null,
    'items',(select jsonb_agg(jsonb_build_object('id',i.id,'label',i.label,'quantityMilli',i.quantity_milli::text,'unit',i.unit) order by i.position) from dao_private.supply_items i where i.request_id=r.id));
$$;
create function dao_private.supply_order_json(o dao_private.supply_orders) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',o.id,'requestId',o.request_id,'kind',o.kind,'createdAt',o.created_at,'address',o.address,'totalMillimes',o.total_millimes::text,'cancelled',o.cancelled_at is not null,
    'lines',coalesce((select jsonb_agg(jsonb_build_object('itemId',i.id,'label',i.label,'unit',i.unit,'quantityMilli',p.quantity_milli::text,'cancelledMilli',p.cancelled_milli::text,
        'deliveredMilli',p.delivered_milli::text,'refusedMilli',p.refused_milli::text,'leftMilli',p.left_milli::text) order by i.position)
      from dao_private.supply_progress(o.id) p join dao_private.supply_items i on i.id=p.item_id),'[]'::jsonb),
    'deliveries',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'on',d.delivered_on) order by d.delivered_on desc,d.created_at desc) from dao_private.supply_deliveries d where d.order_id=o.id),'[]'::jsonb),
    'issues',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'openedBy',s.opened_by,'kind',s.kind,'note',s.note,'state',s.state,'answer',s.answer,'createdAt',s.created_at) order by s.created_at desc) from dao_private.supply_issues s where s.order_id=o.id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'amountMillimes',p.amount_millimes::text,'paidOn',p.paid_on,'method',p.method,'state',p.state) order by p.paid_on desc,p.seq desc) from dao_private.supply_payments p where p.order_id=o.id and p.state<>'withdrawn'),'[]'::jsonb));
$$;
create function dao_private.supply_phone(p_user uuid) returns text
language sql stable security definer set search_path='' as $$ select phone_e164 from public.profile_contacts where user_id=p_user; $$;

-- Lecture du demandeur, chantier par chantier. Elle reste ouverte sur ses propres demandes même si le lot ne lui est pas attribué.
create function public.supply_buyer_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_role text:=dao_private.supply_role(p_project_id); v_open boolean:=public.supplier_open_v1();
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) or (v_role is null and not exists(select 1 from dao_private.supply_requests where project_id=p_project_id and buyer_id=auth.uid())) then
    raise exception using errcode='42501',message='project access required'; end if;
  return (select jsonb_build_object('projectId',p_project_id,'role',v_role,'canAsk',v_open and v_role is not null,'site',v.title,
      'governorateId',v.governorate_id,'place',concat_ws(', ',(select name_fr from public.delegations where id=v.delegation_id),(select name_fr from public.governorates where id=v.governorate_id)),
      'lots',case when v_role='contractor' then coalesce((select jsonb_agg(jsonb_build_object('id',l.lot_id,'title',l.title,'awarded',l.awarded) order by l.title,l.lot_id) from dao_private.supply_lots(p_project_id) l),'[]'::jsonb) else '[]'::jsonb end,
      'requests',coalesce((select jsonb_agg(dao_private.supply_request_json(r)||jsonb_build_object('lotId',r.lot_id,'role',r.buyer_role,'keptQuoteId',r.kept_quote_id,
          'asked',(select count(*) from dao_private.supply_invitations i where i.request_id=r.id and (i.supplier_id is not null or i.expires_at>now() and i.claimed_at is null)),
          'quotes',coalesce((select jsonb_agg(dao_private.supply_quote_json(q) order by (q.state='sent') desc,q.complete desc,q.total_millimes,q.seq) from dao_private.supply_quotes q where q.request_id=r.id and q.state<>'replaced'),'[]'::jsonb),
          'orders',coalesce((select jsonb_agg(dao_private.supply_order_json(o)||jsonb_build_object('quoteId',o.quote_id,'supplier',(select business_name from dao_private.supplier_profiles where user_id=o.supplier_id),
              'phone',dao_private.supply_phone(o.supplier_id)) order by o.created_at desc) from dao_private.supply_orders o where o.request_id=r.id),'[]'::jsonb)) order by r.created_at desc,r.id)
        from dao_private.supply_requests r where r.project_id=p_project_id and r.buyer_id=auth.uid()),'[]'::jsonb))
    from (select coalesce(case when v_role='client' or exists(select 1 from dao_private.supply_lots(p_project_id) l where l.awarded) then null else
          (select p.safe_title from public.publications p where p.project_id=p_project_id and p.status='published' and dao_private.publication(p.id) order by p.published_at desc limit 1) end,
        case when v_role is not null then x.title end) title,x.governorate_id,x.delegation_id
      from public.project_versions x where x.project_id=p_project_id order by x.version_no desc limit 1) v);
end; $$;

-- Lecture du magasin : la demande sans nom ni adresse ; le nom, l'adresse et le téléphone n'arrivent qu'avec sa commande.
create function public.supply_supplier_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare me uuid:=dao_private.require_supplier();
begin
  return coalesce((select jsonb_agg(dao_private.supply_request_json(r)||jsonb_build_object(
      'buyer',r.buyer_role,'trade',case when r.buyer_role='contractor' then (select t.name_fr from public.project_request_versions v join public.trades t on t.id=v.trade_id where v.request_id=r.lot_id order by v.version_no desc limit 1) end,
      'preparing',r.buyer_role='contractor' and not exists(select 1 from public.award_items ai join public.contractor_profiles cp on cp.id=ai.contractor_id where ai.request_id=r.lot_id and cp.user_id=r.buyer_id and dao_private.lot_award_active(ai.id)),
      'quote',(select dao_private.supply_quote_json(q) from dao_private.supply_quotes q where q.request_id=r.id and q.supplier_id=me and q.state<>'replaced'),
      'order',(select dao_private.supply_order_json(o)||jsonb_build_object('quoteId',o.quote_id,'phone',dao_private.supply_phone(o.buyer_id),
          'buyerName',coalesce(case when o.buyer_role='contractor' then (select business_name from public.contractor_profiles where user_id=o.buyer_id) end,(select display_name from public.profiles where user_id=o.buyer_id)))
        from dao_private.supply_orders o where o.request_id=r.id and o.supplier_id=me order by o.created_at desc limit 1)) order by r.created_at desc,r.id)
    from (select x.* from dao_private.supply_requests x join dao_private.supply_invitations i on i.request_id=x.id and i.supplier_id=me order by x.created_at desc limit 300) r),'[]'::jsonb);
end; $$;

select pg_temp.patch('dao_private.notification_source(text,jsonb)','when p_kind=''decision_expected'' then ''decision_id''','when p_kind like ''supply\_%'' then ''supply_id''
    when p_kind=''decision_expected'' then ''decision_id''');
select pg_temp.patch('dao_private.notification_visible(public.notifications)','  elsif n.kind like ''technical\_control\_%'' then',
$b$  elsif n.kind='supply_sale_request' then
    return workspace='contractor' and exists(select 1 from dao_private.supply_invitations i where i.request_id=dao_private.notification_uuid(n.payload->>'supply_id') and i.supplier_id=auth.uid());
  elsif n.kind like 'supply\_sale\_%' then
    return workspace='contractor' and exists(select 1 from dao_private.supply_orders o where o.id=dao_private.notification_uuid(n.payload->>'supply_id') and o.project_id=pid and o.supplier_id=auth.uid());
  elsif n.kind='supply_buy_quote' then
    return exists(select 1 from dao_private.supply_requests r where r.id=dao_private.notification_uuid(n.payload->>'supply_id') and r.project_id=pid and r.buyer_id=auth.uid() and r.buyer_role=workspace);
  elsif n.kind like 'supply\_buy\_%' then
    return exists(select 1 from dao_private.supply_orders o where o.id=dao_private.notification_uuid(n.payload->>'supply_id') and o.project_id=pid and o.buyer_id=auth.uid() and o.buyer_role=workspace);
  elsif n.kind like 'technical\_control\_%' then$b$);

-- Choix d'alertes (#1027) : demandes et prix avec les offres, paiements avec l'argent, le reste avec le suivi du chantier.
select pg_temp.patch('dao_private.push_family(text)','when p_kind like ''bid\_%''','when p_kind in (''supply_sale_payment'',''supply_buy_payment'') then ''argent''
    when p_kind in (''supply_sale_request'',''supply_buy_quote'') or p_kind like ''bid\_%''');

do $$
declare f record;
begin
  for f in select p.oid::regprocedure name,n.nspname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where p.proname like 'supply\_%' and n.nspname in ('public','dao_private') loop
    execute format('revoke all on function %s from public,anon,authenticated',f.name);
    if f.nspname='public' then execute format('grant execute on function %s to authenticated,service_role',f.name); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
