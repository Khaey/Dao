-- #1014 — Avis de l'architecte sur les offres reçues, à la demande du Client et avant l'attribution.
-- L'architecte lit les offres d'un lot sans nom d'Artisan, sans pièce jointe et, sauf accord du Client, sans aucun prix.
-- Son avis n'attribue rien, n'écarte rien et ne modifie aucune offre : le Client garde la décision.
begin;

create or replace function pg_temp.patch(p_function regprocedure,p_from text,p_to text) returns void language plpgsql as $$
declare v_def text:=pg_get_functiondef(p_function);
begin
  if (length(v_def)-length(replace(v_def,p_from,'')))/length(p_from)<>1 then
    raise exception '%: anchor not found exactly once: %',p_function,p_from; end if;
  execute replace(v_def,p_from,p_to);
end $$;

-- 1. Deux nouveaux choix du Client : l'avis, et le droit de voir les prix, qui n'existe jamais sans l'avis.
alter table public.engineering_mandates
  drop constraint engineering_mandates_missions_check,
  add constraint engineering_mandates_missions_check check(
    missions <@ array['control','plans','quantities','offers','offer_prices','planning','reception','permit']::text[]
    and (not 'offer_prices'=any(missions) or 'offers'=any(missions)));
create or replace function dao_private.engineering_mission_label(p_missions text[]) returns text
language sql immutable set search_path='' as $$
  select string_agg(t.label,', ' order by t.n) from (values (1,'control','Contrôle des travaux'),(2,'plans','Plans et études'),(3,'quantities','Métrés et estimation'),
    (4,'offers','Avis sur les offres reçues'),(5,'planning','Planning et coordination'),(6,'reception','Aide à la réception'),(7,'permit','Dossier de permis de construire')) t(n,id,label)
  where t.id=any(p_missions);
$$;
select pg_temp.patch('public.engineering_invite_v1(uuid,text,uuid,text[],boolean)',
  'if v_missions is null or not v_missions <@ array[''control'',''plans'',''quantities'',''planning'',''reception'',''permit'']::text[] then',
  'if not ''offers''=any(v_missions) then v_missions:=nullif(array_remove(v_missions,''offer_prices''),''{}''); end if;
  if v_missions is null or not v_missions <@ array[''control'',''plans'',''quantities'',''offers'',''offer_prices'',''planning'',''reception'',''permit'']::text[] then');

-- 2. Un concurrent ne voit jamais les offres d'un autre. L'architecte qui répond lui-même à ce chantier n'a aucun accès,
-- et celui qui a accepté de donner son avis ne peut plus y répondre, même après la fin de sa mission.
create function dao_private.offers_bidder(p_project_id uuid,p_user_id uuid,p_submitted boolean) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.bids b join public.contractor_profiles cp on cp.id=b.contractor_id
    where b.project_id=p_project_id and cp.user_id=p_user_id
      and (not p_submitted or exists(select 1 from public.bid_versions v where v.bid_id=b.id and v.submitted_at is not null)));
