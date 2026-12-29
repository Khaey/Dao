-- #1014 — Le Client peut demander à D.A.O. un prix pour contrôler ses travaux.
-- L'Admin désigne le compte Architecte qui travaille pour D.A.O. Tant qu'aucun n'est désigné, le choix n'apparaît pas.
-- Même parcours que pour un architecte externe : prix proposé, accord du Client, puis mission. Sans prix accepté, elle ne commence jamais.
-- Purement déclaratif : aucun paiement, aucune dette, aucune facture. En attendant, le Client contrôle lui-même.
begin;

create or replace function pg_temp.patch(p_function regprocedure,p_from text,p_to text) returns void language plpgsql as $$
declare v_def text:=pg_get_functiondef(p_function);
begin
  if (length(v_def)-length(replace(v_def,p_from,'')))/length(p_from)<>1 then
    raise exception '%: anchor not found exactly once: %',p_function,p_from; end if;
  execute replace(v_def,p_from,p_to);
end $$;

-- 1. Le compte désigné : une ligne par décision de l'Admin, jamais réécrite.
create table dao_private.engineering_dao_offices (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users,
  user_id uuid not null references auth.users,
  active boolean not null
);
create index engineering_dao_offices_seq_idx on dao_private.engineering_dao_offices(seq desc);
create index engineering_dao_offices_user_idx on dao_private.engineering_dao_offices(user_id);
create index engineering_dao_offices_created_by_idx on dao_private.engineering_dao_offices(created_by);
revoke all on dao_private.engineering_dao_offices from public,anon,authenticated;
create function dao_private.engineering_dao_office_frozen() returns trigger language plpgsql set search_path='' as $$
begin raise exception using errcode='42501',message='the office history is append-only'; end; $$;
create trigger engineering_dao_offices_frozen before update or delete on dao_private.engineering_dao_offices
  for each row execute function dao_private.engineering_dao_office_frozen();

-- Un compte suspendu, ou qui n'est plus Architecte, ne travaille plus pour D.A.O.
create function dao_private.engineering_dao_office_current() returns uuid
language sql stable security definer set search_path='' as $$
  select o.user_id from (select x.user_id,x.active from dao_private.engineering_dao_offices x order by x.seq desc limit 1) o
  where o.active and dao_private.account_active(o.user_id) and exists(select 1 from public.engineering_qualifications q where q.user_id=o.user_id);
$$;
-- Jamais le Client lui-même, ni l'Artisan ou le Gestionnaire du chantier.
create function dao_private.engineering_dao_office_for(p_project_id uuid) returns uuid
language sql stable security definer set search_path='' as $$
  select o.id from (select dao_private.engineering_dao_office_current() id) o join public.projects p on p.id=p_project_id
  where o.id is not null and o.id<>p.client_id and p.status<>'archived' and not dao_private.engineering_known_conflict(p.id,null,o.id);
$$;

-- 2. La mission porte la marque de D.A.O. et ne s'ouvre qu'avec un prix accepté, quel que soit le chemin.
alter table public.engineering_mandates add column dao_office boolean not null default false;
create function dao_private.engineering_dao_office_priced() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from dao_private.engineering_fee_offers o where o.mandate_id=new.id and o.state='accepted') then
    raise exception using errcode='23514',message='the client must accept a price first',hint='fee_missing'; end if;
  return new;
end; $$;
create trigger engineering_dao_office_priced before update of status on public.engineering_mandates
  for each row when (new.dao_office and new.status='active' and old.status is distinct from 'active') execute function dao_private.engineering_dao_office_priced();
-- Les limites d'abonnement d'un architecte ne concernent pas le travail fait pour D.A.O.
select pg_temp.patch('dao_private.subscription_guard_mandate()','begin perform','begin if new.dao_office then return new; end if; perform');

