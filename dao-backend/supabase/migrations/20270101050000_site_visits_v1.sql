-- Visites de dao.tn : des totaux par jour et par page, jamais une personne.
-- Aucune adresse IP, aucun identifiant et aucun lien avec un compte ne sont enregistrés.
begin;

create table dao_private.site_visit_days (
  day date not null,
  page text not null check (page in ('accueil','simulateur','demonstration','professionnels','inscription','connexion','espace','autres')),
  views integer not null default 0 check (views >= 0),
  primary key (day, page)
);
create table dao_private.site_visitor_days (
  day date primary key,
  visitors integer not null default 0 check (visitors >= 0)
);
alter table dao_private.site_visit_days enable row level security;
alter table dao_private.site_visitor_days enable row level security;
revoke all on dao_private.site_visit_days, dao_private.site_visitor_days from public, anon, authenticated;

-- Le serveur regroupe les visites et n'écrit qu'une fois par minute au plus.
create function public.record_site_visits_v1(p_day date, p_visitors integer, p_views jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_day is null or abs(p_day - (now() at time zone 'Africa/Tunis')::date) > 1
    or p_visitors is null or p_visitors not between 0 and 100000 or jsonb_typeof(p_views) is distinct from 'object' then
    raise exception using errcode='22023',message='visites invalides';
  end if;
  insert into dao_private.site_visitor_days as d(day,visitors) values(p_day,p_visitors)
    on conflict (day) do update set visitors=d.visitors+excluded.visitors;
  insert into dao_private.site_visit_days as d(day,page,views)
    select p_day,key,value::integer from jsonb_each_text(p_views)
    on conflict (day,page) do update set views=d.views+excluded.views;
  delete from dao_private.site_visit_days where day < p_day - 400;
  delete from dao_private.site_visitor_days where day < p_day - 400;
end $$;
revoke all on function public.record_site_visits_v1(date,integer,jsonb) from public, anon, authenticated;
grant execute on function public.record_site_visits_v1(date,integer,jsonb) to service_role;

-- Admin seulement : les 30 derniers jours et les 50 comptes venus le plus récemment.
create function public.site_visits_admin_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'Africa/Tunis')::date; days jsonb; pages jsonb; accounts jsonb; came integer; seen jsonb:='{}';
begin
  if auth.uid() is null or not dao_private.admin() then raise exception using errcode='42501',message='Administration réservée'; end if;
  -- Une session reste ouverte des semaines : son dernier renouvellement dit mieux que la connexion quand la personne est venue.
  if to_regclass('auth.sessions') is not null then
    execute $q$select coalesce(jsonb_object_agg(user_id,at),'{}') from (
      select user_id,max(greatest(created_at,refreshed_at at time zone 'UTC')) as at from auth.sessions group by user_id) s$q$ into seen;
  end if;
  select jsonb_agg(jsonb_build_object('day',d.day,
      'visitors',coalesce((select v.visitors from dao_private.site_visitor_days v where v.day=d.day),0),
      'views',coalesce((select sum(v.views) from dao_private.site_visit_days v where v.day=d.day),0),
      'signups',(select count(*) from auth.users u where ((to_jsonb(u)->>'created_at')::timestamptz at time zone 'Africa/Tunis')::date=d.day)) order by d.day desc)
    into days from (select today-n as day from generate_series(0,29) n) d;
  select coalesce(jsonb_agg(jsonb_build_object('page',p.page,'views',p.views) order by p.views desc,p.page),'[]') into pages
    from (select page,sum(views) as views from dao_private.site_visit_days where day>today-30 group by page) p;
  with x as (
    select u.id,coalesce(p.display_name,'Compte') as name,to_jsonb(u)->>'email' as email,
      (to_jsonb(u)->>'email_confirmed_at') is not null as email_confirmed,
      coalesce((select jsonb_agg(r.role order by r.role) from public.user_roles r where r.user_id=u.id),'[]') as roles,
      (to_jsonb(u)->>'created_at')::timestamptz as created_at,
      greatest((to_jsonb(u)->>'last_sign_in_at')::timestamptz,(seen->>u.id::text)::timestamptz) as last_seen_at
    from auth.users u left join public.profiles p on p.user_id=u.id
  ), recent as (select x.*,greatest(x.last_seen_at,x.created_at) as latest from x order by latest desc nulls last,x.id limit 50)
  select (select count(*) from x where (x.last_seen_at at time zone 'Africa/Tunis')::date=today),
    (select coalesce(jsonb_agg(to_jsonb(r)-'latest' order by r.latest desc nulls last,r.id),'[]') from recent r)
    into came,accounts;
  return jsonb_build_object('today',today,'days',days,'pages',pages,'accounts',accounts,'accounts_today',came,
    'accounts_total',(select count(*) from auth.users));
end $$;
revoke all on function public.site_visits_admin_v1() from public, anon;
grant execute on function public.site_visits_admin_v1() to authenticated;

commit;
