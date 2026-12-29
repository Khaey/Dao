-- Analyse des devis pour le Client (#1012, étape 3) : fourchette D.A.O. des ouvrages d'une publication.
-- Fermée par défaut : un Admin l'ouvre dans Référentiel › Prix du marché › Réglages, une fois les prix validés par l'architecte.
-- La base ne rend que des prix D.A.O. ; les offres comparées restent celles que le Client lit déjà. Rien n'est jugé ni décidé ici.
begin;

alter table public.market_price_settings add column client_analysis boolean not null default false;

-- Première analyse montrée : un devis revu ensuite a pu être négocié avec le prix D.A.O., il ne nourrit donc plus les prix du marché.
create table dao_private.offer_analysis_views (
  publication_id uuid primary key references public.publications,
  first_seen_at timestamptz not null default clock_timestamp(),
  actor_id uuid not null references auth.users
);
create index offer_analysis_views_actor on dao_private.offer_analysis_views(actor_id);
create trigger offer_analysis_views_append_only before update or delete on dao_private.offer_analysis_views
  for each row execute function dao_private.append_only();
alter table dao_private.offer_analysis_views enable row level security;
revoke all on dao_private.offer_analysis_views from public, anon, authenticated;

create function public.offer_analysis_v1(p_publication_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); v_project uuid; s public.market_price_settings; v_prices jsonb;
begin
  select project_id into v_project from public.publications where id = p_publication_id;
  if actor is null or v_project is null or not dao_private.account_active(actor) or not dao_private.owner(v_project) then
    raise exception using errcode='42501', message='Analyse réservée au Client du chantier'; end if;
  select * into s from public.market_price_settings order by id desc limit 1;
  if not s.client_analysis then return jsonb_build_object('state', 'off'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('workId', w->>'id', 'low', p.amount_min_minor, 'high', p.amount_max_minor,
    -- Même règle que l'Admin : « moyenne » si des devis réels appuient le prix, « faible » pour une estimation.
    'trust', case when v.source_locator in ('Devis et listes de prix tunisiens, novembre et décembre 2026', 'Devis d’un chantier réel, septembre à novembre 2026', 'Prix des devis reçus sur D.A.O.')
      then 'medium' else 'low' end)), '[]'::jsonb) into v_prices
  from public.publication_requests q cross join lateral jsonb_array_elements(case when jsonb_typeof(q.works_scope) = 'array' then q.works_scope else '[]'::jsonb end) w
  join dao_private.btp_dao_price_list_v1() p on p.work_code = w->>'workCode' and p.unit_code = w->>'unitCode' and p.unit_code <> 'package'
  join public.btp_sim_rates r on r.code = p.work_code and r.measure = 'work_price'
  join public.btp_sim_rate_revisions v on v.rate_id = r.id and v.revision = p.revision
  where q.publication_id = p_publication_id;

  -- Une commission proposée et jamais acceptée : le Client l'accepte d'abord, sans rien payer ; seul le nombre d'ouvrages comparables est donné.
  -- Sans commission, l'analyse est ouverte.
  if (dao_private.commission_latest(v_project, false)).id is not null and (dao_private.commission_latest(v_project, true)).id is null then
    return jsonb_build_object('state', 'locked', 'works', jsonb_array_length(v_prices)); end if;
  if v_prices <> '[]'::jsonb and exists (select 1 from public.bid_versions b where b.publication_id = p_publication_id and b.status = 'submitted') then
    insert into dao_private.offer_analysis_views(publication_id, actor_id) values (p_publication_id, actor) on conflict do nothing;
  end if;
  return jsonb_build_object('state', 'open', 'vatPercent', s.vat_percent, 'prices', v_prices,
    'reachable', (select coalesce(jsonb_agg(distinct b.contractor_id), '[]'::jsonb) from public.bids b
      where b.publication_id = p_publication_id and dao_private.messaging_pair(v_project, b.contractor_id)));
end; $$;
revoke all on function public.offer_analysis_v1(uuid) from public, anon, authenticated;
grant execute on function public.offer_analysis_v1(uuid) to authenticated, service_role;

do $$
declare d text; pair text[];
begin
  -- Devis lus : la dernière version envoyée avant l'analyse, ou la première offre d'un Artisan arrivé après.
  d := pg_get_functiondef('dao_private.market_price_quotes_v1()'::regprocedure);
  foreach pair slice 1 in array array[
    [$a$and bv.status in ('submitted','expired')$a$,
     $b$and (bv.status in ('submitted','expired') or bv.status = 'superseded' and exists (select 1 from dao_private.offer_analysis_views a where a.publication_id = bv.publication_id))
      and not exists (select 1 from dao_private.offer_analysis_views a join public.bid_versions f on f.bid_id = bv.bid_id and f.version_no < bv.version_no and f.submitted_at is not null
        where a.publication_id = bv.publication_id and bv.submitted_at >= a.first_seen_at)$b$],
    [$a$and n.version_no > bv.version_no and n.submitted_at is not null)$a$,
     $b$and n.version_no > bv.version_no and n.submitted_at is not null
        and (n.status = 'withdrawn' or not exists (select 1 from dao_private.offer_analysis_views a where a.publication_id = n.publication_id and n.submitted_at >= a.first_seen_at)))$b$]
  ] loop
    if (length(d) - length(replace(d, pair[1], ''))) / length(pair[1]) <> 1 then raise exception 'market_price_quotes_v1: anchor count changed'; end if;
    d := replace(d, pair[1], pair[2]);
  end loop;
  execute d;

  -- Réglage ajouté : un ancien écran qui ne l'envoie pas garde la valeur en vigueur.
  d := pg_get_functiondef('public.market_price_admin_v1(text,jsonb)'::regprocedure);
  foreach pair slice 1 in array array[
    ['from jsonb_object_keys(p_input) k) is distinct from array[''effect''', 'from jsonb_object_keys(p_input - ''clientAnalysis'') k) is distinct from array[''effect'''],
    ['weight_recent, weight_awarded, weight_done, split_region, split_quality)', 'weight_recent, weight_awarded, weight_done, split_region, split_quality, client_analysis)'],
    ['(p_input->>''splitQuality'')::boolean)', '(p_input->>''splitQuality'')::boolean, coalesce((p_input->>''clientAnalysis'')::boolean, v_now.client_analysis))'],
    ['''splitQuality'', v_now.split_quality)', '''splitQuality'', v_now.split_quality, ''clientAnalysis'', v_now.client_analysis)']
  ] loop
    if (length(d) - length(replace(d, pair[1], ''))) / length(pair[1]) <> 1 then raise exception 'market_price_admin_v1: anchor count changed'; end if;
    d := replace(d, pair[1], pair[2]);
  end loop;
  execute d;
end $$;

notify pgrst, 'reload schema';
commit;
