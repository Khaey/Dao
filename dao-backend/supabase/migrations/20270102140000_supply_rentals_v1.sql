-- #1088, étape 4 — Suivre une location : reçu, prolongé, rendu, caution rendue. L'état du matériel est noté par une partie, confirmé par l'autre.
-- Purement déclaratif : aucun retard, dégât ou retenue de caution n'est calculé ni décidé par D.A.O. ; aucun argent ne bouge.
begin;

create or replace function pg_temp.patch(p_function regprocedure,p_from text,p_to text) returns void language plpgsql as $$
declare v_def text:=pg_get_functiondef(p_function);
begin
  if (length(v_def)-length(replace(v_def,p_from,'')))/length(p_from)<>1 then
    raise exception '%: anchor not found exactly once: %',p_function,p_from; end if;
  execute replace(v_def,p_from,p_to);
end $$;

-- Une ligne par note. Contestée, elle est remplacée par une nouvelle ; confirmée, elle ne bouge plus.
create table dao_private.supply_rental_steps (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_id uuid not null references dao_private.supply_orders,
  step text not null check(step in ('received','returned','deposit')),
  noted_by text not null check(noted_by in ('buyer','supplier')),
  noted_on date not null,
  note text check(length(btrim(note)) between 1 and 500),
  amount_millimes bigint check(amount_millimes between 0 and 100000000000000),
  state text not null default 'noted' check(state in ('noted','confirmed','disputed','replaced')),
  answer text check(length(btrim(answer)) between 1 and 500),
  answered_at timestamptz,
  check((step='deposit')=(amount_millimes is not null)),
  check(step<>'deposit' or noted_by='supplier')
);
create unique index supply_rental_steps_live_idx on dao_private.supply_rental_steps(order_id,step) where state<>'replaced';
create index supply_rental_steps_order_idx on dao_private.supply_rental_steps(order_id);

create table dao_private.supply_extensions (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  order_id uuid not null references dao_private.supply_orders,
  old_end date not null,
  new_end date not null,
  amount_millimes bigint not null check(amount_millimes between 1 and 100000000000000),
  state text not null default 'open' check(state in ('open','accepted','refused','withdrawn')),
  answered_at timestamptz,
  check(new_end>old_end)
);
create unique index supply_extensions_open_idx on dao_private.supply_extensions(order_id) where state='open';
create index supply_extensions_order_idx on dao_private.supply_extensions(order_id);

-- Photos au départ et au retour, réservées aux deux parties : jamais dans les documents du chantier.
create table dao_private.supply_photos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  order_id uuid not null references dao_private.supply_orders,
  step text not null check(step in ('received','returned')),
  sent_by text not null check(sent_by in ('buyer','supplier')),
  actor_id uuid not null references auth.users,
  object_path text not null unique,
  mime_type text not null check(mime_type in ('image/jpeg','image/png','image/webp')),
  size_bytes bigint not null check(size_bytes between 1 and 10485760),
  idempotency_key text not null check(idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  ready_at timestamptz,
  unique(actor_id,idempotency_key)
);
create index supply_photos_order_idx on dao_private.supply_photos(order_id,step);

revoke all on dao_private.supply_rental_steps,dao_private.supply_extensions,dao_private.supply_photos from public,anon,authenticated;
create trigger supply_rental_steps_frozen before update or delete on dao_private.supply_rental_steps for each row execute function dao_private.supply_frozen('state','answer','answered_at');
create trigger supply_extensions_frozen before update or delete on dao_private.supply_extensions for each row execute function dao_private.supply_frozen('state','answered_at');
create trigger supply_photos_frozen before update or delete on dao_private.supply_photos for each row execute function dao_private.supply_frozen('ready_at');

create function dao_private.supply_rental_end(p_order_id uuid) returns date language sql stable security definer set search_path='' as $$
  select coalesce((select max(new_end) from dao_private.supply_extensions where order_id=p_order_id and state='accepted'),
    (select q.rent_to from dao_private.supply_orders o join dao_private.supply_quotes q on q.id=o.quote_id where o.id=p_order_id));
$$;
create function dao_private.supply_step(p_order_id uuid,p_step text) returns dao_private.supply_rental_steps language sql stable security definer set search_path='' as $$
  select s from dao_private.supply_rental_steps s where s.order_id=p_order_id and s.step=p_step and s.state<>'replaced';
