-- Phase 3: operational interruption is an append-only record.
-- It does not cancel an award, alter a contract, change access or move money.
begin;
create table dao_private.private_intervention_interruptions (
  id uuid primary key default gen_random_uuid(),
  award_item_id uuid not null unique references public.award_items(id),
  operation_id uuid not null,
  actor_id uuid not null references auth.users(id),
  reason text not null check (length(btrim(reason)) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
alter table dao_private.private_intervention_interruptions enable row level security;
revoke all on dao_private.private_intervention_interruptions from public,anon,authenticated;

-- A replacement proposal is a private draft. It never changes an existing award or contract.
create table dao_private.private_replacement_proposals (
  id uuid primary key default gen_random_uuid(),
  award_item_id uuid not null references public.award_items(id),
  operation_id uuid not null,
  actor_id uuid not null references auth.users(id),
  scope text not null check(length(btrim(scope)) between 1 and 4000),
  proposed_millimes bigint not null check(proposed_millimes > 0),
  artisan_name text not null check(length(btrim(artisan_name)) between 1 and 160),
  created_at timestamptz not null default clock_timestamp(),
  unique(award_item_id,operation_id)
);
alter table dao_private.private_replacement_proposals enable row level security;
revoke all on dao_private.private_replacement_proposals from public,anon,authenticated;

create function dao_private.prepare_private_replacement_v1(p_award uuid,p_operation uuid,
  p_scope text,p_millimes bigint,p_artisan text) returns uuid
language plpgsql security definer set search_path='' as $$
declare item public.award_items; prior dao_private.private_replacement_proposals; result uuid;
begin
  select * into item from public.award_items where id=p_award;
  if auth.uid() is null or not dao_private.account_active(auth.uid()) or item.id is null
    or not dao_private.owner(item.project_id) or not dao_private.is_existing_team_v2(item.project_id) then
    raise exception using errcode='42501',message='Intervention indisponible';
  end if;
  perform 1 from public.projects where id=item.project_id for no key update;
  if p_operation is null or p_scope is null or length(btrim(p_scope)) not between 1 and 4000
    or p_millimes is null or p_millimes <= 0 or p_artisan is null or length(btrim(p_artisan)) not between 1 and 160 then
    raise exception using errcode='22023',message='Périmètre, prix et artisan requis';
  end if;
  select * into prior from dao_private.private_replacement_proposals where award_item_id=p_award and operation_id=p_operation;
  if prior.id is not null then
    if prior.scope<>btrim(p_scope) or prior.proposed_millimes<>p_millimes or prior.artisan_name<>btrim(p_artisan)
      or prior.actor_id<>auth.uid() then raise exception using errcode='23514',message='Opération déjà utilisée'; end if;
    return prior.id;
  end if;
  if exists(select 1 from dao_private.private_replacement_releases where award_item_id=p_award) then
    raise exception using errcode='23514',message='Remplacement déjà préparé';
  end if;
  if not exists(select 1 from dao_private.private_intervention_interruptions where award_item_id=p_award) then
    raise exception using errcode='23514',message='Interruption requise';
  end if;
  insert into dao_private.private_replacement_proposals(award_item_id,operation_id,actor_id,scope,proposed_millimes,artisan_name)
    values(p_award,p_operation,auth.uid(),btrim(p_scope),p_millimes,btrim(p_artisan)) returning id into result;
  return result;
end $$;

create function public.prepare_private_replacement_v1(p_award uuid,p_operation uuid,p_scope text,p_millimes bigint,p_artisan text)
returns uuid language sql security invoker set search_path='' as
  $$select dao_private.prepare_private_replacement_v1($1,$2,$3,$4,$5)$$;
revoke all on function dao_private.prepare_private_replacement_v1(uuid,uuid,text,bigint,text),
  public.prepare_private_replacement_v1(uuid,uuid,text,bigint,text) from public,anon;
grant execute on function dao_private.prepare_private_replacement_v1(uuid,uuid,text,bigint,text),
  public.prepare_private_replacement_v1(uuid,uuid,text,bigint,text) to authenticated,service_role;

-- Release creates an independent private request. It does not cancel the original
-- award, rewrite the contract, or inherit payments, proofs, or history.
create table dao_private.private_replacement_releases (
  award_item_id uuid primary key references public.award_items(id),
  proposal_id uuid not null unique references dao_private.private_replacement_proposals(id),
  request_id uuid not null unique references public.project_requests(id),
  created_at timestamptz not null default clock_timestamp()
);
alter table dao_private.private_replacement_releases enable row level security;
revoke all on dao_private.private_replacement_releases from public,anon,authenticated;


create function dao_private.private_interventions_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid())
     or not dao_private.owner(p_project_id) or not dao_private.is_existing_team_v2(p_project_id) then
    raise exception using errcode='42501',message='Chantier indisponible';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'awardItemId',i.id,'requestId',i.request_id,'active',i.active,
    'agreedMillimes',i.agreed_millimes::text,
    'summary',dao_private.lot_money_summary(i.id),
    'proposal',(select jsonb_build_object('id',q.id,'scope',q.scope,'proposedMillimes',q.proposed_millimes::text,
      'artisanName',q.artisan_name,'createdAt',q.created_at,'releasedRequestId',(select r.request_id from dao_private.private_replacement_releases r where r.proposal_id=q.id)) from dao_private.private_replacement_proposals q
      where q.award_item_id=i.id order by q.created_at desc,q.id desc limit 1),
    'interruption',case when h.id is null then null else jsonb_build_object(
      'id',h.id,'reason',h.reason,'createdAt',h.created_at) end
  ) order by i.created_at,i.id)
  from public.award_items i left join dao_private.private_intervention_interruptions h on h.award_item_id=i.id
  where i.project_id=p_project_id), '[]'::jsonb);
