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
  perform 1 from public.projects where id=item.project_id for update;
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
  select * into p from public.projects where id=p_project_id for update;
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
commit;
