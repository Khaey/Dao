-- #836 — Le poste « Divers » détaillé en huit prix nommés, et deux prix corrigés (accord d'Ahmed, 28/12/2026).
-- Les huit prix reprennent la part qu'ils avaient dans « Divers » : aucun total du simulateur ne change. Tableau électrique et escalier en béton :
-- relevés de sites tunisiens et d'une liste de main-d'œuvre, HT, main-d'œuvre et matériaux compris ; ils restent des estimations.
-- Un prix changé entre-temps dans l'Admin est gardé. Rejouée, la migration ne change rien.
with seed(pos,code,unit,label,vavg,vmin,vmax,conditions) as (values
  (271,'dao_price_metal_frame','m2','Charpente et couverture métalliques',178500::bigint,142500::bigint,214000::bigint,'Au m² de hangar : ossature, bardage simple et couverture ; hors fondations'),
  (272,'dao_price_precast_fitout','m2','Fermeture et réseaux d’un hangar en béton',168000,134500,201500,'Au m² de hangar : façades, portes et réseaux ; hors structure'),
  (273,'dao_price_mesh_fence','m','Clôture grillagée de 2 m',57000,45500,68500,'Poteaux et grillage posés, hors portail'),
  (274,'dao_price_fence_cladding','m2','Habillage décoratif d’une clôture',42000,33500,50500,'Au m² de mur : pierre ou parement posé, en plus du mur enduit'),
  (275,'dao_price_common_parts','m2','Ascenseur et parties communes',38500,31000,46000,'Au m² d’immeuble de logements'),
  (276,'dao_price_office_fitout','m2','Équipement de bureaux',140000,112000,168000,'Au m² de bureaux : climatisation, faux plafonds et réseaux'),
  (277,'dao_price_basement_works','m2','Soutènement et réseaux d’un sous-sol',133000,106500,159500,'Au m² de sous-sol, hors fouille, béton et étanchéité'),
  (278,'dao_price_basement_fitout','m2','Aménagement d’un sous-sol complet',140000,112000,168000,'Au m² de sous-sol, en plus d’un simple parking')
), src as (select id from public.btp_sim_sources where code='liste-prix-dao'),
rates as (
  insert into public.btp_sim_rates(code,measure,project_kind,scope,variant,basis,label_fr,work_codes,position,status,current_revision,verified_revision,verified_at)
  select s.code,'work_price','price_list','work','all',s.unit,s.label,'{}'::text[],s.pos,'verified',1,1,now() from seed s cross join src
    where not exists(select 1 from public.btp_sim_rates r where r.code=s.code)
  returning id,code
), revisions as (
  insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,value_avg,source_id,source_locator,note)
  select r.id,1,s.vmin,s.vmax,s.vavg,src.id,'Part de « Divers » détaillée (28/12/2026)',s.conditions from rates r join seed s using(code) cross join src
)
insert into public.btp_sim_rate_events(rate_id,revision,event_type,note) select id,1,'imported','Part de « Divers » détaillée, déjà en ligne' from rates;

with target(code,was,low,average,high,conditions,mark) as (values
  ('btp_work_tableau_electrique',900000::bigint,300000::bigint,450000::bigint,700000::bigint,null::text,'Prix affichés par des sites tunisiens, décembre 2026'),
  ('btp_work_escalier_en_beton',2850000,1900000,2400000,3150000,null,'Listes de main-d’œuvre tunisiennes, décembre 2026'),
  ('dao_price_misc',70000,55000,70000,85000,'Lot de petits travaux divers : réparations, ferronnerie, évacuation','Gros postes sortis de « Divers » (28/12/2026)')
), current_price as (
  select r.id,v.revision,v.source_id,coalesce(t.conditions,v.note) note,t.low,t.average,t.high,t.mark
  from target t join public.btp_sim_rates r on r.code=t.code and r.measure='work_price' and r.status='verified' and r.verified_revision=r.current_revision
  join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.current_revision and v.value_avg=t.was and v.source_locator<>t.mark
), revisions as (
  insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_avg,value_max,source_id,source_locator,note)
  select id,revision+1,low,average,high,source_id,mark,note from current_price returning rate_id,revision,source_locator
), events as (
  insert into public.btp_sim_rate_events(rate_id,revision,event_type,note) select rate_id,revision,'revised',source_locator from revisions
)
update public.btp_sim_rates r set current_revision=v.revision,verified_revision=v.revision,verified_by=null,verified_at=now(),updated_at=now()
  from revisions v where v.rate_id=r.id;
