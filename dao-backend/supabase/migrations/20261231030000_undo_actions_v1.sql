-- #523 — Annuler une action : aperçu avant d'annuler une attribution, et remettre un lot retiré.
--
--   * l'aperçu en lecture seule dit, avant de confirmer, quels lots rouvrent ou ce qui empêche l'annulation ;
--   * un lot retiré d'un brouillon peut être remis tel quel, tant que le dossier est encore en préparation.
--
-- Le refus d'annuler une attribution engagée est déjà en base (20261227050000). Aucune donnée existante n'est modifiée.
begin;

create function dao_private.award_cancellation_preview_v1(p_award_item_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_item public.award_items; v_ids uuid[]; v_blockers text[];
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501', message='active authentication required'; end if;
  select * into v_item from public.award_items where id = p_award_item_id;
  if v_item.id is null or not (dao_private.owner(v_item.project_id) or dao_private.manages_project(v_item.project_id)) then
    raise exception using errcode='42501', message='award authorization required'; end if;
  -- Mêmes lots que cancel_award_item_atomic : un package indivisible se rouvre en entier.
  select array_agg(ai.id order by ai.id) into v_ids from public.award_items ai
  where ai.award_id = v_item.award_id and ai.active and (ai.id = v_item.id or exists (
    select 1 from public.bid_group_items selected join public.bid_groups g on g.id = selected.group_id and g.indivisible
    join public.bid_group_items member on member.group_id = g.id
    where selected.bid_item_id = v_item.bid_item_id and member.bid_item_id = ai.bid_item_id));
  v_blockers := dao_private.award_cancellation_blockers(v_item.award_id, coalesce(v_ids, '{}'));
  return jsonb_build_object('awardItemId', v_item.id, 'awardId', v_item.award_id, 'projectId', v_item.project_id,
    'contractorId', v_item.contractor_id, 'active', v_item.active,
    'allowed', v_item.active and cardinality(v_blockers) = 0, 'blockers', to_jsonb(v_blockers),
    'lots', coalesce((select jsonb_agg(coalesce((select v.title from public.project_request_versions v
        where v.request_id = ai.request_id order by v.version_no desc limit 1), 'Lot') order by ai.id)
      from public.award_items ai where ai.id = any(v_ids)), '[]'::jsonb));
end; $$;

create function public.award_cancellation_preview_v1(p_award_item_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.award_cancellation_preview_v1($1); $$;

-- Retour en arrière de withdraw_project_request : mêmes droits et mêmes conditions, le lot revient avec sa dernière version.
create function dao_private.restore_project_request(p_request_id uuid) returns public.project_requests
language plpgsql security definer set search_path='' as $$
declare v_request public.project_requests; v_version public.project_versions; v_request_version uuid;
begin
  if auth.uid() is null then raise exception using errcode='42501', message='authentication required'; end if;
  select * into v_request from public.project_requests where id = p_request_id for update;
  if v_request.id is null or not dao_private.can_prepare_project(v_request.project_id) then
    raise exception using errcode='42501', message='project ownership required'; end if;
  if v_request.status <> 'withdrawn' then
    raise exception using errcode='23514', message='Ce lot est déjà dans votre chantier.'; end if;
  select * into v_version from public.project_versions where project_id = v_request.project_id order by version_no desc limit 1 for update;
  if v_version.status is distinct from 'draft'
    or not exists (select 1 from public.projects where id = v_request.project_id and status = 'draft') then
    raise exception using errcode='23514', message='Le dossier n’est plus en préparation : ce lot ne peut plus être remis.'; end if;
  select id into v_request_version from public.project_request_versions where request_id = p_request_id order by version_no desc limit 1;
  update public.project_requests set status = 'open' where id = p_request_id returning * into v_request;
  insert into public.project_version_requests(project_id, project_version_id, request_version_id)
    values (v_request.project_id, v_version.id, v_request_version);
  return v_request;
end; $$;
create function public.restore_project_request(p_request_id uuid) returns public.project_requests
language sql security invoker set search_path='' as $$ select dao_private.restore_project_request($1); $$;

revoke all on function dao_private.award_cancellation_preview_v1(uuid), dao_private.restore_project_request(uuid) from public, anon, authenticated;
grant execute on function dao_private.award_cancellation_preview_v1(uuid), dao_private.restore_project_request(uuid) to authenticated, service_role;
revoke all on function public.award_cancellation_preview_v1(uuid), public.restore_project_request(uuid) from public, anon;
grant execute on function public.award_cancellation_preview_v1(uuid), public.restore_project_request(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
