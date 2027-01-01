-- #1010 — central plan workspaces, append-only revisions and explicit takeoff integration.
-- Private storage only; no existing takeoff, document or policy is rewritten.
begin;

create table dao_private.btp_plan_workspaces (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  request_id uuid not null,
  family_id uuid not null,
  page integer not null check (page between 1 and 10000),
  current_revision integer not null check (current_revision > 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(project_id,request_id,family_id,page),
  foreign key(request_id,project_id) references public.project_requests(id,project_id),
  foreign key(family_id,project_id) references public.document_families(id,project_id)
);
create table dao_private.btp_plan_revisions (
  workspace_id uuid not null references dao_private.btp_plan_workspaces(id),
  revision integer not null check (revision > 0),
  document_revision_id uuid not null references public.document_revisions(id),
  work jsonb not null check (jsonb_typeof(work)='object'),
  work_hash text not null,
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  primary key(workspace_id,revision)
);
create index btp_plan_revisions_document_idx on dao_private.btp_plan_revisions(document_revision_id);
create table dao_private.btp_plan_links (
  workspace_id uuid not null references dao_private.btp_plan_workspaces(id),
  trace_id text not null,
  quantity_key text not null,
  takeoff_id uuid not null references public.btp_takeoffs(id),
  plan_revision integer not null,
  takeoff_revision integer not null,
  primary key(workspace_id,trace_id,quantity_key,plan_revision),
  unique(takeoff_id,takeoff_revision),
  foreign key(workspace_id,plan_revision) references dao_private.btp_plan_revisions(workspace_id,revision),
  foreign key(takeoff_id,takeoff_revision) references public.btp_takeoff_revisions(takeoff_id,revision)
);
alter table dao_private.btp_plan_workspaces enable row level security;
alter table dao_private.btp_plan_revisions enable row level security;
alter table dao_private.btp_plan_links enable row level security;
revoke all on dao_private.btp_plan_workspaces,dao_private.btp_plan_revisions,dao_private.btp_plan_links from public,anon,authenticated;
create trigger btp_plan_revisions_immutable before update or delete on dao_private.btp_plan_revisions
  for each row execute function dao_private.btp_takeoff_immutable();
create trigger btp_plan_links_immutable before update or delete on dao_private.btp_plan_links
  for each row execute function dao_private.btp_takeoff_immutable();

-- A plan must be an approved, readable file of this project and family. A
-- lot-scoped family must also be explicitly attached to the requested lot.
create function dao_private.btp_plan_access(p_project uuid,p_request uuid,p_family uuid,p_revision uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select dao_private.account_active(auth.uid()) and dao_private.btp_estimate_access(p_project)
    and exists (
      select 1 from public.document_revisions r
      join public.document_families f on f.id=r.family_id and f.project_id=r.project_id
      join public.documents d on d.id=r.document_id and d.project_id=r.project_id
      join public.project_requests q on q.id=p_request and q.project_id=r.project_id
      where r.id=p_revision and r.project_id=p_project and f.id=p_family
        and d.status='approved' and d.mime_type in ('application/pdf','image/jpeg','image/png')
        and dao_private.document_family_readable(f.id)
        and (f.visibility<>'lots' or exists(select 1 from public.document_family_lots l
          where l.family_id=f.id and l.request_id=p_request and l.revoked_at is null))
    );
$$;

-- Validate shape and bounds on every save. Drafts may be incomplete; only
-- confirmed, valid geometry can be integrated. Unknown fields are rejected.
create function dao_private.btp_plan_valid_points(p jsonb,p_max integer) returns boolean
language plpgsql immutable set search_path='' as $$
declare pt jsonb;
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p)>p_max then return false; end if;
  for pt in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(pt) is distinct from 'object' or (select count(*) from jsonb_object_keys(pt))<>2
       or jsonb_typeof(pt->'x') is distinct from 'number' or jsonb_typeof(pt->'y') is distinct from 'number'
       or (pt->>'x')::numeric not between 0 and 4096 or (pt->>'y')::numeric not between 0 and 4096 then return false; end if;
  end loop;
  return true;
exception when others then return false;
end; $$;

create function dao_private.btp_plan_valid_work(p jsonb) returns boolean
language plpgsql immutable set search_path='' as $$
declare t jsonb; o jsonb; ids text[]:='{}'; s text; a jsonb; b jsonb; pt jsonb;
begin
  if jsonb_typeof(p) is distinct from 'object' or octet_length(p::text)>1000000
    or exists(select 1 from jsonb_object_keys(p) k where k<>all(array['documentId','revisionId','page','marks','zone','multipleScales','first','second','acceptedScale','traces']))
    or coalesce(p->>'documentId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or coalesce(p->>'revisionId','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or jsonb_typeof(p->'page') is distinct from 'number' or coalesce(p->>'page','') !~ '^[1-9][0-9]{0,4}$'
    or (p->>'page')::integer>10000 or not dao_private.btp_plan_valid_points(p->'marks',4)
    or not dao_private.btp_plan_valid_points(p->'zone',2)
    or jsonb_typeof(p->'multipleScales') is distinct from 'boolean'
    or jsonb_typeof(p->'acceptedScale') is distinct from 'boolean'
    or jsonb_typeof(p->'first') is distinct from 'string' or length(p->>'first')>14
    or jsonb_typeof(p->'second') is distinct from 'string' or length(p->>'second')>14
    or jsonb_typeof(p->'traces') is distinct from 'array' or jsonb_array_length(p->'traces') not between 1 and 50
  then return false; end if;
  for t in select value from jsonb_array_elements(p->'traces') loop
    s:=t->>'id';
    if jsonb_typeof(t) is distinct from 'object'
      or exists(select 1 from jsonb_object_keys(t) k where k<>all(array['id','kind','points','name','height','heightConfirmed','thickness','openings','openingsConfirmed']))
      or coalesce(s,'') !~* '^([1-9][0-9]{0,3}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'
      or s=any(ids) or coalesce(t->>'kind','') not in ('piece','line','slab')
      or jsonb_typeof(t->'name') is distinct from 'string' or length(t->>'name')>80
      or jsonb_typeof(t->'height') is distinct from 'string' or length(t->>'height')>14
      or jsonb_typeof(t->'thickness') is distinct from 'string' or length(t->>'thickness')>14
      or jsonb_typeof(t->'heightConfirmed') is distinct from 'boolean' or jsonb_typeof(t->'openingsConfirmed') is distinct from 'boolean'
      or not dao_private.btp_plan_valid_points(t->'points',case when t->>'kind'='line' then 500 else 80 end)
      or jsonb_typeof(t->'openings') is distinct from 'array' or jsonb_array_length(t->'openings')>100
    then return false; end if;
    ids:=array_append(ids,s);
    for o in select value from jsonb_array_elements(t->'openings') loop
      if jsonb_typeof(o) is distinct from 'object' or (select count(*) from jsonb_object_keys(o))<>3
        or coalesce(o->>'type','') not in ('Porte','Fenêtre')
        or jsonb_typeof(o->'width') is distinct from 'string' or length(o->>'width')>14
        or jsonb_typeof(o->'height') is distinct from 'string' or length(o->>'height')>14 then return false; end if;
    end loop;
  end loop;
  if (p->>'acceptedScale')::boolean and (jsonb_array_length(p->'marks')<>4
    or coalesce(p->>'first','') !~ '^[0-9]+([.,][0-9]+)?$' or coalesce(p->>'second','') !~ '^[0-9]+([.,][0-9]+)?$'
    or replace(p->>'first',',','.')::numeric<=0 or replace(p->>'second',',','.')::numeric<=0
    or ((p->>'multipleScales')::boolean and jsonb_array_length(p->'zone')<>2)) then return false; end if;
  if (p->>'multipleScales')::boolean and jsonb_array_length(p->'zone')=2 then
    a:=p->'zone'->0;b:=p->'zone'->1;
    for pt in select value from jsonb_array_elements((p->'marks') || coalesce((
      select jsonb_agg(x.value) from jsonb_array_elements(p->'traces') t
      cross join lateral jsonb_array_elements(t.value->'points') x), '[]'::jsonb)) loop
      if ((pt->>'x')::numeric-(a->>'x')::numeric)*((pt->>'x')::numeric-(b->>'x')::numeric)>0
        or ((pt->>'y')::numeric-(a->>'y')::numeric)*((pt->>'y')::numeric-(b->>'y')::numeric)>0 then return false; end if;
    end loop;
  end if;
  return true;
exception when others then return false;
end; $$;

-- Recompute only the plan geometry used as provenance for the existing
-- enter_quantity engine. The client never supplies the amount or unit.
create function dao_private.btp_plan_quantity(p jsonb,p_trace text,p_key text)
returns jsonb language plpgsql immutable set search_path='' as $$
declare t jsonb; pts jsonb; m jsonb; o jsonb; n integer; i integer; j integer;
  a jsonb; b jsonb; c jsonb; d jsonb; x numeric; y numeric; u numeric; v numeric;
  ax numeric; ay numeric; bx numeric; byy numeric; cx numeric; cy numeric; dx numeric; dy numeric;
  cross1 numeric; cross2 numeric; cross3 numeric; cross4 numeric; twice numeric:=0;
  perimeter numeric:=0; scale numeric; ab numeric; cd numeric; checked numeric;
  area numeric; height numeric; thickness numeric; ow numeric; oh numeric;
  doors numeric:=0; deductions numeric:=0; quantity numeric; unit text;
begin
  if not dao_private.btp_plan_valid_work(p) or not (p->>'acceptedScale')::boolean then
    raise exception using errcode='22023',message='confirmed plan scale required'; end if;
  select value into t from jsonb_array_elements(p->'traces') where value->>'id'=p_trace;
  if t is null then raise exception using errcode='22023',message='plan trace not found'; end if;
  m:=p->'marks'; a:=m->0;b:=m->1;c:=m->2;d:=m->3;
  if a is null or b is null or c is null or d is null then raise exception using errcode='22023',message='invalid plan scale'; end if;
  ab:=sqrt(power((a->>'x')::numeric-(b->>'x')::numeric,2)+power((a->>'y')::numeric-(b->>'y')::numeric,2));
  cd:=sqrt(power((c->>'x')::numeric-(d->>'x')::numeric,2)+power((c->>'y')::numeric-(d->>'y')::numeric,2));
  if least(ab,cd)<2 or (
    least(power((c->>'x')::numeric-(a->>'x')::numeric,2)+power((c->>'y')::numeric-(a->>'y')::numeric,2),
          power((c->>'x')::numeric-(b->>'x')::numeric,2)+power((c->>'y')::numeric-(b->>'y')::numeric,2))<1
    and least(power((d->>'x')::numeric-(a->>'x')::numeric,2)+power((d->>'y')::numeric-(a->>'y')::numeric,2),
              power((d->>'x')::numeric-(b->>'x')::numeric,2)+power((d->>'y')::numeric-(b->>'y')::numeric,2))<1)
  then raise exception using errcode='22023',message='invalid plan scale'; end if;
  scale:=replace(p->>'first',',','.')::numeric/ab;
  checked:=replace(p->>'second',',','.')::numeric;
  pts:=t->'points';n:=jsonb_array_length(pts);
  if n<(case when t->>'kind'='line' then 2 else 3 end) then
    raise exception using errcode='22023',message='incomplete plan trace'; end if;
  for i in 0..(case when t->>'kind'='line' then n-2 else n-1 end) loop
    a:=pts->i;b:=pts->((i+1)%n);c:=pts->((i+2)%n);
    ax:=(a->>'x')::numeric;ay:=(a->>'y')::numeric;bx:=(b->>'x')::numeric;byy:=(b->>'y')::numeric;
    cx:=(c->>'x')::numeric;cy:=(c->>'y')::numeric;
    x:=sqrt(power(ax-bx,2)+power(ay-byy,2));
    if x<0.001 or (((t->>'kind'<>'line') or i+1<n-1) and
      (bx-ax)*(cy-byy)-(byy-ay)*(cx-bx)=0 and (ax-bx)*(cx-bx)+(ay-byy)*(cy-byy)>0) then
      raise exception using errcode='22023',message='degenerate plan trace'; end if;
    perimeter:=perimeter+x;twice:=twice+ax*byy-bx*ay;
    for j in (i+2)..(case when t->>'kind'='line' then n-2 else n-1 end) loop
      if t->>'kind'<>'line' and i=0 and j=n-1 then continue; end if;
      c:=pts->j;d:=pts->((j+1)%n);
      cx:=(c->>'x')::numeric;cy:=(c->>'y')::numeric;dx:=(d->>'x')::numeric;dy:=(d->>'y')::numeric;
      cross1:=(bx-ax)*(cy-ay)-(byy-ay)*(cx-ax);cross2:=(bx-ax)*(dy-ay)-(byy-ay)*(dx-ax);
      cross3:=(dx-cx)*(ay-cy)-(dy-cy)*(ax-cx);cross4:=(dx-cx)*(byy-cy)-(dy-cy)*(bx-cx);
      if greatest(least(ax,bx),least(cx,dx))<=least(greatest(ax,bx),greatest(cx,dx))
        and greatest(least(ay,byy),least(cy,dy))<=least(greatest(ay,byy),greatest(cy,dy))
        and cross1*cross2<=0 and cross3*cross4<=0 then
        raise exception using errcode='22023',message='crossed plan trace'; end if;
    end loop;
  end loop;
  area:=abs(twice)*scale*scale/2;perimeter:=perimeter*scale;
  if t->>'kind'<>'line' and area<=0 then raise exception using errcode='22023',message='empty plan area'; end if;
  if t->>'kind'='line' and p_key='line' then quantity:=perimeter;unit:='m';
  elsif t->>'kind'='slab' and p_key='slab-volume' then
    if coalesce(t->>'thickness','') !~ '^[0-9]+([.,][0-9]+)?$' then raise exception using errcode='22023',message='slab thickness required'; end if;
    thickness:=replace(t->>'thickness',',','.')::numeric;
    quantity:=area*thickness/100;unit:='m3';
  elsif t->>'kind'='piece' and p_key='floor' then quantity:=area;unit:='m2';
  elsif t->>'kind'='piece' and p_key in ('walls','baseboards') then
    if not (t->>'openingsConfirmed')::boolean then raise exception using errcode='22023',message='openings confirmation required'; end if;
    if p_key='walls' then
      if not (t->>'heightConfirmed')::boolean or coalesce(t->>'height','') !~ '^[0-9]+([.,][0-9]+)?$' then
        raise exception using errcode='22023',message='wall height required'; end if;
      height:=replace(t->>'height',',','.')::numeric;
    end if;
    for o in select value from jsonb_array_elements(t->'openings') loop
      if coalesce(o->>'width','') !~ '^[0-9]+([.,][0-9]+)?$' or coalesce(o->>'height','') !~ '^[0-9]+([.,][0-9]+)?$' then
        raise exception using errcode='22023',message='invalid plan opening'; end if;
      ow:=replace(o->>'width',',','.')::numeric;oh:=replace(o->>'height',',','.')::numeric;
      if ow<=0 or oh<=0 or (p_key='walls' and oh>height) then raise exception using errcode='22023',message='invalid plan opening'; end if;
      if o->>'type'='Porte' then doors:=doors+ow; end if;
      deductions:=deductions+ow*oh;
    end loop;
    if doors>perimeter then raise exception using errcode='22023',message='invalid door widths'; end if;
    if p_key='walls' then quantity:=perimeter*height-deductions;unit:='m2';
    else quantity:=perimeter-doors;unit:='m'; end if;
  else raise exception using errcode='22023',message='unsupported plan quantity'; end if;
  quantity:=round(quantity,6);
  if quantity<=0 or quantity>=1000000000 then raise exception using errcode='22023',message='plan quantity out of range'; end if;
  return jsonb_build_object('value',quantity,'unit',unit);
end; $$;

create function dao_private.btp_plan_read(p_workspace uuid,p_revision integer default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare w dao_private.btp_plan_workspaces; r dao_private.btp_plan_revisions; result jsonb;
begin
  select * into w from dao_private.btp_plan_workspaces where id=p_workspace;
  if w.id is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='plan access required'; end if;
  select * into r from dao_private.btp_plan_revisions
    where workspace_id=w.id and revision=coalesce(p_revision,w.current_revision);
  if r.workspace_id is null or not dao_private.btp_plan_access(w.project_id,w.request_id,w.family_id,r.document_revision_id)
    or not exists(select 1 from dao_private.btp_plan_revisions latest where latest.workspace_id=w.id
      and latest.revision=w.current_revision and dao_private.btp_plan_access(w.project_id,w.request_id,w.family_id,latest.document_revision_id))
  then raise exception using errcode='42501',message='plan access required'; end if;
  select jsonb_build_object('id',w.id,'projectId',w.project_id,'requestId',w.request_id,'familyId',w.family_id,
    'page',w.page,'currentRevision',w.current_revision,'revision',r.revision,'work',r.work,'createdAt',r.created_at,
    'history',(select coalesce(jsonb_agg(jsonb_build_object('revision',h.revision,'documentRevisionId',h.document_revision_id,
      'createdAt',h.created_at) order by h.revision desc),'[]'::jsonb) from dao_private.btp_plan_revisions h
      where h.workspace_id=w.id and dao_private.btp_plan_access(w.project_id,w.request_id,w.family_id,h.document_revision_id)),
    'links',(select coalesce(jsonb_agg(jsonb_build_object('traceId',l.trace_id,'quantityKey',l.quantity_key,
      'takeoffId',l.takeoff_id,'takeoffRevision',l.takeoff_revision,'planRevision',l.plan_revision,
      'workItemId',t.project_work_item_id,'status',t.status,'currentTakeoffRevision',t.current_revision)
      order by l.plan_revision,l.trace_id,l.quantity_key),'[]'::jsonb)
      from dao_private.btp_plan_links l join public.btp_takeoffs t on t.id=l.takeoff_id
      where l.workspace_id=w.id and l.plan_revision<=r.revision and exists(
        select 1 from dao_private.btp_plan_revisions src where src.workspace_id=w.id and src.revision=l.plan_revision
          and dao_private.btp_plan_access(w.project_id,w.request_id,w.family_id,src.document_revision_id))))
  into result;
  return result;
end; $$;

create function dao_private.btp_plan_list(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not dao_private.account_active(auth.uid()) or not dao_private.btp_estimate_access(p_project) then
    raise exception using errcode='42501',message='project takeoff access required'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'requestId',w.request_id,'familyId',w.family_id,
    'page',w.page,'familyId',w.family_id,'currentRevision',w.current_revision,'documentRevisionId',r.document_revision_id)
    order by w.created_at desc,w.id) from dao_private.btp_plan_workspaces w
    join dao_private.btp_plan_revisions r on r.workspace_id=w.id and r.revision=w.current_revision
    where w.project_id=p_project and dao_private.btp_plan_access(w.project_id,w.request_id,w.family_id,r.document_revision_id)), '[]'::jsonb);
