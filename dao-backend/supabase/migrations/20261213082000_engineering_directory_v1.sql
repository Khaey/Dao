begin;

-- Listing is opt-in. The directory exposes only approved, unexpired
-- specialty names and a display name to active Clients.
alter table public.engineering_professionals
  add column directory_visible boolean not null default false;

create function public.engineering_set_directory_visibility(p_visible boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) or p_visible is null
     or not exists(select 1 from public.engineering_professionals e where e.user_id=auth.uid()) then
    raise exception using errcode='42501',message='professional account required';
  end if;
  update public.engineering_professionals set directory_visible=p_visible,updated_at=now()
    where user_id=auth.uid();
  return p_visible;
end;
$$;
revoke all on function public.engineering_set_directory_visibility(boolean) from public,anon;
grant execute on function public.engineering_set_directory_visibility(boolean) to authenticated,service_role;

create function public.engineering_professional_directory() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid())
    or not exists(select 1 from public.user_roles where user_id=auth.uid() and role='client') then
    raise exception using errcode='42501',message='client required';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',e.user_id,
    'name',coalesce(nullif(p.display_name,''),'Professionnel'),
    'specialties',q.specialties) order by p.display_name,e.user_id),'[]'::jsonb)
    from public.engineering_professionals e
    join public.profiles p on p.user_id=e.user_id
    join lateral(select jsonb_agg(x.specialty order by x.specialty) as specialties
      from public.engineering_qualifications x where x.user_id=e.user_id
      and x.review_status='verified' and (x.valid_until is null or x.valid_until>=current_date)) q on q.specialties is not null
    where e.directory_visible and dao_private.account_active(e.user_id));
end;
$$;
revoke all on function public.engineering_professional_directory() from public,anon;
grant execute on function public.engineering_professional_directory() to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
