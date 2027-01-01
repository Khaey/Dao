-- #1124 / DEV 21. Les offres directes réutilisent les contre-propositions existantes.
-- Une réponse positive de l'Artisan crée une nouvelle version d'offre. Aucun devis,
-- contrat, paiement ou lot n'est attribué par cette réponse.
begin;

alter table dao_private.bid_counter_proposals
  add column direct_terms jsonb,
  add column direct_result_version_id uuid references public.bid_versions(id);

create function dao_private.direct_offer_client_item(p_item uuid) returns public.bid_items
language plpgsql security definer set search_path='' as $$
declare i public.bid_items; v public.bid_versions; b public.bids;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='Compte Client actif requis';
  end if;
  select * into i from public.bid_items where id=p_item;
  if not found or not dao_private.owner(i.project_id) then
    raise exception using errcode='42501',message='Offre inaccessible';
  end if;
  perform 1 from public.project_requests where id=i.request_id for update;
  select * into v from public.bid_versions where id=i.bid_version_id;
  select * into b from public.bids where id=v.bid_id;
  if b.direct_request_id is distinct from i.request_id or v.status<>'submitted'
     or v.validity<>'current' or v.expires_at<=now()
     or dao_private.direct_offer_lot_state(i.request_id,i.contractor_id)<>'eligible' then
    raise exception using errcode='23514',message='Cette version de l’offre ne peut plus être traitée';
  end if;
  return i;
end;
$$;

