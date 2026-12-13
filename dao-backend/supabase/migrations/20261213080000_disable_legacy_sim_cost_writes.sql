-- #629 T10 (additive) : old simulator rate costs are historical only.
-- This does not touch stored rates, revisions, PDFs or verified durations.
begin;
create or replace function public.btp_sim_admin_v1(p_action text,p_input jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); v_rate public.btp_sim_rates; v_source public.btp_sim_sources; v_new integer; v_min bigint; v_max bigint;
  v_note text; v_locator text; v_source_id uuid; v_lots text[]; v_works text[];
begin
  if actor is null or not dao_private.admin() then raise exception using errcode='42501',message='admin required'; end if;
  if p_action not in ('list','register_source','record','verify','reject','retire') then raise exception using errcode='22023',message='unknown action'; end if;
  if p_input is null or jsonb_typeof(p_input)<>'object' then raise exception using errcode='22023',message='invalid payload'; end if;
  v_note:=nullif(btrim(coalesce(p_input->>'note','')),'');
  if v_note is not null and length(v_note)>1000 then raise exception using errcode='22023',message='note too long'; end if;

  if p_action='list' then
    return jsonb_build_object(
      'rates',(select coalesce(jsonb_agg(dao_private.btp_sim_rate_json(r,r.current_revision)||jsonb_build_object('status',r.status,'verifiedRevision',r.verified_revision,
        'verifiedValue',case when r.verified_revision is not null and r.verified_revision<>r.current_revision then dao_private.btp_sim_rate_json(r,r.verified_revision) end,
        'events',(select coalesce(jsonb_agg(jsonb_build_object('type',e.event_type,'revision',e.revision,'note',e.note,'at',e.created_at,
          'actor',(select p.display_name from public.profiles p where p.user_id=e.actor_id)) order by e.created_at),'[]'::jsonb) from public.btp_sim_rate_events e where e.rate_id=r.id))
        order by r.measure,r.project_kind,r.position,r.code),'[]'::jsonb) from public.btp_sim_rates r),
      'sources',(select coalesce(jsonb_agg(dao_private.btp_sim_source_json(s) order by s.code),'[]'::jsonb) from public.btp_sim_sources s));
  end if;

  if p_action='register_source' then
    if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('code','title','publisher','kind','uri','publishedOn','note')) then
      raise exception using errcode='22023',message='unexpected source field'; end if;
    insert into public.btp_sim_sources(code,title,publisher,source_kind,uri,published_on,accessed_on,note,created_by)
    values (p_input->>'code',btrim(p_input->>'title'),btrim(p_input->>'publisher'),p_input->>'kind',nullif(p_input->>'uri',''),
      nullif(p_input->>'publishedOn','')::date,current_date,coalesce(v_note,''),actor) returning * into v_source;
    return jsonb_build_object('source',dao_private.btp_sim_source_json(v_source));
  end if;

  if p_action='record' then
    -- T10: price amounts are edited ONLY through canonical btp_price_items.
    -- Legacy simulator rates remain immutable historical data.
    if nullif(p_input->>'rateId','') is not null then
      select * into v_rate from public.btp_sim_rates
        where id=(p_input->>'rateId')::uuid for update;
      if not found then raise exception using errcode='P0002',message='rate not found'; end if;
      if v_rate.measure<>'duration' then
        raise exception using errcode='22023',message='legacy simulator cost writer disabled'; end if;
    elsif p_input->>'measure' is distinct from 'duration' then
      raise exception using errcode='22023',message='legacy simulator cost writer disabled'; end if;
    if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('rateId','expectedRevision','code','measure','projectKind','scope','variant','basis',
      'label','lotCodes','workCodes','position','min','max','sourceId','sourceLocator','note')) then
      raise exception using errcode='22023',message='unexpected rate field'; end if;
    if jsonb_typeof(p_input->'min')<>'number' or jsonb_typeof(p_input->'max')<>'number' then raise exception using errcode='22023',message='integer values expected'; end if;
    v_min:=(p_input->>'min')::bigint; v_max:=(p_input->>'max')::bigint;
    if (p_input->>'min')::numeric<>v_min or (p_input->>'max')::numeric<>v_max then raise exception using errcode='22023',message='integer values expected'; end if;
    v_locator:=btrim(coalesce(p_input->>'sourceLocator',''));
    if coalesce(p_input->>'sourceId','') !~ '^[0-9a-fA-F-]{36}$' then raise exception using errcode='22023',message='source required'; end if;
    v_source_id:=(p_input->>'sourceId')::uuid;
    if not exists(select 1 from public.btp_sim_sources where id=v_source_id) then raise exception using errcode='22023',message='unknown source'; end if;
    if nullif(p_input->>'rateId','') is not null then
      select * into v_rate from public.btp_sim_rates where id=(p_input->>'rateId')::uuid for update;
      if not found then raise exception using errcode='P0002',message='rate not found'; end if;
      if v_rate.status='retired' then raise exception using errcode='22023',message='retired rate'; end if;
      if (p_input->>'expectedRevision')::integer is distinct from v_rate.current_revision then raise exception using errcode='40001',message='stale rate revision'; end if;
      v_new:=v_rate.current_revision+1;
      insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,source_id,source_locator,note,created_by)
        values (v_rate.id,v_new,v_min,v_max,v_source_id,v_locator,coalesce(v_note,''),actor);
      -- une révision n'est jamais servie tant qu'elle n'est pas vérifiée
      update public.btp_sim_rates set current_revision=v_new,status='pending',verified_revision=null,
        verified_at=null,verified_by=null,updated_at=now() where id=v_rate.id returning * into v_rate;
      insert into public.btp_sim_rate_events(rate_id,revision,event_type,actor_id,note) values (v_rate.id,v_new,'revised',actor,v_note);
    else
      select coalesce(array_agg(distinct btrim(x) order by btrim(x)),'{}') into v_lots from jsonb_array_elements_text(coalesce(p_input->'lotCodes','[]'::jsonb)) x;
      select coalesce(array_agg(distinct btrim(x) order by btrim(x)),'{}') into v_works from jsonb_array_elements_text(coalesce(p_input->'workCodes','[]'::jsonb)) x;
      insert into public.btp_sim_rates(code,measure,project_kind,scope,variant,basis,label_fr,lot_codes,work_codes,position,status,current_revision)
        values (p_input->>'code',p_input->>'measure',p_input->>'projectKind',p_input->>'scope',coalesce(nullif(p_input->>'variant',''),'all'),p_input->>'basis',
          btrim(p_input->>'label'),v_lots,v_works,coalesce((p_input->>'position')::integer,0),'pending',1) returning * into v_rate;
      insert into public.btp_sim_rate_revisions(rate_id,revision,value_min,value_max,source_id,source_locator,note,created_by)
        values (v_rate.id,1,v_min,v_max,v_source_id,v_locator,coalesce(v_note,''),actor);
      insert into public.btp_sim_rate_events(rate_id,revision,event_type,actor_id,note) values (v_rate.id,1,'recorded',actor,v_note);
    end if;
    return jsonb_build_object('rate',dao_private.btp_sim_rate_json(v_rate,v_rate.current_revision)||jsonb_build_object('status',v_rate.status));
  end if;

  -- verify / reject / retire
  if exists(select 1 from jsonb_object_keys(p_input) k where k not in ('rateId','expectedRevision','note')) then
    raise exception using errcode='22023',message='unexpected field'; end if;
  select * into v_rate from public.btp_sim_rates where id=(p_input->>'rateId')::uuid for update;
  if not found then raise exception using errcode='P0002',message='rate not found'; end if;
  if (p_input->>'expectedRevision')::integer is distinct from v_rate.current_revision then raise exception using errcode='40001',message='stale rate revision'; end if;
  if v_rate.measure<>'duration' then
    raise exception using errcode='22023',message='legacy simulator cost writer disabled';
  end if;
  if p_action='verify' then
    if v_rate.status<>'pending' then raise exception using errcode='22023',message='only a pending value can be verified'; end if;
    update public.btp_sim_rates set status='verified',verified_revision=current_revision,verified_by=actor,verified_at=now(),updated_at=now() where id=v_rate.id returning * into v_rate;
  elsif p_action='reject' then
    if v_rate.status<>'pending' then raise exception using errcode='22023',message='only a pending value can be rejected'; end if;
    if v_note is null then raise exception using errcode='22023',message='a reason is required'; end if;
    update public.btp_sim_rates set status='rejected',updated_at=now() where id=v_rate.id returning * into v_rate;
  else
    if v_rate.status='retired' then raise exception using errcode='22023',message='already retired'; end if;
    update public.btp_sim_rates set status='retired',verified_revision=null,verified_at=null,verified_by=null,updated_at=now() where id=v_rate.id returning * into v_rate;
  end if;
  insert into public.btp_sim_rate_events(rate_id,revision,event_type,actor_id,note)
    values (v_rate.id,v_rate.current_revision,case p_action when 'verify' then 'verified' when 'reject' then 'rejected' else 'retired' end,actor,v_note);
  return jsonb_build_object('rate',dao_private.btp_sim_rate_json(v_rate,v_rate.current_revision)||jsonb_build_object('status',v_rate.status));
end; $$;
commit;
