-- #1114 prototype, TEST ONLY. Deliberately outside supabase/migrations.
-- Loaded in a rolled-back PGlite transaction; no DEV or PROD mutation.
-- Promote to a generated migration only after the actual consent UI, role tests,
-- independent-session races, migration window and release decision are ready.

alter table public.project_requests add column consultation_intent text
  check (consultation_intent in ('private','consultation'));
-- NULL cannot be backfilled: old lots may have had a different intent.

create function dao_private.lot_has_live_publication_1114(p_request_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.publication_requests pr
    join public.project_request_versions rv on rv.id=pr.request_version_id
    join public.publications p on p.id=pr.publication_id
    where rv.request_id=p_request_id and p.status in ('published','suspended')
    and not exists(select 1 from public.publication_lot_withdrawals w where w.publication_request_id=pr.id)
  )
$$;

create function dao_private.lot_has_direct_relationship_1114(p_request_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.project_requests r where r.id=p_request_id
    and r.contractor_member_id is not null)
    or exists(select 1 from public.project_invitations i
      where i.principal_request_id=p_request_id and i.expected_role='contractor'
        and i.status='pending' and i.expires_at>now())
    or exists(select 1 from public.bids b join public.bid_versions bv on bv.bid_id=b.id
      where b.direct_request_id=p_request_id and bv.status in ('draft','submitted')
        and bv.validity='current')
$$;

-- Choice is a project-level lock + lot row lock, exactly as publication.
-- No actor identity, price, contractor or project id from the browser.
create function dao_private.choose_lot_consultation_1114(p_request_id uuid,p_consult boolean)
returns text language plpgsql security definer set search_path='' as $$
declare v public.project_requests; p public.projects; intent text;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='Authentification requise';
  end if;
  select * into p from public.projects where id=(select project_id from public.project_requests where id=p_request_id) for update;
  if p.id is null or not dao_private.owner(p.id) then
    raise exception using errcode='42501',message='Lot indisponible';
  end if;
  select * into v from public.project_requests where id=p_request_id and project_id=p.id for update;
  if p.status='archived' or v.id is null or v.status<>'open' or p_consult is null then
    raise exception using errcode='23514',message='Choix de consultation indisponible';
  end if;
  intent:=case when p_consult then 'consultation' else 'private' end;
  if v.consultation_intent is not distinct from intent then return intent; end if;
  if dao_private.lot_has_live_publication_1114(v.id) then
    raise exception using errcode='23514',message='Retirez le lot de la publication active avant de changer son mode';
  end if;
  if p_consult and dao_private.lot_has_direct_relationship_1114(v.id) then
    raise exception using errcode='23514',message='Ce lot est confié directement. Retirez d’abord le lien actif';
  end if;
  update public.project_requests set consultation_intent=intent where id=v.id;
  perform dao_private.audit_business(p.id,'lot_consultation_choice','request',v.id,
    jsonb_build_object('previous',v.consultation_intent,'intent',intent));
  return intent;
end;
$$;
create function public.choose_lot_consultation_1114(p_request_id uuid,p_consult boolean)
returns text language sql security invoker set search_path='' as $$
  select dao_private.choose_lot_consultation_1114($1,$2)
$$;
revoke all on function dao_private.choose_lot_consultation_1114(uuid,boolean),
  public.choose_lot_consultation_1114(uuid,boolean) from public,anon;
grant execute on function dao_private.choose_lot_consultation_1114(uuid,boolean),
  public.choose_lot_consultation_1114(uuid,boolean) to authenticated,service_role;

create function dao_private.guard_publication_lot_1114() returns trigger
language plpgsql security definer set search_path='' as $$
declare p public.projects; r public.project_requests;
begin
  select * into p from public.projects
    where id=(select project_id from public.publications where id=new.publication_id) for update;
  select req.* into r from public.project_requests req
    join public.project_request_versions rv on rv.request_id=req.id and rv.project_id=req.project_id
    where rv.id=new.request_version_id and req.project_id=p.id for update of req;
  if r.id is null then
    raise exception using errcode='23514',message='Lot hors du chantier';
  end if;
  if r.consultation_intent='private'
     or (p.project_origin='client_existing_team' and r.consultation_intent is distinct from 'consultation')
     or dao_private.lot_has_direct_relationship_1114(r.id) then
    raise exception using errcode='23514',message='Ce lot ne peut pas être publié sans choix explicite de consultation';
  end if;
  return new;
