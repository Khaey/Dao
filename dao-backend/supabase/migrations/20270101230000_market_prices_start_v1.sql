-- Prix du marché : départ le 29 décembre 2026, date choisie par le propriétaire et annoncée dans Conditions et Confidentialité (#1012).
-- Les autres réglages en vigueur sont repris. Sans effet si une date est déjà choisie. Un Admin peut toujours changer ou retirer la date.
begin;

insert into public.market_price_settings(quotes_from, effect, min_artisans, min_projects, months, min_gap_percent, max_change_percent, vat_percent,
  weight_recent, weight_awarded, weight_done, split_region, split_quality)
select date '2026-12-29', s.effect, s.min_artisans, s.min_projects, s.months, s.min_gap_percent, s.max_change_percent, s.vat_percent,
  s.weight_recent, s.weight_awarded, s.weight_done, s.split_region, s.split_quality
from (select * from public.market_price_settings order by id desc limit 1) s
where s.quotes_from is null;

commit;
