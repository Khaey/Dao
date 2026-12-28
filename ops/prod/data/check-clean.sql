-- Contrôle d'une installation neuve (#848 T3), en lecture seule. Une ligne JSON : {"phase","pass","problems"}.
-- Usage : psql "$DB" -XAt -v ON_ERROR_STOP=1 -v phase=schema|launch -f check-clean.sql
--   schema : après migrations + territories.sql, avant tout compte.
--   launch : après first-admin.sql + launch-reference.sql. Un seul compte, l'Admin.
-- Toute table métier absente de la liste blanche doit être vide : une donnée inattendue est refusée par défaut.
begin transaction read only;
with allowed(phase,name) as (
  select p,n from (values ('schema'),('launch')) x(p), unnest(array[
    'public.governorates','public.delegations','public.localities','public.trades',
    'public.btp_catalog_versions','public.btp_units','public.btp_lots','public.btp_sub_lots','public.btp_works','public.btp_rules',
    'public.btp_work_dependencies','public.btp_measurement_templates',
    'public.btp_sim_sources','public.btp_sim_rates','public.btp_sim_rate_revisions','public.btp_sim_rate_events',
    'public.engineering_checklist_templates','public.engineering_checklist_points',
    'dao_private.provider_manifests','dao_private.provider_legal_entities','dao_private.provider_registry_state',
    'dao_private.setting_definitions','dao_private.settings_state','public.market_price_settings',
    'dao_private.subscription_rules','dao_private.subscription_profiles','dao_private.subscription_plans']) n
  union all select 'launch',n from unnest(array['public.profiles','public.user_roles','dao_private.btp_catalog_events','auth.users','auth.identities']) n
), counts as (
  select n.nspname||'.'||c.relname as name,
    (xpath('/row/c/text()',query_to_xml(format('select count(*) c from %I.%I',n.nspname,c.relname),false,true,'')))[1]::text::bigint as n
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind in ('r','p') and (n.nspname in ('public','dao_private')
    or (n.nspname,c.relname) in (('auth','users'),('auth','identities'),('storage','objects'),('vault','secrets')))
), factual as (
  select r.code,r.status,s.code as source from public.btp_sim_rates r
  join public.btp_sim_rate_revisions v on v.rate_id=r.id and v.revision=r.current_revision join public.btp_sim_sources s on s.id=v.source_id
), problems(p) as (
  select 'phase inconnue' where :'phase' not in ('schema','launch')
  union all select 'donnée inattendue : '||name||' ('||n||')' from counts where n>0 and name not in (select name from allowed where phase=:'phase')
  union all select 'territoires : '||g||' gouvernorats, '||d||' délégations (24 et 264 attendus)'
    from (select (select count(*) from public.governorates where code ~ '^INS-\d{2}$') g,(select count(*) from public.delegations where code ~ '^INS-\d{4}$') d) t where g<>24 or d<>264
  union all select 'localités : '||n||' (2084 attendues)' from (select count(*) n from public.localities) t where n<>2084
  union all select 'territoire de test ou hors code INS : '||code from (select code from public.governorates union all select code from public.delegations) t where code !~ '^INS-\d+$'
  union all select 'bucket public ou inattendu : '||id from storage.buckets where id<>'dao-private' or public
  union all select 'table sans RLS : '||c.oid::regclass::text from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind in ('r','p') and n.nspname='public' and not c.relrowsecurity
  union all select 'migrations absentes' where not exists(select 1 from supabase_migrations.schema_migrations)
  union all select msg from (
    select 'comptes Auth : '||(select count(*) from auth.users)||' au lieu de 1 Admin' msg
      where (select count(*) from auth.users)<>1 or (select count(*) from public.user_roles)<>1 or not exists(select 1 from public.user_roles where role='dao_admin')
    union all select 'compte de test : '||id from auth.users where email ~* '\.invalid$|^dao-e2e-|@example\.'
    union all select 'référentiel publié : '||coalesce((select string_agg(code,',') from public.btp_catalog_versions where status='published'),'aucun')||' au lieu de TN-2026.3'
      where not exists(select 1 from public.btp_catalog_versions where status='published' having string_agg(code,',')='TN-2026.3')
    -- Décision d'Ahmed (22/12/2026) : les estimations indicatives des quatre types de projet restent visibles.
    union all select 'estimation indicative masquée : '||code from factual where source='valeur-factice-dao' and status<>'verified'
    union all select 'estimations bâtiment et autre construction : '||count(*)||' au lieu de 38' from factual where source='valeur-factice-dao' having count(*)<>38
    union all select 'repères nationaux : '||jsonb_array_length(public.btp_sim_catalog_v1()->'guides')||' au lieu de 10' where jsonb_array_length(public.btp_sim_catalog_v1()->'guides')<>10
  ) launch where :'phase'='launch'
)
select jsonb_build_object('phase',:'phase','pass',not exists(select 1 from problems),
  'migrations',(select count(*) from supabase_migrations.schema_migrations),
  'problems',coalesce((select jsonb_agg(p order by p) from problems),'[]'::jsonb));
commit;