end;
$$;
create trigger direct_lot_publication_1114 before insert on public.publication_requests
  for each row execute function dao_private.guard_publication_lot_1114();

-- A manager may approve a dossier containing private work. Do not copy its
-- global description or budget into the candidate-facing publication header.
-- Technical scopes and amounts from selected snapshots remain separate.
create function dao_private.guard_mixed_publication_header_1114() returns trigger
language plpgsql security definer set search_path='' as $$
declare origin text;
begin
  select project_origin into origin from public.projects where id=new.project_id for update;
  if origin='client_existing_team' or exists(select 1 from public.project_requests r
      where r.project_id=new.project_id and (r.consultation_intent='private'
        or dao_private.lot_has_direct_relationship_1114(r.id))) then
    new.safe_description:='Consultation des lots sélectionnés';
    new.indicative_budget_millimes:=null;
  end if;
  return new;
end;
$$;
create trigger mixed_publication_header_1114 before insert on public.publications
  for each row execute function dao_private.guard_mixed_publication_header_1114();

-- Invitation issuance after publication must not race into a published lot.
-- Existing immutable invitations/publications are not rewritten.
create function dao_private.guard_direct_invitation_1114() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.expected_role='contractor' and new.principal_request_id is not null then
    perform 1 from public.projects where id=new.project_id for update;
    if dao_private.lot_has_live_publication_1114(new.principal_request_id) then
      raise exception using errcode='23514',message='Retirez le lot de la publication active avant d’inviter';
    end if;
    update public.project_requests set consultation_intent='private'
      where id=new.principal_request_id and project_id=new.project_id
        and consultation_intent is distinct from 'private';
  end if;
  return new;
end;
$$;
create trigger direct_invitation_lot_1114 before insert on public.project_invitations
  for each row execute function dao_private.guard_direct_invitation_1114();

-- Canonical direct assignment command, not the marketplace award trigger.
-- Keep the existing actor and membership predicates; no new write grants.
create or replace function dao_private.assign_project_request_member(p_request_id uuid,p_member_id uuid) returns public.project_requests
language plpgsql security definer set search_path='' as $$
declare v public.project_requests; v_project_id uuid;
begin
  select project_id into v_project_id from public.project_requests where id=p_request_id;
  perform 1 from public.projects where id=v_project_id for update;
  select * into v from public.project_requests where id=p_request_id for update;
  if auth.uid() is null or v.id is null or not dao_private.can_prepare_project(v.project_id) then
    raise exception using errcode='42501',message='project preparation required';
  end if;
  if v.status='withdrawn' or exists(select 1 from public.projects where id=v.project_id and status='archived') then
    raise exception using errcode='23514',message='lot is unavailable';
  end if;
  if p_member_id is not null and not exists(select 1 from public.project_members
    where id=p_member_id and project_id=v.project_id and participation_role='contractor' and status='accepted') then
    raise exception using errcode='23514',message='accepted contractor from this project required';
  end if;
  if p_member_id is not null and v.contractor_member_id is distinct from p_member_id
    and dao_private.lot_has_live_publication_1114(v.id) then
    raise exception using errcode='23514',message='Retirez le lot de la publication active avant de le confier directement';
  end if;
  update public.project_requests set contractor_member_id=p_member_id,
    consultation_intent=case when p_member_id is not null and contractor_member_id is distinct from p_member_id
      then 'private' else consultation_intent end
    where id=v.id returning * into v;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),'lot_participant_updated','project',v.project_id,
    jsonb_build_object('request_id',v.id,'intent',v.consultation_intent));
  return v;
end;
$$;

revoke all on function dao_private.lot_has_live_publication_1114(uuid),
  dao_private.lot_has_direct_relationship_1114(uuid),dao_private.guard_publication_lot_1114(),
  dao_private.guard_mixed_publication_header_1114(),dao_private.guard_direct_invitation_1114()
  from public,anon,authenticated;
