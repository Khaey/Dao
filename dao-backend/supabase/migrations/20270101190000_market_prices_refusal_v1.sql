-- Un professionnel peut refuser que les prix de ses devis servent aux prix indicatifs D.A.O. (#1012).
-- Le refus vaut pour tous ses devis, déjà envoyés ou à venir, et se reprend à tout moment. Il ne change ni ses devis ni ses offres.
begin;

alter table public.contractor_profiles add column market_prices_refused boolean not null default false;

create function public.my_market_prices_choice() returns boolean
language sql stable security definer set search_path='' as $$
  select not p.market_prices_refused from public.contractor_profiles p where p.user_id = auth.uid() and dao_private.account_active(auth.uid());
$$;

create function public.set_my_market_prices_choice(p_allowed boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or p_allowed is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501', message='Compte artisan actif requis'; end if;
  update public.contractor_profiles set market_prices_refused = not p_allowed where user_id = auth.uid();
  if not found then raise exception using errcode='42501', message='Compte artisan requis'; end if;
  return p_allowed;
end; $$;
revoke all on function public.my_market_prices_choice(), public.set_my_market_prices_choice(boolean) from public, anon, authenticated;
grant execute on function public.my_market_prices_choice(), public.set_my_market_prices_choice(boolean) to authenticated, service_role;

-- Même calcul que market_prices_v1, sans les devis des professionnels qui ont refusé.
create or replace function dao_private.market_price_quotes_v1()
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
    join public.contractor_profiles cp on cp.id = bv.contractor_id and cp.verification_status not in ('rejected','suspended') and not cp.market_prices_refused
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

notify pgrst, 'reload schema';
commit;
