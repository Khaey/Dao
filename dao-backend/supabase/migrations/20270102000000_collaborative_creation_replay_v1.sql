-- Création d'un chantier avec ses propres artisans, ou par un Artisan pour son client (#1057) : `p_project_id`,
-- choisi par l'écran, rend un nouvel essai sans doublon (même règle que create_project_with_lots_v1).
-- Facultatif : un appel sans identifiant garde exactement l'ancien comportement.
begin;

drop function public.create_client_existing_team_project(text,text,uuid,uuid,uuid,text,text,jsonb);
drop function dao_private.create_client_existing_team_project(text,text,uuid,uuid,uuid,text,text,jsonb);
drop function public.create_collaborative_project(text,text,text,uuid,uuid,uuid,text,text);
drop function dao_private.create_collaborative_project(text,text,text,uuid,uuid,uuid,text,text);

create function dao_private.create_collaborative_project(p_origin text, p_title text, p_description text, p_governorate_id uuid, p_delegation_id uuid, p_locality_id uuid, p_stage text, p_payment_status text, p_project_id uuid default null)
 RETURNS projects
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.projects; v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception using errcode='42501',message='authentication required'; end if;
  if p_origin is null or p_origin not in ('client_existing_team','contractor_existing_client') then
    raise exception using errcode='22023',message='invalid project origin';
  end if;
  if not exists(select 1 from public.user_roles where user_id=v_actor
    and role=case when p_origin='client_existing_team' then 'client' else 'contractor' end) then
    raise exception using errcode='42501',message='account role does not match project origin';
  end if;
  if nullif(btrim(p_title),'') is null or p_governorate_id is null then
    raise exception using errcode='22023',message='title and governorate are required';
  end if;
  -- Une seconde demande simultanée attend ici la première, puis reçoit le chantier déjà créé.
  insert into public.projects(id,initiator_id,client_id,project_origin,project_stage,payment_status)
  values(coalesce(p_project_id,gen_random_uuid()),v_actor,case when p_origin='client_existing_team' then v_actor else null end,
    p_origin,p_stage,p_payment_status)
  on conflict (id) do nothing returning * into v;
  if v.id is null then
    select * into v from public.projects where id=p_project_id and initiator_id=v_actor and project_origin=p_origin;
    if v.id is null then raise exception using errcode='42501',message='project unavailable'; end if;
    return v;
  end if;
  insert into public.project_versions(project_id,version_no,title,description,governorate_id,delegation_id,locality_id)
  values(v.id,1,btrim(p_title),coalesce(p_description,''),p_governorate_id,p_delegation_id,p_locality_id);
  insert into public.audit_events(actor_id,action,entity_type,entity_id)
  values(v_actor,'project_created','project',v.id);
  return v;
end;
$function$
;

create function public.create_collaborative_project(p_origin text, p_title text, p_description text, p_governorate_id uuid,
  p_delegation_id uuid, p_locality_id uuid, p_stage text, p_payment_status text, p_project_id uuid default null)
returns public.projects language sql security invoker set search_path=''
as $$ select dao_private.create_collaborative_project($1,$2,$3,$4,$5,$6,$7,$8,$9); $$;