end; $$;

create function dao_private.btp_plan_save(p_project uuid,p_request uuid,p_expected integer,p_work jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare doc uuid; family uuid; doc_id uuid; page_no integer; doc_no integer; old_no integer;
  w dao_private.btp_plan_workspaces; old dao_private.btp_plan_revisions; hash text; rev integer;
begin
  if not dao_private.btp_plan_valid_work(p_work) or p_expected is null or p_expected<0 then
    raise exception using errcode='22023',message='invalid plan work'; end if;
  doc:=(p_work->>'revisionId')::uuid;doc_id:=(p_work->>'documentId')::uuid;page_no:=(p_work->>'page')::integer;
  select family_id,revision_no into family,doc_no from public.document_revisions
    where id=doc and project_id=p_project and document_id=doc_id;
  if family is null or not dao_private.btp_plan_access(p_project,p_request,family,doc) then
    raise exception using errcode='42501',message='plan access required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_project::text||':'||p_request::text||':'||family::text||':'||page_no::text,0));
  select * into w from dao_private.btp_plan_workspaces where project_id=p_project and request_id=p_request
    and family_id=family and page=page_no for update;
  hash:=encode(sha256(convert_to(p_work::text,'UTF8')),'hex');
  if w.id is not null then
    select * into old from dao_private.btp_plan_revisions where workspace_id=w.id and revision=w.current_revision;
    if not dao_private.btp_plan_access(p_project,p_request,family,old.document_revision_id) then
      raise exception using errcode='42501',message='plan access required'; end if;
    if old.work_hash=hash then return dao_private.btp_plan_read(w.id,null); end if;
    if p_expected<>w.current_revision then raise exception using errcode='40001',message='plan revision changed'; end if;
    -- Linked trace identities cannot disappear or change kind: otherwise a
    -- re-created trace would create a second takeoff for the same quantity.
    if exists(select 1 from dao_private.btp_plan_links l
      where l.workspace_id=w.id and not exists(
        select 1 from jsonb_array_elements(old.work->'traces') a
        join jsonb_array_elements(p_work->'traces') b on b->>'id'=a->>'id' and b->>'kind'=a->>'kind'
        where a->>'id'=l.trace_id)) then
      raise exception using errcode='40001',message='linked plan trace identity must be preserved'; end if;
    select revision_no into old_no from public.document_revisions where id=old.document_revision_id;
    if doc_no<old_no then raise exception using errcode='40001',message='newer plan already in workspace'; end if;
    rev:=w.current_revision+1;
    update dao_private.btp_plan_workspaces set current_revision=rev where id=w.id;
  else
    if p_expected<>0 then raise exception using errcode='40001',message='plan revision changed'; end if;
    rev:=1;
    insert into dao_private.btp_plan_workspaces(project_id,request_id,family_id,page,current_revision,created_by)
      values(p_project,p_request,family,page_no,rev,auth.uid()) returning * into w;
  end if;
  insert into dao_private.btp_plan_revisions(workspace_id,revision,document_revision_id,work,work_hash,actor_id)
    values(w.id,rev,doc,p_work,hash,auth.uid());
  return dao_private.btp_plan_read(w.id,null);
end; $$;

-- Integration is a separate explicit command. A trace/quantity can update
-- only its own previously linked takeoff; the existing engine keeps history,
-- freeze rules and budget validation. Never sum or create a second takeoff.
create function dao_private.btp_plan_integrate(p_workspace uuid,p_revision integer,p_trace text,p_key text,
  p_item uuid,p_expected_takeoff integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w dao_private.btp_plan_workspaces; r dao_private.btp_plan_revisions; l dao_private.btp_plan_links;
  t public.btp_takeoffs; item public.project_work_items; q jsonb; result jsonb; scope text; idem text; trace_name text; label text;
begin
  select * into w from dao_private.btp_plan_workspaces where id=p_workspace for update;
  if w.id is null then raise exception using errcode='42501',message='plan access required'; end if;
  select * into r from dao_private.btp_plan_revisions where workspace_id=w.id and revision=p_revision;
  if r.workspace_id is null or not dao_private.btp_plan_access(w.project_id,w.request_id,w.family_id,r.document_revision_id) then
    raise exception using errcode='42501',message='plan access required'; end if;
  if p_revision is distinct from w.current_revision or exists(
    select 1 from public.document_revisions a join public.document_revisions b on b.family_id=a.family_id
      where a.id=r.document_revision_id and b.revision_no>a.revision_no) then
    raise exception using errcode='40001',message='plan revision changed; review required'; end if;
  -- The existing takeoff is readable by the project owner. Do not copy a
  -- manager's private document measurements into that broader audience.
  if exists(select 1 from public.document_families f join public.projects p on p.id=f.project_id
    where f.id=w.family_id and f.visibility='private' and f.created_by<>p.client_id) then
    raise exception using errcode='42501',message='plan must be shared with project owner before integration'; end if;
  select * into item from public.project_work_items where id=p_item and project_id=w.project_id and request_id=w.request_id;
  if item.id is null or item.status<>'active' or item.work_id is null then
    raise exception using errcode='42501',message='project lot work item required'; end if;
  q:=dao_private.btp_plan_quantity(r.work,p_trace,p_key);
  if q->>'unit' is distinct from item.unit_code then raise exception using errcode='22023',message='plan unit mismatch'; end if;
  select value->>'name' into trace_name from jsonb_array_elements(r.work->'traces') where value->>'id'=p_trace;
  if nullif(btrim(trace_name),'') is null then raise exception using errcode='22023',message='plan trace name required'; end if;
  label:=left(coalesce(nullif(btrim(trace_name),''),'Tracé')||' · '||case p_key
    when 'floor' then 'Sol' when 'walls' then 'Murs intérieurs à enduire ou peindre'
    when 'baseboards' then 'Plinthes' when 'line' then 'Longueur de maçonnerie' else 'Volume de dalle' end,160);
  select * into l from dao_private.btp_plan_links where workspace_id=w.id and trace_id=p_trace and quantity_key=p_key
    order by plan_revision desc limit 1;
  if l.takeoff_id is not null then
    select * into t from public.btp_takeoffs where id=l.takeoff_id for update;
    if t.project_work_item_id<>p_item then raise exception using errcode='40001',message='plan quantity already linked to another work item'; end if;
    if l.plan_revision=p_revision then
      if t.current_revision<>l.takeoff_revision then raise exception using errcode='40001',message='linked takeoff revision changed'; end if;
      return dao_private.btp_plan_read(w.id,null);
    end if;
    if p_expected_takeoff is distinct from l.takeoff_revision or t.current_revision<>l.takeoff_revision then
      raise exception using errcode='40001',message='linked takeoff revision changed'; end if;
  elsif p_expected_takeoff is not null then
    raise exception using errcode='40001',message='linked takeoff revision changed';
  end if;
  scope:='plan-'||left(encode(sha256(convert_to(w.id::text||':'||p_trace||':'||p_key,'UTF8')),'hex'),48);
  idem:='plan-'||encode(sha256(convert_to(w.id::text||':'||p_revision::text||':'||p_trace||':'||p_key,'UTF8')),'hex');
  result:=dao_private.btp_takeoff_enter_quantity_v1(jsonb_strip_nulls(jsonb_build_object(
    'projectId',w.project_id,'workItemId',p_item,'takeoffId',t.id,'expectedRevision',t.current_revision,
    'scopeKey',scope,'label',label,'quantity',q,
    'reference','Métré sur plan · travail '||w.id::text||' v'||p_revision::text)),idem);
  insert into dao_private.btp_plan_links(workspace_id,trace_id,quantity_key,takeoff_id,plan_revision,takeoff_revision)
    values(w.id,p_trace,p_key,(result->>'id')::uuid,p_revision,(result->>'currentRevision')::integer);
  return dao_private.btp_plan_read(w.id,null);
end; $$;

create function public.btp_plan_list_v1(p_project uuid) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.btp_plan_list($1); $$;
create function public.btp_plan_read_v1(p_workspace uuid,p_revision integer default null) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.btp_plan_read($1,$2); $$;
create function public.btp_plan_save_v1(p_project uuid,p_request uuid,p_expected integer,p_work jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select dao_private.btp_plan_save($1,$2,$3,$4); $$;
create function public.btp_plan_integrate_v1(p_workspace uuid,p_revision integer,p_trace text,p_key text,p_item uuid,p_expected_takeoff integer)
returns jsonb language sql security invoker set search_path='' as $$ select dao_private.btp_plan_integrate($1,$2,$3,$4,$5,$6); $$;
revoke all on function dao_private.btp_plan_access(uuid,uuid,uuid,uuid),dao_private.btp_plan_valid_points(jsonb,integer),
  dao_private.btp_plan_valid_work(jsonb),dao_private.btp_plan_quantity(jsonb,text,text),
  dao_private.btp_plan_read(uuid,integer),dao_private.btp_plan_list(uuid),dao_private.btp_plan_save(uuid,uuid,integer,jsonb),
  dao_private.btp_plan_integrate(uuid,integer,text,text,uuid,integer) from public,anon,authenticated;
grant execute on function dao_private.btp_plan_read(uuid,integer),dao_private.btp_plan_list(uuid),
  dao_private.btp_plan_save(uuid,uuid,integer,jsonb),dao_private.btp_plan_integrate(uuid,integer,text,text,uuid,integer)
  to authenticated;
revoke all on function public.btp_plan_list_v1(uuid),public.btp_plan_read_v1(uuid,integer),
  public.btp_plan_save_v1(uuid,uuid,integer,jsonb),public.btp_plan_integrate_v1(uuid,integer,text,text,uuid,integer) from public,anon;
grant execute on function public.btp_plan_list_v1(uuid),public.btp_plan_read_v1(uuid,integer),
  public.btp_plan_save_v1(uuid,uuid,integer,jsonb),public.btp_plan_integrate_v1(uuid,integer,text,text,uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
