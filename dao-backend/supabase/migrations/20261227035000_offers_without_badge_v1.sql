-- #395 — Le badge « Vérifié par D.A.O. » est facultatif (décision du propriétaire, 25/12/2026).
-- Un professionnel non encore vérifié peut consulter, questionner et répondre aux chantiers.
-- Un compte refusé ou suspendu reste bloqué, comme pour les demandes directes ; l'annuaire, la fiche
-- et les réalisations publiques restent réservés aux professionnels vérifiés.
begin;

-- Seule la condition d'accès change ; le reste des fonctions est conservé à l'identique.
do $$
declare
  t record; d text; n text;
  a constant text := $a$verification_status='verified'$a$;
  b constant text := $b$verification_status in ('pending','verified')$b$;
begin
  for t in select * from (values
    ('dao_private.publication(uuid)',1),
    ('dao_private.create_bid_draft(uuid)',2),
    ('dao_private.upsert_bid_item(uuid,uuid,uuid,bigint,integer,text,text)',1),
    ('dao_private.submit_bid_version(uuid)',1),
    ('public.propose_bid_counter(uuid,bigint,text,uuid)',1),
    ('dao_private.rfi_user_eligible(uuid,uuid)',1)
  ) v(fn,hits) loop
    d := pg_get_functiondef(t.fn::regprocedure);
    n := replace(replace(d,a,b),'verified contractor role required','active contractor role required');
    if (length(d)-length(replace(d,a,''))) / length(a) <> t.hits then
      raise exception '%: anchor count changed',t.fn;
    end if;
    execute n;
  end loop;
end $$;

-- Le Client voit, pour les offres qu'il peut lire, lesquelles viennent d'un professionnel vérifié.
create function public.publication_verified_contractors(p_publication_id uuid) returns uuid[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(distinct cp.id),'{}')
  from public.publications p
  join public.bids b on b.project_id=p.project_id
  join public.contractor_profiles cp on cp.id=b.contractor_id and cp.verification_status='verified'
  where p.id=p_publication_id
    and (dao_private.staff() or dao_private.owner(p.project_id))
    and exists(select 1 from public.bid_versions v where v.bid_id=b.id and v.submitted_at is not null);
$$;
revoke all on function public.publication_verified_contractors(uuid) from public,anon,authenticated;
grant execute on function public.publication_verified_contractors(uuid) to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
