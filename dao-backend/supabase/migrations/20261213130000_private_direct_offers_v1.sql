-- C9 (#619) : circuit court des interventions privées.
--
-- Enrichit le parcours privé existant (équipe existante, invitation d'un
-- professionnel connu rattaché à un lot : BUSINESS_RULES §21-23) sans créer de
-- circuit concurrent :
--   * l'Artisan membre accepté et rattaché au lot (project_requests.contractor_member_id)
--     dépose une offre directe sur ce lot, sans publication ni revue D.A.O. ;
--   * l'offre directe est une offre ordinaire (bids / bid_versions / bid_items,
--     versions immuables, retrait par withdraw_bid_version) marquée par
--     bids.direct_request_id ;
--   * le Client du chantier l'accepte avec la fonction d'attribution existante
--     (award_bid_item_atomic → award_offer_atomic) : attribution atomique, un seul
--     titulaire actif, package indivisible inchangé ;
--   * aucun tiers ne voit l'offre : ni concurrent, ni autre Client, ni gestionnaire
--     non affecté (le rôle staff global ne suffit plus pour une offre directe), ni anon ;
--   * publication et revue inchangées : un lot présent dans une publication vivante
--     n'accepte ni offre directe ni attribution d'offre directe.
-- Aucune signature, aucun paiement, aucun effet juridique automatique.

begin;

-- 1. Marqueur de l'offre directe : le lot privé visé. Une offre directe n'a jamais
--    de publication ; une offre publiée n'a jamais de lot direct.
alter table public.bids add column direct_request_id uuid;
alter table public.bids
  add constraint bids_direct_request_fk foreign key(direct_request_id,project_id)
    references public.project_requests(id,project_id),
  add constraint bids_direct_without_publication check(direct_request_id is null or publication_id is null);
create unique index bids_one_direct_per_lot_contractor on public.bids(direct_request_id,contractor_id)
  where direct_request_id is not null;

-- Le marqueur est figé : une offre ne change jamais de circuit.
create function dao_private.bid_direct_identity_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.direct_request_id is distinct from old.direct_request_id
     or (old.direct_request_id is not null and new.publication_id is distinct from old.publication_id) then
    raise exception using errcode='23514',message='direct offer identity is immutable';
  end if;
  return new;
end;
$$;
create trigger bid_direct_identity_guard before update on public.bids
  for each row execute function dao_private.bid_direct_identity_guard();

-- 2. Lecture staff : inchangée pour les offres publiées ; pour une offre directe,
--    seul le staff qui gère le chantier (Admin ou gestionnaire affecté) la lit.
create function dao_private.bid_staff_readable(p_bid_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.bids b where b.id=p_bid_id and (
    case when b.direct_request_id is null then dao_private.staff()
         else dao_private.manages_project(b.project_id) end));
$$;
create function dao_private.bid_version_staff_readable(p_version_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.bid_versions v where v.id=p_version_id and dao_private.bid_staff_readable(v.bid_id));
$$;

create or replace function dao_private.bid_version(v uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.bid_versions x join public.bids b on b.id=x.bid_id
 where x.id=v and (dao_private.bid_staff_readable(b.id) or dao_private.pro(b.contractor_id) or (x.submitted_at is not null and dao_private.owner(b.project_id))));
$$;

drop policy read_allowed on public.bids;
create policy read_allowed on public.bids for select to authenticated
  using (dao_private.bid_staff_readable(id) or dao_private.bid(id));
drop policy read_allowed on public.bid_versions;
create policy read_allowed on public.bid_versions for select to authenticated
  using (dao_private.bid_version(id));
drop policy read_allowed on public.bid_items;
create policy read_allowed on public.bid_items for select to authenticated
  using (dao_private.bid_version(bid_version_id));
drop policy read_allowed on public.bid_groups;
create policy read_allowed on public.bid_groups for select to authenticated
  using (dao_private.bid_version(bid_version_id));
drop policy read_allowed on public.bid_group_items;
create policy read_allowed on public.bid_group_items for select to authenticated
  using (dao_private.bid_version(bid_version_id));
