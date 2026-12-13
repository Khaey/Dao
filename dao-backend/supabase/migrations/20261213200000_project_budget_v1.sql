-- #619 C6 — Budget consolidé du chantier (lecture agrégée, informative) :
--   prévu (estimation privée #551 : dernière estimation approuvée, sinon calculée), attribué (montants des offres
--   attribuées), modifications nettes acceptées (incidence prix C7, périmètre accepté ET prix accepté),
--   situations de travaux (quantités seulement, aucun montant) et, par lot, couverture de l'estimation
--   (ouvrages actifs du lot dont l'ouvrage canonique a une ligne chiffrée dans l'estimation).
-- Accessible avant attribution. Lecture réservée au Client propriétaire et au gestionnaire affecté : l'estimation
-- est privée, un Artisan ou un concurrent ne voit jamais les montants d'un autre. Aucune écriture, aucun effet
-- contractuel, financier ou d'échéancier. Montants en millimes entiers (texte).
begin;

create function dao_private.project_budget_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_est public.btp_estimates; v_rev public.btp_estimate_revisions; v_revno integer; v_lots jsonb; v_awarded jsonb; v_changes jsonb;
  v_situations jsonb; v_priced uuid[];
begin
  if auth.uid() is null or p_project_id is null or not dao_private.account_active(auth.uid())
     or not (dao_private.owner(p_project_id) or dao_private.manages_project(p_project_id)) then
    raise exception using errcode='42501', message='project budget access required';
  end if;
  -- Estimation retenue : la plus récemment modifiée ; révision approuvée si elle existe, sinon la révision courante.
  select * into v_est from public.btp_estimates where project_id = p_project_id order by updated_at desc, id limit 1;
  if v_est.id is not null then
    v_revno := coalesce(v_est.approved_revision, v_est.current_revision);
    select * into v_rev from public.btp_estimate_revisions where estimate_id = v_est.id and revision = v_revno;
    v_priced := coalesce((select array_agg(distinct (l->>'workId')::uuid) from jsonb_array_elements(v_rev.result->'lines') l
      where l->>'status' in ('priced','priced_components') and l->>'workId' is not null), '{}'::uuid[]);
  else v_priced := '{}'::uuid[];
  end if;

  with lots as (
    select r.id request_id, (select v.title from public.project_request_versions v where v.request_id = r.id order by v.version_no desc limit 1) title,
      r.status, (select v.budget_millimes from public.project_request_versions v where v.request_id = r.id order by v.version_no desc limit 1) client_budget
    from public.project_requests r where r.project_id = p_project_id
  ), items as (
    select i.request_id, count(*) filter (where true) total,
      count(*) filter (where i.work_id is not null and i.work_id = any(v_priced)) priced
    from public.project_work_items i where i.project_id = p_project_id and i.status = 'active' group by i.request_id
  ), awards as (
    select ai.id award_item_id, ai.request_id, ai.agreed_millimes, cp.business_name
    from public.award_items ai
    join public.awards a on a.id = ai.award_id and a.project_id = ai.project_id and a.status <> 'cancelled'
    join public.contractor_profiles cp on cp.id = ai.contractor_id
    where ai.project_id = p_project_id and ai.active
  ), net as (
    select c.award_item_id,
      sum(case when e.effect = 'moins_value' then -e.amount_millimes else e.amount_millimes end) net_millimes,
      count(*) accepted_count
    from public.lot_scope_changes c
    join public.lot_scope_change_price_events e on e.scope_change_id = c.id and e.event_type = 'accepted'
    where c.project_id = p_project_id and c.state = 'accepted' group by c.award_item_id
  ), pending as (
    select c.award_item_id, count(*) n from public.lot_scope_changes c
    where c.project_id = p_project_id and c.state = 'pending' group by c.award_item_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'requestId', l.request_id, 'title', l.title, 'status', l.status, 'clientBudgetMillimes', l.client_budget::text,
      'coverage', jsonb_build_object('totalItems', coalesce(it.total, 0), 'pricedItems', coalesce(it.priced, 0),
        'status', case when coalesce(it.total, 0) = 0 then 'no_items' when it.priced = it.total then 'complete'
                       when it.priced = 0 then 'unavailable' else 'partial' end),
      'awarded', case when aw.award_item_id is null then null else jsonb_build_object('awardItemId', aw.award_item_id,
        'contractorName', aw.business_name, 'amountMillimes', aw.agreed_millimes::text,
        'netChangesMillimes', coalesce(n.net_millimes, 0)::text, 'acceptedPriceChanges', coalesce(n.accepted_count, 0),
        'pendingScopeChanges', coalesce(p.n, 0),
        'revisedMillimes', (aw.agreed_millimes + coalesce(n.net_millimes, 0))::text) end)
      order by l.title, l.request_id), '[]'::jsonb)
    into v_lots
  from lots l left join items it on it.request_id = l.request_id
  left join awards aw on aw.request_id = l.request_id
  left join net n on n.award_item_id = aw.award_item_id
  left join pending p on p.award_item_id = aw.award_item_id;

  select jsonb_build_object('count', count(*), 'amountMillimes', coalesce(sum(ai.agreed_millimes), 0)::text)
    into v_awarded from public.award_items ai join public.awards a on a.id = ai.award_id and a.project_id = ai.project_id and a.status <> 'cancelled'
    where ai.project_id = p_project_id and ai.active;
  select jsonb_build_object('acceptedCount', count(*), 'netMillimes', coalesce(sum(case when e.effect = 'moins_value' then -e.amount_millimes else e.amount_millimes end), 0)::text,
      'plusMillimes', coalesce(sum(e.amount_millimes) filter (where e.effect = 'plus_value'), 0)::text,
      'minusMillimes', coalesce(sum(e.amount_millimes) filter (where e.effect = 'moins_value'), 0)::text)
    into v_changes from public.lot_scope_changes c
    join public.lot_scope_change_price_events e on e.scope_change_id = c.id and e.event_type = 'accepted'
    join public.award_items ai on ai.id = c.award_item_id and ai.active
    where c.project_id = p_project_id and c.state = 'accepted';
  select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) into v_situations
    from (select status, count(*) n from public.site_work_situations where project_id = p_project_id group by status) s;

  return jsonb_build_object('projectId', p_project_id, 'nonContractual', true, 'currency', 'TND',
    'planned', case when v_est.id is null then jsonb_build_object('available', false) else jsonb_build_object('available', true,
      'estimateId', v_est.id, 'label', v_est.label, 'approved', v_est.approved_revision is not null and v_est.approved_revision = v_revno,
      'revision', v_revno, 'mode', v_rev.mode, 'referenceDate', v_rev.reference_date, 'coverage', v_rev.result->'coverage',
      'totals', v_rev.result->'totals') end,
    'awarded', v_awarded, 'acceptedChanges', v_changes,
    'revisedAwardedMillimes', ((v_awarded->>'amountMillimes')::bigint + (v_changes->>'netMillimes')::bigint)::text,
    'situations', jsonb_build_object('byStatus', v_situations, 'quantityOnly', true),
    'lots', v_lots);
end; $$;

revoke all on function dao_private.project_budget_v1(uuid) from public, anon, authenticated;
grant execute on function dao_private.project_budget_v1(uuid) to authenticated, service_role;
create function public.project_budget_v1(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.project_budget_v1($1); $$;
revoke all on function public.project_budget_v1(uuid) from public, anon;
grant execute on function public.project_budget_v1(uuid) to authenticated, service_role;

commit;
