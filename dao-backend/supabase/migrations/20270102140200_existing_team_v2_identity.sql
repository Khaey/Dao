-- #1114 A03/A05/A09: group invitations, explicit identity approval, no
-- legacy behaviour change, no public exposure. The existing canonical
-- invitation token and response RPC remain the sole membership engine.
begin;
alter table public.project_invitations
  add column claimant_id uuid references auth.users,
  add column claimed_at timestamptz,
  add column claimant_approved_at timestamptz,
  add column claimant_approved_by uuid references auth.users,
  add constraint invitation_claim_state_1114 check (
    ((claimant_id is null)=(claimed_at is null))
    and ((claimant_approved_at is null)=(claimant_approved_by is null))
    and (claimant_approved_at is null or (claimant_id is not null and claimant_approved_at>=claimed_at))
    and (claimant_id is null or expected_role='contractor')
  );
-- No new direct table read grants (existing columns are explicitly granted).

create function dao_private.eligible_claimant_1114(p_user uuid,p_project uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.projects p
    join public.contractor_profiles c on c.user_id=p_user
    where p.id=p_project and p.client_id is distinct from p_user
      and p.client_id is not null and p.status<>'archived'
      and dao_private.account_active(p_user)
      and c.verification_status not in ('suspended','rejected')
      and exists(select 1 from public.user_roles where user_id=p_user and role='contractor')
      and not exists(select 1 from public.project_members m where m.project_id=p.id
        and m.user_id=p_user and m.status='accepted'))
$$;

create function dao_private.claim_direct_invitation_1114(p_token text) returns text
language plpgsql security definer set search_path='' as $$
declare v public.project_invitations; project uuid; actor uuid:=auth.uid();
begin
  if actor is null then raise exception using errcode='42501',message='Authentification requise'; end if;
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then
    raise exception using errcode='23514',message='Invitation indisponible';
  end if;
  select project_id into project from public.project_invitations
    where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex');
  perform 1 from public.projects where id=project for update;
  select * into v from public.project_invitations
    where project_id=project and token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex') for update;
  if v.id is null or v.expected_role<>'contractor' or not dao_private.is_existing_team_v2(project)
     or v.principal_request_id is null or v.status<>'pending' or v.expires_at<=now() then
    raise exception using errcode='23514',message='Invitation indisponible';
  end if;
  if (v.recipient_email is not null and not exists(select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null and lower(u.email)=v.recipient_email))
    or not dao_private.eligible_claimant_1114(actor,project)
    or (v.claimant_id is not null and v.claimant_id<>actor) then
    raise exception using errcode='42501',message='Invitation indisponible';
  end if;
  if v.claimant_id is null then
    update public.project_invitations set claimant_id=actor,claimed_at=now() where id=v.id;
    perform dao_private.audit_business(project,'invitation_claimed','project_invitation',v.id,'{}'::jsonb);
  end if;
  return case when v.claimant_approved_at is not null then 'approved_by_client' else 'awaiting_client_confirmation' end;
end;
$$;

