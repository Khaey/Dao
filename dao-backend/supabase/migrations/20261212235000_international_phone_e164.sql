-- #617 — Téléphone international (E.164).
-- Les profils et les coordonnées privées de chantier n'acceptaient que +216.
-- On accepte désormais tout numéro E.164 (+ indicatif pays, 7 à 15 chiffres),
-- comme le profil professionnel (#160). +216 reste le défaut côté serveur
-- (normalisation des saisies à 8 chiffres dans dao-backend).
-- Les numéros +216 existants restent valides : aucune donnée n'est réécrite.

create or replace function dao_private.is_valid_phone_e164(p_phone text)
returns boolean
language sql immutable parallel safe set search_path=''
as $$ select p_phone ~ '^\+[1-9][0-9]{6,14}$' $$;
revoke all on function dao_private.is_valid_phone_e164(text) from public, anon;
grant execute on function dao_private.is_valid_phone_e164(text) to authenticated, service_role;

alter table public.profile_contacts
  drop constraint if exists profile_contacts_phone_e164_check,
  add constraint profile_contacts_phone_e164_check check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$');

alter table public.project_private_details
  drop constraint if exists project_private_details_contact_phone_check,
  add constraint project_private_details_contact_phone_check check (contact_phone ~ '^\+[1-9][0-9]{6,14}$');

-- Corps repris à l'identique des dernières définitions (20260922202247,
-- 20260930084047, 20260930165307) ; seule la validation du téléphone change.
create or replace function dao_private.initialize_my_account(
  p_display_name text default null,
  p_phone_e164 text default null
) returns public.profiles
language plpgsql security definer set search_path=''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_profile public.profiles;
begin
  if v_uid is null then
    raise exception using errcode='42501', message='authentication required';
  end if;
  if p_phone_e164 is not null and not dao_private.is_valid_phone_e164(p_phone_e164) then
    raise exception using errcode='23514', message='invalid phone number: international E.164 format expected';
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
  return v_profile;
end;
$$;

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
  -- account choices cannot create a mixed client/contractor role set.
  perform 1 from auth.users where id=v_uid for update;
  if p_account_type is null or p_account_type not in ('client','contractor') then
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
  end if;
  return v_profile;
end;
$$;

create or replace function dao_private.upsert_project_private_details(
  p_project_id uuid,
  p_exact_address text default null,
  p_access_instructions text default null,
  p_contact_phone text default null,
  p_contact_email text default null
) returns public.project_private_details
language plpgsql security definer set search_path=''
as $$
declare v public.project_private_details;
begin
  if auth.uid() is null or (not (dao_private.can_prepare_project(p_project_id) and dao_private.can_view_project_private_details(p_project_id)) and not dao_private.staff()) then
    raise exception using errcode='42501',message='project access required';
  end if;
  if p_contact_phone is not null and not dao_private.is_valid_phone_e164(p_contact_phone) then
    raise exception using errcode='23514',message='invalid phone number: international E.164 format expected';
  end if;
  insert into public.project_private_details(project_id,exact_address,access_instructions,contact_phone,contact_email)
  values(p_project_id,p_exact_address,p_access_instructions,p_contact_phone,p_contact_email)
  on conflict(project_id) do update set exact_address=excluded.exact_address,
    access_instructions=excluded.access_instructions,contact_phone=excluded.contact_phone,
    contact_email=excluded.contact_email returning * into v;
  return v;
end;
$$;
