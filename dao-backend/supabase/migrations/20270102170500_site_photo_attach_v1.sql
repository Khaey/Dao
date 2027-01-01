begin;

-- Ajout tardif de photos à une déclaration/intervention existante, sans modifier l'événement ni son avancement.
create table dao_private.site_photo_attach_requests (
  actor_id uuid not null references auth.users,
  idempotency_key text not null,
  event_id uuid not null references public.site_log_events(id),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key(actor_id,idempotency_key),
  check(length(idempotency_key) between 8 and 100)
);
revoke all on dao_private.site_photo_attach_requests from public,anon,authenticated;

create function dao_private.site_photo_attach_v1(p_event_id uuid,p_document_ids uuid[],p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  event public.site_log_events;
  payload jsonb;
  prior dao_private.site_photo_attach_requests;
  expected integer;
  authorized integer;
begin
  if actor is null or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100
     or coalesce(cardinality(p_document_ids),0) not between 1 and 10 then
    raise exception using errcode='22023',message='invalid photo attachment';
  end if;
  select count(distinct x) into expected from unnest(p_document_ids) x;
  if expected<>cardinality(p_document_ids) then
    raise exception using errcode='22023',message='duplicate photo attachment';
  end if;
  payload:=jsonb_build_object('event_id',p_event_id,'document_ids',to_jsonb(p_document_ids));
  perform pg_advisory_xact_lock(hashtextextended(actor::text||':site-photo-attach:'||p_idempotency_key,0));
  select * into prior from dao_private.site_photo_attach_requests where actor_id=actor and idempotency_key=p_idempotency_key;
  if found then
    if prior.event_id<>p_event_id or prior.payload<>payload then
      raise exception using errcode='22023',message='idempotency key reused with different attachment';
    end if;
    return jsonb_build_object('eventId',prior.event_id,'attached',expected);
  end if;

  select * into event from public.site_log_events where id=p_event_id for update;
  if not found or event.event_kind not in ('progress','intervention')
     or not dao_private.site_contractor_award_item(event.award_item_id) then
    raise exception using errcode='42501',message='active awarded contractor required';
  end if;
  select count(distinct u.document_id) into authorized
  from dao_private.site_photo_uploads u
  join public.documents d on d.id=u.document_id
  where u.document_id=any(p_document_ids) and u.actor_id=actor
    and u.award_item_id=event.award_item_id and d.project_id=event.project_id and d.status='approved';
  if authorized<>expected then
    raise exception using errcode='42501',message='photo is not authorized for this event';
  end if;

  insert into public.site_log_evidence(event_id,project_id,document_id,actor_id)
  select event.id,event.project_id,x,actor from unnest(p_document_ids) x
  on conflict(event_id,document_id) do nothing;
  insert into public.document_grants(document_id,user_id)
  select x,p.client_id from unnest(p_document_ids) x
  join public.projects p on p.id=event.project_id
  on conflict do nothing;
  insert into dao_private.site_photo_attach_requests(actor_id,idempotency_key,event_id,payload)
  values(actor,p_idempotency_key,event.id,payload);
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
  values(actor,'site_photo_evidence_attached','project',event.project_id,
    jsonb_build_object('event_id',event.id,'award_item_id',event.award_item_id,'photos',expected));
  perform dao_private.emit_internal_notification((select client_id from public.projects where id=event.project_id),
    'site_photo','site_photo_attach:'||p_idempotency_key,
    jsonb_build_object('project_id',event.project_id,'event_id',event.id,'workspace','client','photos',expected,'attachment',true));
  return jsonb_build_object('eventId',event.id,'attached',expected);
end; $$;

create function public.site_photo_attach_v1(p_event_id uuid,p_document_ids uuid[],p_idempotency_key text) returns jsonb
language plpgsql security definer set search_path='' as $
begin
  return dao_private.site_photo_attach_v1(p_event_id,p_document_ids,p_idempotency_key);
end;
$;

revoke all on function dao_private.site_photo_attach_v1(uuid,uuid[],text),
  public.site_photo_attach_v1(uuid,uuid[],text) from public,anon,authenticated;
grant execute on function public.site_photo_attach_v1(uuid,uuid[],text) to authenticated;

notify pgrst,'reload schema';
commit;