-- Les événements sont append-only ; l'identité de l'auteur vient du JWT.
create function dao_private.direct_offer_event(p_item public.bid_items,p_action text,p_recipient uuid,
  p_workspace text,p_details jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare event_id uuid;
begin
  insert into public.audit_events(actor_id,action,entity_type,entity_id,metadata)
  values(auth.uid(),p_action,'bid_item',p_item.id,
    coalesce(p_details,'{}'::jsonb)||jsonb_build_object('project_id',p_item.project_id,'recipient_id',p_recipient))
  returning id into event_id;
  perform dao_private.emit_internal_notification(p_recipient,'direct_offer_negotiation',
    'direct_offer_negotiation:'||event_id::text,
    jsonb_build_object('project_id',p_item.project_id,'bid_item_id',p_item.id,'event_id',event_id,'workspace',p_workspace));
  return event_id;
end;
$$;

create function dao_private.propose_direct_offer_counter_v1(p_item uuid,p_price bigint,p_days integer,
  p_inclusions text,p_exclusions text,p_message text,p_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare i public.bid_items; recipient uuid; result jsonb; c dao_private.bid_counter_proposals;
  terms jsonb; event_id uuid; existing_id uuid;
begin
  if p_days is null or p_days not between 1 and 3650 or nullif(btrim(coalesce(p_inclusions,'')),'') is null
     or length(p_inclusions)>4000 or length(coalesce(p_exclusions,''))>4000 then
    raise exception using errcode='22023',message='Délai ou prestations invalides';
  end if;
  i:=dao_private.direct_offer_client_item(p_item);
  perform dao_private.require_setting('bids.counter_proposals',auth.uid(),'client',i.project_id);
  if exists(select 1 from public.audit_events where entity_type='bid_item' and entity_id=i.id
      and action in ('direct_offer_revision_requested','direct_offer_declined')) then
    raise exception using errcode='23514',message='Une nouvelle version de l’offre est nécessaire';
  end if;
  terms:=jsonb_build_object('duration_days',p_days,'inclusions',btrim(p_inclusions),
    'exclusions',nullif(btrim(coalesce(p_exclusions,'')),''));
  select id into existing_id from dao_private.bid_counter_proposals where client_id=auth.uid() and request_key=p_key;
  result:=public.propose_bid_counter(p_item,p_price,p_message,p_key);
  select * into c from dao_private.bid_counter_proposals where id=(result->>'id')::uuid for update;
  if c.direct_terms is null and existing_id is not null then
    raise exception using errcode='23505',message='Clé déjà utilisée pour une autre proposition';
  end if;
  if c.direct_terms is not null then
    if c.direct_terms is distinct from terms or c.client_note is distinct from nullif(btrim(coalesce(p_message,'')),'') then
      raise exception using errcode='23505',message='Clé déjà utilisée avec d’autres conditions';
    end if;
    return result;
  end if;
  update dao_private.bid_counter_proposals set direct_terms=terms where id=c.id;
  select user_id into recipient from public.contractor_profiles where id=i.contractor_id;
  event_id:=dao_private.direct_offer_event(i,'direct_offer_counter_proposed',recipient,'contractor',
    jsonb_build_object('counter_id',c.id));
  return result||jsonb_build_object('event_id',event_id);
end;
$$;

create function dao_private.record_direct_offer_feedback_v1(p_item uuid,p_kind text,p_note text,p_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.bid_items; recipient uuid; event_id uuid; receipt public.command_receipts;
  fingerprint text; command_key text:='direct-feedback-'||p_key::text; result jsonb;
begin
  if p_key is null or p_kind is null or p_kind not in ('revision_requested','declined')
     or length(coalesce(p_note,''))>2000 or (p_kind='revision_requested' and nullif(btrim(coalesce(p_note,'')),'') is null) then
    raise exception using errcode='22023',message='Réponse invalide';
  end if;
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='Compte Client actif requis';
  end if;
  fingerprint:=md5(concat_ws('|',p_item::text,p_kind,btrim(coalesce(p_note,''))));
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||command_key,0));
  select * into receipt from public.command_receipts where actor_id=auth.uid() and idempotency_key=command_key;
  if found then
    if receipt.command<>'direct_offer_feedback' or receipt.result->>'fingerprint' is distinct from fingerprint then
      raise exception using errcode='23505',message='Clé déjà utilisée';
    end if;
    return receipt.result;
  end if;
  i:=dao_private.direct_offer_client_item(p_item);
  if exists(select 1 from dao_private.bid_counter_proposals where bid_item_id=i.id and direct_terms is not null and status='pending')
     or exists(select 1 from public.audit_events where entity_type='bid_item' and entity_id=i.id
       and action in ('direct_offer_revision_requested','direct_offer_declined')) then
    raise exception using errcode='23514',message='Cette version a déjà reçu une réponse';
  end if;
  select user_id into recipient from public.contractor_profiles where id=i.contractor_id;
  event_id:=dao_private.direct_offer_event(i,'direct_offer_'||p_kind,recipient,'contractor',
    jsonb_build_object('note',nullif(btrim(coalesce(p_note,'')),'')));
  result:=jsonb_build_object('event_id',event_id,'status',p_kind,'fingerprint',fingerprint);
  insert into public.command_receipts(actor_id,idempotency_key,command,result)
    values(auth.uid(),command_key,'direct_offer_feedback',result);
  return result;
end;
$$;

-- Une contre-proposition directe doit être enrichie par la commande structurée
-- avant la fin de la transaction. L'ancienne commande seule ne peut la contourner.
create function dao_private.direct_offer_counter_terms_required() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.bid_items i join public.bid_versions v on v.id=i.bid_version_id
      join public.bids b on b.id=v.bid_id where i.id=new.bid_item_id and b.direct_request_id=i.request_id)
    and exists(select 1 from dao_private.bid_counter_proposals c where c.id=new.id and c.direct_terms is null) then
    raise exception using errcode='23514',message='Conditions de négociation directe requises';
  end if;
  return null;
end;
$$;
create constraint trigger direct_offer_counter_terms_required after insert on dao_private.bid_counter_proposals
deferrable initially deferred for each row execute function dao_private.direct_offer_counter_terms_required();

-- La réponse existante respond_bid_counter reste l'unique commande de réponse.
-- Une acceptation des conditions crée une nouvelle offre immuable dans la même
-- transaction. L'ancienne version devient obsolète par submit_direct_offer_v1.
create function dao_private.direct_offer_counter_response() returns trigger
language plpgsql security definer set search_path='' as $$
declare i public.bid_items; result jsonb;
begin
  if old.direct_terms is null or old.status<>'pending' or new.status=old.status then return new; end if;
  select * into i from public.bid_items where id=old.bid_item_id;
  if new.status='accepted' then
    result:=public.submit_direct_offer_v1('direct-counter-'||old.id::text,i.request_id,old.amount_millimes,
      (old.direct_terms->>'duration_days')::integer,old.direct_terms->>'inclusions',old.direct_terms->>'exclusions');
    new.direct_result_version_id:=(result->>'bid_version_id')::uuid;
  end if;
  return new;
