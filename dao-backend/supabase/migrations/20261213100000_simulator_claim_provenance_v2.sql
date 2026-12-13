-- #629 T6: secure claim keeps the original simulator report as a scope
-- comparison witness. Original v1 RPC and historical PDFs stay unchanged.
begin;
create function public.simulator_report_answers_v2(p_reference text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v_email text; v_row dao_private.simulator_report_requests;
begin
  if actor is null then raise exception using errcode='42501',message='authentication required'; end if;
  select lower(email) into v_email from auth.users
    where id=actor and email_confirmed_at is not null;
  select * into v_row from dao_private.simulator_report_requests
    where reference=upper(btrim(coalesce(p_reference,''))) for update;
  if v_email is null or not found or lower(v_row.email)<>v_email
    or (v_row.claimed_by is not null and v_row.claimed_by<>actor) then
    raise exception using errcode='P0002',message='simulation not found'; end if;
  update dao_private.simulator_report_requests set claimed_by=actor,
    claimed_at=coalesce(claimed_at,now()) where id=v_row.id;
  return jsonb_build_object('answers',v_row.answers,
    'report',v_row.report,'catalogVersion',v_row.catalog_version,
    'reportSha256',v_row.report_sha256);
end;
$$;
revoke all on function public.simulator_report_answers_v2(text) from public,anon,authenticated;
grant execute on function public.simulator_report_answers_v2(text) to authenticated,service_role;
commit;
