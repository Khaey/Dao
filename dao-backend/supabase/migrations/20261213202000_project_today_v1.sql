-- #619 « Aujourd'hui » : lecture seule de synthèse du chantier (CLAUDE 2, 13/12/2026).
--
-- Une seule RPC, additive : aucune table, aucune écriture, aucun droit élargi (S1).
-- Elle réutilise exactement les règles de visibilité du carnet de chantier :
-- Gestionnaire affecté, Client du chantier ou Artisan titulaire. Chacun ne voit
-- que les lots que le carnet lui montre déjà ; l'avancement global est donc
-- calculé sur les lots visibles, pondéré par les montants attribués (millimes).
-- Retards (C5) et niveaux de preuve (C4) ne sont pas lus ici : ils seront
-- ajoutés par des clés supplémentaires, sans casser ce contrat.
begin;

create or replace function public.project_today_v1(p_project_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  manager boolean:=dao_private.site_manager_reads_project(p_project_id);
  is_client boolean:=dao_private.site_client_project(p_project_id);
  out jsonb;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='active account required';
  end if;
  if not manager and not is_client and not exists(
    select 1 from public.award_items ai where ai.project_id=p_project_id
      and dao_private.site_contractor_award_item(ai.id)) then
    raise exception using errcode='42501',message='project today access denied';
  end if;

  with lots as (
    select ai.id as award_item_id,ai.request_id,ai.agreed_millimes,
      coalesce(rv.title,'Lot attribué') as title,cp.business_name as contractor_name,
      lp.percent,lp.status,lp.created_at as progress_at,
      (select count(*) from public.site_log_evidence x join public.site_log_events e on e.id=x.event_id
        where e.award_item_id=ai.id and dao_private.site_can_read_document(x.document_id,ai.project_id)) as evidence_count
    from public.award_items ai
    join public.awards a on a.id=ai.award_id and a.status<>'cancelled'
    join public.project_requests r on r.id=ai.request_id and r.status in ('awarded','contracted')
    join public.contractor_profiles cp on cp.id=ai.contractor_id
    left join lateral (select v.title from public.project_request_versions v
      where v.request_id=ai.request_id order by v.version_no desc limit 1) rv on true
    left join lateral (select e.progress_percent as percent,e.declared_status as status,e.created_at
      from public.site_log_events e where e.award_item_id=ai.id and e.event_kind='progress'
      order by e.created_at desc,e.id desc limit 1) lp on true
    where ai.project_id=p_project_id and ai.active
      and (manager or dao_private.site_can_read_award_item(ai.id))
  ), totals as (
    select coalesce(sum(agreed_millimes),0) as weight,
      coalesce(sum(agreed_millimes*coalesce(percent,0)),0) as weighted,
      count(*) filter (where coalesce(percent,0)>=100 or status='completed') as done,
      count(*) filter (where not (coalesce(percent,0)>=100 or status='completed')
        and (coalesce(percent,0)>0 or status='in_progress')) as running,
      count(*) as total
    from lots
  )
  select jsonb_build_object(
    'project_id',p_project_id,
    'global_percent',(select case when weight>0 then round(weighted::numeric/weight)::int
      else (select coalesce(round(avg(coalesce(percent,0)))::int,0) from lots) end from totals),
    'weighted_by','agreed_millimes',
    'lots_total',(select total from totals),
    'lots_running',(select running from totals),
    'lots_done',(select done from totals),
    'decisions_pending',(select count(*) from public.lot_scope_changes c
      where c.project_id=p_project_id and c.state='pending'
        and ((is_client and c.proposer_role='contractor')
          or (not is_client and not manager and c.proposer_role='client'))
        and (manager or is_client or dao_private.site_can_read_award_item(c.award_item_id))),
    'lots',coalesce((select jsonb_agg(jsonb_build_object(
      'award_item_id',award_item_id,'request_id',request_id,'title',title,
      'contractor_name',contractor_name,'agreed_millimes',agreed_millimes,
      'percent',coalesce(percent,0),'status',coalesce(status,'not_started'),
      'progress_at',progress_at,'evidence_count',evidence_count) order by title,award_item_id) from lots),'[]'::jsonb),
    'latest_proofs',coalesce((select jsonb_agg(p order by p.created_at desc) from (
      select x.created_at,d.id as document_id,d.original_name as name,d.mime_type,e.award_item_id
      from public.site_log_evidence x
      join public.site_log_events e on e.id=x.event_id
      join public.documents d on d.id=x.document_id
      where x.project_id=p_project_id and e.award_item_id in (select award_item_id from lots)
        and dao_private.site_can_read_document(d.id,x.project_id)
      order by x.created_at desc,x.id desc limit 6) p),'[]'::jsonb)
  ) into out;
  return out;
end;
$$;

revoke all on function public.project_today_v1(uuid) from public,anon;
grant execute on function public.project_today_v1(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
