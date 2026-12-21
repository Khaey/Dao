-- #619 C4/S3 : galerie des preuves du chantier avec niveaux de preuve calculés à la lecture.
-- Aucune table, aucune écriture : les moteurs carnet, contrôles techniques et réserves restent seuls
-- propriétaires de leurs données. Les niveaux ne créent aucun effet juridique ou financier ;
-- « accepté » n'est ni une réception juridique ni un paiement. Le rapprochement des QUANTITÉS (#634)
-- reste un indicateur distinct (« linked » ne vaut jamais « constaté » ou « accepté »).
--
-- Niveaux (du plus faible au plus fort) :
--   declared     entrée du carnet sans justificatif
--   photographed justificatif approuvé et partagé avec les membres du chantier
--   observed     entrée reconnue par le Client, OU contrôle technique du lot terminé après l'entrée,
--                OU justificatif d'un contrôle terminé
--   accepted     entrée reconnue par le Client ET contrôle technique du lot terminé après l'entrée,
--                OU justificatif d'une réserve dont la correction est confirmée
-- Une contestation (observation « disputed » ou réserve rouverte) est signalée par `contested`.
begin;

create function dao_private.site_proof_rows_v1(p_project_id uuid,p_award_item_id uuid,p_manager boolean)
returns table(evidence_id uuid,created_at timestamptz,kind text,source_id uuid,award_item_id uuid,
  document_id uuid,level text,contested boolean)
language sql stable security definer set search_path='' as $$
  with readable as (
    select ai.id from public.award_items ai
    where ai.project_id=p_project_id and ai.active
      and (p_award_item_id is null or ai.id=p_award_item_id)
      and (dao_private.site_can_read_award_item(ai.id)
        or (p_manager and dao_private.site_manager_reads_award_item(ai.id)))
  ), journal as (
    select e.id,e.created_at,e.award_item_id,
      exists(select 1 from public.site_client_observations o where o.event_id=e.id and o.outcome='acknowledged') ack,
      exists(select 1 from public.site_client_observations o where o.event_id=e.id and o.outcome='disputed') disputed,
      exists(select 1 from public.site_technical_inspection_events t where t.award_item_id=e.award_item_id
        and t.event_kind='technical_check_complete' and t.created_at>=e.created_at) controlled
    from public.site_log_events e join readable r on r.id=e.award_item_id
    where e.project_id=p_project_id and e.event_kind in ('progress','intervention')
  ), journal_rows as (
    select x.id evidence_id,x.created_at,'journal'::text kind,j.id source_id,j.award_item_id,x.document_id,
      case when j.ack and j.controlled then 'accepted' when j.ack or j.controlled then 'observed'
        else 'photographed' end level,j.disputed contested
    from journal j join public.site_log_evidence x on x.event_id=j.id and x.project_id=p_project_id
    where dao_private.site_can_read_document(x.document_id,p_project_id)
    union all
    select null,j.created_at,'journal',j.id,j.award_item_id,null,'declared',j.disputed
    from journal j
    where not exists(select 1 from public.site_log_evidence x where x.event_id=j.id
      and dao_private.site_can_read_document(x.document_id,p_project_id))
  ), technical_rows as (
    select t.id,t.created_at,
      case when t.inspection_event_id is not null then 'inspection' else 'reserve' end kind,
      coalesce(t.inspection_event_id,t.reserve_event_id) source_id,t.award_item_id,t.document_id,
      case when t.inspection_event_id is not null then
        case when i.status='technical_check_complete' then 'observed' else 'photographed' end
      else case when rs.status='resolved_confirmed' then 'accepted' else 'photographed' end end level,
      coalesce(rs.status='reopened',false) contested
    from public.site_technical_evidence t join readable r on r.id=t.award_item_id
    left join public.site_technical_inspection_events ie on ie.id=t.inspection_event_id
    left join public.site_technical_inspections i on i.id=ie.inspection_id
    left join public.site_technical_reserve_events re on re.id=t.reserve_event_id
    left join public.site_technical_reserves rs on rs.id=re.reserve_id
    where t.project_id=p_project_id and dao_private.site_can_read_document(t.document_id,p_project_id)
  )
  select * from journal_rows union all select * from technical_rows;
