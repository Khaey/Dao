-- Indicative scenarios in TND per linear metre, not verified market quotes.
-- Mesh: https://trouver.tn/categorie/cloture-grillage (simple vs reinforced).
-- Wall: https://www.sayada-solidaire.org/wp-content/uploads/2023/06/Rapport-Financier-1.pdf#page=14
-- 2 m reference: 30 + 20 + 2*25 + 4*16 = 164. Rounded 160, upper scenario +50%.
-- One decorative face: https://www.lesculpteur.tn/categorie-produit/revetement-muraux/?per_page=18
-- 2 m allowance 2*45 to 2*60 incl. provisional placement allowance. Heights extrapolated.
-- Existing footing, no gate. Preserve every prior revision and any admin edits.
do $$
declare
  item record;
  touched integer := 0;
begin
  for item in
    select r.id, v.source_id, b.lo, b.hi, b.kind
    from (values
      ('mesh','low',20,40), ('mesh','medium',40,100), ('mesh','tall',60,120),
      ('wall','low',110,165), ('wall','medium',160,240), ('wall','tall',190,285),
      ('stone','low',164,237), ('stone','medium',250,360), ('stone','tall',303,435)
    ) b(kind,height,lo,hi)
    join public.btp_sim_rates r on r.code='cost.other.fence_'||b.kind||'.'||b.height||'.factice'
    join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=1
    join public.btp_sim_sources s on s.id=v.source_id and s.code='valeur-factice-dao'
    where r.current_revision=1 and r.verified_revision=1 and r.status='verified'
      and r.basis='unit' and r.measure='cost' and r.project_kind='other'
    order by r.code for update of r
  loop
    insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,source_id,source_locator,note)
    values (item.id,2,item.lo*1000,item.hi*1000,item.source_id,
      'Simulation indicative du 22/12/2026, hors portail et fondations neuves',
      case item.kind when 'mesh' then 'Grillage avec poteaux, hypothèse Trouver.tn'
      when 'wall' then 'Mur enduit sur support existant, extrapolation Sayada Solidaire'
      else 'Mur enduit avec une face décorative, hypothèse Sayada Solidaire et Le Sculpteur' end);
    update public.btp_sim_rates set current_revision=2, verified_revision=2, verified_at=now(), updated_at=now()
      where id=item.id;
    insert into public.btp_sim_rate_events(rate_id,revision,event_type,note)
      values(item.id,2,'imported','Révision des scénarios de démonstration au mètre linéaire, hors devis');
    touched := touched+1;
  end loop;
  if touched <> 9 then raise exception 'Unexpected fence catalogue state: % rows', touched; end if;
end $$;
