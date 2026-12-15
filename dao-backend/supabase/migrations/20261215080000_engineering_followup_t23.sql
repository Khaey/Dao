-- T23: a read-only, scoped projection over the engineering source records.
-- No parallel status, evidence, decision, or correction store is introduced.
begin;

create function dao_private.engineering_followup_v1(p_project_id uuid,p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  me uuid:=auth.uid();
  v_limit integer:=least(greatest(coalesce(p_limit,100),1),200);
  v_project_access boolean;
  v_client boolean;
  v_manager boolean;
  v_result jsonb;
begin
  if me is null or not dao_private.account_active(me) then
    raise exception using errcode='42501',message='active account required';
  end if;
  if not exists(select 1 from public.projects p where p.id=p_project_id and p.status<>'archived') then
    raise exception using errcode='22023',message='active project required';
  end if;
  v_project_access:=dao_private.can_view_project(p_project_id);
  v_client:=dao_private.owner(p_project_id);
  v_manager:=dao_private.manages_project(p_project_id);
  if not v_project_access and not exists(
    select 1 from public.engineering_mandates m where m.project_id=p_project_id and m.professional_id=me
  ) and not exists(
    select 1 from public.engineering_expert_missions x where x.project_id=p_project_id and x.expert_id=me
  ) then
    raise exception using errcode='42501',message='engineering project access required';
  end if;

  with visible_mandates as materialized (
    select m.* from public.engineering_mandates m where m.project_id=p_project_id
      and (v_client or dao_private.admin() or m.professional_id=me or m.issued_by=me)
  ), visible_studies as materialized (
    select s.* from public.engineering_studies s where s.project_id=p_project_id
      and (v_client or dao_private.admin() or s.professional_id=me or s.created_by=me)
  ), visible_missions as materialized (
    select x.* from public.engineering_expert_missions x where x.project_id=p_project_id
      and (v_client or dao_private.admin() or x.expert_id=me or x.created_by=me)
  ), mandates_json as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',m.id,'kind',m.mandate_kind,'status',m.status,'professionalId',m.professional_id,
      'issuedBy',m.issued_by,'responsibility',m.responsibility,'requestId',m.request_id,
      'startsAt',m.starts_at,'endsAt',m.ends_at,'createdAt',m.created_at,'closedAt',m.closed_at,
      'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'action',e.action,
        'actorId',e.actor_id,'occurredAt',e.occurred_at) order by e.occurred_at,e.id)
        from public.engineering_mandate_events e where e.mandate_id=m.id),'[]'::jsonb)
    ) order by m.created_at desc,m.id), '[]'::jsonb) value
    from (select * from visible_mandates order by created_at desc,id limit v_limit) m
  ), studies_json as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',s.id,'mandateId',s.mandate_id,'professionalId',s.professional_id,'requestId',s.request_id,
      'type',s.study_type,'title',s.title,'description',s.description,'deliverables',s.expected_deliverables,
      'dueAt',s.due_at,'status',s.status,'createdAt',s.created_at,'updatedAt',s.updated_at,
      'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'action',e.action,'actorId',e.actor_id,
        'occurredAt',e.occurred_at,'note',e.note) order by e.occurred_at,e.id)
        from public.engineering_study_events e where e.study_id=s.id),'[]'::jsonb),
      'revisions',coalesce((select jsonb_agg(jsonb_build_object('revisionId',r.id,'revisionNo',r.revision_no,
        'documentId',r.document_id,'status',d.status,'linkedBy',l.linked_by,'linkedAt',l.linked_at)
        order by r.revision_no,r.id)
        from public.engineering_study_deliverables l
        join public.document_revisions r on r.id=l.revision_id
        join public.documents d on d.id=r.document_id
        where l.study_id=s.id),'[]'::jsonb)
    ) order by s.updated_at desc,s.id), '[]'::jsonb) value
    from (select * from visible_studies order by updated_at desc,id limit v_limit) s
  ), missions_json as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',x.id,'mandateId',x.mandate_id,'expertId',x.expert_id,'createdBy',x.created_by,
      'requestId',x.request_id,'type',x.mission_type,'title',x.title,'scope',x.scope,
      'dueAt',x.due_at,'expectedResult',x.expected_result,'status',x.status,
      'createdAt',x.created_at,'updatedAt',x.updated_at,
      'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'action',e.action,'actorId',e.actor_id,
        'occurredAt',e.occurred_at,'note',e.note) order by e.occurred_at,e.id)
        from public.engineering_expert_events e where e.mission_id=x.id),'[]'::jsonb)
    ) order by x.updated_at desc,x.id), '[]'::jsonb) value
    from (select * from visible_missions order by updated_at desc,id limit v_limit) x
  ), inspections_json as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',i.id,'missionId',i.mission_id,'expertId',i.expert_id,'requestId',i.request_id,
      'visitedAt',i.visited_at,'status',i.status,'limits',i.limits,'createdAt',i.created_at,'submittedAt',i.submitted_at,
      'findings',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'position',f.point_position,
        'result',f.result,'observation',f.observation,'locationId',f.location_id,'createdBy',f.created_by,
        'updatedAt',f.updated_at) order by f.point_position,f.id)
        from public.engineering_inspection_findings f where f.inspection_id=i.id),'[]'::jsonb),
      'events',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'action',e.action,'actorId',e.actor_id,
        'occurredAt',e.occurred_at) order by e.occurred_at,e.id)
        from public.engineering_inspection_events e where e.inspection_id=i.id),'[]'::jsonb)
    ) order by coalesce(i.visited_at,i.created_at) desc,i.id), '[]'::jsonb) value
    from (select visit.* from public.engineering_inspections visit
      join visible_missions mission on mission.id=visit.mission_id
      order by coalesce(visit.visited_at,visit.created_at) desc,visit.id limit v_limit) i
  )
  select jsonb_build_object(
    'version','engineering_followup_v1','projectId',p_project_id,
    'viewerRole',case when v_client then 'client' when v_manager then 'manager'
      when v_project_access then 'contractor' else 'professional' end,
    'truncated',
      (select count(*)>v_limit from visible_mandates)
      or (select count(*)>v_limit from visible_studies)
      or (select count(*)>v_limit from visible_missions)
      or (select count(*)>v_limit from public.engineering_inspections i join visible_missions x on x.id=i.mission_id),
    'mandates',mandates_json.value,'studies',studies_json.value,'missions',missions_json.value,
    'inspections',inspections_json.value,
    'decisions',case when v_project_access then dao_private.project_decisions_v1(p_project_id,v_limit) else null end
  ) into v_result
  from mandates_json,studies_json,missions_json,inspections_json;
  return v_result;
end;
$$;

create function public.engineering_followup_v1(p_project_id uuid,p_limit integer default 100)
returns jsonb language sql stable security invoker set search_path='' as $$
  select dao_private.engineering_followup_v1($1,$2);
$$;
revoke all on function dao_private.engineering_followup_v1(uuid,integer),
  public.engineering_followup_v1(uuid,integer) from public,anon;
grant execute on function dao_private.engineering_followup_v1(uuid,integer),
  public.engineering_followup_v1(uuid,integer) to authenticated,service_role;

commit;
