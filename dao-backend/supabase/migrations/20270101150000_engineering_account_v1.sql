-- #1014 — Compte « Architecte / Bureau d'études » : un seul profil, qui prépare des plans, contrôle les travaux, ou les deux.
-- Le rôle ne donne aucun accès à un chantier : l'accès vient toujours d'une mission acceptée (engineering_mandates).
begin;

alter table public.user_roles drop constraint user_roles_role_check;
alter table public.user_roles add constraint user_roles_role_check
  check(role in ('client','contractor','engineering','dao_reviewer','dao_admin'));

alter table public.engineering_professionals
  add column practice_name text check(length(btrim(practice_name)) between 1 and 160),
  add column activities text[] not null default '{}'
    check(activities <@ array['studies','control']::text[] and cardinality(activities)<=2);

create or replace function dao_private.initialize_registration_account(
  p_display_name text,
  p_phone_e164 text,
  p_account_type text,
  p_business_name text
) returns public.profiles
language plpgsql security definer set search_path=''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_name text;
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception using errcode='42501', message='authentication required';
  end if;
  -- Serialize concurrent initializations for this Auth user so conflicting
  -- account choices cannot create a mixed role set.
  perform 1 from auth.users where id=v_uid for update;
  if p_account_type is null or p_account_type not in ('client','contractor','engineering') then
    raise exception using errcode='22023', message='invalid account type';
  end if;
  if p_account_type='contractor' and nullif(btrim(p_business_name),'') is null then
    raise exception using errcode='22023', message='business name is required';
  end if;
  if p_account_type='client' and nullif(btrim(p_business_name),'') is not null then
    raise exception using errcode='22023', message='business name is not valid for client registration';
  end if;
  if p_phone_e164 is not null and not dao_private.is_valid_phone_e164(p_phone_e164) then
    raise exception using errcode='23514', message='invalid phone number: international E.164 format expected';
  end if;

  v_role := p_account_type;
  if exists(select 1 from public.user_roles ur where ur.user_id=v_uid and ur.role<>v_role) then
    raise exception using errcode='42501', message='account already has a different role';
  end if;

  select coalesce(
    nullif(btrim(p_display_name),''),
    nullif(btrim(existing.display_name),''),
    nullif(split_part(coalesce((auth.jwt()->>'email'),''),'@',1),''),
    'Utilisateur'
  ) into v_name
  from (select 1) seed
  left join public.profiles existing on existing.user_id=v_uid;
  if v_name is null then v_name:='Utilisateur'; end if;

  insert into public.profiles(user_id,display_name) values(v_uid,v_name)
  on conflict(user_id) do update set display_name=excluded.display_name
  returning * into v_profile;

  if p_phone_e164 is not null then
    insert into public.profile_contacts(user_id,phone_e164,contact_email)
    values(v_uid,p_phone_e164,(auth.jwt()->>'email'))
    on conflict(user_id) do update set phone_e164=excluded.phone_e164,
      contact_email=coalesce(excluded.contact_email,public.profile_contacts.contact_email);
  else
    insert into public.profile_contacts(user_id,contact_email)
    values(v_uid,(auth.jwt()->>'email'))
    on conflict(user_id) do update set contact_email=coalesce(public.profile_contacts.contact_email,excluded.contact_email);
  end if;

  insert into public.user_roles(user_id,role) values(v_uid,v_role)
  on conflict(user_id,role) do nothing;

  if v_role='contractor' then
    insert into public.contractor_profiles(user_id,business_name,verification_status)
    values(v_uid,btrim(p_business_name),'pending')
    on conflict(user_id) do nothing;
  elsif v_role='engineering' then
    insert into public.engineering_professionals(user_id,practice_name)
    values(v_uid,nullif(btrim(p_business_name),''))
    on conflict(user_id) do update set updated_at=now(),
      practice_name=coalesce(excluded.practice_name,public.engineering_professionals.practice_name);
  end if;
  return v_profile;
end;
$$;

-- Activités et nom du cabinet. Chaque activité cochée vaut une compétence déclarée, jamais vérifiée,
-- pour que le Client puisse proposer une mission ; décocher ne supprime aucune déclaration.
create function public.update_my_engineering_profile(p_practice_name text,p_activities text[]) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid := auth.uid();
  v_name text := nullif(btrim(p_practice_name),'');
  v_activities text[];
  v_id uuid;
  v_item record;
