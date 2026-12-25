-- #523 — Une attribution qui porte un contrat signé ou un versement ne peut plus être annulée.
--
--   * cancel_award_item_atomic refusait déjà une attribution qui porte un dossier `contracts` ; elle ignorait
--     le contrat facultatif signé (#900) et les versements déclarés (#850), livrés depuis ;
--   * la garde est posée sur la ligne attribuée : elle vaut pour le Client, le Gestionnaire et l'Admin.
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

revoke all on function dao_private.award_cancellation_blockers(uuid, uuid[]), dao_private.guard_award_item_engagement()
  from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