$$;
select pg_temp.patch('dao_private.engineering_mission_propose(uuid,uuid,uuid,text[],boolean)','  insert into public.engineering_mandates(',
$b$  if 'offers'=any(p_missions) and (dao_private.engineering_known_conflict(p_project_id,null,p_professional) or dao_private.offers_bidder(p_project_id,p_professional,true)) then
    raise exception using errcode='42501',message='known conflict of interest',hint='mission_conflict'; end if;
  insert into public.engineering_mandates($b$);
create function dao_private.offers_adviser(p_mandate public.engineering_mandates,p_request_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select 'offers'=any(p_mandate.missions) and p_mandate.status='active' and p_mandate.starts_at<=now() and (p_mandate.ends_at is null or p_mandate.ends_at>now())
    and (p_mandate.request_id is null or p_mandate.request_id=p_request_id) and dao_private.account_active(p_mandate.professional_id)
    and exists(select 1 from public.projects p where p.id=p_mandate.project_id and p.status<>'archived' and p.client_id<>p_mandate.professional_id)
    and not dao_private.engineering_known_conflict(p_mandate.project_id,null,p_mandate.professional_id)
    and not dao_private.offers_bidder(p_mandate.project_id,p_mandate.professional_id,false);
$$;
create function dao_private.offers_adviser_cannot_bid() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.contractor_profiles cp join public.engineering_mandates m on m.professional_id=cp.user_id
      where cp.id=new.contractor_id and m.project_id=new.project_id and 'offers'=any(m.missions) and m.status in ('active','revoked','completed')
        and exists(select 1 from public.engineering_mandate_events e where e.mandate_id=m.id and e.action='accepted')) then
    raise exception using errcode='42501',message='an adviser on the offers cannot bid',hint='offers_adviser'; end if;
  return new;
end; $$;
create trigger offers_adviser_cannot_bid before insert on public.bids for each row execute function dao_private.offers_adviser_cannot_bid();

-- 3. Les offres d'un lot, comme le Client les compare. Le numéro suit l'ordre d'arrivée : il ne change jamais et ne dit rien du prix.
create function dao_private.lot_offer_numbers(p_lot_id uuid) returns table(bid_item_id uuid,bid_id uuid,no integer,is_current boolean)
language sql stable security definer set search_path='' as $$
  select x.id,x.bid_id,(dense_rank() over(order by x.first_at,x.bid_id))::integer,x.status='submitted' and x.validity='current'
  from (select i.id,v.bid_id,v.status,v.validity,min(v.submitted_at) over(partition by v.bid_id) first_at
    from public.publication_requests pr join public.bid_items i on i.request_version_id=pr.request_version_id
      join public.bid_versions v on v.id=i.bid_version_id and v.submitted_at is not null and (v.publication_id=pr.publication_id or v.publication_id is null)
    where pr.id=p_lot_id) x;
$$;

create table dao_private.engineering_offer_opinions (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  mandate_id uuid not null references public.engineering_mandates,
  lot_id uuid not null references public.publication_requests,
  author_id uuid not null references auth.users,
  recommended_item_id uuid references public.bid_items,
  note text not null check(length(btrim(note)) between 3 and 3000),
  offers jsonb not null check(jsonb_typeof(offers)='array' and jsonb_array_length(offers)>0),
  idempotency_key text not null check(idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  command_payload jsonb not null,
  unique(author_id,idempotency_key)
);
create index engineering_offer_opinions_lot_idx on dao_private.engineering_offer_opinions(lot_id,mandate_id,seq desc);
create index engineering_offer_opinions_mandate_idx on dao_private.engineering_offer_opinions(mandate_id);
create index engineering_offer_opinions_recommended_idx on dao_private.engineering_offer_opinions(recommended_item_id);
revoke all on dao_private.engineering_offer_opinions from public,anon,authenticated;
create function dao_private.offer_opinion_frozen() returns trigger language plpgsql set search_path='' as $$
begin raise exception using errcode='42501',message='offer opinions are append-only'; end; $$;
create trigger offer_opinion_frozen before update or delete on dao_private.engineering_offer_opinions
  for each row execute function dao_private.offer_opinion_frozen();

-- Le dernier avis d'une mission sur un lot. « À jour » : il porte exactement sur les offres d'aujourd'hui.
create function dao_private.offer_opinion(p_mandate_id uuid,p_lot_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',o.id,'createdAt',o.created_at,'recommendedItemId',o.recommended_item_id,'note',o.note,'offers',o.offers,
    'upToDate',(select coalesce(array_agg((x->>'itemId')::uuid order by (x->>'itemId')::uuid),'{}') from jsonb_array_elements(o.offers) x)
      =(select coalesce(array_agg(n.bid_item_id order by n.bid_item_id),'{}') from dao_private.lot_offer_numbers(p_lot_id) n where n.is_current))
  from dao_private.engineering_offer_opinions o where o.mandate_id=p_mandate_id and o.lot_id=p_lot_id order by o.seq desc limit 1;
$$;

-- 4. Ce que l'architecte lit : les lots pas encore attribués qui ont au moins une offre.
create function public.engineering_offers_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then raise exception using errcode='42501',message='active authentication required'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('lotId',l.id,'mandateId',l.mandate_id,'projectId',l.project_id,
      'site',coalesce((select v.title from public.project_versions v where v.project_id=l.project_id order by v.version_no desc limit 1),'Chantier'),
      'lot',l.safe_title,'scope',l.safe_scope,'pricesVisible',l.prices,
      'works',coalesce((select jsonb_agg(jsonb_build_object('id',w->>'id','label',w->>'label') order by n) from jsonb_array_elements(coalesce(l.works_scope,'[]'::jsonb)) with ordinality x(w,n)),'[]'::jsonb),
      'opinion',dao_private.offer_opinion(l.mandate_id,l.id),
      'offers',(select jsonb_agg(jsonb_build_object('itemId',i.id,'number',o.no,'submittedAt',v.submitted_at,'durationDays',i.duration_days,'inclusions',i.inclusions,'exclusions',i.exclusions,
          'priceMillimes',case when l.prices then i.price_millimes end,
          'lines',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'work_item_id',q.work_item_id,'designation',q.designation,'unit',q.unit,'quantity_milli',q.quantity_milli,
              'price_tax',q.price_tax,'supply',q.supply,'quality',q.quality,'delivery',q.delivery)
              ||case when l.prices then jsonb_build_object('unit_price_millimes',q.unit_price_millimes,'total_millimes',q.total_millimes) else '{}'::jsonb end order by q.position)
            from public.bid_quote_lines q where q.bid_item_id=i.id),'[]'::jsonb)) order by o.no)
        from dao_private.lot_offer_numbers(l.id) o join public.bid_items i on i.id=o.bid_item_id join public.bid_versions v on v.id=i.bid_version_id where o.is_current)
    ) order by l.project_id,l.created_at,l.id)
    from (select pr.*,p.project_id,m.id mandate_id,'offer_prices'=any(m.missions) prices
      from public.engineering_mandates m join public.publications p on p.project_id=m.project_id and p.status in ('published','suspended','closed')
        join public.publication_requests pr on pr.publication_id=p.id join public.project_request_versions rv on rv.id=pr.request_version_id
      where m.professional_id=auth.uid() and 'offers'=any(m.missions) and dao_private.offers_adviser(m,rv.request_id)
        and not exists(select 1 from public.publication_lot_withdrawals w where w.publication_request_id=pr.id)
        and not exists(select 1 from public.award_items ai where ai.request_id=rv.request_id and ai.active)
        and exists(select 1 from dao_private.lot_offer_numbers(pr.id) n where n.is_current)) l),'[]'::jsonb);