create function dao_private.direct_invitation_claim_1114(p_invitation_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v public.project_invitations;
begin
  select * into v from public.project_invitations where id=p_invitation_id;
  if v.id is null or auth.uid() is null or not dao_private.account_active(auth.uid())
     or not dao_private.owner(v.project_id) or not dao_private.is_existing_team_v2(v.project_id) then
    raise exception using errcode='42501',message='Invitation indisponible';
  end if;
  if v.status<>'pending' or v.expires_at<=now() or v.claimant_id is null
     or not dao_private.eligible_claimant_1114(v.claimant_id,v.project_id) then return null; end if;
  return (select jsonb_build_object('claimant_id',v.claimant_id,'display_name',pr.display_name,
    'business_name',cp.business_name,'approved',v.claimant_approved_at is not null)
    from public.contractor_profiles cp left join public.profiles pr on pr.user_id=cp.user_id
    where cp.user_id=v.claimant_id);
end;
$$;

create function dao_private.review_direct_invitation_claim_1114(p_invitation_id uuid,p_claimant_id uuid,p_confirm boolean)
returns text language plpgsql security definer set search_path='' as $$
declare v public.project_invitations; project uuid; actor uuid:=auth.uid();
begin
  select project_id into project from public.project_invitations where id=p_invitation_id;
  perform 1 from public.projects where id=project for update;
  if actor is null or project is null or not dao_private.owner(project) or not dao_private.account_active(actor) then
    raise exception using errcode='42501',message='Invitation indisponible';
  end if;
  select * into v from public.project_invitations where id=p_invitation_id and project_id=project for update;
  if v.status<>'pending' or v.expires_at<=now() or v.claimant_id is null or p_confirm is null
     or v.expected_role<>'contractor' or not dao_private.is_existing_team_v2(project)
     or exists(select 1 from public.projects where id=project and status='archived') then
    raise exception using errcode='23514',message='Invitation indisponible';
  end if;
  if p_claimant_id is distinct from v.claimant_id then
    raise exception using errcode='42501',message='Identité de candidature indisponible';
  end if;
  if not p_confirm then
    perform dao_private.revoke_project_invitation(v.id);
    return 'revoked';
  end if;
  if not dao_private.eligible_claimant_1114(v.claimant_id,project) then
    raise exception using errcode='42501',message='Compte Artisan indisponible';
  end if;
  if v.claimant_approved_at is null then
    update public.project_invitations set claimant_approved_at=now(),claimant_approved_by=actor where id=v.id;
    perform dao_private.audit_business(project,'invitation_identity_confirmed','project_invitation',v.id,'{}'::jsonb);
  end if;
  return 'approved_by_client';
end;
$$;

-- The existing response RPC updates the invitation last. A rejection here
-- rolls its membership and request assignment back in the same transaction.
create function dao_private.guard_direct_invitation_claim_1114() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.expected_role='contractor' and dao_private.is_existing_team_v2(old.project_id) and old.status='pending' then
    if new.status='accepted' and (old.claimant_approved_at is null or old.claimant_approved_by is null
      or old.claimant_id is null or old.claimant_id is distinct from auth.uid()
      or new.accepted_by is distinct from old.claimant_id or old.expires_at<=now()
      or not exists(select 1 from public.projects p where p.id=old.project_id
        and p.client_id=old.claimant_approved_by and p.status<>'archived' and dao_private.account_active(p.client_id))
      or not exists(select 1 from public.contractor_profiles c where c.user_id=old.claimant_id
        and c.verification_status not in ('suspended','rejected') and dao_private.account_active(c.user_id))) then
      raise exception using errcode='42501',message='Confirmation d’identité du Client requise';
    end if;
    if new.status='declined' and (old.claimant_id is null or old.claimant_id is distinct from auth.uid()) then
      raise exception using errcode='42501',message='Invitation indisponible';
    end if;
  end if;
  return new;
end;
$$;
create trigger direct_invitation_identity_1114 before update of status on public.project_invitations
  for each row execute function dao_private.guard_direct_invitation_claim_1114();

create function public.claim_direct_invitation_1114(p_token text) returns text
language sql security invoker set search_path='' as $$select dao_private.claim_direct_invitation_1114($1)$$;
create function public.direct_invitation_claim_1114(p_invitation_id uuid) returns jsonb
language sql security invoker set search_path='' as $$select dao_private.direct_invitation_claim_1114($1)$$;
create function public.review_direct_invitation_claim_1114(p_invitation_id uuid,p_claimant_id uuid,p_confirm boolean) returns text
language sql security invoker set search_path='' as $$select dao_private.review_direct_invitation_claim_1114($1,$2,$3)$$;
revoke all on function dao_private.eligible_claimant_1114(uuid,uuid),
  dao_private.guard_direct_invitation_claim_1114() from public,anon,authenticated;
revoke all on function dao_private.claim_direct_invitation_1114(text),
  dao_private.direct_invitation_claim_1114(uuid),dao_private.review_direct_invitation_claim_1114(uuid,uuid,boolean),
  public.claim_direct_invitation_1114(text),public.direct_invitation_claim_1114(uuid),
  public.review_direct_invitation_claim_1114(uuid,uuid,boolean) from public,anon;
grant execute on function dao_private.claim_direct_invitation_1114(text),
  dao_private.direct_invitation_claim_1114(uuid),dao_private.review_direct_invitation_claim_1114(uuid,uuid,boolean),
  public.claim_direct_invitation_1114(text),public.direct_invitation_claim_1114(uuid),
  public.review_direct_invitation_claim_1114(uuid,uuid,boolean) to authenticated,service_role;

-- The principal is a stable key for the whole private artisan group.
-- Reject arbitrary lot invitations (including consultation lots) and never
-- give a contractor project-level private details through a V2 invitation.
create or replace function dao_private.guard_existing_team_v2_invitation() returns trigger
language plpgsql security definer set search_path='' as $$
declare group_id uuid;
begin
  if new.expected_role='contractor' and dao_private.is_existing_team_v2(new.project_id) then
    select artisan_id into group_id from dao_private.existing_team_v2_lots
      where request_id=new.principal_request_id and project_id=new.project_id;
    if group_id is null or new.can_view_private_details
      or new.principal_request_id is distinct from (select request_id from dao_private.existing_team_v2_lots
        where artisan_id=group_id order by position limit 1)
      or exists(select 1 from dao_private.existing_team_v2_lots l join public.project_requests r on r.id=l.request_id
        where l.artisan_id=group_id and (r.contractor_member_id is not null or r.status='withdrawn'
          or r.consultation_intent is distinct from 'private'))
      or not dao_private.account_active(auth.uid()) then
      raise exception using errcode='23514',message='Groupe Artisan indisponible';
    end if;
  end if;
  return new;
end;
$$;

-- A canonical invitation response updates the principal first. A group
-- assignment is only valid for the confirmed claimant and same membership.
create or replace function dao_private.guard_existing_team_v2_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare group_id uuid;
begin
  if new.contractor_member_id is not distinct from old.contractor_member_id then return new; end if;
  select artisan_id into group_id from dao_private.existing_team_v2_lots where request_id=new.id;
  if group_id is not null then
    if old.contractor_member_id is not null or new.contractor_member_id is null
      or not exists(select 1 from public.project_invitations i
        join dao_private.existing_team_v2_lots principal on principal.request_id=i.principal_request_id
        join public.project_members m on m.id=new.contractor_member_id and m.project_id=i.project_id
        join public.projects p on p.id=i.project_id
        where principal.artisan_id=group_id and i.project_id=new.project_id
          and i.expected_role='contractor' and i.status in ('pending','accepted')
          and i.expires_at>now() and i.claimant_id=auth.uid() and i.claimant_id=m.user_id
          and m.status='accepted' and m.participation_role='contractor'
          and i.claimant_approved_at is not null and i.claimant_approved_by=p.client_id
          and (i.status='pending' or i.accepted_by=auth.uid())) then
      raise exception using errcode='42501',message='Rattachement non autorisé';
    end if;
  end if;
  return new;
end;
$$;

create function dao_private.attach_existing_team_v2_group() returns trigger
language plpgsql security definer set search_path='' as $$
declare group_id uuid; member_id uuid;
begin
  if old.status='pending' and new.status='accepted' and new.expected_role='contractor'
     and dao_private.is_existing_team_v2(new.project_id) then
    select artisan_id into group_id from dao_private.existing_team_v2_lots where request_id=new.principal_request_id;
    select id into member_id from public.project_members where project_id=new.project_id
      and user_id=new.claimant_id and status='accepted' and participation_role='contractor';
    if group_id is null or member_id is null or exists(select 1 from dao_private.existing_team_v2_lots l
      join public.project_requests r on r.id=l.request_id where l.artisan_id=group_id
      and (r.status='withdrawn' or r.consultation_intent is distinct from 'private'
           or (r.contractor_member_id is not null and r.contractor_member_id<>member_id))) then
      raise exception using errcode='23514',message='Groupe Artisan indisponible';
    end if;
    update public.project_requests r set contractor_member_id=member_id
      from dao_private.existing_team_v2_lots l where l.request_id=r.id and l.artisan_id=group_id
      and r.contractor_member_id is null;
    perform dao_private.audit_business(new.project_id,'existing_team_group_joined','project_invitation',new.id,
      jsonb_build_object('artisan_id',group_id));
  end if;
  return new;
end;
$$;
create trigger existing_team_v2_group_after_accept after update of status on public.project_invitations
  for each row execute function dao_private.attach_existing_team_v2_group();
revoke all on function dao_private.attach_existing_team_v2_group() from public,anon,authenticated;

-- Issue through the existing canonical command. Token is returned once;
-- the caller's choice of copy, WhatsApp or optional email is transport only.
create function dao_private.invite_existing_team_v2(p_artisan_id uuid,p_email text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a dao_private.existing_team_v2_artisans; principal uuid;
begin
  select * into a from dao_private.existing_team_v2_artisans where id=p_artisan_id;
  if a.id is null or not dao_private.owner(a.project_id) or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='Groupe Artisan indisponible';
  end if;
  perform 1 from public.projects where id=a.project_id for update;
  select request_id into principal from dao_private.existing_team_v2_lots where artisan_id=a.id order by position limit 1;
  return dao_private.issue_project_invitation(a.project_id,'contractor',p_email,a.display_name,principal,false);
end;
$$;
create function public.invite_existing_team_v2(p_artisan_id uuid,p_email text) returns jsonb
language sql security invoker set search_path='' as $$select dao_private.invite_existing_team_v2($1,$2)$$;

-- Read only owner-visible group state, never expose token/hash or contacts.
create function dao_private.existing_team_v2_invitation_states(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not dao_private.owner(p_project_id) or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='Chantier indisponible';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('artisan_id',a.id,'invitation_id',i.id,
    'status',case when i.status='pending' and i.expires_at<=now() then 'expired' else i.status end,
    'expires_at',i.expires_at,'claim',case when i.id is null then null
      else dao_private.direct_invitation_claim_1114(i.id) end))
    from dao_private.existing_team_v2_artisans a
    left join lateral(select pi.* from public.project_invitations pi
      join dao_private.existing_team_v2_lots l on l.request_id=pi.principal_request_id
      where l.artisan_id=a.id and pi.expected_role='contractor' order by pi.created_at desc,pi.id desc limit 1) i on true
    where a.project_id=p_project_id),'[]'::jsonb);
