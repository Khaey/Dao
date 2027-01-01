-- D09: compare one median price per professional and period, then the median of those voices.
-- Additive correction; existing quote filters, distinct-voice thresholds, and settings are preserved.
begin;

create or replace function dao_private.market_price_trend_median(p_values jsonb) returns numeric
language sql immutable set search_path='' as $$
  with observations as (
    select x->>'voice' voice, (x->>'price')::numeric price
    from jsonb_array_elements(coalesce(p_values, '[]'::jsonb)) x
    where jsonb_typeof(x) = 'object' and nullif(x->>'voice', '') is not null and nullif(x->>'price', '') is not null
  ),
  per_voice as (
    select voice, percentile_cont(.5) within group (order by price::double precision)::numeric price
    from observations group by voice
  )
  select percentile_cont(.5) within group (order by price::double precision)::numeric from per_voice;
$$;

create or replace function dao_private.market_price_rows_v1() returns jsonb
language sql stable security definer set search_path='' as $$
  with s as (select * from public.market_price_settings order by id desc limit 1),
  q as materialized (select * from dao_private.market_price_quotes_v1()),
  centre as (select code, unit, percentile_cont(.5) within group (order by price)::numeric mid
    from (select code, unit, voice, avg(price) price from q where comparable group by 1,2,3) x group by 1,2),
  -- Un prix à plus de 50 % au-dessus du milieu, ou à moins des deux tiers, est écarté et compté à part.
  kept as (select q.* from q join centre c using (code, unit) where q.comparable and q.price between c.mid / 1.5 and c.mid * 1.5),
  prices as (select r.id, r.code, r.basis unit, r.label_fr, r.current_revision revision, v.value_avg amount, v.value_min low, v.value_max high
    from public.btp_sim_rates r join public.btp_sim_rate_revisions v on v.rate_id = r.id and v.revision = r.current_revision
    where r.measure = 'work_price' and r.basis <> 'package' and r.code like 'btp\_work\_%'),
  works as (select code, unit from prices union select q.code, q.unit from q where not exists (select 1 from public.btp_sim_rates r where r.code = q.code and r.measure = 'work_price')),
  -- Une source qui ne vient pas des devis D.A.O. : un tarif vérifié du registre, sinon les devis papier relevés par D.A.O.
  outside as (
    select distinct on (code) * from (
      select w.code, 'verified' kind, 1 rank, i.updated_at at,
        (v.amount_min_minor + v.amount_max_minor) / 2.0 / case when v.tax_basis = 'TTC' then 1 + coalesce(v.vat_rate_bp / 10000.0, s.vat_percent / 100.0) else 1 end amount
      from s join public.btp_price_items i on i.price_kind = 'observed' and i.status <> 'retired' and i.component = 'composite' and i.verified_revision is not null
      join public.btp_works w on w.id = i.work_id and w.catalog_version_id = i.catalog_version_id
      join public.btp_price_item_revisions v on v.item_id = i.id and v.revision = i.verified_revision
        and v.observed_on >= (now() - make_interval(months => s.months))::date and coalesce(v.valid_to, current_date) >= current_date
      join public.btp_price_sources src on src.id = i.source_id and src.data_nature = 'real'
      union all
      select p.code, 'paper', 2, v.created_at, v.value_avg from s join prices p on true join public.btp_sim_rate_revisions v on v.rate_id = p.id
        and v.source_locator = 'Devis et listes de prix tunisiens, novembre et décembre 2026' and v.created_at >= now() - make_interval(months => s.months)
    ) x order by code, rank, at desc
  ),
  stats as (
    select w.code, w.unit,
      (select count(distinct k.voice) from kept k where k.code = w.code and k.unit = w.unit)::int artisans,
      (select count(distinct k.project_id) from kept k where k.code = w.code and k.unit = w.unit)::int projects
    from works w
  ),
  base as (
    select t.*, p.label_fr, p.revision, p.amount, o.kind outside_kind, dao_private.market_price_round(o.amount) outside_amount,
      t.artisans >= s.min_artisans and t.projects >= s.min_projects enough, m.*
    from stats t cross join s left join prices p on p.code = t.code and p.unit = t.unit left join outside o on o.code = t.code
    left join lateral (select dao_private.market_price_round(dao_private.market_price_median(jsonb_agg(jsonb_build_object('price', k.price, 'voice', k.voice, 'weight', k.weight)))) market,
        dao_private.market_price_round(min(k.price)) low, dao_private.market_price_round(max(k.price)) high,
        min(k.quantity_milli) quantity_min, max(k.quantity_milli) quantity_max,
        dao_private.market_price_trend_median(coalesce(jsonb_agg(jsonb_build_object('price', k.price, 'voice', k.voice))
          filter (where k.sent_at >= now() - interval '90 days'), '[]'::jsonb)) recent,
        dao_private.market_price_trend_median(coalesce(jsonb_agg(jsonb_build_object('price', k.price, 'voice', k.voice))
          filter (where k.sent_at < now() - interval '90 days'), '[]'::jsonb)) earlier,
        count(distinct k.voice) filter (where k.sent_at >= now() - interval '90 days') recent_voices,
        count(distinct k.voice) filter (where k.sent_at < now() - interval '90 days') earlier_voices
      from kept k where k.code = t.code and k.unit = t.unit) m on true
  ),
  judged as (
    select b.*, case when recent_voices >= 2 and earlier_voices >= 2 and recent >= earlier * (1 + s.max_change_percent / 100.0) then 'rise'
        when recent_voices >= 2 and earlier_voices >= 2 and recent <= earlier * (1 - s.max_change_percent / 100.0) then 'fall' end trend,
      case when amount is null then market
        when market > amount * (1 + s.max_change_percent / 100.0) then greatest(amount, case when amount >= 10000 then floor(amount * (1 + s.max_change_percent / 100.0) / 1000) * 1000 else floor(amount * (1 + s.max_change_percent / 100.0) / 100) * 100 end)::bigint
        when market < amount * (1 - s.max_change_percent / 100.0) then least(amount, case when amount >= 12500 then ceil(amount * (1 - s.max_change_percent / 100.0) / 1000) * 1000 else ceil(amount * (1 - s.max_change_percent / 100.0) / 100) * 100 end)::bigint
        else market end proposed
    from base b cross join s
  ),
  decided as (
    select j.*, d.decision last_decision, d.created_at decided_at,
      case when not j.enough then 'wait'
        when s.effect = 'none' then 'shown'
        when j.proposed = j.amount or abs(j.market - j.amount) * 100 < j.amount * s.min_gap_percent then 'ok'
        -- Un prix gardé n'est reproposé que si les devis bougent encore d'autant ; un prix accepté, qu'avec assez de nouveaux devis.
        when d.decision = 'kept' and d.price_revision is not distinct from j.revision and abs(j.market - d.market_millimes) * 100 < d.market_millimes * s.min_gap_percent then 'kept'
        when d.decision = 'accepted' and (select count(distinct k.voice) from kept k where k.code = j.code and k.unit = j.unit and k.sent_at > d.created_at) < s.min_artisans then 'ok'
        else 'todo' end state
    from judged j cross join s left join lateral (select * from public.market_price_decisions x where x.work_code = j.code order by x.id desc limit 1) d on true
  )
  select coalesce(jsonb_agg(jsonb_build_object('code', d.code, 'unitCode', d.unit, 'label', coalesce(d.label_fr, (select w.label_fr from public.btp_works w join public.btp_catalog_versions cv on cv.id = w.catalog_version_id where w.code = d.code order by (cv.status = 'published') desc limit 1), d.code),
      'revision', d.revision, 'amount', d.amount, 'artisans', d.artisans, 'projects', d.projects, 'state', d.state,
      'trust', case when not d.enough then 'low' when d.outside_amount is not null and d.trend is null
        and abs(d.market - d.outside_amount) * 100 <= d.outside_amount * s.max_change_percent then 'good' else 'medium' end,
      'outside', case when d.outside_amount is not null then jsonb_build_object('kind', d.outside_kind, 'amount', d.outside_amount) end,
      'excluded', jsonb_build_object(
        'high', (select count(*) from q join centre c using (code, unit) where q.code = d.code and q.unit = d.unit and q.comparable and q.price > c.mid * 1.5),
        'low', (select count(*) from q join centre c using (code, unit) where q.code = d.code and q.unit = d.unit and q.comparable and q.price < c.mid / 1.5),
        'other', (select count(*) from q where q.code = d.code and q.unit = d.unit and not q.comparable)),
      'decision', case when d.last_decision is not null then jsonb_build_object('kind', d.last_decision, 'at', d.decided_at) end)
    || case when not d.enough then '{}'::jsonb else jsonb_build_object('market', d.market, 'proposed', d.proposed, 'low', d.low, 'high', d.high,
      'quantityMin', d.quantity_min, 'quantityMax', d.quantity_max, 'trend', d.trend, 'capped', d.proposed is distinct from d.market,
      'linked', exists (select 1 from kept k where k.code = d.code and k.unit = d.unit and k.linked),
      'regions', (select coalesce(jsonb_agg(distinct g.name_fr), '[]'::jsonb) from kept k join public.governorates g on g.id = k.governorate_id where k.code = d.code and k.unit = d.unit),
      -- Un prix séparé n'apparaît qu'avec le minimum d'Artisans dans la région ou la gamme.
      'byRegion', case when s.split_region then (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'amount', x.amount, 'artisans', x.artisans) order by x.name), '[]'::jsonb) from (
        select g.name_fr name, count(distinct k.voice) artisans, dao_private.market_price_round(dao_private.market_price_median(jsonb_agg(jsonb_build_object('price', k.price, 'voice', k.voice, 'weight', k.weight)))) amount
        from kept k join public.governorates g on g.id = k.governorate_id where k.code = d.code and k.unit = d.unit group by g.id, g.name_fr having count(distinct k.voice) >= s.min_artisans) x) end,
      'byQuality', case when s.split_quality then (select coalesce(jsonb_agg(jsonb_build_object('name', x.quality, 'amount', x.amount, 'artisans', x.artisans) order by x.amount), '[]'::jsonb) from (
        select k.quality, count(distinct k.voice) artisans, dao_private.market_price_round(dao_private.market_price_median(jsonb_agg(jsonb_build_object('price', k.price, 'voice', k.voice, 'weight', k.weight)))) amount
        from kept k where k.code = d.code and k.unit = d.unit and k.quality is not null group by k.quality having count(distinct k.voice) >= s.min_artisans) x) end) end
    order by d.code), '[]'::jsonb)
  from decided d cross join s;
$$;

commit;
