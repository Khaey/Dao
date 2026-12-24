-- #880 — Situation du paiement d'un chantier calculée depuis les versements (décision d'Ahmed, 24/12/2026).
-- Lecture seule : rien n'est payé, dû ni réceptionné. Sans versement déclaré, le statut choisi à la main reste affiché.
begin;

-- Attributions actives seulement. null : aucun versement en cours, le statut manuel s'applique.
--   unpaid : aucun versement confirmé ; paid : chaque lot attribué est couvert par ses versements confirmés ;
--   partial : le reste. Le trop-versé d'un lot ne compense jamais un autre lot.
create function dao_private.project_payment_status(p_project_id uuid) returns text
language sql stable security definer set search_path='' as $$
  with items as materialized (
    select ai.id from public.award_items ai where ai.project_id = p_project_id and dao_private.lot_award_active(ai.id)
      and exists (select 1 from public.lot_payments p where p.project_id = p_project_id)
  ), money as (
    select (m.s->>'confirmedMillimes')::bigint confirmed, (m.s->>'revisedMillimes')::bigint revised,
      (m.s->>'confirmedCount')::int + (m.s->>'pendingCount')::int + (m.s->>'disputedCount')::int live
    from items i cross join lateral (select dao_private.lot_money_summary(i.id) s) m
  )
  select case when coalesce(sum(live), 0) = 0 then null
    when sum(confirmed) = 0 then 'unpaid'
    when bool_and(confirmed >= revised) then 'paid'
    else 'partial' end
  from money;
$$;

-- Le Client et le Gestionnaire affecté lisent le statut. Un membre ou un titulaire sait seulement qu'il est automatique :
-- l'état des paiements des autres lots ne lui est pas révélé.
create function dao_private.project_payment_status_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v text; v_full boolean; v_holder boolean;
begin
  if auth.uid() is null or p_project_id is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501', message='active authentication required';
  end if;
  v_full := dao_private.owner(p_project_id) or dao_private.manages_project(p_project_id);
  v_holder := exists (select 1 from public.award_items ai where ai.project_id = p_project_id
    and dao_private.lot_award_active(ai.id) and dao_private.lot_payment_party(ai.id) = 'contractor');
  if not v_full and not v_holder and not dao_private.can_prepare_project(p_project_id) and not dao_private.project_member(p_project_id) then
    raise exception using errcode='42501', message='project party required';
  end if;
  v := dao_private.project_payment_status(p_project_id);
  return jsonb_build_object('projectId', p_project_id, 'automatic', v is not null, 'status', case when v_full then v end,
    'canOpenPayments', v_full or v_holder);
end; $$;

-- Dès que le statut est calculé, le suivi n'écrase plus la valeur manuelle conservée.
create or replace function dao_private.update_project_tracking(p_project_id uuid,p_stage text,p_payment_status text) returns public.projects
language plpgsql security definer set search_path='' as $$
declare v public.projects;
begin
  if auth.uid() is null or not dao_private.can_prepare_project(p_project_id) then
    raise exception using errcode='42501',message='project preparation required';
  end if;
  update public.projects set project_stage=p_stage,
    payment_status=case when dao_private.project_payment_status(p_project_id) is null then p_payment_status else payment_status end
    where id=p_project_id and status<>'archived' returning * into v;
  if v.id is null then raise exception using errcode='23514',message='project is unavailable'; end if;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'tracking_updated','project',v.id,jsonb_build_object('project_stage',p_stage,'payment_status',v.payment_status));
  return v;
end;
$$;

-- Une invitation n'annonce plus un statut manuel dépassé, ni l'état calculé des paiements.
create or replace function dao_private.preview_project_invitation(p_token text) returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  v public.project_invitations;
  p public.projects;
  pv public.project_versions;
  v_name text;
  v_location text;
  v_lots jsonb;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;

  select * into v
  from public.project_invitations
  where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
    and status='pending'
    and expires_at>now();

  if v.id is null then return null; end if;

  select * into p from public.projects where id=v.project_id;
  if p.status='archived' then return null; end if;

  select * into pv
  from public.project_versions
  where project_id=p.id
  order by version_no desc
  limit 1;

  select coalesce(c.business_name,pr.display_name,'Participant D.A.O') into v_name
  from auth.users u
  left join public.contractor_profiles c on c.user_id=u.id
  left join public.profiles pr on pr.user_id=u.id
  where u.id=v.created_by;

  select concat_ws(' · ',g.name_fr,d.name_fr,l.name_fr) into v_location
  from public.governorates g
  left join public.delegations d on d.id=pv.delegation_id
  left join public.localities l on l.id=pv.locality_id
  where g.id=pv.governorate_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id',q.id,
        'title',r.title,
        'scope',r.scope,
        'budget_millimes',r.budget_millimes
      )
      order by r.title
    ),
    '[]'::jsonb
  )
  into v_lots
  from public.project_requests q
  join lateral (
    select title,scope,budget_millimes
    from public.project_request_versions
    where request_id=q.id
    order by version_no desc
    limit 1
  ) r on true
  where q.project_id=p.id
    and q.status<>'withdrawn'
    and (v.principal_request_id is null or q.id=v.principal_request_id);

  return jsonb_build_object(
    'project_id',p.id,
    'title',pv.title,
    'description',pv.description,
    'inviter_name',v_name,
    'location',v_location,
    'expected_role',v.expected_role,
    'principal_request_id',v.principal_request_id,
    'project_stage',p.project_stage,
    'payment_status',case when dao_private.project_payment_status(p.id) is null then p.payment_status else 'not_set' end,
    'lots',v_lots
  );
end;
$$;

revoke all on function dao_private.project_payment_status(uuid), dao_private.project_payment_status_v1(uuid) from public, anon, authenticated;
grant execute on function dao_private.project_payment_status_v1(uuid) to authenticated, service_role;
create function public.project_payment_status_v1(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.project_payment_status_v1($1); $$;
revoke all on function public.project_payment_status_v1(uuid) from public, anon;
grant execute on function public.project_payment_status_v1(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