drop policy read_allowed on public.bid_quote_lines;
create policy read_allowed on public.bid_quote_lines for select to authenticated
  using (dao_private.bid_version(bid_version_id));
drop policy read_allowed on public.bid_sub_lots;
create policy read_allowed on public.bid_sub_lots for select to authenticated
  using (dao_private.bid_version(bid_version_id));
drop policy read_allowed on public.bid_sub_lot_links;
create policy read_allowed on public.bid_sub_lot_links for select to authenticated
  using (dao_private.bid_version(bid_version_id));
drop policy read_allowed on public.bid_documents;
create policy read_allowed on public.bid_documents for select to authenticated
  using (dao_private.bid_version_staff_readable(bid_version_id)
    or (dao_private.bid_version(bid_version_id) and (status='approved' or dao_private.pro(contractor_id))));

-- Le montant convenu d'une attribution issue d'une offre directe suit la même règle.
create function dao_private.award_item_readable(p_award_item_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.award_items ai
    join public.bid_items bi on bi.id=ai.bid_item_id
    join public.bid_versions bv on bv.id=bi.bid_version_id
    join public.bids b on b.id=bv.bid_id
    where ai.id=p_award_item_id and (
      case when b.direct_request_id is null then dao_private.staff() or dao_private.award(ai.award_id)
           else dao_private.manages_project(ai.project_id) or dao_private.owner(ai.project_id) or dao_private.pro(ai.contractor_id) end));
$$;
drop policy read_allowed on public.award_items;
create policy read_allowed on public.award_items for select to authenticated
  using (dao_private.award_item_readable(id));

-- 3. Une offre directe ne donne jamais accès à une publication (ancienne règle
--    des offres sans publication conservée pour les offres historiques seulement).
create or replace function dao_private.publication(p uuid) returns boolean language sql stable security definer set search_path='' as $$
 select (auth.uid() is null or dao_private.account_active(auth.uid())) and exists(select 1 from public.publications x where x.id=p and (
  dao_private.staff() or dao_private.owner(x.project_id) or (x.status='published' and (
    x.visibility='public' or exists(select 1 from public.publication_recipients r join public.contractor_profiles c on c.id=r.contractor_id where r.publication_id=x.id and r.revoked_at is null and c.user_id=auth.uid() and c.verification_status='verified' and ((x.visibility='targeted' and r.source='targeted') or (x.visibility='invite_only' and r.source='invitation')))))
  or exists(select 1 from public.bid_versions bv join public.contractor_profiles cp on cp.id=bv.contractor_id join public.bids b on b.id=bv.bid_id
    where cp.user_id=auth.uid() and bv.submitted_at is not null and b.direct_request_id is null and (bv.publication_id=x.id or (bv.publication_id is null and x.published_at<=bv.submitted_at and exists(select 1 from public.bid_items bi join public.publication_requests pr on pr.request_version_id=bi.request_version_id where bi.bid_version_id=bv.id and pr.publication_id=x.id))))));
$$;