end $$;

create function dao_private.interrupt_private_intervention_v1(p_award_item_id uuid,p_operation_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare item public.award_items; prior dao_private.private_intervention_interruptions; result uuid;
begin
  select * into item from public.award_items where id=p_award_item_id;
  if auth.uid() is null or not dao_private.account_active(auth.uid()) or item.id is null
    or not dao_private.owner(item.project_id) or not dao_private.is_existing_team_v2(item.project_id) then
    raise exception using errcode='42501',message='Intervention indisponible';
  end if;
  if p_operation_id is null or p_reason is null or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception using errcode='22023',message='Motif requis';
  end if;
  perform 1 from public.projects where id=item.project_id for no key update;
  -- Match the lock used by work-entry writers so interruption is a clear boundary.
  perform 1 from public.award_items where id=p_award_item_id for update;
  select * into item from public.award_items where id=p_award_item_id;
  select * into prior from dao_private.private_intervention_interruptions where award_item_id=item.id;
  if prior.id is not null then
    if prior.operation_id=p_operation_id and prior.actor_id=auth.uid() and prior.reason=btrim(p_reason) then return prior.id; end if;
    raise exception using errcode='23514',message='Intervention déjà interrompue';
  end if;
  if not item.active or not exists(select 1 from public.projects p where p.id=item.project_id
      and p.status not in ('closed','archived') and p.project_stage in ('started','in_progress')) then
    raise exception using errcode='23514',message='Intervention non active';
  end if;
  insert into dao_private.private_intervention_interruptions(award_item_id,operation_id,actor_id,reason)
    values(item.id,p_operation_id,auth.uid(),btrim(p_reason)) returning id into result;
  return result;
end $$;

create function public.private_interventions_v1(p_project_id uuid) returns jsonb
language sql security invoker set search_path='' as $$select dao_private.private_interventions_v1($1)$$;
create function public.interrupt_private_intervention_v1(p_award_item_id uuid,p_operation_id uuid,p_reason text) returns uuid
language sql security invoker set search_path='' as $$select dao_private.interrupt_private_intervention_v1($1,$2,$3)$$;
revoke all on function dao_private.private_interventions_v1(uuid),dao_private.interrupt_private_intervention_v1(uuid,uuid,text),
  public.private_interventions_v1(uuid),public.interrupt_private_intervention_v1(uuid,uuid,text) from public,anon;
grant execute on function dao_private.private_interventions_v1(uuid),dao_private.interrupt_private_intervention_v1(uuid,uuid,text),
  public.private_interventions_v1(uuid),public.interrupt_private_intervention_v1(uuid,uuid,text) to authenticated,service_role;

-- A new private lot is independent of the frozen project version and is never published.
create table dao_private.private_lot_additions (
  project_id uuid not null references public.projects(id),
  operation_id uuid not null,
  request_id uuid not null unique references public.project_requests(id),
  input_hash text not null,
  primary key(project_id,operation_id)
);
alter table dao_private.private_lot_additions enable row level security;
revoke all on dao_private.private_lot_additions from public,anon,authenticated;

create function dao_private.add_private_active_lot_v1(p_project_id uuid,p_operation_id uuid,
  p_trade_id uuid,p_title text,p_scope text,p_artisan_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare p public.projects; rid uuid; aid uuid:=gen_random_uuid(); prior dao_private.private_lot_additions; h text;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) or not dao_private.owner(p_project_id)
    or not dao_private.is_existing_team_v2(p_project_id) then
    raise exception using errcode='42501',message='Chantier indisponible';
  end if;
  if p_operation_id is null or p_trade_id is null or not exists(select 1 from public.trades where id=p_trade_id and active)
    or p_title is null or length(btrim(p_title)) not between 1 and 200
    or p_scope is null or length(btrim(p_scope)) not between 1 and 4000
    or p_artisan_name is null or length(btrim(p_artisan_name)) not between 1 and 160 then
    raise exception using errcode='22023',message='Lot ou artisan invalide';
  end if;
  select * into p from public.projects where id=p_project_id for no key update;
  h:=encode(sha256(convert_to(jsonb_build_array(p_trade_id,btrim(p_title),btrim(p_scope),btrim(p_artisan_name))::text,'UTF8')),'hex');
  select * into prior from dao_private.private_lot_additions where project_id=p_project_id and operation_id=p_operation_id;
  if prior.request_id is not null then
    if prior.input_hash<>h then raise exception using errcode='23514',message='Opération déjà utilisée'; end if;
    return prior.request_id;
  end if;
  if p.id is null or p.status in ('closed','archived') or p.project_stage not in ('started','in_progress') then
    raise exception using errcode='23514',message='Chantier non actif';
  end if;
  insert into public.project_requests(project_id,consultation_intent) values(p_project_id,'private') returning id into rid;
  insert into public.project_request_versions(request_id,project_id,version_no,trade_id,title,scope,budget_millimes)
    values(rid,p_project_id,1,p_trade_id,btrim(p_title),btrim(p_scope),null);
  insert into dao_private.existing_team_v2_artisans(id,project_id,display_name) values(aid,p_project_id,btrim(p_artisan_name));
  insert into dao_private.existing_team_v2_lots(request_id,project_id,artisan_id,draft_key,position)
    values(rid,p_project_id,aid,p_operation_id,1);
  insert into dao_private.private_lot_additions values(p_project_id,p_operation_id,rid,h);
  perform dao_private.audit_business(p_project_id,'private_lot_added','request',rid,jsonb_build_object('intent','private'));
  return rid;
end $$;
create function public.add_private_active_lot_v1(p_project_id uuid,p_operation_id uuid,p_trade_id uuid,
  p_title text,p_scope text,p_artisan_name text) returns uuid
language sql security invoker set search_path='' as $$select dao_private.add_private_active_lot_v1($1,$2,$3,$4,$5,$6)$$;
revoke all on function dao_private.add_private_active_lot_v1(uuid,uuid,uuid,text,text,text),
  public.add_private_active_lot_v1(uuid,uuid,uuid,text,text,text) from public,anon;
grant execute on function dao_private.add_private_active_lot_v1(uuid,uuid,uuid,text,text,text),
  public.add_private_active_lot_v1(uuid,uuid,uuid,text,text,text) to authenticated,service_role;
-- A client may revoke a participant without cancelling the awarded lot. Keep the
-- award/history intact while detaching only the live project-member link.
create or replace function dao_private.guard_existing_team_v2_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare group_id uuid;
begin
  if new.contractor_member_id is not distinct from old.contractor_member_id then return new; end if;
  select artisan_id into group_id from dao_private.existing_team_v2_lots where request_id=new.id;
  if group_id is not null then
    if new.contractor_member_id is null and old.contractor_member_id is not null
      and dao_private.owner(new.project_id)
      and exists(select 1 from public.project_members m where m.id=old.contractor_member_id
        and m.project_id=new.project_id and m.status='revoked' and m.participation_role='contractor') then
      return new;
    end if;
    if old.contractor_member_id is not null or new.contractor_member_id is null
      or not exists(select 1 from public.project_invitations i
        join dao_private.existing_team_v2_lots principal on principal.request_id=i.principal_request_id
        join public.project_members m on m.id=new.contractor_member_id and m.project_id=i.project_id
        join public.projects p on p.id=i.project_id
        where principal.artisan_id=group_id and i.project_id=new.project_id
          and i.expected_role='contractor' and i.status in ('pending','accepted')
          and i.expires_at>now() and i.claimant_id=auth.uid() and i.claimant_id=m.user_id
          and m.status='accepted' and m.participation_role='contractor'
          and i.claimant_approved_at is not null and i.claimant_approved_by=p.client_id
          and (i.status='pending' or i.accepted_by=auth.uid())) then
      raise exception using errcode='42501',message='Rattachement non autorisé';
    end if;
  end if;
  return new;
end;
$$;

create function dao_private.release_private_replacement_v1(p_proposal uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare q dao_private.private_replacement_proposals; i public.award_items;
  v public.project_request_versions; released uuid; newest uuid;
begin
  select * into q from dao_private.private_replacement_proposals where id=p_proposal;
  select * into i from public.award_items where id=q.award_item_id;
  if auth.uid() is null or not dao_private.account_active(auth.uid()) or i.id is null
    or not dao_private.owner(i.project_id) or not dao_private.is_existing_team_v2(i.project_id) then
    raise exception using errcode='42501',message='Proposition indisponible';
  end if;
  perform 1 from public.projects where id=i.project_id for no key update;
  perform 1 from public.award_items where id=i.id for update;
  select * into i from public.award_items where id=i.id;
  select request_id into released from dao_private.private_replacement_releases where award_item_id=i.id;
  if not exists(select 1 from dao_private.private_intervention_interruptions where award_item_id=i.id) then
    raise exception using errcode='23514',message='Interruption requise';
  end if;
  if released is not null then
    if exists(select 1 from dao_private.private_replacement_releases where award_item_id=i.id and proposal_id=q.id)
      then return released; end if;
    raise exception using errcode='23514',message='Remplacement déjà préparé';
  end if;
  select id into newest from dao_private.private_replacement_proposals where award_item_id=i.id
    order by created_at desc,id desc limit 1;
  if newest<>q.id then
    raise exception using errcode='23514',message='Proposition périmée';
  end if;
  select * into v from public.project_request_versions where request_id=i.request_id order by version_no desc limit 1;
  if v.request_id is null or v.trade_id is null then raise exception using errcode='23514',message='Lot d’origine indisponible'; end if;
  if lower(btrim(q.scope))=lower(btrim(v.scope)) then
    raise exception using errcode='23514',message='Le périmètre reprend le lot attribué à A',hint='replacement_overlap';
  end if;
  released:=dao_private.add_private_active_lot_v1(i.project_id,q.id,v.trade_id,v.title,q.scope,q.artisan_name);
  insert into dao_private.private_replacement_releases(award_item_id,proposal_id,request_id) values(i.id,q.id,released);
  return released;
end $$;
-- A released replacement reserves the original scope. The old request must
-- not receive a new active award while its replacement is being considered.
create function dao_private.guard_replaced_private_request() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.active and exists(select 1 from dao_private.private_replacement_releases r
    join public.award_items original on original.id=r.award_item_id
    where original.request_id=new.request_id) then
    raise exception using errcode='23514',message='Périmètre remplacé';
  end if;
  return new;
end $$;
create trigger guard_replaced_private_request before insert or update of active,request_id on public.award_items
  for each row execute function dao_private.guard_replaced_private_request();
revoke all on function dao_private.guard_replaced_private_request() from public,anon,authenticated;
create function public.release_private_replacement_v1(p_proposal uuid) returns uuid
language sql security invoker set search_path='' as $$select dao_private.release_private_replacement_v1($1)$$;
revoke all on function dao_private.release_private_replacement_v1(uuid),public.release_private_replacement_v1(uuid) from public,anon;
grant execute on function dao_private.release_private_replacement_v1(uuid),public.release_private_replacement_v1(uuid) to authenticated,service_role;

-- After interruption, new progress/intervention entries stop. Historical rows and
-- evidence remain readable; payment and contract commands use their existing paths.
create function dao_private.reject_interrupted_site_entry_v1() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.event_kind in ('progress','intervention') and exists(
    select 1 from dao_private.private_intervention_interruptions h
    where h.award_item_id=new.award_item_id
  ) then
    raise exception using errcode='23514',message='Intervention interrupted; no new work entries';
  end if;
  return new;
end $$;
create trigger reject_interrupted_site_entry_v1
  before insert on public.site_log_events
  for each row execute function dao_private.reject_interrupted_site_entry_v1();
revoke all on function dao_private.reject_interrupted_site_entry_v1() from public,anon,authenticated;

commit;
