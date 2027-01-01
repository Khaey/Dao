-- #1114 A07/A08/A09. Explicit opt-in for separate consultation lots only.
-- Private grouped lots are never silently converted or exposed to candidates.
begin;
create table dao_private.existing_team_v2_consultations (
  request_id uuid primary key references public.project_requests(id),
  project_id uuid not null references dao_private.existing_team_v2_projects(project_id),
  operation_id uuid not null,
  input_hash text not null,
  unique(project_id,operation_id),
  foreign key(request_id,project_id) references public.project_requests(id,project_id)
);
alter table dao_private.existing_team_v2_consultations enable row level security;
revoke all on dao_private.existing_team_v2_consultations from public,anon,authenticated;

create function dao_private.add_existing_team_v2_consultation(p_project_id uuid,p_operation_id uuid,p_trade_id uuid,p_title text,p_scope text,p_budget_millimes bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare p public.projects; r public.project_requests; existing dao_private.existing_team_v2_consultations; h text;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) or not dao_private.owner(p_project_id)
    or not dao_private.is_existing_team_v2(p_project_id) then
    raise exception using errcode='42501',message='Chantier indisponible';
  end if;
  select * into p from public.projects where id=p_project_id for update;
  if p_operation_id is null or p_trade_id is null or not exists(select 1 from public.trades where id=p_trade_id and active)
    or nullif(btrim(p_title),'') is null or length(btrim(p_title))>200
    or nullif(btrim(p_scope),'') is null or length(btrim(p_scope))>4000
    or p_budget_millimes<0 or p_budget_millimes>9007199254740991 then
    raise exception using errcode='22023',message='Lot de consultation invalide';
  end if;
  h:=encode(sha256(convert_to(jsonb_build_array(p_trade_id,btrim(p_title),btrim(p_scope),p_budget_millimes)::text,'UTF8')),'hex');
  select * into existing from dao_private.existing_team_v2_consultations where project_id=p_project_id and operation_id=p_operation_id;
  if existing.request_id is not null then
    if existing.input_hash<>h then raise exception using errcode='23514',message='Opération déjà utilisée'; end if;
    return existing.request_id;
  end if;
  if p.status<>'draft' then raise exception using errcode='23514',message='Le dossier doit être en brouillon pour ajouter un lot';end if;
  select * into r from dao_private.add_project_request(p_project_id,p_trade_id,p_title,p_scope,p_budget_millimes);
  update public.project_requests set consultation_intent='consultation' where id=r.id;
  insert into dao_private.existing_team_v2_consultations values(r.id,p_project_id,p_operation_id,h);
  perform dao_private.audit_business(p_project_id,'lot_consultation_choice','request',r.id,jsonb_build_object('intent','consultation'));
  return r.id;
end;
$$;
create function public.add_existing_team_v2_consultation(p_project_id uuid,p_operation_id uuid,p_trade_id uuid,p_title text,p_scope text,p_budget_millimes bigint)
returns uuid language sql security invoker set search_path='' as $$select dao_private.add_existing_team_v2_consultation($1,$2,$3,$4,$5,$6)$$;
revoke all on function dao_private.add_existing_team_v2_consultation(uuid,uuid,uuid,text,text,bigint),public.add_existing_team_v2_consultation(uuid,uuid,uuid,text,text,bigint) from public,anon;
grant execute on function dao_private.add_existing_team_v2_consultation(uuid,uuid,uuid,text,text,bigint),public.add_existing_team_v2_consultation(uuid,uuid,uuid,text,text,bigint) to authenticated,service_role;

create function dao_private.existing_team_v2_consultation_state(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not dao_private.owner(p_project_id) or not dao_private.account_active(auth.uid()) or not dao_private.is_existing_team_v2(p_project_id) then
    raise exception using errcode='42501',message='Chantier indisponible';
  end if;
  return jsonb_build_object('project_status',(select status from public.projects where id=p_project_id),
    'version_status',(select status from public.project_versions where project_id=p_project_id order by version_no desc limit 1),
    'lots',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'title',v.title,'scope',v.scope,'trade_id',v.trade_id,
      'budget_millimes',v.budget_millimes,'status',r.status,'published',exists(select 1 from public.publication_requests pr
       join public.project_request_versions rv on rv.id=pr.request_version_id join public.publications pub on pub.id=pr.publication_id
       where rv.request_id=r.id and pub.status in ('published','suspended') and not exists(select 1 from public.publication_lot_withdrawals w where w.publication_request_id=pr.id)))
      order by v.created_at,r.id) from public.project_requests r
      join dao_private.existing_team_v2_consultations c on c.request_id=r.id
      join lateral(select * from public.project_request_versions where request_id=r.id order by version_no desc limit 1) v on true
      where r.project_id=p_project_id and r.consultation_intent='consultation'),'[]'::jsonb));
