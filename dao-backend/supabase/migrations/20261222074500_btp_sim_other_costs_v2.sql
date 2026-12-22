-- Indicative simulator scenarios only. No replacement of professional or private prices.
-- Extension tiers interpolate the published horizontal envelope, not a rooftop addition.
do $$
declare x record;
  n integer := 0;
begin
  for x in
    select r.id,v.source_id,b.lo,b.hi,b.url,b.details
    from (values
      ('hangar.metal',450,750,180,400,'https://trouver.tn/categorie/charpente-metallique-hangar','Hangar simple, charpente métallique et couverture.'),
      ('pool.concrete',1800,2600,1600,2100,'https://protunisie.com/piscinistes/prix-construction-piscine-tunisie/','Béton armé avec équipements de base, par m² de bassin.'),
      ('extension.standard',1100,1550,1000,1550,'https://www.medina-construction.tn/wiki/prix-extension-maison-tunisie/','Extension au sol, hypothèse standard.'),
      ('extension.premium',1700,2350,1700,2000,'https://www.medina-construction.tn/wiki/prix-extension-maison-tunisie/','Extension au sol, hypothèse premium.')
    ) b(k,old_lo,old_hi,lo,hi,url,details)
    join public.btp_sim_rates r on r.code='cost.other.'||b.k||'.factice'
    join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=1
    join public.btp_sim_sources s on s.id=v.source_id and s.code='valeur-factice-dao'
    where r.current_revision=1 and r.verified_revision=1 and r.status='verified'
      and r.measure='cost' and r.project_kind='other' and r.basis='m2'
      and v.value_min=b.old_lo*1000 and v.value_max=b.old_hi*1000
    order by r.code for update of r
  loop
    insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,source_id,source_locator,note)
      values(x.id,2,x.lo*1000,x.hi*1000,x.source_id,x.url,x.details);
    update public.btp_sim_rates set current_revision=2, verified_revision=2, verified_at=now(), updated_at=now() where id=x.id;
    insert into public.btp_sim_rate_events(rate_id,revision,event_type,note)
      values(x.id,2,'imported','Simulation indicative du 22/12/2026. '||x.details);
    n := n+1;
  end loop;
  if n<>4 then raise exception 'Unexpected simulator rates: % of 4',n; end if;
end $$;