end;
$$;
create trigger direct_offer_counter_response before update on dao_private.bid_counter_proposals
for each row execute function dao_private.direct_offer_counter_response();

create function dao_private.direct_offer_counter_answered() returns trigger
language plpgsql security definer set search_path='' as $$
declare i public.bid_items;
begin
  if old.direct_terms is null or old.status<>'pending' or new.status not in ('accepted','declined') then return null; end if;
  select * into i from public.bid_items where id=old.bid_item_id;
  perform dao_private.direct_offer_event(i,'direct_offer_counter_answered',old.client_id,'client',
    jsonb_build_object('counter_id',old.id,'status',new.status,'version_id',new.direct_result_version_id));
  return null;
end;
$$;
create trigger direct_offer_counter_answered after update on dao_private.bid_counter_proposals
for each row execute function dao_private.direct_offer_counter_answered();

-- Les commandes d'attribution historiques ne doivent jamais accepter une version
-- refusée, en révision ou en négociation. La garde s'applique aussi hors interface.
create function dao_private.direct_offer_negotiation_award_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.bid_items i join public.bid_versions v on v.id=i.bid_version_id
      join public.bids b on b.id=v.bid_id where i.id=new.bid_item_id and b.direct_request_id=i.request_id)
    and (exists(select 1 from public.audit_events e where e.entity_type='bid_item' and e.entity_id=new.bid_item_id
      and e.action in ('direct_offer_revision_requested','direct_offer_declined'))
      or exists(select 1 from dao_private.bid_counter_proposals c where c.bid_item_id=new.bid_item_id
        and c.direct_terms is not null and c.status in ('pending','accepted'))) then
    raise exception using errcode='23514',message='Une nouvelle version de l’offre est nécessaire';
  end if;
  return new;
end;
$$;
create trigger direct_offer_negotiation_award_guard before insert on public.award_items
for each row execute function dao_private.direct_offer_negotiation_award_guard();

