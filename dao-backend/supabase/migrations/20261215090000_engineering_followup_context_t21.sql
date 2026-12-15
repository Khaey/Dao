-- Enrich only the owner's existing read projection. Source permissions remain
-- enforced by the private projection and by the document visibility checks.
begin;
create or replace function public.engineering_followup_v1(p_project_id uuid,p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v jsonb; mandates jsonb; inspections jsonb;
begin
  v:=dao_private.engineering_followup_v1(p_project_id,p_limit);
  if v->>'viewerRole'<>'client' then return v; end if;
  select coalesce(jsonb_agg(m.item || jsonb_build_object(
    'professionalName',coalesce(nullif(p.display_name,''),'Intervenant')) order by m.n),'[]'::jsonb)
  into mandates from jsonb_array_elements(v->'mandates') with ordinality m(item,n)
  left join public.profiles p on p.user_id=(m.item->>'professionalId')::uuid;
  select coalesce(jsonb_agg(jsonb_set(i.item,'{findings}',coalesce((
    select jsonb_agg(f.item || jsonb_build_object(
      'reserveIds',coalesce((select jsonb_agg(l.reserve_id order by l.linked_at,l.reserve_id)
        from public.engineering_inspection_reserve_links l
        join public.site_technical_reserves r on r.id=l.reserve_id and r.project_id=p_project_id
        where l.finding_id=(f.item->>'id')::uuid),'[]'::jsonb),
      'evidence',coalesce((select jsonb_agg(jsonb_build_object('documentId',d.id,'name',d.original_name)
        order by e.linked_at,d.id)
        from public.engineering_inspection_evidence e join public.documents d on d.id=e.document_id
        where e.finding_id=(f.item->>'id')::uuid and d.project_id=p_project_id and d.status='approved'
          and (d.owner_id=auth.uid() or (d.share_scope='project_members' and dao_private.project_member(d.project_id))
            or exists(select 1 from public.document_grants g where g.document_id=d.id and g.user_id=auth.uid() and g.revoked_at is null)
            or dao_private.document_readable_in_family(d.id))),'[]'::jsonb)
    ) order by f.n) from jsonb_array_elements(i.item->'findings') with ordinality f(item,n)
  ),'[]'::jsonb)) order by i.n),'[]'::jsonb) into inspections
  from jsonb_array_elements(v->'inspections') with ordinality i(item,n);
  return jsonb_set(jsonb_set(v,'{mandates}',mandates),'{inspections}',inspections);
end;
$$;
revoke all on function public.engineering_followup_v1(uuid,integer) from public,anon;
grant execute on function public.engineering_followup_v1(uuid,integer) to authenticated,service_role;
notify pgrst,'reload schema';
commit;
