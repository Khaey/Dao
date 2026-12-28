-- #1014, étape 2 — Contrôle des travaux par l'architecte ou le bureau d'études ajouté par le Client.
-- Une seule chaîne : le contrôle technique et les réserves P11 (20261025030744). Aucune seconde machine d'état.
-- Seule une mission proposée avec « Contrôle des travaux » coché, puis acceptée, donne ces droits ; les anciens mandats n'en gagnent aucun.
-- Un contrôle ne vaut ni réception, ni acceptation, ni paiement : le Client garde la décision.
begin;

-- 1. Ce que le Client a confié, en clair, et son choix facultatif « son accord est obligatoire ».
alter table public.engineering_mandates
  add column missions text[] not null default '{}'
    constraint engineering_mandates_missions_check check(missions <@ array['control','plans','quantities','planning','reception','permit']::text[]),
  add column accord_required boolean not null default false,
  add constraint engineering_mandates_accord_check check(not accord_required or 'control'=any(missions));

-- Décision d'Ahmed (28/12/2026) : le même architecte peut faire les plans et contrôler. L'interdiction reste entière pour
-- l'Artisan du chantier et pour le gestionnaire D.A.O. affecté au dossier.
create or replace function dao_private.engineering_known_conflict(p_project_id uuid,p_request_id uuid,p_expert_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.project_members member
    where member.project_id=p_project_id and member.user_id=p_expert_id
      and member.participation_role='contractor' and member.status='accepted'
      and (p_request_id is null or exists(select 1 from public.project_requests lot
        where lot.id=p_request_id and lot.contractor_member_id=member.id)))
    or exists(select 1 from public.award_items item
      join public.contractor_profiles contractor on contractor.id=item.contractor_id
      where item.project_id=p_project_id and item.active and contractor.user_id=p_expert_id
        and (p_request_id is null or item.request_id=p_request_id))
    or exists(select 1 from public.review_assignments assignment
      where assignment.project_id=p_project_id and assignment.reviewer_id=p_expert_id);
$$;

-- 2. Qui contrôle ce lot : l'architecte dont la mission « contrôle » est en cours, jamais le titulaire d'un lot du chantier.
create function dao_private.award_item_controller(p_award_item_id uuid) returns uuid
language sql stable security definer set search_path='' as $$
  select m.professional_id from public.award_items ai
    join public.projects p on p.id=ai.project_id and p.status<>'archived'
    join public.engineering_mandates m on m.project_id=ai.project_id and 'control'=any(m.missions)
      and m.status='active' and m.starts_at<=now() and (m.ends_at is null or m.ends_at>now())
      and (m.request_id is null or m.request_id=ai.request_id) and m.professional_id<>p.client_id
    where ai.id=p_award_item_id and ai.active and dao_private.account_active(m.professional_id)
      and not dao_private.engineering_known_conflict(ai.project_id,null,m.professional_id)
    order by m.request_id nulls last,m.responded_at desc,m.id limit 1;