-- 4. Éligibilité commune d'un lot privé au circuit court.
--    Lot non retiré, ouvert, sans attribution active, hors publication vivante,
--    chantier confirmé non archivé, professionnel connu = membre Contractor accepté
--    rattaché au lot, profil ni suspendu ni refusé.
create function dao_private.direct_offer_lot_state(p_request_id uuid,p_contractor_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select case
    when r.id is null then 'lot_unavailable'
    when p.status='archived' or p.client_id is null or p.confirmed_at is null then 'project_unavailable'
    when not exists(select 1 from public.project_members cm where cm.project_id=p.id and cm.user_id=p.client_id
      and cm.participation_role='client' and cm.status='accepted') then 'project_unavailable'
    when not exists(select 1 from public.project_members m join public.contractor_profiles cp on cp.user_id=m.user_id
      where m.id=r.contractor_member_id and m.project_id=r.project_id and m.participation_role='contractor'
        and m.status='accepted' and cp.id=p_contractor_id and cp.verification_status not in ('suspended','rejected')
        and dao_private.account_active(m.user_id)) then 'not_assigned_professional'
    when r.status not in ('open','reserved') or exists(select 1 from public.award_items ai where ai.request_id=r.id and ai.active) then 'lot_closed'
    when exists(select 1 from public.publication_requests pr
      join public.project_request_versions rv on rv.id=pr.request_version_id
      join public.publications pub on pub.id=pr.publication_id
      where rv.request_id=r.id and pub.status in ('published','suspended')
        and not exists(select 1 from public.publication_lot_withdrawals w where w.publication_request_id=pr.id)) then 'lot_published'
    else 'eligible' end
  from (select 1) one
  left join public.project_requests r on r.id=p_request_id
  left join public.projects p on p.id=r.project_id;
$$;

-- 5. L'attribution d'une offre directe passe par la fonction existante, mais
--    seul le Client du chantier l'accepte, tant que le lot reste éligible.
create function dao_private.direct_offer_award_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_direct uuid; v_state text;
begin
  if not new.active then return new; end if;
  select b.direct_request_id into v_direct
  from public.bid_items bi join public.bid_versions bv on bv.id=bi.bid_version_id join public.bids b on b.id=bv.bid_id
  where bi.id=new.bid_item_id;
  if v_direct is null then return new; end if;
  if auth.uid() is null or not dao_private.owner(new.project_id) then
    raise exception using errcode='42501',message='seul le Client du chantier accepte une offre directe';
  end if;
  if new.request_id<>v_direct then
    raise exception using errcode='23514',message='direct offer lot mismatch';
  end if;
  v_state:=dao_private.direct_offer_lot_state(new.request_id,new.contractor_id);
  -- L'attribution en cours a déjà fermé le lot (status awarded) dans la même transaction.
  if v_state not in ('eligible','lot_closed') then
    raise exception using errcode='23514',message='offre directe non attribuable : '||v_state;
  end if;
  return new;
end;
$$;
create trigger direct_offer_award_guard before insert on public.award_items
  for each row execute function dao_private.direct_offer_award_guard();

-- 6. Dépôt d'une offre directe : nouvelle version immuable, idempotente.
create function dao_private.submit_direct_offer_v1(p_idempotency_key text,p_request_id uuid,p_price_millimes bigint,
  p_duration_days integer,p_inclusions text,p_exclusions text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v_key text:=trim(coalesce(p_idempotency_key,'')); result jsonb; fingerprint text;
  v_request public.project_requests; v_contractor uuid; v_state text; v_bid public.bids; v_version public.bid_versions;
  v_request_version uuid; v_item public.bid_items; v_next integer;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501',message='authentication required';
  end if;
  if length(v_key)<8 or length(v_key)>200 then raise exception using errcode='22023',message='idempotency key required'; end if;
  if p_request_id is null or p_price_millimes is null or p_price_millimes<0 or p_price_millimes>9000000000000
     or p_duration_days is null or p_duration_days<=0 or p_duration_days>3650
     or nullif(trim(coalesce(p_inclusions,'')),'') is null or length(p_inclusions)>4000 or length(coalesce(p_exclusions,''))>4000 then
    raise exception using errcode='22023',message='invalid direct offer';
  end if;
  fingerprint:=md5(concat_ws('|',p_request_id::text,p_price_millimes::text,p_duration_days::text,trim(p_inclusions),coalesce(nullif(trim(p_exclusions),''),'')));
  perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||v_key,0));
  select cr.result into result from public.command_receipts cr where cr.actor_id=actor and cr.idempotency_key=v_key;
  if result is not null then
    if not exists(select 1 from public.command_receipts cr where cr.actor_id=actor and cr.idempotency_key=v_key and cr.command='submit_direct_offer')
       or result->>'fingerprint' is distinct from fingerprint then
      raise exception using errcode='22023',message='idempotency key reused with different command';
    end if;
    return result;
  end if;

  select cp.id into v_contractor from public.contractor_profiles cp
  where cp.user_id=actor and cp.verification_status not in ('suspended','rejected')
    and exists(select 1 from public.user_roles ur where ur.user_id=actor and ur.role='contractor');
  select * into v_request from public.project_requests where id=p_request_id;
  if v_contractor is null or v_request.id is null then
    raise exception using errcode='42501',message='direct offer not allowed';
  end if;
  perform 1 from public.projects where id=v_request.project_id for update;
  select * into v_request from public.project_requests where id=p_request_id for update;
  v_state:=dao_private.direct_offer_lot_state(p_request_id,v_contractor);
  if v_state in ('lot_unavailable','project_unavailable','not_assigned_professional') then
    raise exception using errcode='42501',message='direct offer not allowed';
  elsif v_state<>'eligible' then
    raise exception using errcode='23514',message=case v_state when 'lot_published' then 'lot publié : répondre via la publication'
      else 'lot fermé aux nouvelles offres' end;
  end if;

  select rv.id into v_request_version from public.project_request_versions rv
  where rv.request_id=v_request.id order by rv.version_no desc limit 1;
  if v_request_version is null then raise exception using errcode='23514',message='lot sans version'; end if;

  insert into public.bids(project_id,contractor_id,publication_id,direct_request_id)
  values(v_request.project_id,v_contractor,null,v_request.id)
  on conflict(direct_request_id,contractor_id) where direct_request_id is not null do nothing;
  select * into v_bid from public.bids where direct_request_id=v_request.id and contractor_id=v_contractor for update;
  select coalesce(max(version_no),0)+1 into v_next from public.bid_versions where bid_id=v_bid.id;
  insert into public.bid_versions(bid_id,project_id,version_no,contractor_id,publication_id,expires_at)
  values(v_bid.id,v_bid.project_id,v_next,v_contractor,null,now()+interval '30 days')
  returning * into v_version;
  insert into public.bid_items(bid_version_id,project_id,request_version_id,price_millimes,duration_days,inclusions,exclusions,contractor_id,request_id)
  values(v_version.id,v_version.project_id,v_request_version,p_price_millimes,p_duration_days,trim(p_inclusions),nullif(trim(p_exclusions),''),v_contractor,v_request.id)
  returning * into v_item;
  -- La version précédente est remplacée, jamais réécrite.
  update public.bid_versions set status='superseded',validity='obsolete'
  where bid_id=v_bid.id and id<>v_version.id and status='submitted' and submitted_at is not null;
  update public.bid_versions set status='submitted',submitted_at=now(),validity='current'
  where id=v_version.id returning * into v_version;

  result:=jsonb_build_object('bid_id',v_bid.id,'bid_version_id',v_version.id,'bid_item_id',v_item.id,'version_no',v_version.version_no,
    'request_id',v_request.id,'project_id',v_request.project_id,'price_millimes',v_item.price_millimes,'duration_days',v_item.duration_days,
    'expires_at',v_version.expires_at,'status','submitted','fingerprint',fingerprint);
  insert into public.command_receipts(actor_id,idempotency_key,command,result) values(actor,v_key,'submit_direct_offer',result);
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
  values(actor,'direct_offer_submitted','bid_version',v_version.id,
    jsonb_build_object('project_id',v_request.project_id,'request_id',v_request.id,'version_no',v_version.version_no));
  return result;
