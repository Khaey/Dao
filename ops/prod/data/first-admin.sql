-- Premier compte Admin d'une installation neuve (#848 T3).
-- Usage : psql "$DB" -v ON_ERROR_STOP=1 -v admin_email=... -v admin_name=... -f first-admin.sql
-- Le compte Auth doit déjà exister et son adresse être confirmée. Refuse s'il existe déjà un Admin :
-- les suivants passent par l'écran Utilisateurs & rôles. Aucun mot de passe ici.
begin;
select set_config('dao.admin_email',lower(btrim(:'admin_email')),true), set_config('dao.admin_name',btrim(:'admin_name'),true);
do $$
declare v_user uuid; v_email text:=current_setting('dao.admin_email'); v_name text:=current_setting('dao.admin_name');
begin
  if v_name='' then raise exception 'Nom de l''Admin requis'; end if;
  if v_email ~ '\.invalid$|^dao-e2e-' then raise exception 'Compte de test refusé comme premier Admin'; end if;
  if exists(select 1 from public.user_roles where role='dao_admin') then
    raise exception 'Un Admin existe déjà : utiliser l''écran Utilisateurs & rôles'; end if;
  select id into v_user from auth.users where lower(email)=v_email and email_confirmed_at is not null;
  if not found then raise exception 'Compte Auth absent ou adresse non confirmée'; end if;
  insert into public.profiles(user_id,display_name) values(v_user,v_name) on conflict(user_id) do nothing;
  insert into public.user_roles(user_id,role) values(v_user,'dao_admin');
end $$;
commit;
