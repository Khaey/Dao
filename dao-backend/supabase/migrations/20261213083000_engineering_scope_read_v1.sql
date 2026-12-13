begin;

-- Explicit, narrow read surface for an accepted technical mandate. It does
-- not use can_view_project/project_members and never returns prices, offers,
-- contracts, coordinates or private documents.
create function public.engineering_mandate_scope(p_mandate_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  v_mandate public.engineering_mandates;
begin
  select * into v_mandate from public.engineering_mandates where id=p_mandate_id;
  if v_mandate.id is null or v_mandate.professional_id is distinct from auth.uid()
     or not dao_private.has_engineering_capability(
       v_mandate.project_id,v_mandate.request_id,'view_technical_scope')
     or v_mandate.status<>'active' or v_mandate.starts_at>now()
     or (v_mandate.ends_at is not null and v_mandate.ends_at<=now()) then
    raise exception using errcode='42501',message='technical scope not authorized';
  end if;
  return jsonb_build_object(
    'project_id',v_mandate.project_id,
    'title',(select v.title from public.project_versions v
      where v.project_id=v_mandate.project_id order by v.version_no desc limit 1),
    'lots',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'title',rv.title,'scope',rv.scope)
      order by rv.title,r.id),'[]'::jsonb) from public.project_requests r
      join lateral(select title,scope from public.project_request_versions
        where request_id=r.id order by version_no desc limit 1) rv on true
      where r.project_id=v_mandate.project_id and r.status<>'withdrawn'
        and (v_mandate.request_id is null or r.id=v_mandate.request_id)));
end;
$$;
revoke all on function public.engineering_mandate_scope(uuid) from public,anon;
grant execute on function public.engineering_mandate_scope(uuid) to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