end;
$$;
create function public.existing_team_v2_consultation_state(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select dao_private.existing_team_v2_consultation_state($1)$$;
revoke all on function dao_private.existing_team_v2_consultation_state(uuid),public.existing_team_v2_consultation_state(uuid) from public,anon;
grant execute on function dao_private.existing_team_v2_consultation_state(uuid),public.existing_team_v2_consultation_state(uuid) to authenticated,service_role;

-- Lock the same project before explicit owner submission. Legacy submission
-- remains unchanged; do not send a purely private V2 dossier for moderation.
create or replace function dao_private.submit_project_for_review(p_project_id uuid)
returns public.project_versions
language plpgsql security definer set search_path=''
as $$
declare v public.project_versions;
begin
  if auth.uid() is null or not dao_private.owner(p_project_id) then
    raise exception using errcode='42501', message='project ownership required';
  end if;

  if dao_private.is_existing_team_v2(p_project_id) then
    perform 1 from public.projects where id=p_project_id for update;
    if not exists(select 1 from public.project_requests r join dao_private.existing_team_v2_consultations c on c.request_id=r.id
      where r.project_id=p_project_id and r.status='open' and r.consultation_intent='consultation') then
      raise exception using errcode='23514',message='Aucun lot explicitement choisi pour la consultation';
    end if;
  end if;
  select * into v
  from public.project_versions
  where project_id=p_project_id and status='draft'
  order by version_no desc
  limit 1;
  if v.id is null then
    raise exception using errcode='23514', message='draft project version required';
  end if;
  if not exists(
    select 1 from public.project_requests
    where project_id=p_project_id and status='open'
  ) then
    raise exception using errcode='23514', message='at least one open request required';
  end if;
  if v.desired_end_date < v.desired_start_date then
    raise exception using errcode='23514',
      message='desired end date must be on or after start date';
  end if;

  update public.project_versions
  set status='client_review'
  where id=v.id
  returning * into v;
  insert into public.project_reviews(project_version_id,actor_id,actor_role,decision,reason)
  values(v.id,auth.uid(),'client','approved',null);
  return v;
end;
$$;

-- No project-wide private title, description, budget or dates in candidate header.
create function dao_private.guard_mixed_publication_header_1114() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.projects where id=new.project_id for update;
  if dao_private.is_existing_team_v2(new.project_id) then
    new.safe_title:='Consultation de travaux';
    new.safe_description:='Consultation des lots sélectionnés';
    new.indicative_budget_millimes:=null;
    new.surface_m2:=null;
    new.desired_start_date:=null;
    new.desired_end_date:=null;
  end if;
  return new;
end;
$$;
create trigger mixed_publication_header_1114 before insert on public.publications
  for each row execute function dao_private.guard_mixed_publication_header_1114();
revoke all on function dao_private.guard_mixed_publication_header_1114() from public,anon,authenticated;

create or replace function dao_private.guard_existing_team_v2_publication() returns trigger
language plpgsql security definer set search_path='' as $$
declare pid uuid; r public.project_requests;
begin
  select project_id into pid from public.publications where id=new.publication_id;
  perform 1 from public.projects where id=pid for update;
  if dao_private.is_existing_team_v2(pid) then
    select req.* into r from public.project_requests req join public.project_request_versions rv
      on rv.request_id=req.id and rv.project_id=req.project_id
      where rv.id=new.request_version_id and req.project_id=pid for update of req;
    if r.id is null or r.consultation_intent is distinct from 'consultation' or r.contractor_member_id is not null
      or not exists(select 1 from dao_private.existing_team_v2_consultations where request_id=r.id)
      or exists(select 1 from dao_private.existing_team_v2_lots where request_id=r.id) then
      raise exception using errcode='23514',message='Ce lot ne peut pas être publié sans choix explicite de consultation';
    end if;
  end if;
  return new;
end;
$$;
create or replace function dao_private.backoffice_read(p_view text,p_filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; q text:=left(coalesce(p_filters->>'q',''),200); pid uuid:=nullif(p_filters->>'project_id','')::uuid;
  offset_rows integer:=greatest(0,least(coalesce((p_filters->>'offset')::integer,0),100000));
begin
  if not dao_private.staff() then raise exception using errcode='42501',message='Accès réservé au back-office'; end if;
  if p_view in ('users','outbox') and not dao_private.admin() then raise exception using errcode='42501',message='Administration réservée'; end if;
  if p_view in ('users','clients','staff') then
    select coalesce(jsonb_agg(x),'[]') into result from (
      select u.id,coalesce(p.display_name,'Compte') as display_name,to_jsonb(u)->>'email' as email,
        (to_jsonb(u)->>'email_confirmed_at') is not null as email_confirmed,coalesce(s.status,'active') as account_status,
        coalesce((select jsonb_agg(role order by role) from public.user_roles where user_id=u.id),'[]') as roles,
        case when p_view='clients' then (select coalesce(jsonb_agg(jsonb_build_object('id',pr.id,'title',v.title,'status',pr.status,'participation',m.participation_role)),'[]') from public.projects pr left join lateral(select title from public.project_versions where project_id=pr.id order by version_no desc limit 1) v on true left join public.project_members m on m.project_id=pr.id and m.user_id=u.id where pr.client_id=u.id or m.status='accepted') else null end as projects,
        case when p_view='clients' then (select coalesce(jsonb_agg(to_jsonb(c)),'[]') from public.profile_contacts c where c.user_id=u.id) else null end as contacts,
        case when p_view='clients' then (select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'project_id',i.project_id,'status',i.status,'expected_role',i.expected_role,'expires_at',i.expires_at)),'[]') from public.project_invitations i where i.accepted_by=u.id or i.created_by=u.id or lower(i.recipient_email)=lower(to_jsonb(u)->>'email') or exists(select 1 from public.projects where id=i.project_id and client_id=u.id)) else null end as invitations
      from auth.users u left join public.profiles p on p.user_id=u.id left join public.account_states s on s.user_id=u.id
      where (p_view='users' or exists(select 1 from public.user_roles where user_id=u.id and role=case when p_view='clients' then 'client' else 'dao_reviewer' end) or (p_view='staff' and exists(select 1 from public.user_roles where user_id=u.id and role='dao_admin')))
        and (q='' or concat(p.display_name,' ',to_jsonb(u)->>'email') ilike '%'||q||'%')
        and (nullif(p_filters->>'status','') is null or coalesce(s.status,'active')=p_filters->>'status')
      order by p.display_name,u.id limit 100 offset offset_rows
    ) x;
  elsif p_view='professionals' then
    select coalesce(jsonb_agg(x),'[]') into result from (select cp.*,p.display_name,to_jsonb(u)->>'email' as email,coalesce(s.status,'active') as account_status,
      (select coalesce(jsonb_agg(to_jsonb(c)),'[]') from public.profile_contacts c where c.user_id=cp.user_id) as contacts,
      (select coalesce(jsonb_agg(jsonb_build_object('trade_id',ct.trade_id,'name',t.name_fr)),'[]') from public.contractor_trades ct join public.trades t on t.id=ct.trade_id where ct.contractor_id=cp.id) as trades
      from public.contractor_profiles cp join auth.users u on u.id=cp.user_id left join public.profiles p on p.user_id=u.id left join public.account_states s on s.user_id=u.id
      where (q='' or concat(cp.business_name,' ',p.display_name,' ',to_jsonb(u)->>'email') ilike '%'||q||'%') and (nullif(p_filters->>'status','') is null or cp.verification_status=p_filters->>'status') order by cp.business_name,cp.id limit 100 offset offset_rows) x;
  elsif p_view='projects' then
    select coalesce(jsonb_agg(x),'[]') into result from (select pr.*,to_jsonb(v) as version,cp.display_name as client_name,a.reviewer_id,rp.display_name as reviewer_name,dao_private.manages_project(pr.id) as can_manage,
      (select count(*) from public.project_version_requests l join public.project_request_versions rv on rv.id=l.request_version_id join public.project_requests r on r.id=rv.request_id where l.project_version_id=v.id and r.status='open' and (not dao_private.is_existing_team_v2(pr.id) or r.consultation_intent='consultation') and not exists(select 1 from public.publication_requests pr join public.publications pp on pp.id=pr.publication_id join public.project_request_versions snapshot on snapshot.id=pr.request_version_id where snapshot.request_id=r.id and pp.status in ('published','suspended') and not exists(select 1 from public.publication_lot_withdrawals w where w.publication_request_id=pr.id))) as publishable_lots
      from public.projects pr join lateral(select * from public.project_versions where project_id=pr.id order by version_no desc limit 1) v on true left join public.profiles cp on cp.user_id=pr.client_id left join public.review_assignments a on a.project_id=pr.id left join public.profiles rp on rp.user_id=a.reviewer_id
      where (q='' or concat(v.title,' ',cp.display_name) ilike '%'||q||'%') and (nullif(p_filters->>'status','') is null or v.status=p_filters->>'status') and (coalesce(p_filters->>'mine','false')<>'true' or a.reviewer_id=auth.uid()) order by pr.created_at desc,pr.id limit 100 offset offset_rows) x;
  elsif p_view='project' then
    select jsonb_build_object('project',to_jsonb(pr),'version',to_jsonb(v),'can_manage',dao_private.manages_project(pid),'assignment',to_jsonb(a),'lots',(select coalesce(jsonb_agg(to_jsonb(rv)||jsonb_build_object('withdrawals',(select coalesce(jsonb_agg(to_jsonb(w)),'[]') from public.publication_lot_withdrawals w join public.publication_requests pr on pr.id=w.publication_request_id join public.project_request_versions previous on previous.id=pr.request_version_id where previous.request_id=rv.request_id),'currently_published',exists(select 1 from public.publication_requests pr join public.publications pp on pp.id=pr.publication_id join public.project_request_versions snapshot on snapshot.id=pr.request_version_id where snapshot.request_id=rv.request_id and pp.status in ('published','suspended') and not exists(select 1 from public.publication_lot_withdrawals w where w.publication_request_id=pr.id)),'sub_lots',(select coalesce(jsonb_agg(jsonb_build_object('id',s.sub_lot_id,'title',s.title,'scope',s.scope,'budget_millimes',s.budget_millimes) order by ordinal),'[]') from public.request_sub_lot_versions s where s.request_version_id=rv.id)) order by rv.created_at,rv.id),'[]') from public.project_version_requests l join public.project_request_versions rv on rv.id=l.request_version_id where l.project_version_id=v.id),'versions',(select jsonb_agg(to_jsonb(pv) order by version_no desc) from public.project_versions pv where project_id=pid)) into result
      from public.projects pr join lateral(select * from public.project_versions where project_id=pid order by version_no desc limit 1) v on true left join public.review_assignments a on a.project_id=pid where pr.id=pid;
  elsif p_view='history' then
    select coalesce(jsonb_agg(x),'[]') into result from (select e.*,p.display_name as actor_name,c.display_name as client_name,
      case e.entity_type when 'user' then (select display_name from public.profiles where user_id=e.entity_id) when 'contractor' then (select business_name from public.contractor_profiles where id=e.entity_id) when 'request' then (select title from public.project_request_versions where request_id=e.entity_id order by version_no desc limit 1) when 'publication' then (select safe_title from public.publications where id=e.entity_id) else null end as subject_name,
      (select title from public.project_versions where project_id=nullif(e.metadata->>'project_id','')::uuid order by version_no desc limit 1) as project_title
      from public.audit_events e left join public.profiles p on p.user_id=e.actor_id left join public.profiles c on c.user_id=nullif(e.metadata->>'client_id','')::uuid
      where (dao_private.admin() or e.actor_id=auth.uid() or exists(select 1 from public.review_assignments where project_id=nullif(e.metadata->>'project_id','')::uuid and reviewer_id=auth.uid()))
        and (pid is null or nullif(e.metadata->>'project_id','')::uuid=pid) and (q='' or concat(e.action,' ',p.display_name,' ',e.entity_id,' ',e.metadata) ilike '%'||q||'%')
        and (nullif(p_filters->>'actor_id','') is null or e.actor_id=(p_filters->>'actor_id')::uuid)
        and (nullif(p_filters->>'action','') is null or e.action=p_filters->>'action')
        and (nullif(p_filters->>'client_id','') is null or (e.metadata->>'client_id'=p_filters->>'client_id' or (e.entity_type='user' and e.entity_id::text=p_filters->>'client_id')))
        and (nullif(p_filters->>'contractor_id','') is null or e.entity_id::text=p_filters->>'contractor_id' or e.metadata->>'contractor_id'=p_filters->>'contractor_id')
        and (nullif(p_filters->>'lot_id','') is null or e.entity_id::text=p_filters->>'lot_id' or e.metadata->>'request_id'=p_filters->>'lot_id' or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(e.metadata->'items')='array' then e.metadata->'items' else '[]'::jsonb end) item where item->>'request_id'=p_filters->>'lot_id'))
        and (nullif(p_filters->>'publication_id','') is null or e.metadata->>'publication_id'=p_filters->>'publication_id')
        and (nullif(p_filters->>'from','') is null or e.created_at>=(p_filters->>'from')::timestamptz)
        and (nullif(p_filters->>'to','') is null or e.created_at<(p_filters->>'to')::date+interval '1 day') order by e.created_at desc,e.id limit 100 offset offset_rows) x;
  elsif p_view='outbox' then
    select coalesce(jsonb_agg(x),'[]') into result from (select id,created_at,project_id,kind,status,attempts,next_attempt_at,sent_at,error_code from public.notification_outbox order by created_at desc limit 100 offset offset_rows) x;
  else raise exception using errcode='22023',message='Vue inconnue'; end if;
  return jsonb_build_object('rows',coalesce(result,'[]'),'admin',dao_private.admin(),'actor_id',auth.uid(),'offset',offset_rows,'limit',100);