create function dao_private.create_client_existing_team_project(p_title text, p_description text, p_governorate_id uuid, p_delegation_id uuid, p_locality_id uuid, p_stage text, p_payment_status text, p_team jsonb, p_project_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_project public.projects;
  v_item jsonb;
  v_request public.project_requests;
  v_invitation jsonb;
  v_invitations jsonb:='[]'::jsonb;
  v_name text;
  v_email text;
  v_lot_title text;
  v_trade_id uuid;
  v_budget bigint;
  v_pending public.project_invitations;
begin
  if auth.uid() is null then
    raise exception using errcode='42501',message='authentication required';
  end if;
  if not exists(
    select 1 from public.user_roles where user_id=auth.uid() and role='client'
  ) then
    raise exception using errcode='42501',message='client account required';
  end if;
  if jsonb_typeof(p_team)<>'array'
     or jsonb_array_length(p_team)<1
     or jsonb_array_length(p_team)>20 then
    raise exception using errcode='22023',message='between 1 and 20 artisans are required';
  end if;

  if exists(
    select 1
    from (
      select lower(btrim(value->>'recipient_email')) email
      from jsonb_array_elements(p_team)
    ) x
    group by email
    having email='' or email is null or count(*)>1
  ) then
    raise exception using errcode='22023',message='each artisan requires a unique email';
  end if;

  v_project:=dao_private.create_collaborative_project(
    'client_existing_team',
    p_title,
    p_description,
    p_governorate_id,
    p_delegation_id,
    p_locality_id,
    p_stage,
    p_payment_status,
    p_project_id
  );

  -- Réponse perdue puis nouvel essai : même chantier, mêmes lots. Les liens encore en attente
  -- n'ont jamais été affichés (seule leur empreinte est gardée), ils sont donc remplacés.
  if exists(select 1 from public.project_requests where project_id=v_project.id) then
    perform 1 from public.projects where id=v_project.id for update;
    for v_pending in select * from public.project_invitations
      where project_id=v_project.id and expected_role='contractor' and status='pending' order by recipient_name,id
    loop
      perform dao_private.revoke_project_invitation(v_pending.id);
      select title into v_lot_title from public.project_request_versions
        where request_id=v_pending.principal_request_id order by version_no desc limit 1;
      v_invitations:=v_invitations || jsonb_build_array(
        dao_private.issue_project_invitation(v_project.id,'contractor',v_pending.recipient_email,
          v_pending.recipient_name,v_pending.principal_request_id,v_pending.can_view_private_details)
        || jsonb_build_object('request_id',v_pending.principal_request_id,'recipient_name',v_pending.recipient_name,
          'recipient_email',v_pending.recipient_email,'lot_title',v_lot_title));
    end loop;
    return jsonb_build_object('id',v_project.id,'invitations',v_invitations,'created',false);
  end if;

  for v_item in select value from jsonb_array_elements(p_team)
  loop
    v_name:=nullif(btrim(v_item->>'recipient_name'),'');
    v_email:=nullif(lower(btrim(v_item->>'recipient_email')),'');
    v_lot_title:=nullif(btrim(v_item->>'lot_title'),'');
    v_trade_id:=nullif(v_item->>'trade_id','')::uuid;
    v_budget:=nullif(v_item->>'budget_millimes','')::bigint;

    if v_name is null or char_length(v_name)>160 then
      raise exception using errcode='22023',message='artisan name is required';
    end if;
    if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception using errcode='22023',message='artisan email is required';
    end if;
    if v_lot_title is null or char_length(v_lot_title)>200 then
      raise exception using errcode='22023',message='lot title is required';
    end if;
    if v_trade_id is null or not exists(
      select 1 from public.trades where id=v_trade_id and active=true
    ) then
      raise exception using errcode='22023',message='active trade is required';
    end if;
    if v_budget is not null and v_budget<0 then
      raise exception using errcode='22023',message='lot budget cannot be negative';
    end if;

    v_request:=dao_private.add_project_request(
      v_project.id,
      v_trade_id,
      v_lot_title,
      v_lot_title,
      v_budget
    );

    v_invitation:=dao_private.issue_project_invitation(
      v_project.id,
      'contractor',
      v_email,
      v_name,
      v_request.id,
      coalesce((v_item->>'can_view_private_details')::boolean,false)
    );

    v_invitations:=v_invitations || jsonb_build_array(
      v_invitation || jsonb_build_object(
        'request_id',v_request.id,
        'recipient_name',v_name,
        'recipient_email',v_email,
        'lot_title',v_lot_title
      )
    );
  end loop;

  return jsonb_build_object(
    'id',v_project.id,
    'invitations',v_invitations,
    'created',true
  );
end;
$function$
;

create function public.create_client_existing_team_project(p_title text, p_description text, p_governorate_id uuid,
  p_delegation_id uuid, p_locality_id uuid, p_stage text, p_payment_status text, p_team jsonb, p_project_id uuid default null)
returns jsonb language sql security invoker set search_path=''
as $$ select dao_private.create_client_existing_team_project($1,$2,$3,$4,$5,$6,$7,$8,$9); $$;

revoke all on function dao_private.create_collaborative_project(text,text,text,uuid,uuid,uuid,text,text,uuid),
  public.create_collaborative_project(text,text,text,uuid,uuid,uuid,text,text,uuid),
  dao_private.create_client_existing_team_project(text,text,uuid,uuid,uuid,text,text,jsonb,uuid),
  public.create_client_existing_team_project(text,text,uuid,uuid,uuid,text,text,jsonb,uuid)
  from public, anon;
grant execute on function dao_private.create_collaborative_project(text,text,text,uuid,uuid,uuid,text,text,uuid),
  public.create_collaborative_project(text,text,text,uuid,uuid,uuid,text,text,uuid),
  dao_private.create_client_existing_team_project(text,text,uuid,uuid,uuid,text,text,jsonb,uuid),
  public.create_client_existing_team_project(text,text,uuid,uuid,uuid,text,text,jsonb,uuid)
  to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