$$;
create function dao_private.site_controller_award_item(p_award_item_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and coalesce(dao_private.award_item_controller(p_award_item_id)=auth.uid(),false);
$$;
create function dao_private.control_accord_required(p_award_item_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.award_items ai join public.engineering_mandates m on m.project_id=ai.project_id
      and 'control'=any(m.missions) and m.accord_required and m.status='active' and (m.ends_at is null or m.ends_at>now())
      and (m.request_id is null or m.request_id=ai.request_id)
    where ai.id=p_award_item_id and m.professional_id=dao_private.award_item_controller(ai.id));
$$;

create or replace function dao_private.site_technical_actor_role(p_project_id uuid,p_award_item_id uuid)
returns text language sql stable security definer set search_path='' as $$
  select case
    when dao_private.site_client_project(p_project_id) then 'client'
    when dao_private.site_contractor_award_item(p_award_item_id) then 'contractor'
    when dao_private.manages_project(p_project_id) then 'manager'
    when dao_private.site_controller_award_item(p_award_item_id) then 'controller'
    else null end;
$$;
create or replace function dao_private.site_technical_can_read_award_item(p_award_item_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and dao_private.account_active(auth.uid())
    and exists(select 1 from public.award_items ai
      join public.projects p on p.id=ai.project_id and p.status<>'archived'
      join public.contractor_profiles cp on cp.id=ai.contractor_id
      where ai.id=p_award_item_id and (
        dao_private.site_client_project(ai.project_id)
        or dao_private.manages_project(ai.project_id)
        or dao_private.site_contractor_award_item(ai.id)
        or (dao_private.site_actor_workspace('contractor') and cp.user_id=auth.uid()
          and cp.verification_status<>'suspended'
          and exists(select 1 from public.project_members m where m.project_id=ai.project_id
            and m.user_id=auth.uid() and m.participation_role='contractor' and m.status='accepted'))
        or dao_private.site_controller_award_item(ai.id)
      ));
$$;

-- 3. Historique P11 : un nouvel acteur, et le résultat du contrôle point par point.
alter table public.site_technical_inspections add column title text
  constraint site_technical_inspections_title_check check(title is null or length(btrim(title)) between 1 and 160);
alter table public.site_technical_inspection_events add column points jsonb,
  drop constraint site_technical_inspection_events_actor_role_check,
  drop constraint site_technical_inspection_events_event_kind_check,
  drop constraint site_technical_inspection_events_check,
  add constraint site_technical_inspection_events_actor_role_check check(actor_role in ('client','contractor','manager','controller')),
  add constraint site_technical_inspection_events_event_kind_check
    check(event_kind in ('requested','started','controlled','technical_check_complete','withdrawn','comment','manager_comment')),
  add constraint site_technical_inspection_events_check check((event_kind='requested' and status_after='requested')
    or (event_kind='started' and status_after='in_progress')
    or (event_kind='controlled' and actor_role='controller' and status_after in ('in_progress','technical_check_complete'))
    or (event_kind='technical_check_complete' and status_after='technical_check_complete')
    or (event_kind='withdrawn' and status_after='withdrawn')
    or event_kind in ('comment','manager_comment')),
  add constraint site_technical_inspection_events_points_check
    check((event_kind='controlled')=(points is not null) and (points is null or jsonb_typeof(points)='array'));
alter table public.site_technical_reserve_events
  drop constraint site_technical_reserve_events_actor_role_check,
  add constraint site_technical_reserve_events_actor_role_check check(actor_role in ('client','contractor','manager','controller'));
grant select(title) on public.site_technical_inspections to authenticated;
grant select(points) on public.site_technical_inspection_events to authenticated;

-- 4. Remplacement exact d'un passage unique : la migration échoue si le texte attendu a changé.
create function pg_temp.patch(p_function regprocedure,p_from text,p_to text) returns void language plpgsql as $$
declare v_def text:=pg_get_functiondef(p_function);
begin
  if (length(v_def)-length(replace(v_def,p_from,'')))/length(p_from)<>1 then
    raise exception '%: anchor not found exactly once: %',p_function,p_from; end if;
  execute replace(v_def,p_from,p_to);
end $$;

-- 5. Photos : l'architecte envoie les siennes, et voit celles des lots qu'il contrôle. Une photo jointe à une réserve
-- est lue par les deux parties du lot et par l'architecte ; les autres photos du carnet restent privées.
create or replace function dao_private.site_can_read_document(p_document_id uuid,p_project_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.documents d
    where d.id=p_document_id and d.project_id=p_project_id and d.status='approved'
      and ((d.share_scope='project_members' and dao_private.project_member(d.project_id))
        or exists(select 1 from dao_private.site_photo_uploads u where u.document_id=d.id
          and (d.owner_id=auth.uid() or dao_private.site_client_project(d.project_id) or dao_private.site_controller_award_item(u.award_item_id)))
        or exists(select 1 from public.site_technical_evidence t where t.document_id=d.id
          and (dao_private.site_contractor_award_item(t.award_item_id) or dao_private.site_controller_award_item(t.award_item_id))))
  );
$$;
select pg_temp.patch('dao_private.site_photo_upload_v1(uuid,text,bigint,text)',
  'if not dao_private.site_contractor_award_item(p_award_item_id) then',
  'if not (dao_private.site_contractor_award_item(p_award_item_id) or dao_private.site_controller_award_item(p_award_item_id)) then');
select pg_temp.patch('dao_private.site_photo_check_v1(uuid,uuid,text)',
  'where ai.id=v_photo.award_item_id and ai.active and a.status<>''cancelled'' and cp.user_id=p_actor and cp.verification_status<>''suspended'') then',
  'where ai.id=v_photo.award_item_id and ai.active and a.status<>''cancelled'' and cp.user_id=p_actor and cp.verification_status<>''suspended'')
      and dao_private.award_item_controller(v_photo.award_item_id) is distinct from p_actor then');
select pg_temp.patch('dao_private.site_technical_attach_evidence(uuid,uuid,uuid,uuid,uuid[])',
  'and d.status=''approved'' and d.share_scope=''project_members''',
  'and d.status=''approved'' and (d.share_scope=''project_members'' or exists(select 1 from dao_private.site_photo_uploads u
      where u.document_id=d.id and u.actor_id=auth.uid() and u.award_item_id=p_award_item_id))');

-- 6. Réserves. L'architecte lève, redemande ou rouvre. Le Client peut lever sans attendre une réserve de son architecte,
-- sauf s'il a lui-même rendu cet accord obligatoire (il peut toujours arrêter la mission).
create function dao_private.reserve_by_controller(p_reserve_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.site_technical_reserve_events e
    where e.reserve_id=p_reserve_id and e.event_kind='created' and e.actor_role='controller');
$$;
create function dao_private.reserve_can_lift(p_reserve_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select case dao_private.site_technical_actor_role(r.project_id,r.award_item_id)
      when 'controller' then r.status='correction_declared'
      when 'client' then (r.status='correction_declared' or (r.status in ('open','reopened','recheck_requested') and dao_private.reserve_by_controller(r.id)))
        and not (dao_private.reserve_by_controller(r.id) and dao_private.control_accord_required(r.award_item_id))
      else false end
    from public.site_technical_reserves r where r.id=p_reserve_id),false);
$$;
select pg_temp.patch('dao_private.record_native_technical_reserve_event_v1(uuid,text,text,uuid[],integer,text)',
  'if p_action=''comment'' and actor_role in (''client'',''contractor'') then','if p_action=''comment'' and actor_role in (''client'',''contractor'',''controller'') then');
select pg_temp.patch('dao_private.record_native_technical_reserve_event_v1(uuid,text,text,uuid[],integer,text)',
  'elsif p_action=''request_recheck'' and actor_role=''client'' and','elsif p_action=''request_recheck'' and actor_role in (''client'',''controller'') and');
select pg_temp.patch('dao_private.record_native_technical_reserve_event_v1(uuid,text,text,uuid[],integer,text)',
  'elsif p_action=''confirm_resolved'' and actor_role=''client'' and parent.status=''correction_declared'' then',
  'elsif p_action=''confirm_resolved'' and actor_role=''client'' and parent.status=''correction_declared'' and not dao_private.reserve_can_lift(parent.id) then
    raise exception using errcode=''42501'',message=''controller agreement required'',hint=''control_accord'';
  elsif p_action=''confirm_resolved'' and dao_private.reserve_can_lift(parent.id) then');
select pg_temp.patch('dao_private.record_native_technical_reserve_event_v1(uuid,text,text,uuid[],integer,text)',
  'elsif p_action=''reopen'' and actor_role=''client'' and','elsif p_action=''reopen'' and actor_role in (''client'',''controller'') and');
select pg_temp.patch('dao_private.record_native_technical_reserve_event_v1(uuid,text,text,uuid[],integer,text)',
  'elsif p_action=''withdraw'' and actor_role=''client'' and','elsif p_action=''withdraw'' and actor_role in (''client'',''controller'') and');
select pg_temp.patch('dao_private.record_native_technical_reserve_event_v1(uuid,text,text,uuid[],integer,text)',
  'and not dao_private.site_client_project(parent.project_id) then','and not dao_private.site_client_project(parent.project_id) and actor_role<>''controller'' then');
select pg_temp.patch('dao_private.native_technical_reserves_v1(uuid,uuid,uuid,timestamptz,uuid,integer)',
  '''canRequestRecheck'',dao_private.site_technical_actor_role(r.project_id,r.award_item_id)=''client''','''canRequestRecheck'',dao_private.site_technical_actor_role(r.project_id,r.award_item_id) in (''client'',''controller'')');
select pg_temp.patch('dao_private.native_technical_reserves_v1(uuid,uuid,uuid,timestamptz,uuid,integer)',
  '''canConfirmResolved'',dao_private.site_technical_actor_role(r.project_id,r.award_item_id)=''client'' and r.status=''correction_declared''','''canConfirmResolved'',dao_private.reserve_can_lift(r.id)');
select pg_temp.patch('dao_private.native_technical_reserves_v1(uuid,uuid,uuid,timestamptz,uuid,integer)',
  '''canReopen'',dao_private.site_technical_actor_role(r.project_id,r.award_item_id)=''client''','''canReopen'',dao_private.site_technical_actor_role(r.project_id,r.award_item_id) in (''client'',''controller'')');

-- 7. Le contrôle : tous les points en un seul envoi ; chaque point « à corriger » devient une réserve du titulaire.
create function dao_private.submit_technical_control_v1(p_input jsonb,p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); item public.award_items; visit public.site_technical_inspections; ev public.site_technical_inspection_events;
  res public.site_technical_reserves; rev public.site_technical_reserve_events;
  point jsonb; n integer:=0; v_bad integer; v_points jsonb; v_title text:=btrim(coalesce(p_input->>'title','')); v_status text; v_docs uuid[]; v_seen uuid[]:='{}';
begin
  if actor is null or not dao_private.account_active(actor) then raise exception using errcode='42501',message='active authentication required'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 90 or p_input is null or jsonb_typeof(p_input)<>'object'
     or jsonb_typeof(p_input->'points') is distinct from 'array' or length(v_title) not between 1 and 160 then
    raise exception using errcode='22023',message='invalid technical control'; end if;
  if jsonb_array_length(p_input->'points') not between 1 and 30 then raise exception using errcode='22023',message='invalid technical control'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text||':technical-inspection-event:'||p_idempotency_key,0));
  select * into item from public.award_items where id=nullif(p_input->>'awardItemId','')::uuid for update;
  if item.id is null or dao_private.site_technical_actor_role(item.project_id,item.id) is distinct from 'controller' then
    raise exception using errcode='42501',message='active controller required'; end if;
  select * into ev from public.site_technical_inspection_events where actor_id=actor and idempotency_key=p_idempotency_key;
  if ev.id is not null then
    if ev.command_payload<>p_input then raise exception using errcode='22023',message='idempotency key reused with different command'; end if;
    return jsonb_build_object('inspectionId',ev.inspection_id,'status',ev.status_after,'replayed',true);
  end if;
  for point in select value from jsonb_array_elements(p_input->'points') loop
    if jsonb_typeof(point)<>'object' or length(btrim(coalesce(point->>'label',''))) not between 1 and 180 or jsonb_typeof(point->'ok') is distinct from 'boolean'
       or length(btrim(coalesce(point->>'note','')))>2000 or (not (point->>'ok')::boolean and length(btrim(coalesce(point->>'note','')))<3)
       or coalesce(jsonb_typeof(point->'documentIds'),'array')<>'array' then
      raise exception using errcode='22023',message='invalid control point'; end if;
  end loop;
  select count(*) filter (where not (p->>'ok')::boolean),
    jsonb_agg(jsonb_build_object('label',btrim(p->>'label'),'ok',(p->>'ok')::boolean,'note',nullif(btrim(coalesce(p->>'note','')),'')) order by o)
    into v_bad,v_points from jsonb_array_elements(p_input->'points') with ordinality x(p,o);
  v_status:=case when v_bad=0 then 'technical_check_complete' else 'in_progress' end;

  if nullif(p_input->>'inspectionId','') is not null then
    select * into visit from public.site_technical_inspections where id=(p_input->>'inspectionId')::uuid and award_item_id=item.id for update;
    if visit.id is null or visit.status not in ('requested','in_progress')
       or exists(select 1 from public.site_technical_inspection_events e where e.inspection_id=visit.id and e.event_kind='controlled') then
      raise exception using errcode='23514',message='open control required',hint='control_closed'; end if;
    update public.site_technical_inspections set title=v_title,status=v_status,revision=revision+1,updated_at=now() where id=visit.id returning * into visit;
  else
    insert into public.site_technical_inspections(project_id,award_item_id,request_id,requested_by,title,status,revision,idempotency_key,command_payload)
      values(item.project_id,item.id,item.request_id,actor,v_title,v_status,1,p_idempotency_key,p_input) returning * into visit;
  end if;
  insert into public.site_technical_inspection_events(inspection_id,project_id,award_item_id,actor_id,actor_role,revision,event_kind,status_after,points,idempotency_key,command_payload)
    values(visit.id,visit.project_id,visit.award_item_id,actor,'controller',visit.revision,'controlled',v_status,v_points,p_idempotency_key,p_input) returning * into ev;

  for point in select value from jsonb_array_elements(p_input->'points') loop
    n:=n+1;
    select coalesce(array_agg(value::uuid),'{}') into v_docs from jsonb_array_elements_text(coalesce(point->'documentIds','[]'::jsonb));
    if v_docs && v_seen then raise exception using errcode='22023',message='duplicate evidence document'; end if;
    v_seen:=v_seen||v_docs;
    if (point->>'ok')::boolean then
      perform dao_private.site_technical_attach_evidence(visit.project_id,visit.award_item_id,ev.id,null,v_docs);
      continue;
    end if;
    insert into public.site_technical_reserves(project_id,award_item_id,request_id,inspection_id,created_by,responsible_contractor_id,
      title,description,category,severity,status,revision,idempotency_key,command_payload)
      values(item.project_id,item.id,item.request_id,visit.id,actor,item.contractor_id,btrim(point->>'label'),btrim(point->>'note'),
        'workmanship','moderate','open',1,p_idempotency_key||':'||n,point) returning * into res;
    insert into public.site_technical_reserve_events(reserve_id,project_id,award_item_id,actor_id,actor_role,revision,event_kind,status_after,idempotency_key,command_payload)
      values(res.id,res.project_id,res.award_item_id,actor,'controller',1,'created','open',p_idempotency_key||':'||n,point) returning * into rev;
    perform dao_private.site_technical_attach_evidence(res.project_id,res.award_item_id,null,rev.id,v_docs);
  end loop;
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
    values(actor,'site_technical_control_submitted','project',visit.project_id,
      jsonb_build_object('inspection_id',visit.id,'award_item_id',visit.award_item_id,'points',jsonb_array_length(v_points),'to_correct',v_bad));
  return jsonb_build_object('inspectionId',visit.id,'status',v_status,'toCorrect',v_bad);
end; $$;

-- Dernière réserve d'un contrôle levée : le contrôle devient conforme, sans geste de plus.
create function dao_private.technical_control_settled() returns trigger
language plpgsql security definer set search_path='' as $$
declare visit public.site_technical_inspections;
begin
  if new.event_kind not in ('resolved_confirmed','withdrawn') then return new; end if;
  select i.* into visit from public.site_technical_inspections i join public.site_technical_reserves r on r.inspection_id=i.id
    where r.id=new.reserve_id for update of i;
  if visit.id is null or visit.status<>'in_progress'
     or not exists(select 1 from public.site_technical_inspection_events e where e.inspection_id=visit.id and e.event_kind='controlled')
     or exists(select 1 from public.site_technical_reserves r where r.inspection_id=visit.id and r.status not in ('resolved_confirmed','withdrawn')) then return new; end if;
  update public.site_technical_inspections set status='technical_check_complete',revision=revision+1,updated_at=now() where id=visit.id returning * into visit;
  insert into public.site_technical_inspection_events(inspection_id,project_id,award_item_id,actor_id,actor_role,revision,event_kind,status_after,idempotency_key,command_payload)
    values(visit.id,visit.project_id,visit.award_item_id,new.actor_id,new.actor_role,visit.revision,'technical_check_complete','technical_check_complete',
      'settled:'||new.id,jsonb_build_object('reserve_event_id',new.id));
  return new;
end; $$;
create trigger technical_control_settled after insert on public.site_technical_reserve_events
  for each row execute function dao_private.technical_control_settled();

-- 8. Lecture commune aux trois écrans. Sans chantier : seulement les lots que je contrôle. Jamais un prix, une offre ou une adresse.
create function dao_private.technical_controls_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='active authentication required'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'awardItemId',l.id,'projectId',l.project_id,'role',l.role,
      'site',coalesce((select v.title from public.project_versions v where v.project_id=l.project_id order by v.version_no desc limit 1),'Chantier'),
      'lot',coalesce((select v.title from public.project_request_versions v where v.request_id=l.request_id order by v.version_no desc limit 1),'Lot attribué'),
      'contractorName',cp.business_name,
      'controllerName',(select coalesce(pro.practice_name,who.display_name) from public.profiles who
        left join public.engineering_professionals pro on pro.user_id=who.user_id where who.user_id=dao_private.award_item_controller(l.id)),
      'accordRequired',dao_private.control_accord_required(l.id),
      'finishedAt',(select case when e.progress_percent=100 then e.created_at end from public.site_log_events e
        where e.award_item_id=l.id and e.event_kind='progress' order by e.created_at desc,e.id desc limit 1),
      'news',case when l.role='controller' then coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'at',e.created_at,'note',e.note,
          'photos',coalesce((select jsonb_agg(jsonb_build_object('documentId',d.id,'mime',d.mime_type) order by x.created_at,x.id)
            from public.site_log_evidence x join public.documents d on d.id=x.document_id
            where x.event_id=e.id and dao_private.site_can_read_document(d.id,e.project_id)),'[]'::jsonb)) order by e.created_at desc,e.id desc)
        from (select * from public.site_log_events e where e.award_item_id=l.id and e.event_kind in ('progress','intervention')
          order by e.created_at desc,e.id desc limit 3) e),'[]'::jsonb) else '[]'::jsonb end,
      'controls',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'title',i.title,'note',i.request_note,'status',i.status,'createdAt',i.created_at,
          'controlledAt',c.created_at,'points',c.points) order by i.created_at desc,i.id desc)
        from (select * from public.site_technical_inspections i where i.award_item_id=l.id and i.status<>'withdrawn' order by i.created_at desc,i.id desc limit 20) i
        left join public.site_technical_inspection_events c on c.inspection_id=i.id and c.event_kind='controlled'),'[]'::jsonb),
      'reserves',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'controlId',r.inspection_id,'title',r.title,'description',r.description,
          'status',r.status,'revision',r.revision,'createdAt',r.created_at,'updatedAt',r.updated_at,'byController',dao_private.reserve_by_controller(r.id),
          'photos',dao_private.reserve_photos(r.id,'created'),
          'note',(select e.note from public.site_technical_reserve_events e where e.reserve_id=r.id and e.event_kind in ('correction_declared','recheck_requested','reopened') order by e.revision desc limit 1),
          'correctionPhotos',dao_private.reserve_photos(r.id,'correction_declared'),
          'canCorrect',l.role='contractor' and r.status in ('open','reopened','recheck_requested'),
          'canLift',dao_private.reserve_can_lift(r.id),
          'canRecheck',l.role in ('client','controller') and r.status='correction_declared') order by r.created_at desc,r.id desc)
        from (select * from public.site_technical_reserves r where r.award_item_id=l.id and r.status<>'withdrawn' order by r.created_at desc,r.id desc limit 50) r),'[]'::jsonb)
    ) order by l.project_id,l.created_at,l.id)
    from (select ai.id,ai.project_id,ai.request_id,ai.contractor_id,ai.created_at,dao_private.site_technical_actor_role(ai.project_id,ai.id) as role
      from public.award_items ai where ai.active and case when p_project_id is not null then ai.project_id=p_project_id
        else exists(select 1 from public.engineering_mandates m where m.project_id=ai.project_id and m.professional_id=auth.uid() and 'control'=any(m.missions) and m.status='active') end) l
    join public.contractor_profiles cp on cp.id=l.contractor_id
    where l.role is not null and (p_project_id is not null or l.role='controller') and dao_private.site_technical_can_read_award_item(l.id)),'[]'::jsonb);
end; $$;
create function dao_private.reserve_photos(p_reserve_id uuid,p_kind text) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('documentId',d.id,'mime',d.mime_type) order by t.created_at,t.id),'[]'::jsonb)
  from public.site_technical_evidence t join public.documents d on d.id=t.document_id
  where t.reserve_event_id=(select e.id from public.site_technical_reserve_events e where e.reserve_id=p_reserve_id and e.event_kind=p_kind order by e.revision desc limit 1)
    and dao_private.site_can_read_document(d.id,t.project_id);
$$;

-- 9. Le Client ajoute son architecte par e-mail ou depuis l'annuaire, et coche ce qu'il lui confie.
create table dao_private.engineering_email_invitations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  project_id uuid not null references public.projects,
  issued_by uuid not null references auth.users,
  email text not null check(email=lower(btrim(email)) and length(email) between 3 and 320),
  missions text[] not null,
  accord_required boolean not null default false,
  expires_at timestamptz not null default now()+interval '30 days',
  closed_at timestamptz,
  mandate_id uuid references public.engineering_mandates
);
create unique index engineering_email_invitations_open_idx on dao_private.engineering_email_invitations(project_id,email) where closed_at is null;
create index engineering_email_invitations_email_idx on dao_private.engineering_email_invitations(email) where closed_at is null;
create index engineering_email_invitations_sent_idx on dao_private.engineering_email_invitations(issued_by,created_at desc);
revoke all on dao_private.engineering_email_invitations from public,anon,authenticated;

create function dao_private.engineering_mission_capabilities(p_missions text[]) returns text[]
language sql immutable set search_path='' as $$
  select array_agg(distinct c order by c) from (
    select 'view_technical_scope' c
    union all select unnest(array['inspect','view_shared_evidence','prepare_report']) where 'control'=any(p_missions)
    union all select unnest(array['view_shared_plans','submit_study','propose_technical_change','answer_technical_question']) where p_missions && array['plans','quantities','permit']
    union all select 'propose_schedule' where 'planning'=any(p_missions)
    union all select unnest(array['prepare_report','prepare_client_decision']) where 'reception'=any(p_missions)) x;
$$;
create function dao_private.engineering_mission_label(p_missions text[]) returns text
language sql immutable set search_path='' as $$
  select string_agg(t.label,', ' order by t.n) from (values (1,'control','Contrôle des travaux'),(2,'plans','Plans et études'),(3,'quantities','Métrés et estimation'),
    (4,'planning','Planning et coordination'),(5,'reception','Aide à la réception'),(6,'permit','Dossier de permis de construire')) t(n,id,label) where t.id=any(p_missions);
$$;
create function dao_private.engineering_mission_propose(p_project_id uuid,p_client uuid,p_professional uuid,p_missions text[],p_accord boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  if 'control'=any(p_missions) then
    if dao_private.engineering_known_conflict(p_project_id,null,p_professional) then
      raise exception using errcode='42501',message='known conflict of interest',hint='mission_conflict'; end if;
    if exists(select 1 from public.engineering_mandates m where m.project_id=p_project_id and 'control'=any(m.missions)
        and m.status in ('proposed','active') and (m.ends_at is null or m.ends_at>now())) then
      raise exception using errcode='23514',message='a controller is already chosen',hint='mission_control_taken'; end if;
  end if;
  insert into public.engineering_mandates(project_id,professional_id,issued_by,responsibility,capabilities,missions,accord_required)
    values(p_project_id,p_professional,p_client,left(dao_private.engineering_mission_label(p_missions),160),dao_private.engineering_mission_capabilities(p_missions),p_missions,p_accord)
    returning id into v_id;
  insert into public.engineering_mandate_events(mandate_id,actor_id,action) values(v_id,p_client,'proposed');
  return v_id;
end; $$;

create function public.engineering_invite_v1(p_project_id uuid,p_email text,p_professional_id uuid,p_missions text[],p_accord_required boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); v_email text:=lower(btrim(coalesce(p_email,''))); v_to uuid; v_missions text[]; v_id uuid; v_accord boolean:=coalesce(p_accord_required,false);
begin
  if me is null or not dao_private.account_active(me) or not exists(select 1 from public.projects p where p.id=p_project_id and p.client_id=me and p.status<>'archived') then
    raise exception using errcode='42501',message='project client required'; end if;
  select array_agg(distinct m order by m) into v_missions from unnest(p_missions) m;
  if v_missions is null or not v_missions <@ array['control','plans','quantities','planning','reception','permit']::text[] then
    raise exception using errcode='22023',message='at least one mission is required',hint='mission_empty'; end if;
  v_accord:=v_accord and 'control'=any(v_missions);
  perform pg_advisory_xact_lock(hashtextextended(p_project_id::text||':engineering-mission',0));
  if p_professional_id is not null then
    select q.user_id into v_to from public.engineering_qualifications q where q.user_id=p_professional_id and dao_private.account_active(q.user_id) limit 1;
    if v_to is null then raise exception using errcode='22023',message='professional unavailable',hint='mission_person'; end if;
  else
    if v_email !~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$' or length(v_email)>320 then raise exception using errcode='22023',message='invalid e-mail',hint='mission_email'; end if;
    select u.id into v_to from auth.users u where lower(u.email)=v_email and u.email_confirmed_at is not null and dao_private.account_active(u.id)
      and exists(select 1 from public.engineering_qualifications q where q.user_id=u.id) limit 1;
  end if;
  update dao_private.engineering_email_invitations set closed_at=now() where project_id=p_project_id and closed_at is null and (expires_at<=now() or email=v_email);
  if v_to is not null and exists(select 1 from public.engineering_mandates m where m.project_id=p_project_id and m.professional_id=v_to and cardinality(m.missions)>0
      and m.status in ('proposed','active') and (m.ends_at is null or m.ends_at>now())) then
    raise exception using errcode='23514',message='already invited',hint='mission_exists'; end if;
  if 'control'=any(v_missions) and (exists(select 1 from public.engineering_mandates m where m.project_id=p_project_id and 'control'=any(m.missions)
        and m.status in ('proposed','active') and (m.ends_at is null or m.ends_at>now()))
      or exists(select 1 from dao_private.engineering_email_invitations i where i.project_id=p_project_id and i.closed_at is null and 'control'=any(i.missions))) then
    raise exception using errcode='23514',message='a controller is already chosen',hint='mission_control_taken'; end if;
  if v_to=me then raise exception using errcode='22023',message='cannot invite yourself',hint='mission_self'; end if;
  if v_to is not null then
    v_id:=dao_private.engineering_mission_propose(p_project_id,me,v_to,v_missions,v_accord);
    return jsonb_build_object('state','proposed','mandateId',v_id);
  end if;
  if (select count(*) from dao_private.engineering_email_invitations where issued_by=me and created_at>now()-interval '1 day')>=20 then
    raise exception using errcode='23514',message='daily invitation limit reached',hint='mission_limit'; end if;
  insert into dao_private.engineering_email_invitations(project_id,issued_by,email,missions,accord_required)
    values(p_project_id,me,v_email,v_missions,v_accord) returning id into v_id;
  return jsonb_build_object('state','waiting','invitationId',v_id,'email',v_email,
    'title',coalesce((select v.title from public.project_versions v where v.project_id=p_project_id order by v.version_no desc limit 1),'Chantier'),
    'inviterName',(select who.display_name from public.profiles who where who.user_id=me));
end; $$;

-- Ce que le Client voit dans Équipe : ses missions en cours ou proposées, et ses invitations sans compte.
create function public.engineering_team_v1(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) or not exists(select 1 from public.projects p where p.id=p_project_id and p.client_id=auth.uid()) then
    raise exception using errcode='42501',message='project client required'; end if;
  return jsonb_build_object(
    'missions',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',coalesce(pro.practice_name,who.display_name),'status',m.status,'missions',to_jsonb(m.missions),
        'accordRequired',m.accord_required,'createdAt',m.created_at) order by m.created_at,m.id)
      from public.engineering_mandates m join public.profiles who on who.user_id=m.professional_id
      left join public.engineering_professionals pro on pro.user_id=m.professional_id
      where m.project_id=p_project_id and cardinality(m.missions)>0 and (m.status='declined' and m.responded_at>now()-interval '7 days'
        or m.status in ('proposed','active') and (m.ends_at is null or m.ends_at>now()))),'[]'::jsonb),
    'waiting',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'email',i.email,'missions',to_jsonb(i.missions),'accordRequired',i.accord_required,'createdAt',i.created_at) order by i.created_at,i.id)
      from dao_private.engineering_email_invitations i where i.project_id=p_project_id and i.closed_at is null and i.expires_at>now()),'[]'::jsonb));
end; $$;
create function public.engineering_invitation_cancel_v1(p_invitation_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  update dao_private.engineering_email_invitations i set closed_at=now() where i.id=p_invitation_id and i.closed_at is null and dao_private.account_active(auth.uid())
    and exists(select 1 from public.projects p where p.id=i.project_id and p.client_id=auth.uid());
  if not found then raise exception using errcode='42501',message='open invitation required'; end if;
end; $$;

-- À l'ouverture de son espace, l'architecte retrouve les invitations envoyées à son adresse confirmée.
create function public.engineering_claim_invitations_v1() returns integer
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); v_email text; i dao_private.engineering_email_invitations; n integer:=0; v_id uuid;
begin
  if me is null or not dao_private.account_active(me) or not exists(select 1 from public.engineering_qualifications where user_id=me) then return 0; end if;
  select lower(u.email) into v_email from auth.users u where u.id=me and u.email_confirmed_at is not null;
  if v_email is null then return 0; end if;
  for i in select * from dao_private.engineering_email_invitations x where x.email=v_email and x.closed_at is null and x.expires_at>now() order by x.created_at for update loop
    v_id:=null;
    if i.issued_by<>me and exists(select 1 from public.projects p where p.id=i.project_id and p.client_id=i.issued_by and p.status<>'archived') and dao_private.account_active(i.issued_by) then
      begin v_id:=dao_private.engineering_mission_propose(i.project_id,i.issued_by,me,i.missions,i.accord_required); n:=n+1;
      exception when insufficient_privilege or check_violation then v_id:=null; end;
    end if;
    update dao_private.engineering_email_invitations set closed_at=now(),mandate_id=v_id where id=i.id;
  end loop;
  return n;
end; $$;

-- 10. Notifications : demande de contrôle et correction vont à l'architecte ; le résultat va à l'Artisan et au Client.
create function dao_private.technical_control_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_client uuid; v_contractor uuid; v_controller uuid:=dao_private.award_item_controller(new.award_item_id); v_control uuid; v_payload jsonb; v_kind text;
begin
  select p.client_id,cp.user_id into v_client,v_contractor from public.award_items ai join public.projects p on p.id=ai.project_id
    join public.contractor_profiles cp on cp.id=ai.contractor_id where ai.id=new.award_item_id;
  if tg_table_name='site_technical_inspection_events' then
    v_control:=new.inspection_id;
    if new.event_kind='requested' and new.actor_id is distinct from v_controller then v_kind:='technical_control_requested';
    elsif new.event_kind='controlled' then v_kind:='technical_control_result';
    elsif new.event_kind='technical_check_complete' and new.command_payload ? 'reserve_event_id' then v_kind:='technical_control_result'; end if;
  else
    v_control:=new.reserve_id;
    if new.event_kind='correction_declared' then v_kind:='technical_control_correction';
    elsif new.event_kind='recheck_requested' and new.actor_role='controller' then v_kind:='technical_control_result'; end if;
  end if;
  if v_kind is null then return new; end if;
  v_payload:=jsonb_build_object('project_id',new.project_id,'award_item_id',new.award_item_id,'control_id',v_control,'event_id',new.id);
  if v_kind='technical_control_result' then
    if new.actor_id is distinct from v_contractor then
      perform dao_private.emit_internal_notification(v_contractor,v_kind,v_kind||':'||new.id,v_payload||jsonb_build_object('workspace','contractor')); end if;
    if new.actor_id is distinct from v_client and new.event_kind<>'recheck_requested' then
      perform dao_private.emit_internal_notification(v_client,v_kind,v_kind||':'||new.id,v_payload||jsonb_build_object('workspace','client')); end if;
  else
    perform dao_private.emit_internal_notification(v_controller,v_kind,v_kind||':'||new.id,v_payload||jsonb_build_object('workspace','contractor'));
  end if;
  return new;
end; $$;
create trigger technical_control_notification after insert on public.site_technical_inspection_events
  for each row execute function dao_private.technical_control_notification();
create trigger technical_control_notification after insert on public.site_technical_reserve_events
  for each row execute function dao_private.technical_control_notification();

-- Un architecte contrôle le lot : la correction l'attend, lui. Le Client n'a rien à faire et n'est pas relancé.
select pg_temp.patch('dao_private.engineering_decision_notification()','if new.event_kind<>''correction_declared'' then','if new.event_kind<>''correction_declared'' or dao_private.award_item_controller(new.award_item_id) is not null then');
select pg_temp.patch('dao_private.notification_visible(public.notifications)','  elsif n.kind=''decision_expected'' then',
$b$  elsif n.kind like 'technical\_control\_%' then
    return workspace in ('client','contractor') and exists(select 1 from public.award_items ai
      where ai.id=dao_private.notification_uuid(n.payload->>'award_item_id') and ai.project_id=pid
        and dao_private.site_technical_can_read_award_item(ai.id));
  elsif n.kind='decision_expected' then$b$);
select pg_temp.patch('dao_private.notification_source(text,jsonb)','when p_kind=''decision_expected'' then ''decision_id''','when p_kind like ''technical\_control\_%'' then ''control_id''
    when p_kind=''decision_expected'' then ''decision_id''');
do $patch$
declare f regprocedure; v_def text; v_from constant text:=$a$(a.role = 'client' and r.status = 'correction_declared')$a$;
begin
  select p.oid::regprocedure into strict f from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='dao_private' and p.prokind='f' and p.prosrc like '%'||v_from||'%';
  perform pg_temp.patch(f,v_from,$a$(a.role = 'client' and r.status = 'correction_declared' and dao_private.award_item_controller(r.award_item_id) is null)$a$);
end $patch$;

-- 11. Façades et droits.
create function public.technical_controls_v1(p_project_id uuid default null) returns jsonb
language sql stable security invoker set search_path='' as $$ select dao_private.technical_controls_v1($1); $$;
create function public.submit_technical_control_v1(p_input jsonb,p_idempotency_key text) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.submit_technical_control_v1($1,$2); $$;
revoke all on function dao_private.award_item_controller(uuid),dao_private.site_controller_award_item(uuid),dao_private.control_accord_required(uuid),
  dao_private.reserve_by_controller(uuid),dao_private.reserve_can_lift(uuid),dao_private.reserve_photos(uuid,text),
  dao_private.submit_technical_control_v1(jsonb,text),dao_private.technical_controls_v1(uuid),
  dao_private.technical_control_settled(),dao_private.technical_control_notification(),
  dao_private.engineering_mission_capabilities(text[]),dao_private.engineering_mission_label(text[]),
  dao_private.engineering_mission_propose(uuid,uuid,uuid,text[],boolean),
  public.technical_controls_v1(uuid),public.submit_technical_control_v1(jsonb,text),
  public.engineering_invite_v1(uuid,text,uuid,text[],boolean),public.engineering_team_v1(uuid),
  public.engineering_invitation_cancel_v1(uuid),public.engineering_claim_invitations_v1() from public,anon,authenticated;
grant execute on function dao_private.site_controller_award_item(uuid),dao_private.submit_technical_control_v1(jsonb,text),dao_private.technical_controls_v1(uuid),
  public.technical_controls_v1(uuid),public.submit_technical_control_v1(jsonb,text),
  public.engineering_invite_v1(uuid,text,uuid,text[],boolean),public.engineering_team_v1(uuid),
  public.engineering_invitation_cancel_v1(uuid),public.engineering_claim_invitations_v1() to authenticated,service_role;

notify pgrst,'reload schema';
commit;
