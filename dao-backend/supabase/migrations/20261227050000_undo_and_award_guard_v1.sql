-- #523 — Annuler une action : remettre un lot retiré, et ne jamais défaire un engagement en annulant une attribution.
--
--   * l'annulation P2.1 (cancel_award_item_atomic) refusait déjà une attribution qui porte un dossier `contracts` ;
--     elle ignorait le contrat facultatif signé (#900) et les versements déclarés (#850), livrés depuis ;
--   * la garde est posée sur la ligne attribuée : elle vaut pour le Client, le Gestionnaire et l'Admin ;
--   * l'aperçu en lecture seule dit, avant de confirmer, quels lots rouvrent ou ce qui empêche l'annulation.
--
--   * un lot retiré d'un brouillon peut être remis tel quel, tant que le dossier est encore en préparation.
--
-- Rien n'est annulé automatiquement. Aucune donnée existante n'est modifiée.
begin;

-- Un brouillon de contrat ou un essai en ligne n'engage personne. Un versement retiré, remplacé ou annulé non plus.
create function dao_private.award_cancellation_blockers(p_award_id uuid, p_item_ids uuid[]) returns text[]
language sql stable security definer set search_path='' as $$
  select array_remove(array[
    case when exists (select 1 from public.contracts c where c.award_id = p_award_id)
      or exists (select 1 from public.award_items ai join public.project_requests r on r.id = ai.request_id
        where ai.id = any(p_item_ids) and r.status = 'contracted') then 'dao_contract' end,
    case when exists (select 1 from public.work_contracts w where w.award_id = p_award_id
      and dao_private.work_contract_state(w.id) in ('to_confirm','confirmed','disputed')) then 'signed_contract' end,
    case when exists (select 1 from public.lot_payments p where p.award_item_id = any(p_item_ids)
      and dao_private.lot_payment_state(p.id) in ('declared','confirmed','disputed')) then 'payment' end
  ], null);
$$;

create function dao_private.guard_award_item_engagement() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_blockers text[];
begin
  -- Même ordre de verrous que les versements (ligne attribuée) puis le contrat (attribution).
  perform 1 from public.awards where id = OLD.award_id for update;
  v_blockers := dao_private.award_cancellation_blockers(OLD.award_id, array[OLD.id]);
  if 'signed_contract' = any(v_blockers) then
    raise exception using errcode='23514', hint='award_signed_contract',
      message='Un contrat signé a été déposé pour cette attribution : elle ne peut plus être annulée ici.'; end if;
  if 'payment' = any(v_blockers) then
    raise exception using errcode='23514', hint='award_payment',
      message='Un versement est enregistré sur ce lot : l’attribution ne peut pas être annulée tant qu’il est en cours ou confirmé.'; end if;
  return NEW;
end; $$;
create trigger guard_award_item_engagement before update of active on public.award_items
  for each row when (OLD.active and not NEW.active) execute function dao_private.guard_award_item_engagement();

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

revoke all on function dao_private.award_cancellation_blockers(uuid, uuid[]), dao_private.guard_award_item_engagement(),
  dao_private.award_cancellation_preview_v1(uuid), dao_private.restore_project_request(uuid) from public, anon, authenticated;
grant execute on function dao_private.award_cancellation_preview_v1(uuid), dao_private.restore_project_request(uuid) to authenticated, service_role;
revoke all on function public.award_cancellation_preview_v1(uuid), public.restore_project_request(uuid) from public, anon;
grant execute on function public.award_cancellation_preview_v1(uuid), public.restore_project_request(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
