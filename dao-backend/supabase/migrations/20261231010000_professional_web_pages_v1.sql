-- Fiches de professionnels lisibles sans compte (décision d'Ahmed, 25/12/2026).
--   * uniquement avec l'accord explicite du professionnel, retirable à tout moment, effet immédiat ;
--   * mêmes conditions que l'annuaire : vérifié, identité et fiche approuvées, compte actif ;
--   * jamais de coordonnées, d'adresse, de dénomination légale, de pièce, d'offre ni de prix ;
--   * aucune fiche existante n'est ouverte : l'accord vaut « non » par défaut.
begin;

alter table public.contractor_profile_details
  add column web_visible boolean not null default false,
  add column web_visible_at timestamptz;

create function dao_private.professional_on_web(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.contractor_profiles c join public.contractor_profile_details d on d.contractor_id=c.id
    where c.id=p_id and d.web_visible and d.review_status='approved' and c.verification_status='verified'
      and c.public_identity_status='approved' and nullif(trim(c.public_trade_name),'') is not null and dao_private.account_active(c.user_id));
$$;

-- Texte libre écrit par le professionnel : ignoré s'il contient un téléphone, un e-mail ou un lien.
create function dao_private.web_text(p_text text) returns text
language sql immutable set search_path='' as $$
  select case when not dao_private.contains_contact(p_text) then nullif(trim(p_text),'') end;
$$;

-- Photos de réalisations déjà approuvées et consenties ; jamais un PDF.
create function dao_private.web_photos(p_contractor uuid) returns table(id uuid,portfolio_project_id uuid,rank bigint)
language sql stable security definer set search_path='' as $$
  select a.id,a.portfolio_project_id,row_number() over(order by p.created_at desc,a.sort_order,a.created_at,a.id)
  from public.portfolio_assets a join public.portfolio_projects p on p.id=a.portfolio_project_id
  where p.contractor_id=p_contractor and p.status='published' and p.publication_consent
    and a.status='approved' and a.public_consent and a.content_sha256 is not null and a.mime_type like 'image/%';
$$;

create function dao_private.web_professional_card(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('id',c.id,'name',coalesce(dao_private.web_text(c.public_trade_name),'Professionnel D.A.O.'),
    'type',c.contractor_type,'years',c.years_experience,
    'city',coalesce(dao_private.web_text(d.city),(select g.name_fr from public.governorates g where g.id=d.governorate_id)),
    'trades',(select coalesce(jsonb_agg(t.name_fr order by t.name_fr),'[]') from public.contractor_trades ct join public.trades t on t.id=ct.trade_id where ct.contractor_id=c.id),
    'areas',(select coalesce(jsonb_agg(distinct g.name_fr),'[]') from public.contractor_service_areas a join public.governorates g on g.id=a.governorate_id where a.contractor_id=c.id),
    'works',(select count(*) from public.portfolio_projects p where p.contractor_id=c.id and p.status='published' and p.publication_consent),
    'photo_id',(select w.id from dao_private.web_photos(c.id) w where w.rank=1),
    'rating',(select round(avg(r.rating)::numeric,1) from public.contractor_reviews r where r.contractor_id=c.id and r.status='published'),
    'reviews',(select count(*) from public.contractor_reviews r where r.contractor_id=c.id and r.status='published'))
  from public.contractor_profiles c join public.contractor_profile_details d on d.contractor_id=c.id where c.id=p_id;
$$;

create function public.web_professionals() returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(dao_private.web_professional_card(x.contractor_id) order by x.web_visible_at desc,x.contractor_id),'[]')
  from (select d.contractor_id,d.web_visible_at from public.contractor_profile_details d
    where d.web_visible and dao_private.professional_on_web(d.contractor_id) order by d.web_visible_at desc,d.contractor_id limit 500) x;
$$;

-- Fiche inconnue, retirée ou non approuvée : même réponse vide. L'auteur d'un avis n'est jamais nommé.
create function public.web_professional(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select dao_private.web_professional_card(p_id)||jsonb_build_object(
    'portfolio',(select coalesce(jsonb_agg(jsonb_build_object('title',coalesce(dao_private.web_text(p.title),'Réalisation'),'year',p.completed_year,
        'place',(select g.name_fr from public.governorates g where g.id=p.governorate_id),
        'photos',(select coalesce(jsonb_agg(w.id order by w.rank),'[]') from dao_private.web_photos(p_id) w where w.portfolio_project_id=p.id)) order by p.created_at desc),'[]')
      from public.portfolio_projects p where p.contractor_id=p_id and p.status='published' and p.publication_consent),
    'comments',(select coalesce(jsonb_agg(jsonb_build_object('rating',r.rating,'comment',r.comment,'month',to_char(r.created_at at time zone 'Africa/Tunis','YYYY-MM'),
        'response',(select x.body from public.contractor_review_responses x where x.review_id=r.id and x.status='published')) order by r.created_at desc),'[]')
      from (select * from public.contractor_reviews where contractor_id=p_id and status='published' order by created_at desc,id limit 20) r))
  where dao_private.professional_on_web(p_id);
$$;

-- Chemin du fichier réservé au serveur, qui retire les métadonnées de la photo avant de l'envoyer.
create function public.web_professional_photo(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('object_path',a.object_path,'mime_type',a.mime_type,'size_bytes',a.size_bytes,'content_sha256',a.content_sha256)
  from public.portfolio_assets a
  where a.id=p_id and dao_private.professional_on_web(a.contractor_id)
    and exists(select 1 from dao_private.web_photos(a.contractor_id) w where w.id=a.id);
$$;

create function public.set_my_web_visibility(p_visible boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cid uuid;
begin
  if p_visible is null then raise exception using errcode='22023',message='Choix de visibilité requis'; end if;
  select c.id into cid from public.contractor_profiles c where c.user_id=auth.uid() and dao_private.account_active(c.user_id)
    and exists(select 1 from public.user_roles r where r.user_id=c.user_id and r.role='contractor');
  if cid is null then raise exception using errcode='42501',message='Réservé au professionnel'; end if;
  insert into public.contractor_profile_details(contractor_id) values(cid) on conflict do nothing;
  update public.contractor_profile_details set web_visible=p_visible,web_visible_at=case when p_visible then now() end
    where contractor_id=cid and web_visible is distinct from p_visible;
  if found then
    insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
      values(auth.uid(),'professional_web_visibility','contractor',cid,jsonb_build_object('visible',p_visible));
  end if;
  return jsonb_build_object('visible',p_visible,'online',dao_private.professional_on_web(cid));
end;
$$;

revoke all on function dao_private.professional_on_web(uuid),dao_private.web_text(text),dao_private.web_photos(uuid),dao_private.web_professional_card(uuid),
  public.web_professionals(),public.web_professional(uuid),public.web_professional_photo(uuid),public.set_my_web_visibility(boolean) from public,anon,authenticated;
grant execute on function public.web_professionals(),public.web_professional(uuid) to anon,authenticated,service_role;
grant execute on function public.web_professional_photo(uuid) to service_role;
grant execute on function public.set_my_web_visibility(boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