$$;
create function dao_private.supply_notify_other(o dao_private.supply_orders,p_side text,p_event uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  if p_side='buyer' then perform dao_private.supply_notify(o.supplier_id,'contractor','supply_sale_rental',o.project_id,o.id,p_event);
  else perform dao_private.supply_notify(o.buyer_id,o.buyer_role,'supply_buy_rental',o.project_id,o.id,p_event); end if;
end; $$;

create function public.supply_rental_v1(p_order_id uuid,p_side text,p_step text,p_on date,p_note text default null,p_amount_millimes bigint default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare o dao_private.supply_orders; s dao_private.supply_rental_steps; v_before dao_private.supply_rental_steps; v_id uuid; v_note text:=nullif(btrim(coalesce(p_note,'')),''); v_deposit bigint;
begin
  if coalesce(p_side,'') not in ('buyer','supplier') or coalesce(p_step,'') not in ('received','returned','deposit') or (p_step='deposit' and p_side<>'supplier') then
    raise exception using errcode='22023',message='invalid step'; end if;
  o:=dao_private.supply_order_for(p_order_id,p_side);
  if o.kind<>'rent' or o.cancelled_at is not null then raise exception using errcode='23514',message='order is closed',hint='supply_closed'; end if;
  if length(v_note)>500 then raise exception using errcode='22023',message='note too long',hint='supply_note'; end if;
  s:=dao_private.supply_step(o.id,p_step);
  if s.id is not null and s.state in ('noted','confirmed') and (s.noted_by,s.noted_on,s.note,s.amount_millimes) is not distinct from (p_side,p_on,v_note,p_amount_millimes) then return s.id; end if;
  if s.state='confirmed' or (s.state='noted' and s.noted_by<>p_side) then raise exception using errcode='23514',message='already noted',hint='supply_noted'; end if;
  -- Une étape ne se réécrit plus quand la suivante est notée.
  if p_step<>'deposit' and (dao_private.supply_step(o.id,case p_step when 'received' then 'returned' else 'deposit' end)).id is not null then
    raise exception using errcode='23514',message='already noted',hint='supply_noted'; end if;
  if p_step<>'received' then
    v_before:=dao_private.supply_step(o.id,case p_step when 'returned' then 'received' else 'returned' end);
    if v_before.id is null then raise exception using errcode='23514',message='previous step missing',hint='supply_step'; end if;
  end if;
  if p_on is null or p_on>dao_private.supply_today() or p_on<coalesce(v_before.noted_on,(o.created_at at time zone 'Africa/Tunis')::date) then
    raise exception using errcode='22023',message='invalid date',hint='supply_past'; end if;
  if p_step='deposit' then
    select deposit_millimes into v_deposit from dao_private.supply_quotes where id=o.quote_id;
    if v_deposit=0 then raise exception using errcode='23514',message='no deposit',hint='supply_step'; end if;
    if p_amount_millimes is null or p_amount_millimes not between 0 and v_deposit then raise exception using errcode='22023',message='invalid amount',hint='supply_deposit'; end if;
    if p_amount_millimes<v_deposit and v_note is null then raise exception using errcode='22023',message='explanation required',hint='supply_note'; end if;
  elsif p_amount_millimes is not null then raise exception using errcode='22023',message='invalid amount'; end if;
  update dao_private.supply_rental_steps set state='replaced' where id=s.id;
  insert into dao_private.supply_rental_steps(order_id,step,noted_by,noted_on,note,amount_millimes) values(o.id,p_step,p_side,p_on,v_note,p_amount_millimes) returning id into v_id;
  -- Matériel rendu : une prolongation encore sans réponse n'a plus d'objet.
  if p_step='returned' then update dao_private.supply_extensions set state='withdrawn',answered_at=now() where order_id=o.id and state='open'; end if;
  perform dao_private.supply_notify_other(o,p_side,v_id);
  return v_id;
end; $$;

-- L'autre partie confirme, ou dit ce qui n'est pas juste.
create function public.supply_rental_answer_v1(p_step_id uuid,p_action text,p_answer text default null) returns void
language plpgsql security definer set search_path='' as $$
declare o dao_private.supply_orders; s dao_private.supply_rental_steps; v_order uuid; v_by text; v_side text; v_answer text:=nullif(btrim(coalesce(p_answer,'')),''); v_to text:=case p_action when 'confirm' then 'confirmed' when 'dispute' then 'disputed' end;
begin
  if v_to is null then raise exception using errcode='22023',message='invalid action'; end if;
  if length(v_answer)>500 or (p_action='dispute' and v_answer is null) then raise exception using errcode='22023',message='explanation required',hint='supply_note'; end if;
  select order_id,noted_by into v_order,v_by from dao_private.supply_rental_steps where id=p_step_id;
  v_side:=case v_by when 'buyer' then 'supplier' else 'buyer' end;
  o:=dao_private.supply_order_for(v_order,v_side);
  select * into s from dao_private.supply_rental_steps where id=p_step_id for update;
  if s.state=v_to then return; end if;
  if s.state not in ('noted','disputed') then raise exception using errcode='23514',message='already answered',hint='supply_noted'; end if;
  update dao_private.supply_rental_steps set state=v_to,answer=coalesce(v_answer,answer),answered_at=now() where id=s.id;
  if p_action='dispute' then perform dao_private.supply_notify_other(o,v_side,s.id); end if;
end; $$;

-- Prolonger au prix par jour déjà accepté ; rien ne change avant l'accord du loueur.
create function public.supply_extend_v1(p_order_id uuid,p_new_end date) returns uuid
language plpgsql security definer set search_path='' as $$
declare o dao_private.supply_orders; q dao_private.supply_quotes; x dao_private.supply_extensions; v_end date; v_amount numeric; v_id uuid;
begin
  o:=dao_private.supply_order_for(p_order_id,'buyer');
  if o.kind<>'rent' or o.cancelled_at is not null or (dao_private.supply_step(o.id,'returned')).id is not null then raise exception using errcode='23514',message='order is closed',hint='supply_closed'; end if;
  select * into q from dao_private.supply_quotes where id=o.quote_id; v_end:=dao_private.supply_rental_end(o.id);
  if p_new_end is null or p_new_end<=v_end or p_new_end<dao_private.supply_today() or p_new_end>q.rent_from+1095 then raise exception using errcode='22023',message='invalid dates',hint='supply_extend'; end if;
  select * into x from dao_private.supply_extensions where order_id=o.id and state='open';
  if x.new_end=p_new_end then return x.id; end if;
  if x.id is not null then raise exception using errcode='23514',message='already asked',hint='supply_asked'; end if;
  v_amount:=round(q.day_millimes::numeric*(p_new_end-v_end)*(10000+q.vat_bps)/10000);
  if o.total_millimes+v_amount>100000000000000 then raise exception using errcode='22023',message='invalid price',hint='supply_price'; end if;
  insert into dao_private.supply_extensions(order_id,old_end,new_end,amount_millimes) values(o.id,v_end,p_new_end,v_amount) returning id into v_id;
  perform dao_private.supply_notify_other(o,'buyer',v_id);
  return v_id;
end; $$;
create function public.supply_extend_answer_v1(p_extension_id uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
declare o dao_private.supply_orders; x dao_private.supply_extensions; v_order uuid; v_to text:=case p_action when 'accept' then 'accepted' when 'refuse' then 'refused' when 'withdraw' then 'withdrawn' end;
begin
  if v_to is null then raise exception using errcode='22023',message='invalid action'; end if;
  select order_id into v_order from dao_private.supply_extensions where id=p_extension_id;
  o:=dao_private.supply_order_for(v_order,case p_action when 'withdraw' then 'buyer' else 'supplier' end);
  select * into x from dao_private.supply_extensions where id=p_extension_id for update;
  if x.state=v_to then return; end if;
  if x.state<>'open' or o.cancelled_at is not null then raise exception using errcode='23514',message='already answered',hint='supply_closed'; end if;
  update dao_private.supply_extensions set state=v_to,answered_at=now() where id=x.id;
  if p_action='accept' then update dao_private.supply_orders set total_millimes=total_millimes+x.amount_millimes where id=o.id; end if;
  if p_action<>'withdraw' then perform dao_private.supply_notify_other(o,'supplier',x.id); end if;
end; $$;

-- Photo privée : la base choisit le chemin, le serveur vérifie le contenu avant de la montrer.
create function public.supply_photo_v1(p_order_id uuid,p_side text,p_step text,p_mime_type text,p_size_bytes bigint,p_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o dao_private.supply_orders; p dao_private.supply_photos; v_ext text:=case p_mime_type when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end;
begin
  if coalesce(p_side,'') not in ('buyer','supplier') or coalesce(p_step,'') not in ('received','returned') then raise exception using errcode='22023',message='invalid step'; end if;
  o:=dao_private.supply_order_for(p_order_id,p_side);
  if v_ext is null or p_size_bytes is null or p_size_bytes not between 1 and 10485760 or coalesce(p_key,'') !~ '^[A-Za-z0-9._:-]{8,100}$' then raise exception using errcode='22023',message='invalid photo',hint='photo_file'; end if;
  select * into p from dao_private.supply_photos where actor_id=auth.uid() and idempotency_key=p_key;
  if p.id is null then
    if o.kind<>'rent' or o.cancelled_at is not null or (dao_private.supply_step(o.id,'deposit')).state='confirmed' then raise exception using errcode='23514',message='order is closed',hint='supply_closed'; end if;
    if (select count(*) from dao_private.supply_photos where order_id=o.id and step=p_step and sent_by=p_side and (ready_at is not null or created_at>now()-interval '1 hour'))>=6 then
      raise exception using errcode='23514',message='photo limit reached',hint='photo_limit'; end if;
    insert into dao_private.supply_photos(order_id,step,sent_by,actor_id,object_path,mime_type,size_bytes,idempotency_key)
      values(o.id,p_step,p_side,auth.uid(),'supply/'||o.id||'/'||gen_random_uuid()||'.'||v_ext,p_mime_type,p_size_bytes,p_key) returning * into p;
  elsif (p.order_id,p.step,p.mime_type,p.size_bytes) is distinct from (o.id,p_step,p_mime_type,p_size_bytes) then
    raise exception using errcode='22023',message='upload key reused with a different photo',hint='photo_file'; end if;
  return jsonb_build_object('id',p.id,'path',p.object_path,'ready',p.ready_at is not null);
end; $$;
create function public.supply_photos_v1(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not dao_private.account_active(auth.uid()) or not exists(select 1 from dao_private.supply_orders where id=p_order_id and auth.uid() in (buyer_id,supplier_id)) then
    raise exception using errcode='42501',message='order party required'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'step',p.step,'by',p.sent_by,'path',p.object_path) order by p.created_at,p.id) from dao_private.supply_photos p where p.order_id=p_order_id and p.ready_at is not null),'[]'::jsonb);
end; $$;
-- Réservé au serveur : lire le chemin, puis déclarer la photo prête une fois son contenu vérifié.
create function public.supply_photo_check_v1(p_photo_id uuid,p_actor uuid,p_ready boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare p dao_private.supply_photos;
begin
  select * into p from dao_private.supply_photos where id=p_photo_id and actor_id=p_actor for update;
  if p.id is null then raise exception using errcode='42501',message='photo is not authorized'; end if;
  if p_ready then update dao_private.supply_photos set ready_at=coalesce(ready_at,now()) where id=p.id returning * into p; end if;
  return jsonb_build_object('path',p.object_path,'mime',p.mime_type,'size',p.size_bytes,'ready',p.ready_at is not null);
end; $$;

create function dao_private.supply_rental_json(o dao_private.supply_orders) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('from',q.rent_from,'to',dao_private.supply_rental_end(o.id),'dayMillimes',q.day_millimes::text,'vatBps',q.vat_bps,'depositMillimes',q.deposit_millimes::text,
    'transportTtcMillimes',round(q.transport_millimes*(10000+q.vat_bps)/10000.0)::bigint::text,
    'steps',coalesce((select jsonb_object_agg(s.step,jsonb_build_object('id',s.id,'by',s.noted_by,'on',s.noted_on,'note',s.note,'amountMillimes',s.amount_millimes::text,'state',s.state,'answer',s.answer)) from dao_private.supply_rental_steps s where s.order_id=o.id and s.state<>'replaced'),'{}'::jsonb),
    'extension',(select jsonb_build_object('id',x.id,'to',x.new_end,'days',x.new_end-x.old_end,'amountMillimes',x.amount_millimes::text,'state',x.state) from dao_private.supply_extensions x where x.order_id=o.id and x.state<>'withdrawn' order by x.seq desc limit 1))
  from dao_private.supply_quotes q where q.id=o.quote_id and o.kind='rent';
$$;
select pg_temp.patch('dao_private.supply_order_json(dao_private.supply_orders)','''cancelled'',o.cancelled_at is not null,','''cancelled'',o.cancelled_at is not null,''rental'',dao_private.supply_rental_json(o),');
-- Une location commencée ne s'annule plus : le matériel est rendu, au jour noté par les deux.
select pg_temp.patch('public.supply_issue_v1(uuid,text,text,text)','or (o.kind=''sale'' and not exists','or (o.kind=''rent'' and (dao_private.supply_step(o.id,''received'')).id is not null)
     or (o.kind=''sale'' and not exists');
select pg_temp.patch('public.supply_issue_answer_v1(uuid,text,text)','    if p_action=''accept'' then
      if o.kind=''sale'' then','    if p_action=''accept'' then
      if o.kind=''rent'' and (dao_private.supply_step(o.id,''received'')).id is not null then raise exception using errcode=''23514'',message=''rental started'',hint=''supply_nothing''; end if;
      if o.kind=''sale'' then');

do $$
declare f record;
begin
  for f in select p.oid::regprocedure name,n.nspname,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','dao_private') and p.proname in ('supply_rental_end','supply_step','supply_notify_other','supply_rental_v1','supply_rental_answer_v1','supply_extend_v1','supply_extend_answer_v1','supply_photo_v1','supply_photos_v1','supply_photo_check_v1','supply_rental_json') loop
    execute format('revoke all on function %s from public,anon,authenticated',f.name);
    if f.proname='supply_photo_check_v1' then execute format('grant execute on function %s to service_role',f.name);
    elsif f.nspname='public' then execute format('grant execute on function %s to authenticated,service_role',f.name); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