-- Lecture limitée aux mêmes acteurs que direct_offers_v1, avec les versions
-- retirées/remplacées, les réponses et leurs auteurs. Aucun brouillon n'est exposé.
create function dao_private.direct_offer_negotiation_v1(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare base jsonb; offers jsonb; history jsonb; role_name text; actor uuid:=auth.uid();
  setting_ok boolean:=false;
begin
  base:=dao_private.direct_offers_v1(p_project);
  role_name:=base->>'viewer_role';
  -- Le personnel conserve la lecture historique déjà autorisée des offres,
  -- sans accès supplémentaire aux notes privées de négociation.
  if role_name='staff' then return base||jsonb_build_object('history','[]'::jsonb); end if;
  if role_name='client' then
    setting_ok:=dao_private.resolve_setting('bids.counter_proposals',actor,'client',p_project)->>'state'='available';
  end if;
  select coalesce(jsonb_agg(o||jsonb_build_object(
    'status',case when o->>'status'='submitted' and (o->>'expires_at')::timestamptz<=now() then 'expired' else o->>'status' end,
    'blocked',case
      when exists(select 1 from public.audit_events e where e.entity_type='bid_item' and e.entity_id=(o->>'bid_item_id')::uuid
        and e.action in ('direct_offer_revision_requested','direct_offer_declined')) then 'response'
      when exists(select 1 from dao_private.bid_counter_proposals c where c.bid_item_id=(o->>'bid_item_id')::uuid
        and c.direct_terms is not null and c.status='pending') then 'pending'
      else null end,
    'can_counter',role_name='client' and setting_ok and (o->>'can_accept')::boolean
      and exists(select 1 from public.bid_items i join public.contractor_profiles cp on cp.id=i.contractor_id
        where i.id=(o->>'bid_item_id')::uuid and cp.allow_counter_offers and cp.verification_status='verified'
          and dao_private.resolve_setting('bids.counter_proposals',cp.user_id,'contractor',p_project)->>'state'='available')
      and not exists(select 1 from public.audit_events e where e.entity_type='bid_item' and e.entity_id=(o->>'bid_item_id')::uuid
        and e.action in ('direct_offer_revision_requested','direct_offer_declined'))
      and not exists(select 1 from dao_private.bid_counter_proposals c where c.bid_item_id=(o->>'bid_item_id')::uuid
        and c.direct_terms is not null and c.status='pending'),
    'can_accept',(o->>'can_accept')::boolean
      and not exists(select 1 from public.audit_events e where e.entity_type='bid_item' and e.entity_id=(o->>'bid_item_id')::uuid
        and e.action in ('direct_offer_revision_requested','direct_offer_declined'))
      and not exists(select 1 from dao_private.bid_counter_proposals c where c.bid_item_id=(o->>'bid_item_id')::uuid
        and c.direct_terms is not null and c.status in ('pending','accepted'))
  )), '[]'::jsonb) into offers from jsonb_array_elements(base->'offers') o;

  select coalesce(jsonb_agg(jsonb_build_object('bid_item_id',i.id,'bid_version_id',v.id,'request_id',i.request_id,
    'can_respond',role_name='contractor' and v.status='submitted' and v.validity='current'
      and v.expires_at>now() and dao_private.direct_offer_lot_state(i.request_id,i.contractor_id)='eligible',
    'version_no',v.version_no,'status',case when v.status='submitted' and v.expires_at<=now() then 'expired' else v.status end,
    'submitted_at',v.submitted_at,
    'lot_title',rv.title,'contractor_name',cp.business_name,'price_millimes',i.price_millimes,
    'duration_days',i.duration_days,'inclusions',i.inclusions,'exclusions',i.exclusions,
    'counters',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'status',c.status,'amount_millimes',c.amount_millimes,
      'terms',c.direct_terms,'note',c.client_note,'created_at',c.created_at,'responded_at',c.responded_at,
      'result_version_id',c.direct_result_version_id,'author_id',c.client_id,'author_name',(select display_name from public.profiles where user_id=c.client_id),
      'respondent_id',c.contractor_user_id) order by c.created_at,c.id)
      from dao_private.bid_counter_proposals c where c.bid_item_id=i.id and c.direct_terms is not null),'[]'::jsonb),
    'feedback',coalesce((select jsonb_agg(jsonb_build_object('action',e.action,'note',e.metadata->>'note',
      'created_at',e.created_at,'author_id',e.actor_id,
      'author_name',(select display_name from public.profiles where user_id=e.actor_id),
      'author_role',case when e.actor_id=cp.user_id then 'contractor' else 'client' end) order by e.created_at,e.id) from public.audit_events e
      where e.entity_type='bid_item' and e.entity_id=i.id and e.action in
        ('direct_offer_revision_requested','direct_offer_declined')),'[]'::jsonb)
  ) order by v.submitted_at desc,v.version_no desc), '[]'::jsonb) into history
  from public.bids b join public.bid_versions v on v.bid_id=b.id
  join public.bid_items i on i.bid_version_id=v.id join public.contractor_profiles cp on cp.id=b.contractor_id
  join public.project_request_versions rv on rv.id=i.request_version_id
  where b.project_id=p_project and b.direct_request_id=i.request_id and v.submitted_at is not null
    and (role_name<>'contractor' or cp.user_id=actor);
  return base||jsonb_build_object('offers',offers,'history',history);
end;
$$;

create function public.propose_direct_offer_counter_v1(p_item uuid,p_price bigint,p_days integer,
  p_inclusions text,p_exclusions text,p_message text,p_key uuid) returns jsonb
language sql security invoker set search_path='' as $$
  select dao_private.propose_direct_offer_counter_v1($1,$2,$3,$4,$5,$6,$7);
$$;
create function public.record_direct_offer_feedback_v1(p_item uuid,p_kind text,p_note text,p_key uuid) returns jsonb
language sql security invoker set search_path='' as $$
  select dao_private.record_direct_offer_feedback_v1($1,$2,$3,$4);
