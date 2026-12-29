-- Paramètres de chaque profil (choix du propriétaire, 29/12/2026) : ce que chacun règle une fois pour ne plus le ressaisir.
-- Une préférence remplit d'avance ou propose ; elle ne s'engage jamais à sa place et ne change rien à l'existant. Sans choix, D.A.O. se comporte comme avant.
begin;

create or replace function pg_temp.patch(p_function regprocedure,p_from text,p_to text) returns void language plpgsql as $$
declare v_def text:=pg_get_functiondef(p_function);
begin
  if (length(v_def)-length(replace(v_def,p_from,'')))/length(p_from)<>1 then
    raise exception '%: anchor not found exactly once: %',p_function,p_from; end if;
  execute replace(v_def,p_from,p_to);
end $$;

create table dao_private.account_preferences (
  user_id uuid primary key references auth.users on delete cascade,
  updated_at timestamptz not null default now(),
  -- Client : ses nouveaux chantiers
  controller text check(controller in ('me','architect','dao')),
  suggest_contract boolean not null default false,
  reception_rule text check(reception_rule in ('none','agreement','signed')),
  hide_report_amounts boolean not null default false,
  -- Artisan : ses devis et ses demandes de paiement
  account_holder text check(length(btrim(account_holder)) between 2 and 160),
  rib text check(rib is null or dao_private.valid_tunisian_rib(rib)),
  price_tax text check(price_tax in ('ht','ttc')),
  quote_days integer check(quote_days in (15,30,60)),
  -- Architecte : ses missions
  accepts_missions boolean not null default true,
  visit_millimes bigint check(visit_millimes between 1 and 1000000000),
  check((account_holder is null)=(rib is null))
);
revoke all on dao_private.account_preferences from public,anon,authenticated;

