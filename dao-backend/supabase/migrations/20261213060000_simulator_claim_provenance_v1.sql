-- #629 T6: expose ONLY provenance of an already claimed simulation to its
-- confirmed account owner. The original report/PDF remains immutable.
begin;
create function public.simulator_report_context_v1(p_reference text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  v_email text;
  v_row dao_private.simulator_report_requests;
  v_selected jsonb;
begin
  if actor is null then raise exception using errcode='42501',message='authentication required'; end if;
  select lower(email) into v_email from auth.users
    where id=actor and email_confirmed_at is not null;
  select * into v_row from dao_private.simulator_report_requests
    where reference=upper(btrim(coalesce(p_reference,'')))
      and claimed_by=actor;
  if v_email is null or not found or lower(v_row.email)<>v_email then
    raise exception using errcode='P0002',message='simulation not found';
  end if;
  select coalesce(jsonb_agg(work_id order by work_id),'[]'::jsonb) into v_selected
    from (
      select distinct w->>'id' as work_id
      from jsonb_array_elements(coalesce(v_row.report->'lots','[]'::jsonb)) l
      cross join lateral jsonb_array_elements(coalesce(l->'works','[]'::jsonb)) w
      where w->>'selected'='true' and nullif(w->>'id','') is not null
    ) selected;
  return jsonb_build_object(
    'reference',v_row.reference,
    'catalogVersion',v_row.catalog_version,
    'reportSha256',v_row.report_sha256,
    'selectedWorkIds',v_selected
  );
end; $$;
revoke all on function public.simulator_report_context_v1(text) from public,anon,authenticated;
grant execute on function public.simulator_report_context_v1(text) to authenticated;
commit;
