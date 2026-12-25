-- #395 — « Vérifié par D.A.O. » exige des pièces approuvées (décision du propriétaire, 25/12/2026) :
-- identité du représentant ET preuve d'activité (RNE ou patente). L'assurance est demandée, jamais bloquante.
-- Les professionnels déjà vérifiés le restent ; la règle s'applique à chaque nouvelle vérification.
begin;

create function dao_private.verification_pieces_ready(p_contractor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.contractor_files f
      where f.contractor_id=p_contractor and f.purpose='identity' and f.status='approved')
    and exists(select 1 from public.contractor_files f
      where f.contractor_id=p_contractor and f.purpose in ('registration','tax') and f.status='approved');
$$;

-- Porte sur toute décision prise par une personne connectée, quel que soit l'écran ou la commande.
-- Le service interne (sans utilisateur) n'est pas concerné.
create function dao_private.require_verification_pieces() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is not null and not dao_private.verification_pieces_ready(new.id) then
    raise exception using errcode='23514',
      message='Badge impossible : approuvez d’abord une pièce d’identité et une preuve d’activité (RNE ou patente)';
  end if;
  return new;
end;
$$;
create trigger require_verification_pieces before update of verification_status on public.contractor_profiles
  for each row when (new.verification_status='verified' and old.verification_status is distinct from 'verified')
  execute function dao_private.require_verification_pieces();

-- Une pièce exigée qui cesse d'être approuvée relance la vérification si le dossier n'est plus complet.
create function dao_private.verification_piece_lost() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if not dao_private.verification_pieces_ready(new.contractor_id) then
    update public.contractor_profiles set verification_status='pending'
      where id=new.contractor_id and verification_status='verified';
  end if;
  return new;
end;
$$;
create trigger verification_piece_lost after update of status on public.contractor_files
  for each row when (old.status='approved' and new.status<>'approved' and new.purpose in ('identity','registration','tax'))
  execute function dao_private.verification_piece_lost();

revoke all on function dao_private.verification_pieces_ready(uuid),dao_private.require_verification_pieces(),dao_private.verification_piece_lost()
  from public,anon,authenticated;

notify pgrst, 'reload schema';
commit;