-- Chacun ne lit que ses propres choix.
create function public.my_account_preferences_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare me uuid:=auth.uid(); p dao_private.account_preferences;
begin
  if me is null or not dao_private.account_active(me) then raise exception using errcode='42501',message='active account required'; end if;
  select * into p from dao_private.account_preferences where user_id=me;
  return jsonb_build_object('controller',coalesce(p.controller,'me'),'daoOffice',dao_private.engineering_dao_office_current() is not null,
    'contract',coalesce(p.suggest_contract,false),'receptionRule',coalesce(p.reception_rule,dao_private.setting_global_value('receptions.default_rule')#>>'{}'),
    'hideAmounts',coalesce(p.hide_report_amounts,false),
    'account',case when p.rib is not null then jsonb_build_object('holder',p.account_holder,'rib',p.rib) end,
    'priceTax',p.price_tax,'quoteDays',p.quote_days,
    'acceptsMissions',coalesce(p.accepts_missions,true),'visitMillimes',p.visit_millimes::text);
end; $$;

-- Une partie des choix à la fois ; un choix qui n'est pas de son profil est refusé.
create function public.update_my_account_preferences_v1(p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); k text; v jsonb; v_role text; p dao_private.account_preferences;
begin
  if me is null or not dao_private.account_active(me) then raise exception using errcode='42501',message='active account required'; end if;
  if p_input is null or jsonb_typeof(p_input)<>'object' or p_input='{}'::jsonb then raise exception using errcode='22023',message='invalid preference'; end if;
  insert into dao_private.account_preferences(user_id) values(me) on conflict(user_id) do nothing;
  select * into p from dao_private.account_preferences where user_id=me for update;
  for k,v in select * from jsonb_each(p_input) loop
    v_role:=case when k in ('controller','contract','receptionRule','hideAmounts') then 'client'
      when k in ('account','priceTax','quoteDays') then 'contractor'
      when k in ('acceptsMissions','visitMillimes') then 'engineering' end;
    if v_role is null then raise exception using errcode='22023',message='invalid preference'; end if;
    if not exists(select 1 from public.user_roles r where r.user_id=me and r.role=v_role) then
      raise exception using errcode='42501',message='this preference belongs to another profile'; end if;
    if k in ('contract','hideAmounts','acceptsMissions') and jsonb_typeof(v)<>'boolean'
       or k in ('controller','receptionRule') and jsonb_typeof(v)<>'string'
       or k='account' and jsonb_typeof(v) not in ('object','null') then raise exception using errcode='22023',message='invalid preference'; end if;
    begin
      case k
        when 'controller' then p.controller:=v#>>'{}';
        when 'contract' then p.suggest_contract:=v::boolean;
        when 'receptionRule' then p.reception_rule:=v#>>'{}';
        when 'hideAmounts' then p.hide_report_amounts:=v::boolean;
        when 'account' then
          p.account_holder:=btrim(v->>'holder'); p.rib:=v->>'rib';
          if v<>'null'::jsonb and (p.account_holder is null or not dao_private.valid_tunisian_rib(p.rib)) then
            raise exception using errcode='22023',message='invalid bank account',hint='preference_account'; end if;
        when 'priceTax' then p.price_tax:=v#>>'{}';
        when 'quoteDays' then p.quote_days:=(v#>>'{}')::integer;
        when 'acceptsMissions' then p.accepts_missions:=v::boolean;
        when 'visitMillimes' then p.visit_millimes:=(v#>>'{}')::bigint;
      end case;
    exception when invalid_text_representation or numeric_value_out_of_range then raise exception using errcode='22023',message='invalid preference'; end;
  end loop;
  begin
    update dao_private.account_preferences set controller=p.controller,suggest_contract=p.suggest_contract,reception_rule=p.reception_rule,
      hide_report_amounts=p.hide_report_amounts,account_holder=p.account_holder,rib=p.rib,price_tax=p.price_tax,quote_days=p.quote_days,
      accepts_missions=p.accepts_missions,visit_millimes=p.visit_millimes,updated_at=now() where user_id=me;
  exception when check_violation then raise exception using errcode='22023',message='invalid preference'; end;
  return public.my_account_preferences_v1();
end; $$;
revoke all on function public.my_account_preferences_v1(),public.update_my_account_preferences_v1(jsonb) from public,anon;
grant execute on function public.my_account_preferences_v1(),public.update_my_account_preferences_v1(jsonb) to authenticated,service_role;

-- 1. Procès-verbal : le choix du Client passe avant celui de l'Admin, pour ses nouveaux chantiers seulement.
select pg_temp.patch('dao_private.project_default_reception_rule()',$a$declare v_rule text:=dao_private.setting_global_value('receptions.default_rule')#>>'{}';$a$,
  $b$declare v_rule text:=coalesce((select p.reception_rule from dao_private.account_preferences p where p.user_id=new.client_id),
    dao_private.setting_global_value('receptions.default_rule')#>>'{}');$b$);

-- 2. Qui contrôle : souhait noté à la création du chantier. Il ouvre le bon choix dans Équipe ; personne n'est invité ni payé sans le Client.
create table dao_private.project_controller_wishes (
  project_id uuid primary key references public.projects on delete cascade,
  choice text not null check(choice in ('architect','dao'))
);
revoke all on dao_private.project_controller_wishes from public,anon,authenticated;
create function dao_private.project_controller_wish() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into dao_private.project_controller_wishes(project_id,choice)
    select new.id,p.controller from dao_private.account_preferences p where p.user_id=new.client_id and p.controller in ('architect','dao');
  return new;
end; $$;
revoke all on function dao_private.project_controller_wish() from public,anon,authenticated;
create trigger project_controller_wish after insert on public.projects for each row execute function dao_private.project_controller_wish();
select pg_temp.patch('public.engineering_team_v1(uuid)','return jsonb_build_object(',
  'return jsonb_build_object(''wish'',(select w.choice from dao_private.project_controller_wishes w where w.project_id=p_project_id),');
create function public.forget_project_controller_wish_v1(p_project_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) or not exists(select 1 from public.projects p where p.id=p_project_id and p.client_id=auth.uid()) then
    raise exception using errcode='42501',message='project client required'; end if;
  delete from dao_private.project_controller_wishes where project_id=p_project_id;
end; $$;
revoke all on function public.forget_project_controller_wish_v1(uuid) from public,anon;
grant execute on function public.forget_project_controller_wish_v1(uuid) to authenticated,service_role;

-- 3. Contrat écrit : après le choix de l'Artisan, le Client reçoit la proposition de le préparer. Le contrat reste facultatif.
create function dao_private.award_contract_suggestion() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_client uuid;
begin
  select pr.client_id into v_client from public.projects pr join dao_private.account_preferences p on p.user_id=pr.client_id and p.suggest_contract where pr.id=new.project_id;
  if v_client is not null then
    perform dao_private.emit_internal_notification(v_client,'contract_suggested','contract_suggested:'||new.project_id||':'||new.contractor_id,
      jsonb_build_object('project_id',new.project_id,'workspace','client')); end if;
  return new;
end; $$;
revoke all on function dao_private.award_contract_suggestion() from public,anon,authenticated;
create trigger award_contract_suggestion after insert on public.awards for each row execute function dao_private.award_contract_suggestion();
select pg_temp.patch('dao_private.notification_visible(public.notifications)',$a$if n.kind in ('commission_proposed',$a$,$b$if n.kind in ('contract_suggested','commission_proposed',$b$);

-- 4. RIB : celui des Paramètres remplit la demande de paiement ; sinon le dernier utilisé, comme avant.
create function dao_private.my_saved_account() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('holder',p.account_holder,'rib',p.rib) from dao_private.account_preferences p where p.user_id=auth.uid() and p.rib is not null;
$$;
revoke all on function dao_private.my_saved_account() from public,anon,authenticated;
select pg_temp.patch('dao_private.lot_payments_snapshot_v1(uuid)',$a$'lastAccount', case when i.party is not distinct from 'contractor' then$a$,
  $b$'lastAccount', case when i.party is not distinct from 'contractor' and dao_private.my_saved_account() is not null then dao_private.my_saved_account()
        when i.party is not distinct from 'contractor' then$b$);

-- 5. Architecte en pause : aucune nouvelle mission, quel que soit le chemin. Ses missions en cours continuent.
create function dao_private.engineering_mission_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.mandate_kind is distinct from 'local_representative' and exists(select 1 from dao_private.account_preferences p where p.user_id=new.professional_id and not p.accepts_missions) then
    raise exception using errcode='23514',message='this professional takes no new mission',hint='mission_paused'; end if;
  if 'control'=any(new.missions) then delete from dao_private.project_controller_wishes where project_id=new.project_id; end if;
  return new;
end; $$;
revoke all on function dao_private.engineering_mission_guard() from public,anon,authenticated;
create trigger engineering_mission_guard before insert on public.engineering_mandates for each row execute function dao_private.engineering_mission_guard();
select pg_temp.patch('public.engineering_professional_directory()','where e.directory_visible and',
  'where e.directory_visible and not exists(select 1 from dao_private.account_preferences ap where ap.user_id=e.user_id and not ap.accepts_missions) and');

notify pgrst, 'reload schema';
commit;