end; $$;

-- L'avis porte sur toutes les offres affichées à l'architecte. Si l'une est arrivée ou a changé entre-temps, il relit d'abord.
create function public.engineering_offer_opinion_submit_v1(p_input jsonb,p_idempotency_key text) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); m public.engineering_mandates; lot public.publication_requests; v_request uuid; v_project uuid; v_old dao_private.engineering_offer_opinions;
  v_offers jsonb; v_pick uuid; v_id uuid;
begin
  if actor is null or not dao_private.account_active(actor) then raise exception using errcode='42501',message='active authentication required'; end if;
  if p_idempotency_key is null or p_input is null or jsonb_typeof(p_input)<>'object' or jsonb_typeof(p_input->'offers') is distinct from 'array' then
    raise exception using errcode='22023',message='invalid opinion'; end if;
  if jsonb_array_length(p_input->'offers') not between 1 and 200 or length(btrim(coalesce(p_input->>'note',''))) not between 3 and 3000
     or exists(select 1 from jsonb_array_elements(p_input->'offers') x where jsonb_typeof(x)<>'object' or length(coalesce(x->>'note',''))>1000) then
    raise exception using errcode='22023',message='invalid opinion',hint='opinion_note'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text||':offer-opinion:'||p_idempotency_key,0));
  select * into v_old from dao_private.engineering_offer_opinions where author_id=actor and idempotency_key=p_idempotency_key;
  if v_old.id is not null then
    if v_old.command_payload<>p_input then raise exception using errcode='22023',message='idempotency key reused with different command'; end if;
    return v_old.id;
  end if;
  select * into m from public.engineering_mandates where id=nullif(p_input->>'mandateId','')::uuid and professional_id=actor for share;
  select * into lot from public.publication_requests where id=nullif(p_input->>'lotId','')::uuid;
  select rv.request_id,p.project_id into v_request,v_project from public.publications p,public.project_request_versions rv
    where p.id=lot.publication_id and rv.id=lot.request_version_id and p.status in ('published','suspended','closed');
  if m.id is null or v_request is null or v_project<>m.project_id or not dao_private.offers_adviser(m,v_request) then
    raise exception using errcode='42501',message='offers mission required'; end if;
  if exists(select 1 from public.award_items ai where ai.request_id=v_request and ai.active)
     or exists(select 1 from public.publication_lot_withdrawals w where w.publication_request_id=lot.id) then
    raise exception using errcode='23514',message='the lot is no longer open',hint='opinion_closed'; end if;
  select jsonb_agg(jsonb_build_object('itemId',n.bid_item_id,'number',n.no,'note',nullif(btrim(coalesce(x->>'note','')),'')) order by n.no) into v_offers
    from dao_private.lot_offer_numbers(lot.id) n join jsonb_array_elements(p_input->'offers') x on x->>'itemId'=n.bid_item_id::text where n.is_current;
  if coalesce(jsonb_array_length(v_offers),0)<>jsonb_array_length(p_input->'offers')
     or jsonb_array_length(v_offers)<>(select count(*) from dao_private.lot_offer_numbers(lot.id) n where n.is_current) then
    raise exception using errcode='40001',message='the offers have changed',hint='opinion_changed'; end if;
  v_pick:=nullif(p_input->>'recommendedItemId','')::uuid;
  if v_pick is not null and not exists(select 1 from jsonb_array_elements(v_offers) x where x->>'itemId'=v_pick::text) then
    raise exception using errcode='22023',message='invalid recommended offer'; end if;
  insert into dao_private.engineering_offer_opinions(mandate_id,lot_id,author_id,recommended_item_id,note,offers,idempotency_key,command_payload)
    values(m.id,lot.id,actor,v_pick,btrim(p_input->>'note'),v_offers,p_idempotency_key,p_input) returning id into v_id;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(actor,'offer_opinion_submitted','project',m.project_id,jsonb_build_object('opinion_id',v_id,'publication_request_id',lot.id));
  perform dao_private.emit_internal_notification((select client_id from public.projects where id=m.project_id),'offer_opinion_received','offer_opinion_received:'||v_id,
    jsonb_build_object('project_id',m.project_id,'publication_id',lot.publication_id,'mandate_id',m.id,'opinion_id',v_id,'workspace','client'));
  return v_id;