-- 3. L'Admin désigne ou retire le compte. Les demandes encore sans accord sont refusées : le Client en refait une s'il le souhaite.
create function public.engineering_dao_office_v1(p_input jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); v_user uuid; v_last dao_private.engineering_dao_offices; m record;
begin
  if me is null or not dao_private.admin() then raise exception using errcode='42501',message='admin required'; end if;
  if p_input is not null then
    begin v_user:=(p_input->>'userId')::uuid;
    exception when invalid_text_representation then raise exception using errcode='22023',message='invalid account'; end;
    if v_user is null or coalesce(jsonb_typeof(p_input->'active'),'')<>'boolean' then raise exception using errcode='22023',message='invalid account'; end if;
    perform pg_advisory_xact_lock(hashtextextended('engineering-dao-office',0));
    select * into v_last from dao_private.engineering_dao_offices order by seq desc limit 1;
    if (p_input->>'active')::boolean then
      if not dao_private.account_active(v_user) or not exists(select 1 from public.engineering_qualifications q where q.user_id=v_user) then
        raise exception using errcode='22023',message='an active engineering account is required',hint='office_account'; end if;
    elsif v_last.user_id is distinct from v_user then v_user:=null; end if;
    if v_user is not null and (v_last.user_id,v_last.active) is distinct from (v_user,(p_input->>'active')::boolean) then
      insert into dao_private.engineering_dao_offices(created_by,user_id,active) values(me,v_user,(p_input->>'active')::boolean);
      insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
        values(me,case when (p_input->>'active')::boolean then 'engineering_dao_office_set' else 'engineering_dao_office_removed' end,'user',v_user,'{}'::jsonb);
      for m in update public.engineering_mandates set status='declined',responded_at=now()
          where dao_office and status='proposed' and professional_id is distinct from dao_private.engineering_dao_office_current() returning id loop
        insert into public.engineering_mandate_events(mandate_id,actor_id,action) values(m.id,me,'declined');
      end loop;
    end if;
  end if;
  return jsonb_build_object('userId',dao_private.engineering_dao_office_current());
end; $$;

-- 4. Le Client demande un prix. Rien ne commence et rien n'est dû.
create function public.engineering_dao_request_v1(p_project_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); v_to uuid; v_id uuid;
begin
  if me is null or not dao_private.account_active(me) or not exists(select 1 from public.projects p where p.id=p_project_id and p.client_id=me and p.status<>'archived') then
    raise exception using errcode='42501',message='project client required'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('engineering-dao-office',0));
  perform pg_advisory_xact_lock(hashtextextended(p_project_id::text||':engineering-mission',0));
  v_to:=dao_private.engineering_dao_office_for(p_project_id);
  if v_to is null then raise exception using errcode='23514',message='D.A.O. is not available',hint='office_unavailable'; end if;
  -- Un second clic retrouve la demande déjà envoyée.
  select m.id into v_id from public.engineering_mandates m where m.project_id=p_project_id and m.dao_office and m.professional_id=v_to and m.status='proposed'
    and (m.ends_at is null or m.ends_at>now()) limit 1;
  if v_id is not null then return v_id; end if;
  if exists(select 1 from dao_private.engineering_email_invitations i where i.project_id=p_project_id and i.closed_at is null and i.expires_at>now() and 'control'=any(i.missions)) then
    raise exception using errcode='23514',message='a controller is already chosen',hint='mission_control_taken'; end if;
  v_id:=dao_private.engineering_mission_propose(p_project_id,me,v_to,array['control'],false);
  update public.engineering_mandates set dao_office=true where id=v_id;
  return v_id;
end; $$;

-- 5. Les lectures existantes nomment D.A.O. et disent si la demande est possible.
create function dao_private.engineering_office_name(p_dao boolean,p_name text) returns text
language sql immutable set search_path='' as $$ select case when p_dao then 'Le bureau d’études de D.A.O.' else p_name end; $$;
select pg_temp.patch('public.engineering_team_v1(uuid)','return jsonb_build_object(','return jsonb_build_object(''daoOffice'',dao_private.engineering_dao_office_for(p_project_id) is not null,');
select pg_temp.patch('public.engineering_team_v1(uuid)','''name'',coalesce(pro.practice_name,who.display_name)','''daoOffice'',m.dao_office,''name'',dao_private.engineering_office_name(m.dao_office,coalesce(pro.practice_name,who.display_name))');
select pg_temp.patch('public.engineering_fees_v1(uuid)','''name'',coalesce(pro.practice_name,who.display_name)','''daoOffice'',m.dao_office,''name'',dao_private.engineering_office_name(m.dao_office,coalesce(pro.practice_name,who.display_name))');
select pg_temp.patch('dao_private.technical_controls_v1(uuid)','''controllerName'',(select coalesce(pro.practice_name,who.display_name) from','''controllerName'',(select dao_private.engineering_office_name(exists(select 1 from public.engineering_mandates dm
          where dm.project_id=l.project_id and dm.professional_id=who.user_id and dm.dao_office and dm.status=''active'' and (dm.ends_at is null or dm.ends_at>now())),coalesce(pro.practice_name,who.display_name)) from');

revoke all on function dao_private.engineering_dao_office_frozen(),dao_private.engineering_dao_office_current(),dao_private.engineering_dao_office_for(uuid),
  dao_private.engineering_dao_office_priced(),dao_private.engineering_office_name(boolean,text),
  public.engineering_dao_office_v1(jsonb),public.engineering_dao_request_v1(uuid) from public,anon,authenticated;
grant execute on function public.engineering_dao_office_v1(jsonb),public.engineering_dao_request_v1(uuid) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
