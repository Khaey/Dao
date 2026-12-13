begin;

-- Technical professions extend the existing identity; they never create a
-- client/contractor project member or inherit its broad project reads.
create table public.engineering_professionals (
  user_id uuid primary key references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.engineering_qualifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.engineering_professionals,
  specialty text not null check (specialty in (
    'architecture','civil_engineering','structure','electricity','fluids',
    'thermal','technical_studies','expertise','coordination','quality_control')),
  declared_label text not null check (length(btrim(declared_label)) between 1 and 200),
  evidence_file_id uuid references public.contractor_files,
  review_status text not null default 'declared'
    check (review_status in ('declared','verified','refused')),
  reviewed_by uuid references auth.users,
  reviewed_at timestamptz,
  review_note text,
  valid_until date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id,specialty),
  check ((review_status='declared')=(reviewed_by is null and reviewed_at is null)),
  check (review_status='declared' or length(btrim(coalesce(review_note,'')))>0)
);
create index engineering_qualifications_evidence_idx on public.engineering_qualifications(evidence_file_id)
  where evidence_file_id is not null;

create table public.engineering_qualification_events (
  id uuid primary key default gen_random_uuid(),
  qualification_id uuid not null references public.engineering_qualifications,
  actor_id uuid not null references auth.users,
  action text not null check (action in ('declared','updated','verified','refused')),
  occurred_at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb
);
create index engineering_qualification_events_order on public.engineering_qualification_events(qualification_id,occurred_at,id);

alter table public.engineering_professionals enable row level security;
alter table public.engineering_qualifications enable row level security;
alter table public.engineering_qualification_events enable row level security;
revoke all on public.engineering_professionals,public.engineering_qualifications,
  public.engineering_qualification_events from anon,authenticated;
grant select on public.engineering_professionals,public.engineering_qualifications,
  public.engineering_qualification_events to authenticated;
grant all on public.engineering_professionals,public.engineering_qualifications,
  public.engineering_qualification_events to service_role;
create policy engineering_profile_read on public.engineering_professionals for select to authenticated
  using (dao_private.account_active(auth.uid()) and (user_id=auth.uid() or dao_private.admin()));
create policy engineering_qualification_read on public.engineering_qualifications for select to authenticated
  using (dao_private.account_active(auth.uid()) and (user_id=auth.uid() or dao_private.admin()));
create policy engineering_qualification_event_read on public.engineering_qualification_events for select to authenticated
  using (dao_private.account_active(auth.uid()) and (dao_private.admin() or exists (
    select 1 from public.engineering_qualifications q where q.id=qualification_id and q.user_id=auth.uid())));

-- All writes go through a command. An uploaded file remains private; a
-- declaration is never automatically upgraded to a verified qualification.
create function public.engineering_qualification_command(
  p_action text, p_user_id uuid, p_specialty text,
  p_label text default null, p_evidence_file_id uuid default null,
  p_valid_until date default null, p_review_note text default null
) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
  v_file_owner uuid;
  v_action text;
begin
  if v_actor is null or not dao_private.account_active(v_actor) or p_user_id is null then
    raise exception using errcode='42501',message='active account required';
  end if;
  if p_action='declare' then
    if v_actor<>p_user_id then
      raise exception using errcode='42501',message='owner required';
    end if;
    if p_evidence_file_id is not null then
      select c.user_id into v_file_owner from public.contractor_files f
        join public.contractor_profiles c on c.id=f.contractor_id where f.id=p_evidence_file_id;
      if v_file_owner is distinct from v_actor then
        raise exception using errcode='42501',message='evidence owner required';
      end if;
    end if;
    insert into public.engineering_professionals(user_id) values(p_user_id) on conflict do nothing;
    insert into public.engineering_qualifications
      (user_id,specialty,declared_label,evidence_file_id,valid_until)
      values(p_user_id,p_specialty,p_label,p_evidence_file_id,p_valid_until)
      on conflict (user_id,specialty) do update set
        declared_label=excluded.declared_label,evidence_file_id=excluded.evidence_file_id,
        valid_until=excluded.valid_until,review_status='declared',reviewed_by=null,
        reviewed_at=null,review_note=null,updated_at=now()
      returning id into v_id;
    v_action:='declared';
  elsif p_action in ('verify','refuse') then
    if not dao_private.admin() then
      raise exception using errcode='42501',message='admin required';
    end if;
    if length(btrim(coalesce(p_review_note,'')))=0 then
      raise exception using errcode='22023',message='review reason required';
    end if;
    update public.engineering_qualifications set
      review_status=case when p_action='verify' then 'verified' else 'refused' end,
      reviewed_by=v_actor,reviewed_at=now(),review_note=p_review_note,updated_at=now()
      where user_id=p_user_id and specialty=p_specialty returning id into v_id;
    v_action:=case when p_action='verify' then 'verified' else 'refused' end;
  else
    raise exception using errcode='22023',message='invalid action';
  end if;
  if v_id is null then
    raise exception using errcode='22023',message='qualification not found';
  end if;
  insert into public.engineering_qualification_events(qualification_id,actor_id,action,details)
    values(v_id,v_actor,v_action,jsonb_build_object('review_note',p_review_note));
  return v_id;
end;
$$;
revoke all on function public.engineering_qualification_command(text,uuid,text,text,uuid,date,text)
  from public,anon;
grant execute on function public.engineering_qualification_command(text,uuid,text,text,uuid,date,text)
  to authenticated,service_role;

notify pgrst, 'reload schema';
commit;