$$;
create function public.direct_offer_negotiation_v1(p_project uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select dao_private.direct_offer_negotiation_v1($1);
$$;

-- La liste Artisan existante affiche toutes les conditions avant de répondre.
create or replace function public.my_artisan_counter_proposals() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null or not dao_private.account_active(auth.uid()) then
    raise exception using errcode='42501',message='Compte actif requis';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',c.id,'project_title',coalesce(pub.safe_title,pv.title,'Chantier'),
    'project_id',c.project_id,'lot_title',coalesce(rv.title,'Lot'),
    'original_amount',i.price_millimes,'amount_millimes',c.amount_millimes,
    'status',c.status,'client_note',c.client_note,'created_at',c.created_at,'direct_terms',c.direct_terms
  ) order by c.created_at desc,c.id), '[]'::jsonb) into result
  from dao_private.bid_counter_proposals c join public.bid_items i on i.id=c.bid_item_id
  join public.bid_versions v on v.id=i.bid_version_id
  left join public.publications pub on pub.id=v.publication_id
  left join public.project_request_versions rv on rv.id=i.request_version_id
  left join lateral (select title from public.project_versions where project_id=c.project_id
    and status<>'draft' order by version_no desc limit 1) pv on true
  where c.contractor_user_id=auth.uid();
  return result;
end;
$$;

-- Ajouter le type de notification à la règle existante sans élargir les autres cas.
do $$
declare d text; anchor text:='  if n.kind=''bid_result'' then';
begin
  d:=pg_get_functiondef('dao_private.notification_visible(public.notifications)'::regprocedure);
  if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1 then
    raise exception 'notification_visible: ancre bid_result inattendue';
  end if;
  d:=replace(d,anchor,$insert$
  if n.kind='direct_offer_negotiation' then
    return exists(select 1 from public.audit_events e join public.bid_items i on i.id=e.entity_id
      join public.bid_versions v on v.id=i.bid_version_id join public.bids b on b.id=v.bid_id
      join public.contractor_profiles cp on cp.id=i.contractor_id
      where e.id=dao_private.notification_uuid(n.payload->>'event_id') and e.entity_type='bid_item'
        and e.action in ('direct_offer_counter_proposed','direct_offer_counter_answered',
          'direct_offer_revision_requested','direct_offer_declined')
        and e.metadata->>'recipient_id'=auth.uid()::text and i.id=dao_private.notification_uuid(n.payload->>'bid_item_id')
        and b.project_id=pid and b.direct_request_id=i.request_id
        and ((workspace='client' and dao_private.owner(pid)) or (workspace='contractor' and cp.user_id=auth.uid())));
  end if;
$insert$||anchor);
  execute d;
end;
$$;

revoke all on function dao_private.direct_offer_client_item(uuid),
  dao_private.direct_offer_event(public.bid_items,text,uuid,text,jsonb),
  dao_private.propose_direct_offer_counter_v1(uuid,bigint,integer,text,text,text,uuid),
  dao_private.record_direct_offer_feedback_v1(uuid,text,text,uuid),dao_private.direct_offer_negotiation_v1(uuid),
  dao_private.direct_offer_counter_response(),dao_private.direct_offer_counter_answered(),
  dao_private.direct_offer_counter_terms_required(),
  dao_private.direct_offer_negotiation_award_guard() from public,anon,authenticated;
grant execute on function dao_private.propose_direct_offer_counter_v1(uuid,bigint,integer,text,text,text,uuid),
  dao_private.record_direct_offer_feedback_v1(uuid,text,text,uuid),dao_private.direct_offer_negotiation_v1(uuid) to authenticated;
revoke all on function public.propose_direct_offer_counter_v1(uuid,bigint,integer,text,text,text,uuid),
  public.record_direct_offer_feedback_v1(uuid,text,text,uuid),public.direct_offer_negotiation_v1(uuid) from public,anon,authenticated;
grant execute on function public.propose_direct_offer_counter_v1(uuid,bigint,integer,text,text,text,uuid),
  public.record_direct_offer_feedback_v1(uuid,text,text,uuid),public.direct_offer_negotiation_v1(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