end; $$;

-- 5. Ce que lit le Client, ou le gestionnaire affecté : les lots où il a demandé un avis, et cet avis dès qu'il arrive.
create function public.offer_opinions_v1(p_publication_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_project uuid;
begin
  select p.project_id into v_project from public.publications p join public.projects x on x.id=p.project_id where p.id=p_publication_id
    and (x.client_id=auth.uid() or dao_private.manages_project(x.id));
  if auth.uid() is null or v_project is null or not dao_private.account_active(auth.uid()) then raise exception using errcode='42501',message='project client required'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('lotId',pr.id,'name',coalesce(pro.practice_name,who.display_name),'opinion',o.opinion,
      'numbers',(select coalesce(jsonb_object_agg(n.bid_item_id,n.no),'{}'::jsonb) from dao_private.lot_offer_numbers(pr.id) n)) order by pr.created_at,pr.id,m.created_at)
    from public.engineering_mandates m join public.publication_requests pr on pr.publication_id=p_publication_id join public.project_request_versions rv on rv.id=pr.request_version_id
      join public.profiles who on who.user_id=m.professional_id left join public.engineering_professionals pro on pro.user_id=m.professional_id
      cross join lateral (select dao_private.offer_opinion(m.id,pr.id) opinion) o
    where m.project_id=v_project and 'offers'=any(m.missions) and (o.opinion is not null or dao_private.offers_adviser(m,rv.request_id))),'[]'::jsonb);
end; $$;

-- 6. Notifications : chaque offre envoyée prévient l'architecte chargé de l'avis ; son avis prévient le Client.
create function dao_private.offer_opinion_request_notice() returns trigger
language plpgsql security definer set search_path='' as $$
declare m public.engineering_mandates;
begin
  for m in select x.* from public.engineering_mandates x where x.project_id=new.project_id and 'offers'=any(x.missions) and x.status='active'
      and exists(select 1 from public.bid_items i where i.bid_version_id=new.id and dao_private.offers_adviser(x,i.request_id)) loop
    perform dao_private.emit_internal_notification(m.professional_id,'offer_opinion_requested','offer_opinion_requested:'||new.id,
      jsonb_build_object('project_id',new.project_id,'mandate_id',m.id,'bid_version_id',new.id,'workspace','contractor'));
  end loop;
  return new;
end; $$;
create trigger offer_opinion_request_notice after update of status on public.bid_versions
  for each row when (old.status is distinct from new.status and new.status='submitted') execute function dao_private.offer_opinion_request_notice();
select pg_temp.patch('dao_private.notification_target(text,jsonb)','when p_kind=''bid_received'' then','when p_kind in (''bid_received'',''offer_opinion_received'') then');
select pg_temp.patch('dao_private.notification_visible(public.notifications)','  elsif n.kind like ''technical\_control\_%'' then',
$b$  elsif n.kind='offer_opinion_received' then return workspace='client' and dao_private.owner(pid);
  elsif n.kind='offer_opinion_requested' then return workspace='contractor' and exists(select 1 from public.engineering_mandates m
    join public.bid_versions v on v.id=dao_private.notification_uuid(n.payload->>'bid_version_id') and v.project_id=pid and v.status='submitted'
    join public.bid_items i on i.bid_version_id=v.id
    where m.id=mid and m.project_id=pid and m.professional_id=auth.uid() and dao_private.offers_adviser(m,i.request_id));
  elsif n.kind like 'technical\_control\_%' then$b$);

revoke all on function dao_private.offers_bidder(uuid,uuid,boolean),dao_private.offers_adviser(public.engineering_mandates,uuid),dao_private.offers_adviser_cannot_bid(),
  dao_private.lot_offer_numbers(uuid),dao_private.offer_opinion_frozen(),dao_private.offer_opinion(uuid,uuid),dao_private.offer_opinion_request_notice(),
  public.engineering_offers_v1(),public.engineering_offer_opinion_submit_v1(jsonb,text),public.offer_opinions_v1(uuid) from public,anon,authenticated;
grant execute on function public.engineering_offers_v1(),public.engineering_offer_opinion_submit_v1(jsonb,text),public.offer_opinions_v1(uuid) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