end;
$$;
create function public.existing_team_v2_invitation_states(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select dao_private.existing_team_v2_invitation_states($1)$$;
revoke all on function dao_private.invite_existing_team_v2(uuid,text),public.invite_existing_team_v2(uuid,text),
  dao_private.existing_team_v2_invitation_states(uuid),public.existing_team_v2_invitation_states(uuid) from public,anon;
grant execute on function dao_private.invite_existing_team_v2(uuid,text),public.invite_existing_team_v2(uuid,text),
  dao_private.existing_team_v2_invitation_states(uuid),public.existing_team_v2_invitation_states(uuid) to authenticated,service_role;


create or replace function dao_private.preview_project_invitation(p_token text) returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  v public.project_invitations;
  p public.projects;
  pv public.project_versions;
  v_name text;
  v_location text;
  v_lots jsonb;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;

  select * into v
  from public.project_invitations
  where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
    and status='pending'
    and expires_at>now();

  if v.id is null then return null; end if;

  select * into p from public.projects where id=v.project_id;
  if p.status='archived' then return null; end if;
  -- V2 bearer URL reveals only role and generic state, no lot or financial data.
  if dao_private.is_existing_team_v2(p.id) and v.expected_role='contractor' then
    return jsonb_build_object('identity_required',true,'project_id',case when dao_private.owner(p.id) then p.id else null end,'title','Invitation privée',
      'description','','inviter_name','Participant D.A.O','location','','expected_role','contractor',
      'project_stage','not_started','payment_status','not_set','lots','[]'::jsonb);
  end if;

  select * into pv
  from public.project_versions
  where project_id=p.id
  order by version_no desc
  limit 1;

  select coalesce(c.business_name,pr.display_name,'Participant D.A.O') into v_name
  from auth.users u
  left join public.contractor_profiles c on c.user_id=u.id
  left join public.profiles pr on pr.user_id=u.id
  where u.id=v.created_by;

  select concat_ws(' · ',g.name_fr,d.name_fr,l.name_fr) into v_location
  from public.governorates g
  left join public.delegations d on d.id=pv.delegation_id
  left join public.localities l on l.id=pv.locality_id
  where g.id=pv.governorate_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id',q.id,
        'title',r.title,
        'scope',r.scope,
        'budget_millimes',r.budget_millimes
      )
      order by r.title
    ),
    '[]'::jsonb
  )
  into v_lots
  from public.project_requests q
  join lateral (
    select title,scope,budget_millimes
    from public.project_request_versions
    where request_id=q.id
    order by version_no desc
    limit 1
  ) r on true
  where q.project_id=p.id
    and q.status<>'withdrawn'
    and (v.principal_request_id is null or q.id=v.principal_request_id);

  return jsonb_build_object(
    'project_id',p.id,
    'title',pv.title,
    'description',pv.description,
    'inviter_name',v_name,
    'location',v_location,
    'expected_role',v.expected_role,
    'principal_request_id',v.principal_request_id,
    'project_stage',p.project_stage,
    'payment_status',case when dao_private.project_payment_status(p.id) is null then p.payment_status else 'not_set' end,
    'lots',v_lots
  );