end;
$$;

-- 7. Lecture du circuit court d'un chantier, selon le rôle réel de l'appelant.
--    Artisan : ses lots éligibles et ses propres offres directes.
--    Client du chantier / staff qui gère le chantier : offres directes soumises.
create function dao_private.direct_offers_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v_project public.projects; v_contractor uuid; v_role text;
begin
  if actor is null or not dao_private.account_active(actor) then
    raise exception using errcode='42501',message='authentication required';
  end if;
  select * into v_project from public.projects where id=p_project_id;
  if v_project.id is null then raise exception using errcode='42501',message='direct offers unavailable'; end if;
  if v_project.client_id=actor then v_role:='client';
  else
    select cp.id into v_contractor from public.contractor_profiles cp
    join public.project_members m on m.user_id=cp.user_id and m.project_id=p_project_id
      and m.participation_role='contractor' and m.status='accepted'
    where cp.user_id=actor;
    if v_contractor is not null then v_role:='contractor';
    elsif dao_private.manages_project(p_project_id) then v_role:='staff';
    else raise exception using errcode='42501',message='direct offers unavailable';
    end if;
  end if;

  return jsonb_build_object(
    'project_id',p_project_id,
    'viewer_role',v_role,
    'eligible_lots',case when v_role<>'contractor' then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('request_id',r.id,'title',rv.title,'budget_millimes',rv.budget_millimes) order by rv.title,r.id)
      from public.project_requests r
      join lateral (select v.title,v.budget_millimes from public.project_request_versions v where v.request_id=r.id order by v.version_no desc limit 1) rv on true
      where r.project_id=p_project_id and dao_private.direct_offer_lot_state(r.id,v_contractor)='eligible'),'[]'::jsonb) end,
    'offers',coalesce((
      select jsonb_agg(jsonb_build_object(
        'bid_id',b.id,'bid_version_id',bv.id,'bid_item_id',bi.id,'version_no',bv.version_no,
        'request_id',b.direct_request_id,'lot_title',rv.title,
        'contractor_name',cp.business_name,
        'price_millimes',bi.price_millimes,'duration_days',bi.duration_days,
        'inclusions',bi.inclusions,'exclusions',bi.exclusions,
        'status',bv.status,'submitted_at',bv.submitted_at,'expires_at',bv.expires_at,
        'awarded',exists(select 1 from public.award_items ai where ai.bid_item_id=bi.id and ai.active),
        'can_accept',v_role='client' and bv.status='submitted' and bv.validity='current' and bv.expires_at>now()
          and dao_private.direct_offer_lot_state(b.direct_request_id,b.contractor_id)='eligible',
        'can_withdraw',v_role='contractor' and bv.status='submitted' and bv.validity='current'
          and not exists(select 1 from public.award_items ai where ai.bid_item_id=bi.id and ai.active))
        order by bv.submitted_at desc,bv.id)
      from public.bids b
      join lateral (select x.* from public.bid_versions x where x.bid_id=b.id and x.submitted_at is not null
        order by x.version_no desc limit 1) bv on true
      join public.bid_items bi on bi.bid_version_id=bv.id
      join public.project_request_versions rv on rv.id=bi.request_version_id
      join public.contractor_profiles cp on cp.id=b.contractor_id
      where b.project_id=p_project_id and b.direct_request_id is not null
        and (case when v_role='contractor' then b.contractor_id=v_contractor
                  else bv.status in ('submitted') or exists(select 1 from public.award_items ai where ai.bid_item_id=bi.id and ai.active) end)),'[]'::jsonb));