begin
  if v_uid is null or not dao_private.account_active(v_uid)
     or not exists(select 1 from public.user_roles where user_id=v_uid and role='engineering') then
    raise exception using errcode='42501',message='engineering account required';
  end if;
  select array_agg(distinct a order by a) into v_activities from unnest(p_activities) a;
  if v_activities is null or not v_activities <@ array['studies','control']::text[] then
    raise exception using errcode='22023',message='at least one activity is required';
  end if;
  if length(v_name)>160 then
    raise exception using errcode='22023',message='practice name is too long';
  end if;
  insert into public.engineering_professionals(user_id,practice_name,activities)
    values(v_uid,v_name,v_activities)
    on conflict(user_id) do update set practice_name=excluded.practice_name,
      activities=excluded.activities,updated_at=now();
  for v_item in select * from (values
    ('studies','technical_studies','Plans et études'),
    ('control','quality_control','Contrôle des travaux')) t(activity,specialty,label)
    where t.activity=any(v_activities)
  loop
    insert into public.engineering_qualifications(user_id,specialty,declared_label)
      values(v_uid,v_item.specialty,v_item.label)
      on conflict(user_id,specialty) do nothing returning id into v_id;
    if v_id is not null then
      insert into public.engineering_qualification_events(qualification_id,actor_id,action)
        values(v_id,v_uid,'declared');
    end if;
    v_id := null;
  end loop;
  return jsonb_build_object('practice_name',v_name,'activities',to_jsonb(v_activities));
end;
$$;

-- Inscription en une seule transaction : compte, cabinet et activités, ou rien.
create function public.initialize_my_engineering_account(
  p_display_name text,p_phone_e164 text,p_practice_name text,p_activities text[]
) returns public.profiles
language plpgsql security definer set search_path='' as $$
declare v_profile public.profiles;
begin
  v_profile := dao_private.initialize_registration_account(p_display_name,p_phone_e164,'engineering',p_practice_name);
  perform public.update_my_engineering_profile(p_practice_name,p_activities);
  return v_profile;
end;
$$;

-- Nom des chantiers où une mission m'est proposée ou confiée. Rien d'autre : ni adresse, ni prix, ni offres, ni Client.
create function public.my_engineering_sites_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='active account required';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('project_id',s.project_id,'title',s.title)) from (
    select p.id project_id,(select v.title from public.project_versions v
      where v.project_id=p.id order by v.version_no desc limit 1) title
    from public.projects p where p.status<>'archived' and exists(
      select 1 from public.engineering_mandates m where m.project_id=p.id and m.professional_id=auth.uid()
        and m.status in ('proposed','active','completed') and m.starts_at<=now()
        and (m.status='completed' or m.ends_at is null or m.ends_at>now()))
  ) s),'[]'::jsonb);
end;
$$;

revoke all on function public.update_my_engineering_profile(text,text[]),
  public.initialize_my_engineering_account(text,text,text,text[]),
  public.my_engineering_sites_v1() from public,anon;
grant execute on function public.update_my_engineering_profile(text,text[]),
  public.initialize_my_engineering_account(text,text,text,text[]),
  public.my_engineering_sites_v1() to authenticated,service_role;

-- L'espace « professionnel » des notifications reste unique : un architecte y reçoit ses missions,
-- chaque notification continuant de vérifier son accès réel au moment de la lecture.
create or replace function dao_private.notification_workspace() returns text
language plpgsql stable security definer set search_path='' as $$
declare workspace text;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid())
     or not exists(select 1 from auth.users where id=auth.uid()) then
    raise exception using errcode='42501',message='Compte actif requis';
  end if;
  if dao_private.staff() then return 'staff'; end if;
  select case when p.last_workspace='contractor' and exists(select 1 from public.user_roles r where r.user_id=p.user_id and r.role='contractor') then 'contractor'
    when exists(select 1 from public.user_roles r where r.user_id=p.user_id and r.role='client') then 'client'
    when exists(select 1 from public.user_roles r where r.user_id=p.user_id and r.role in ('contractor','engineering')) then 'contractor' end
  into workspace from public.profiles p where p.user_id=auth.uid();
  if workspace is null then raise exception using errcode='42501',message='Espace autorisé requis'; end if;
  if workspace='contractor' and exists(select 1 from public.contractor_profiles where user_id=auth.uid() and verification_status='suspended') then
    raise exception using errcode='42501',message='Compte actif requis';
  end if;
  return workspace;
end;
$$;

create or replace function dao_private.emit_internal_notification(p_recipient uuid,p_kind text,p_key text,p_payload jsonb) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_recipient is null or not dao_private.account_active(p_recipient)
     or not exists(select 1 from auth.users where id=p_recipient)
     or not exists(select 1 from public.user_roles where user_id=p_recipient
       and (role=p_payload->>'workspace' or (role='engineering' and p_payload->>'workspace'='contractor')))
     or exists(select 1 from public.user_roles where user_id=p_recipient and role in ('dao_admin','dao_reviewer')) then return; end if;
  if p_payload->>'workspace'='contractor' and exists(select 1 from public.contractor_profiles where user_id=p_recipient and verification_status='suspended') then return; end if;
  insert into public.notifications(user_id,kind,event_key,payload)
  values(p_recipient,p_kind,p_key,p_payload) on conflict(user_id,event_key) where event_key is not null do nothing;
end;
$$;

notify pgrst, 'reload schema';
commit;