$$;
revoke all on function dao_private.site_proof_rows_v1(uuid,uuid,boolean) from public,anon,authenticated;

create function dao_private.site_proofs_gallery_v1(
  p_project_id uuid,p_award_item_id uuid,p_level text,
  p_before_created_at timestamptz,p_before_id uuid,p_limit integer
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  page_size integer:=least(greatest(coalesce(p_limit,24),1),60);
  manager boolean;
  v_items jsonb;
  v_summary jsonb;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='active account required';
  end if;
  manager:=dao_private.site_manager_reads_project(p_project_id);
  if not manager and not dao_private.site_client_project(p_project_id) and not exists(
    select 1 from public.award_items ai where ai.project_id=p_project_id
      and dao_private.site_contractor_award_item(ai.id)) then
    raise exception using errcode='42501',message='site proofs access denied';
  end if;
  if (p_before_created_at is null)<>(p_before_id is null) then
    raise exception using errcode='22023',message='complete proofs cursor required';
  end if;
  if p_level is not null and p_level not in ('photographed','observed','accepted') then
    raise exception using errcode='22023',message='unknown proof level';
  end if;
  if p_award_item_id is not null and not exists(
    select 1 from public.award_items ai where ai.id=p_award_item_id and ai.project_id=p_project_id) then
    raise exception using errcode='22023',message='lot not in project';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id',g.evidence_id,'created_at',g.created_at,'kind',g.kind,'source_id',g.source_id,
      'award_item_id',g.award_item_id,'lot_title',coalesce(rv.title,'Lot attribué'),
      'document_id',g.document_id,'name',d.original_name,'mime_type',d.mime_type,
      'level',g.level,'contested',g.contested) order by g.created_at desc,g.evidence_id desc),'[]'::jsonb)
    into v_items
  from (select * from dao_private.site_proof_rows_v1(p_project_id,p_award_item_id,manager) r
        where r.document_id is not null and (p_level is null or r.level=p_level)
          and (p_before_created_at is null or (r.created_at,r.evidence_id)<(p_before_created_at,p_before_id))
        order by r.created_at desc,r.evidence_id desc limit page_size) g
  join public.documents d on d.id=g.document_id
  left join public.award_items ai on ai.id=g.award_item_id
  left join lateral (select v.title from public.project_request_versions v
    where v.request_id=ai.request_id order by v.version_no desc limit 1) rv on true;

  if p_before_created_at is null then
    select jsonb_build_object(
      'declared',count(*) filter (where level='declared'),
      'photographed',count(*) filter (where level='photographed'),
      'observed',count(*) filter (where level='observed'),
      'accepted',count(*) filter (where level='accepted'),
      'contested',count(*) filter (where contested))
    into v_summary from dao_private.site_proof_rows_v1(p_project_id,p_award_item_id,manager);
  end if;

  return jsonb_build_object('project_id',p_project_id,'award_item_id',p_award_item_id,
    'items',v_items,'summary',v_summary,'limit',page_size);
end;
$$;

create function public.site_proofs_gallery_v1(
  p_project_id uuid,p_award_item_id uuid,p_level text,
  p_before_created_at timestamptz,p_before_id uuid,p_limit integer
) returns jsonb language sql stable security invoker set search_path='' as $$
  select dao_private.site_proofs_gallery_v1($1,$2,$3,$4,$5,$6);
$$;

revoke all on function dao_private.site_proofs_gallery_v1(uuid,uuid,text,timestamptz,uuid,integer)
  from public,anon,authenticated;
grant execute on function dao_private.site_proofs_gallery_v1(uuid,uuid,text,timestamptz,uuid,integer)
  to authenticated,service_role;
revoke all on function public.site_proofs_gallery_v1(uuid,uuid,text,timestamptz,uuid,integer)
  from public,anon,authenticated;
grant execute on function public.site_proofs_gallery_v1(uuid,uuid,text,timestamptz,uuid,integer)
  to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
