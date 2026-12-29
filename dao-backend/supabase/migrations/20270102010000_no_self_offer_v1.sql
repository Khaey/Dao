-- Un compte à la fois Client et Artisan ne répond pas à son propre chantier et ne se l'attribue pas
-- (décision du propriétaire, 29/12/2026, #1057). Seul le Client du chantier compte : l'Artisan qui a créé le chantier
-- de son client peut toujours y répondre. Retirer une ancienne offre reste possible.
begin;

create function dao_private.refuse_self_offer() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.projects p join public.contractor_profiles c on c.user_id=p.client_id
      where p.id=new.project_id and c.id=new.contractor_id) then
    raise exception using errcode='23514', hint='self_offer', message=case when tg_table_name='award_items'
      then 'Vous ne pouvez pas vous attribuer un lot de votre propre chantier.'
      else 'Ce chantier est le vôtre : vous ne pouvez pas y répondre comme Artisan.' end;
  end if;
  return new;
end; $$;
revoke all on function dao_private.refuse_self_offer() from public, anon, authenticated;

create trigger refuse_self_offer before insert on public.bids
  for each row execute function dao_private.refuse_self_offer();
create trigger refuse_self_offer_version before insert on public.bid_versions
  for each row execute function dao_private.refuse_self_offer();
-- Brouillon commencé avant cette règle, ou avant que le compte ne devienne le Client du chantier.
create trigger refuse_self_offer_submission before update of status on public.bid_versions
  for each row when (old.status='draft' and new.status='submitted') execute function dao_private.refuse_self_offer();
create trigger refuse_self_award before insert on public.award_items
  for each row execute function dao_private.refuse_self_offer();

commit;
