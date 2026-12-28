-- Prix du marché : ce que les devis des Artisans disent d'un prix D.A.O., et la décision d'un Admin (#1012).
-- Rien n'est automatique : un prix proposé ne change la liste unique (btp_sim_rates) qu'après « Accepter ce prix ».
-- Aucun devis n'est lu tant que quotes_from est vide : cette date suit l'annonce dans Conditions et Confidentialité.
-- Seuls des résultats groupés sortent d'ici : jamais le nom, le devis ou le prix d'un Artisan en particulier.
begin;

create table public.market_price_settings (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default clock_timestamp(),
  actor_id uuid references auth.users,
  quotes_from date,
  effect text not null default 'propose' check (effect in ('none','propose')),
  min_artisans integer not null default 5 check (min_artisans between 3 and 50),
  min_projects integer not null default 3 check (min_projects between 2 and 50),
  months integer not null default 12 check (months between 1 and 60),
  min_gap_percent integer not null default 10 check (min_gap_percent between 1 and 100),
  max_change_percent integer not null default 20 check (max_change_percent between 1 and 50),
  vat_percent integer not null default 19 check (vat_percent between 0 and 30),
  weight_recent boolean not null default true,
  weight_awarded boolean not null default true,
  weight_done boolean not null default true,
  split_region boolean not null default false,
  split_quality boolean not null default false
);
insert into public.market_price_settings default values;

create table public.market_price_decisions (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default clock_timestamp(),
  actor_id uuid not null references auth.users,
  work_code text not null,
  unit_code text not null references public.btp_units,
  decision text not null check (decision in ('accepted','kept')),
  price_revision integer,
  current_millimes bigint check (current_millimes > 0),
  market_millimes bigint not null check (market_millimes > 0),
  proposed_millimes bigint not null check (proposed_millimes > 0),
  settings_id bigint not null references public.market_price_settings,
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object')
);
create index market_price_decisions_work_idx on public.market_price_decisions(work_code, id desc);
create index market_price_decisions_settings_idx on public.market_price_decisions(settings_id);
create index market_price_decisions_actor_idx on public.market_price_decisions(actor_id);
create index market_price_decisions_unit_idx on public.market_price_decisions(unit_code);
create index market_price_settings_actor_idx on public.market_price_settings(actor_id) where actor_id is not null;

create trigger market_price_settings_append_only before update or delete on public.market_price_settings
  for each row execute function dao_private.append_only();
create trigger market_price_decisions_append_only before update or delete on public.market_price_decisions
  for each row execute function dao_private.append_only();
alter table public.market_price_settings enable row level security;
alter table public.market_price_decisions enable row level security;
revoke all on public.market_price_settings, public.market_price_decisions from public, anon, authenticated;
grant all on public.market_price_settings, public.market_price_decisions to service_role;

-- Même arrondi que l'écran des prix : au dinar à partir de 10 TND, sinon à 100 millimes.
create function dao_private.market_price_round(p_value numeric) returns bigint
language sql immutable set search_path='' as $$
  select greatest(100, case when p_value >= 10000 then round(p_value / 1000) * 1000 else round(p_value / 100) * 100 end)::bigint;
$$;

-- Prix de devis comparables, un par Artisan, chantier et ouvrage : la dernière version envoyée, jamais un devis retiré.
-- « voice » réunit les comptes qui partagent un téléphone, un matricule fiscal ou un registre : ils comptent pour un seul Artisan.
create function dao_private.market_price_quotes_v1()
returns table(code text, unit text, voice uuid, project_id uuid, price numeric, comparable boolean, linked boolean,
  sent_at timestamptz, governorate_id uuid, quality text, quantity_milli bigint, weight numeric)
language sql stable security definer set search_path='' as $$
  with recursive s as (select * from public.market_price_settings order by id desc limit 1),
  lines as (
    select distinct on (cp.user_id, bv.project_id, l.work_code, l.unit_code)
      l.work_code code, l.unit_code unit, cp.user_id, pr.client_id, bv.project_id, l.unit_price_millimes, l.price_tax, l.supply, l.delivery, l.quality,
      l.quantity_milli, bv.submitted_at, pub.governorate_id, l.bid_item_id
    from s
    join public.bid_versions bv on bv.submitted_at >= (s.quotes_from::timestamp at time zone 'Africa/Tunis')
      and bv.submitted_at >= now() - make_interval(months => s.months) and bv.status in ('submitted','expired')
      and not exists (select 1 from public.bid_versions n where n.bid_id = bv.bid_id and n.version_no > bv.version_no and n.submitted_at is not null)
    join public.bid_quote_lines l on l.bid_version_id = bv.id and l.work_code is not null and l.unit_code <> 'package' and l.unit_price_millimes > 0
    join public.contractor_profiles cp on cp.id = bv.contractor_id and cp.verification_status not in ('rejected','suspended')
    join public.projects pr on pr.id = bv.project_id
    left join public.publications pub on pub.id = bv.publication_id
    order by cp.user_id, bv.project_id, l.work_code, l.unit_code, bv.submitted_at desc, bv.id
  ),
  people as (select user_id from lines union select client_id from lines),
  marks as (
    select p.user_id, 'phone:' || c.phone_e164 mark from people p join public.profile_contacts c using (user_id) where c.phone_e164 is not null
    union select p.user_id, v.mark from people p join public.contractor_profiles cp using (user_id) join public.contractor_profile_details d on d.contractor_id = cp.id
      cross join lateral (values ('phone:' || nullif(d.professional_phone,'')), ('phone:' || nullif(d.whatsapp_phone,'')),
        ('tax:' || nullif(regexp_replace(lower(d.tax_identifier),'[^a-z0-9]','','g'),'')),
        ('register:' || nullif(regexp_replace(lower(d.registration_identifier),'[^a-z0-9]','','g'),''))) v(mark)
      where length(split_part(v.mark,':',2)) >= 6
  ),
  reach as (
    select user_id, user_id other from people
    union select r.user_id, b.user_id from reach r join marks a on a.user_id = r.other join marks b on b.mark = a.mark
  ),
  voices as (select user_id, min(other::text)::uuid voice, count(*) > 1 linked from reach group by user_id)
  select l.code, l.unit, v.voice, l.project_id,
    case when l.price_tax = 'ttc' then l.unit_price_millimes / (1 + s.vat_percent / 100.0) else l.unit_price_millimes end,
    l.price_tax is not null and l.supply is not distinct from 'included' and l.delivery is distinct from 'extra',
    v.linked, l.submitted_at, l.governorate_id, l.quality, l.quantity_milli,
    (case when s.weight_recent and l.submitted_at >= now() - make_interval(days => s.months * 15) then 2 else 1 end)
    * (case when s.weight_awarded and a.id is not null then 2 else 1 end)
    * (case when s.weight_done and a.id is not null and dao_private.lot_reception_done(a.id, dao_private.project_reception_rule(l.project_id))
        and exists (select 1 from public.lot_payments p where p.award_item_id = a.id and dao_private.lot_payment_state(p.id) = 'confirmed') then 2 else 1 end)::numeric
  from lines l cross join s
  join voices v on v.user_id = l.user_id join voices c on c.user_id = l.client_id
  left join public.award_items a on a.bid_item_id = l.bid_item_id and a.active
  where v.voice <> c.voice;
$$;

-- Médiane pondérée. Chaque Artisan pèse son poids moyen, quel que soit son nombre de devis.
create function dao_private.market_price_median(p_values jsonb) returns numeric
language sql immutable set search_path='' as $$
  with v as (select (x->>'price')::numeric price, (x->>'voice') voice, (x->>'weight')::numeric weight from jsonb_array_elements(p_values) x),
  w as (select price, weight / count(*) over (partition by voice) weight from v),
  c as (select price, sum(weight) over (order by price) upto, sum(weight) over () total from w)
  select (min(price) filter (where upto >= total / 2) + coalesce(min(price) filter (where upto > total / 2), max(price))) / 2 from c;
$$;

create function dao_private.market_price_rows_v1() returns jsonb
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
        percentile_cont(.5) within group (order by k.price) filter (where k.sent_at >= now() - interval '90 days') recent,
        percentile_cont(.5) within group (order by k.price) filter (where k.sent_at < now() - interval '90 days') earlier,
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

create function public.market_price_admin_v1(p_action text, p_input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_now public.market_price_settings; v_row jsonb; v_rate public.btp_sim_rate_revisions; v_min bigint; v_max bigint; v_new bigint; v_old bigint; v_from date;
begin
  if actor is null or not dao_private.admin() then raise exception using errcode='42501', message='admin required'; end if;
  if p_input is null or jsonb_typeof(p_input) <> 'object' then raise exception using errcode='22023', message='invalid payload'; end if;
  if p_action in ('market_accept','market_keep','market_settings') then perform pg_advisory_xact_lock(hashtextextended('market_price', 0)); end if;
  select * into v_now from public.market_price_settings order by id desc limit 1;

  if p_action = 'market_settings' then
    if (select array_agg(k order by k) from jsonb_object_keys(p_input) k) is distinct from array['effect','expectedId','maxChange','minArtisans','minGap','minProjects','months','quotesFrom','splitQuality','splitRegion','vat','weightAwarded','weightDone','weightRecent'] then
      raise exception using errcode='22023', message='unexpected settings field'; end if;
    if p_input->>'expectedId' is distinct from v_now.id::text then raise exception using errcode='40001', message='stale settings'; end if;
    v_from := nullif(p_input->>'quotesFrom','')::date;
    -- Un devis envoyé avant l'annonce ne peut pas être repris après coup.
    if v_from is not null and v_from is distinct from v_now.quotes_from and v_from < (now() at time zone 'Africa/Tunis')::date then
      raise exception using errcode='22023', message='quotes cannot be used retroactively'; end if;
    insert into public.market_price_settings(actor_id, quotes_from, effect, min_artisans, min_projects, months, min_gap_percent, max_change_percent, vat_percent,
      weight_recent, weight_awarded, weight_done, split_region, split_quality)
    values (actor, v_from, p_input->>'effect', (p_input->>'minArtisans')::integer, (p_input->>'minProjects')::integer, (p_input->>'months')::integer, (p_input->>'minGap')::integer,
      (p_input->>'maxChange')::integer, (p_input->>'vat')::integer, (p_input->>'weightRecent')::boolean, (p_input->>'weightAwarded')::boolean, (p_input->>'weightDone')::boolean,
      (p_input->>'splitRegion')::boolean, (p_input->>'splitQuality')::boolean) returning * into v_now;
  elsif p_action in ('market_accept','market_keep') then
    if exists (select 1 from jsonb_object_keys(p_input) k where k not in ('code','expectedRevision','proposed')) then
      raise exception using errcode='22023', message='unexpected price field'; end if;
    select x into v_row from jsonb_array_elements(dao_private.market_price_rows_v1()) x where x->>'code' = p_input->>'code' and x->>'state' = 'todo';
    -- Le calcul est refait ici : l'Admin ne valide que le montant qu'il a sous les yeux.
    if v_row is null or (v_row->>'proposed') is distinct from (p_input->>'proposed') or (v_row->>'revision') is distinct from (p_input->>'expectedRevision') then
      raise exception using errcode='40001', message='stale market price'; end if;
    v_new := (v_row->>'proposed')::bigint; v_old := (v_row->>'amount')::bigint;
    if p_action = 'market_accept' then
      if v_old is null then v_min := least(v_new, (v_row->>'low')::bigint); v_max := greatest(v_new, (v_row->>'high')::bigint);
      else
        select v.* into v_rate from public.btp_sim_rates r join public.btp_sim_rate_revisions v on v.rate_id = r.id and v.revision = r.current_revision where r.code = v_row->>'code' and r.measure = 'work_price';
        v_min := least(v_new, dao_private.market_price_round(v_rate.value_min::numeric * v_new / v_old)); v_max := greatest(v_new, dao_private.market_price_round(v_rate.value_max::numeric * v_new / v_old));
      end if;
      perform dao_private.btp_dao_price_write_v1(actor, v_row->>'code', (v_row->>'revision')::integer, v_row->>'unitCode', v_row->>'label', v_new, v_min, v_max,
        case when v_old is null then 'Matériaux compris' end, format('Prix du marché : devis de %s Artisans sur %s chantiers', v_row->>'artisans', v_row->>'projects'), 'Prix des devis reçus sur D.A.O.');
    end if;
    insert into public.market_price_decisions(actor_id, work_code, unit_code, decision, price_revision, current_millimes, market_millimes, proposed_millimes, settings_id, evidence)
    values (actor, v_row->>'code', v_row->>'unitCode', case p_action when 'market_accept' then 'accepted' else 'kept' end, (v_row->>'revision')::integer, v_old, (v_row->>'market')::bigint, v_new, v_now.id, v_row);
  elsif p_action is distinct from 'market_list' then raise exception using errcode='22023', message='unknown action';
  end if;

  return jsonb_build_object('rows', dao_private.market_price_rows_v1(), 'settings', jsonb_build_object('id', v_now.id, 'quotesFrom', v_now.quotes_from, 'effect', v_now.effect,
    'minArtisans', v_now.min_artisans, 'minProjects', v_now.min_projects, 'months', v_now.months, 'minGap', v_now.min_gap_percent, 'maxChange', v_now.max_change_percent, 'vat', v_now.vat_percent,
    'weightRecent', v_now.weight_recent, 'weightAwarded', v_now.weight_awarded, 'weightDone', v_now.weight_done, 'splitRegion', v_now.split_region, 'splitQuality', v_now.split_quality));
end; $$;

revoke all on function dao_private.market_price_round(numeric), dao_private.market_price_quotes_v1(), dao_private.market_price_median(jsonb), dao_private.market_price_rows_v1(),
  public.market_price_admin_v1(text, jsonb) from public, anon, authenticated;
grant execute on function public.market_price_admin_v1(text, jsonb) to authenticated, service_role;

commit;