end; $$;

create or replace function dao_private.assign_project_request_member(p_request_id uuid,p_member_id uuid) returns public.project_requests
language plpgsql security definer set search_path='' as $$
declare v public.project_requests; v_project_id uuid;
begin
  select project_id into v_project_id from public.project_requests where id=p_request_id;
  perform 1 from public.projects where id=v_project_id for update;
  select * into v from public.project_requests where id=p_request_id for update;
  if auth.uid() is null or v.id is null or not dao_private.owner(v.project_id) then
    raise exception using errcode='42501',message='Attribution du lot réservée au Client responsable';
  end if;
  if v.status='withdrawn' or exists(select 1 from public.projects where id=v.project_id and status='archived') then
    raise exception using errcode='23514',message='lot is unavailable';
  end if;
  if p_member_id is not null and dao_private.is_existing_team_v2(v.project_id)
    and not exists(select 1 from dao_private.existing_team_v2_lots where request_id=v.id) then
    raise exception using errcode='23514',message='Lot de consultation non attribuable directement';
  end if;
  if p_member_id is not null and not exists(select 1 from public.project_members
    where id=p_member_id and project_id=v.project_id and participation_role='contractor' and status='accepted') then
    raise exception using errcode='23514',message='accepted contractor from this project required';
  end if;
  update public.project_requests set contractor_member_id=p_member_id where id=v.id returning * into v;
  insert into public.audit_events(actor_id,action,entity_type,entity_id)
  values(auth.uid(),'lot_participant_updated','project',v.project_id);
  return v;
end;
$$;
-- Staff selection must agree with the publication guard; classic project
-- IDs are returned unchanged. Final eligibility remains in publish_project.
create function dao_private.publication_eligible_request_ids_1114(p_project_id uuid) returns uuid[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(r.id),'{}'::uuid[]) from public.project_requests r
  where r.project_id=p_project_id and r.status='open' and (dao_private.staff() or dao_private.owner(p_project_id))
    and (not dao_private.is_existing_team_v2(p_project_id) or (r.consultation_intent='consultation'
      and r.contractor_member_id is null and exists(select 1 from dao_private.existing_team_v2_consultations c where c.request_id=r.id)))
$$;
create function public.publication_eligible_request_ids_1114(p_project_id uuid) returns uuid[]
language sql stable security invoker set search_path='' as $$select dao_private.publication_eligible_request_ids_1114($1)$$;
revoke all on function dao_private.publication_eligible_request_ids_1114(uuid),public.publication_eligible_request_ids_1114(uuid) from public,anon;
grant execute on function dao_private.publication_eligible_request_ids_1114(uuid),public.publication_eligible_request_ids_1114(uuid) to authenticated,service_role;

notify pgrst,'reload schema';
commit;
