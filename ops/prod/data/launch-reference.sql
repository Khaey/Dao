-- Référentiel métier de lancement (#848 T3), à exécuter une fois après first-admin.sql.
-- Usage : psql "$DB" -v ON_ERROR_STOP=1 -v admin_email=... -f launch-reference.sql
-- Rejoue sur une base neuve les décisions déjà prises et visibles sur DEV, au nom de l'Admin de l'installation :
--   1. publier le référentiel TN-2026.3 (remplace TN-2026.1) ;
--   2. vérifier les 2 durées, et conserver l'état historique des 10 anciens repères maison et rénovation (#843).
--      Les montants affichés sont depuis #836 les estimations D.A.O. portées par btp_sim_catalog_v1, sans vérification préalable.
-- Les estimations indicatives bâtiment et autre construction (#842) sont déjà visibles après les migrations : conservées.
-- Rejouable : un état déjà atteint est laissé tel quel.
begin;
select set_config('dao.admin_email',lower(btrim(:'admin_email')),true);
do $$
declare
  c_reason constant text:='Ouverture : référentiel de lancement validé (#848)';
  v_admin uuid; v_draft uuid; r record; n integer;
begin
  select u.id into v_admin from auth.users u join public.user_roles ur on ur.user_id=u.id and ur.role='dao_admin'
    where lower(u.email)=current_setting('dao.admin_email');
  if not found then raise exception 'Admin introuvable : exécuter first-admin.sql'; end if;
  -- Les commandes officielles revérifient elles-mêmes ce rôle et journalisent cet acteur.
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_admin,'role','authenticated')::text,true);

  select id into v_draft from public.btp_catalog_versions where code='TN-2026.3' and status='draft';
  if found then perform public.btp_admin_publish_draft(v_draft,c_reason); end if;
  if not exists(select 1 from public.btp_catalog_versions where code='TN-2026.3' and status='published') then
    raise exception 'TN-2026.3 n''est pas publié'; end if;

  for r in select t.id,t.current_revision from public.btp_sim_rates t join public.btp_sim_rate_revisions v on v.rate_id=t.id and v.revision=t.current_revision
      join public.btp_sim_sources s on s.id=v.source_id
      where t.measure='duration' and t.project_kind='construction' and t.status='pending' and s.code='tunisiapromo-construire-2026' loop
    perform public.btp_sim_admin_v1('verify',jsonb_build_object('rateId',r.id,'expectedRevision',r.current_revision,'note',c_reason));
  end loop;

  -- La commande « verify » refuse désormais les anciens coûts maison/rénovation (#629 T10). Seuls les dix repères de la
  -- liste fermée de btp_sim_catalog_v1, en première édition et avec leur source, sont donc vérifiés directement et journalisés.
  with allowed(code,source) as (values
      ('cost.construction.house.standard','limmobilier-2025-construction'),('cost.construction.house.confort','protunisie-construction-2026'),
      ('cost.construction.house.premium','protunisie-construction-2026'),('cost.renovation.apartment.full','medina-renovation-appartement'),
      ('cost.renovation.apartment.refresh','medina-renovation-appartement'),('cost.renovation.house.full','medina-renovation-maison'),
      ('cost.renovation.house.refresh','medina-renovation-maison'),('cost.renovation.bathroom','medina-renovation-appartement'),
      ('cost.renovation.kitchen','medina-renovation-appartement'),('cost.renovation.facade','medina-peinture-2026')),
  done as (update public.btp_sim_rates t set status='verified',verified_revision=1,verified_by=v_admin,verified_at=now(),updated_at=now()
      from allowed a, public.btp_sim_rate_revisions v, public.btp_sim_sources s
      where t.code=a.code and t.status='pending' and t.current_revision=1 and v.rate_id=t.id and v.revision=1 and s.id=v.source_id and s.code=a.source
      returning t.id)
  insert into public.btp_sim_rate_events(rate_id,revision,event_type,actor_id,note) select id,1,'verified',v_admin,c_reason from done;
  select jsonb_array_length(public.btp_sim_catalog_v1()->'guides') into n;
  if n<>10 then raise exception 'Repères nationaux publiés : % au lieu de 10',n; end if;
end $$;
commit;
