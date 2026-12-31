-- #1114 A05 — TEST ONLY. No generated migration or deployed endpoint.
-- No-email contractor: claim with account, explicit owner approval, then
-- consume through the existing canonical respond_project_invitation command.
-- No client-side account impersonation and no second membership engine.

alter table public.project_invitations
  add column claimant_id uuid references auth.users,
  add column claimed_at timestamptz,
  add column claimant_approved_at timestamptz,
  add column claimant_approved_by uuid references auth.users,
  add constraint invitation_claim_state_1114 check (
    ((claimant_id is null)=(claimed_at is null))
    and ((claimant_approved_at is null)=(claimant_approved_by is null))
    and (claimant_approved_at is null or (claimant_id is not null and claimant_approved_at>=claimed_at))
    and (claimant_id is null or (expected_role='contractor' and recipient_email is null))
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
  if v.id is null or v.expected_role<>'contractor' or v.recipient_email is not null
     or v.principal_request_id is null or v.status<>'pending' or v.expires_at<=now() then
    raise exception using errcode='23514',message='Invitation indisponible';
  end if;
  if not dao_private.eligible_claimant_1114(actor,project)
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
     or not dao_private.owner(v.project_id) then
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
     or v.expected_role<>'contractor' or v.recipient_email is not null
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
  if old.expected_role='contractor' and old.recipient_email is null and old.status='pending' then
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