end;
$$;

-- Legacy project-member RLS allowed all lot rows. On V2 only, contractor
-- membership authorizes its actual assignments; owner/staff remain unchanged.
create function dao_private.existing_team_v2_lot_readable(p_project_id uuid,p_request_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select not dao_private.is_existing_team_v2(p_project_id) or dao_private.staff()
    or dao_private.owner(p_project_id) or exists(select 1 from public.project_requests r
      join public.project_members m on m.id=r.contractor_member_id and m.project_id=r.project_id
      where r.id=p_request_id and r.project_id=p_project_id and m.user_id=auth.uid() and m.status='accepted')
    or exists(select 1 from public.project_members m where m.project_id=p_project_id
      and m.user_id=auth.uid() and m.status='accepted' and m.participation_role<>'contractor')
$$;
revoke all on function dao_private.existing_team_v2_lot_readable(uuid,uuid) from public,anon;
grant execute on function dao_private.existing_team_v2_lot_readable(uuid,uuid) to authenticated,service_role;
create policy existing_team_v2_scope on public.project_requests as restrictive for select to authenticated
  using(dao_private.existing_team_v2_lot_readable(project_id,id));
create policy existing_team_v2_scope on public.project_request_versions as restrictive for select to authenticated
  using(dao_private.existing_team_v2_lot_readable(project_id,request_id));
create policy existing_team_v2_scope on public.project_version_requests as restrictive for select to authenticated
  using(exists(select 1 from public.project_request_versions rv where rv.id=request_version_id
    and rv.project_id=project_version_requests.project_id and dao_private.existing_team_v2_lot_readable(rv.project_id,rv.request_id)));

create or replace function dao_private.project_invitation_registration_context(p_token text) returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  v public.project_invitations;
  p public.projects;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;

  select * into v
  from public.project_invitations
  where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
    and status='pending'
    and expires_at>now();

  if v.id is null then return null; end if;

  select * into p from public.projects where id=v.project_id;
  if p.id is null or p.status='archived' then return null; end if;
  if dao_private.is_existing_team_v2(p.id) and v.expected_role='contractor' then
    return jsonb_build_object('expected_role','contractor','recipient_email',null,'recipient_name',null);
  end if;

  return jsonb_build_object(
    'expected_role',v.expected_role,
    'recipient_email',v.recipient_email,
    'recipient_name',v.recipient_name
  );
end;
$$;


notify pgrst,'reload schema';
commit;