end;
$$;

create function public.submit_direct_offer_v1(p_idempotency_key text,p_request_id uuid,p_price_millimes bigint,
  p_duration_days integer,p_inclusions text,p_exclusions text default null) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.submit_direct_offer_v1($1,$2,$3,$4,$5,$6); $$;
create function public.direct_offers_v1(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.direct_offers_v1($1); $$;

revoke all on function dao_private.bid_direct_identity_guard(),dao_private.bid_staff_readable(uuid),
  dao_private.bid_version_staff_readable(uuid),dao_private.award_item_readable(uuid),
  dao_private.direct_offer_lot_state(uuid,uuid),dao_private.direct_offer_award_guard(),
  dao_private.submit_direct_offer_v1(text,uuid,bigint,integer,text,text),dao_private.direct_offers_v1(uuid)
  from public,anon,authenticated;
-- Les politiques RLS appellent ces fonctions avec les droits de l'appelant.
grant execute on function dao_private.bid_staff_readable(uuid),dao_private.bid_version_staff_readable(uuid),
  dao_private.award_item_readable(uuid) to authenticated;
grant execute on function dao_private.submit_direct_offer_v1(text,uuid,bigint,integer,text,text),
  dao_private.direct_offers_v1(uuid) to authenticated;
revoke all on function public.submit_direct_offer_v1(text,uuid,bigint,integer,text,text),public.direct_offers_v1(uuid) from public,anon;
grant execute on function public.submit_direct_offer_v1(text,uuid,bigint,integer,text,text),public.direct_offers_v1(uuid)
  to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
