-- Analyse des devis montrée aux Clients (#1012) : prix D.A.O. acceptés par l'architecte, accord rapporté par le propriétaire le 29 décembre 2026.
-- Les autres réglages en vigueur sont repris. Sans effet si l'analyse est déjà ouverte. Un Admin peut toujours la refermer.
begin;

insert into public.market_price_settings(quotes_from, effect, min_artisans, min_projects, months, min_gap_percent, max_change_percent, vat_percent,
  weight_recent, weight_awarded, weight_done, split_region, split_quality, client_analysis)
select s.quotes_from, s.effect, s.min_artisans, s.min_projects, s.months, s.min_gap_percent, s.max_change_percent, s.vat_percent,
  s.weight_recent, s.weight_awarded, s.weight_done, s.split_region, s.split_quality, true
from (select * from public.market_price_settings order by id desc limit 1) s
where not s.client_analysis;

commit;
