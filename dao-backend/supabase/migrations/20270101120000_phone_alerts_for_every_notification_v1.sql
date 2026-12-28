-- Alertes sur le téléphone pour chaque notification D.A.O. (#1027) : le moteur Web Push de #926 ne servait qu'aux photos du carnet.
-- Une notification créée pour un compte qui a activé les alertes entre dans une file ; le serveur la vide et envoie. Aucun e-mail n'est modifié.
begin;

-- 1. File d'attente privée, remplie seulement pour un compte qui a au moins un téléphone abonné.
create table dao_private.push_queue (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid not null references auth.users on delete cascade,
  notification_id uuid references public.notifications on delete cascade,
  support_message_id uuid references public.support_messages on delete cascade,
  check (num_nonnulls(notification_id,support_message_id)=1)
);
create index push_queue_order_idx on dao_private.push_queue(created_at,id);
create index push_queue_notification_idx on dao_private.push_queue(notification_id) where notification_id is not null;
create index push_queue_support_idx on dao_private.push_queue(support_message_id) where support_message_id is not null;
revoke all on dao_private.push_queue from public,anon,authenticated;

create function dao_private.push_queue_notification() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.user_id is distinct from auth.uid() and exists(select 1 from dao_private.push_subscriptions s where s.user_id=new.user_id) then
    insert into dao_private.push_queue(user_id,notification_id) values(new.user_id,new.id);
  end if;
  return null;
end; $$;
create trigger push_queue_notification after insert on public.notifications
for each row execute function dao_private.push_queue_notification();

-- L'assistance a son propre compteur dans la cloche : mêmes destinataires que ce compteur (my_support_summary).
create function dao_private.push_queue_support() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into dao_private.push_queue(user_id,support_message_id)
  select distinct s.user_id,new.id from dao_private.push_subscriptions s join public.support_tickets t on t.id=new.ticket_id
  where s.user_id is distinct from new.author_id and case when new.author_role='requester'
    then exists(select 1 from public.user_roles r where r.user_id=s.user_id and (r.role='dao_admin' or r.role='dao_reviewer' and coalesce(t.assignee_id,s.user_id)=s.user_id))
    else s.user_id=t.requester_id end;
  return null;
end; $$;
create trigger push_queue_support after insert on public.support_messages
for each row execute function dao_private.push_queue_support();

-- 2. Offre reçue : le Client n'en était prévenu que par e-mail. Elle entre dans la cloche, donc sur le téléphone.
create or replace function dao_private.notify_client_on_bid_submission()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_title text;
begin
  if new.status='submitted' and old.status is distinct from 'submitted' then
    select p.safe_title into v_title from public.publications p where p.id=new.publication_id;
    perform dao_private.queue_project_notice('bid_submitted:'||new.id::text,new.project_id,'bid_submitted',
      jsonb_build_object('title',coalesce(v_title,'Chantier'),'publication_id',new.publication_id::text));
    perform dao_private.emit_internal_notification((select client_id from public.projects where id=new.project_id),'bid_received','bid_received:'||new.id,
      jsonb_build_object('project_id',new.project_id,'publication_id',new.publication_id,'bid_version_id',new.id,'workspace','client'));
  end if;
  return new;
end; $$;

do $$
declare d text; a text;
begin
  d := pg_get_functiondef('dao_private.notification_visible(public.notifications)'::regprocedure);
  a := $a$  if n.payload->>'workspace' is distinct from workspace then return false; end if;$a$;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'notification_visible: anchor count changed'; end if;
  execute replace(d, a, a || $b$
  if n.kind='bid_received' then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.bid_versions v where v.id=dao_private.notification_uuid(n.payload->>'bid_version_id') and v.project_id=pid and v.status<>'withdrawn'); end if;$b$);
end $$;

-- 3. Objet ouvert par une notification : une seule règle pour la cloche et pour l'alerte.
create function dao_private.notification_target(p_kind text,p_payload jsonb) returns uuid
language sql immutable set search_path='' as $$
  select dao_private.notification_uuid(p_payload->>case
    when p_kind='project_message' then 'conversation_id'
    when p_kind in ('rfi_question','rfi_clarification') then 'question_id'
    when p_kind in ('invitation_received','invitation_expiring') then 'invitation_id'
    when p_kind='insurance_expiring' then 'file_id'
    when p_kind like 'subscription\_%' then 'subscription_ref'
    when p_kind='bid_received' then 'publication_id'
    else 'project_id' end);
$$;
create function dao_private.notification_source(p_kind text,p_payload jsonb) returns uuid
language sql immutable set search_path='' as $$
  select dao_private.notification_uuid(p_payload->>case
    when p_kind like 'engineering\_mandate\_%' then 'mandate_id'
    when p_kind like 'engineering\_study\_%' then 'study_id'
    when p_kind like 'engineering\_question\_%' then 'question_id'
    when p_kind like 'engineering\_inspection\_%' or p_kind='engineering_report_available' then 'inspection_id'
    when p_kind like 'material\_choice\_%' then 'choice_id'
    when p_kind like 'site\_photo%' then 'event_id'
    when p_kind='decision_expected' then 'decision_id' end);
$$;

create or replace function dao_private.my_notifications_s2(p_limit integer default 20,p_before timestamptz default null,
  p_before_id uuid default null,p_unread boolean default false,p_action boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; current_workspace text;
begin
  current_workspace:=dao_private.notification_workspace();
  if p_limit is null or p_limit<1 or p_limit>50 or p_unread is null or p_action is null
     or (p_before is null)<>(p_before_id is null) then
    raise exception using errcode='22023',message='Pagination invalide';
  end if;
  with visible as materialized (
    select n.* from public.notifications n where n.user_id=auth.uid() and dao_private.notification_visible(n)
  ), page as (
    select n.id,n.created_at,n.kind,n.read_at,n.kind='invitation_expiring' action_required,
      case when n.kind='invitation_expiring' then
        (select i.expires_at from public.project_invitations i where i.id=dao_private.notification_uuid(n.payload->>'invitation_id'))
        else null end expires_at,
      dao_private.notification_target(n.kind,n.payload) target_id,dao_private.notification_source(n.kind,n.payload) source_id
    from visible n where (not p_unread or n.read_at is null)
      and (not p_action or n.kind='invitation_expiring')
      and (p_before is null or (n.created_at,n.id)<(p_before,p_before_id))
    order by n.created_at desc,n.id desc limit p_limit+1
  ), bounded as (select * from page order by created_at desc,id desc limit p_limit)
  select jsonb_build_object('workspace',current_workspace,
    'rows',coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc,b.id desc) from bounded b),'[]'::jsonb),
    'unread_count',(select count(*) from visible where read_at is null),
    'has_more',(select count(*)>p_limit from page)) into result;
  return result;
end; $$;

-- 4. Le destinataire peut-il encore lire cette notification ? Même règle que la cloche, évaluée pour lui.
-- Un compte à deux activités est aussi prévenu pour celle qu'il n'a pas ouverte : la cloche, elle, n'en montre qu'une à la fois.
create function dao_private.push_allowed(n public.notifications) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_previous text:=current_setting('request.jwt.claim.sub',true); v_current text; v_wanted text; v_ok boolean:=false;
begin
  if n.read_at is not null or not dao_private.account_active(n.user_id) then return false; end if;
  perform set_config('request.jwt.claim.sub',n.user_id::text,true);
  begin
    v_current:=dao_private.notification_workspace();
    v_ok:=dao_private.notification_visible(n);
    if not v_ok and v_current<>'staff' then
      if n.kind='project_message' then
        v_wanted:=case when dao_private.owner(dao_private.notification_uuid(n.payload->>'project_id')) then 'client' else 'contractor' end;
        v_ok:=v_wanted<>v_current and dao_private.conversation(dao_private.notification_uuid(n.payload->>'conversation_id'));
      else
        v_wanted:=n.payload->>'workspace';
        v_ok:=v_wanted is not null and v_wanted<>v_current;
      end if;
      v_ok:=v_ok and exists(select 1 from public.user_roles r where r.user_id=n.user_id and r.role=v_wanted)
        and exists(select 1 from public.projects p where p.id=dao_private.notification_uuid(n.payload->>'project_id') and p.status<>'archived')
        and not (v_wanted='contractor' and exists(select 1 from public.contractor_profiles c where c.user_id=n.user_id and c.verification_status='suspended'));
    end if;
  exception when insufficient_privilege then v_ok:=false;
  end;
  perform set_config('request.jwt.claim.sub',coalesce(v_previous,''),true);
  return coalesce(v_ok,false);
end; $$;

-- 5. Prochaines alertes à envoyer. Chacune sort de la file une seule fois ; au-delà d'une heure, elle n'est plus une nouvelle.
create function dao_private.push_claim_v1(p_limit integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare q record; n public.notifications; v_alert jsonb; v_out jsonb:='[]'::jsonb;
begin
  for q in with taken as (delete from dao_private.push_queue where id in (
      select id from dao_private.push_queue order by created_at,id limit least(greatest(coalesce(p_limit,20),1),50) for update skip locked) returning *)
    select * from taken where created_at>now()-interval '1 hour' order by created_at,id
  loop
    -- Une ligne en erreur sort de la file sans alerte : elle ne bloque jamais celles des autres.
    begin
      v_alert:=null;
      if q.notification_id is not null then
        select * into n from public.notifications where id=q.notification_id;
        if not dao_private.push_allowed(n) then continue; end if;
        v_alert:=jsonb_build_object('id',n.id,'kind',n.kind,'targetId',dao_private.notification_target(n.kind,n.payload),'sourceId',dao_private.notification_source(n.kind,n.payload),
          'workspace',coalesce(n.payload->>'workspace','client'),'result',n.payload->>'result',
          'projectTitle',(select title from public.project_versions where project_id=dao_private.notification_uuid(n.payload->>'project_id') order by version_no desc limit 1));
        if n.kind like 'site\_photo%' then
          select v_alert||jsonb_build_object('note',e.note,'contractorName',cp.business_name,
            'photos',(select count(*) from public.site_log_evidence x where x.event_id=e.id),
            'text',case when n.kind='site_photo_reply' then (select r.body from public.site_observation_replies r where r.event_id=e.id and 'site_reply:'||r.observation_id=n.event_key)
              when n.kind<>'site_photo' then (select o.reason from public.site_client_observations o where o.event_id=e.id and 'site_observation:'||o.id=n.event_key) end)
          into v_alert from public.site_log_events e join public.award_items ai on ai.id=e.award_item_id join public.contractor_profiles cp on cp.id=ai.contractor_id
          where e.id=dao_private.notification_uuid(n.payload->>'event_id');
        end if;
      elsif dao_private.account_active(q.user_id) then
        select jsonb_build_object('id',m.id,'kind',case when m.author_role='requester' then 'support_request' else 'support_reply' end,'targetId',t.id,'subject',t.subject)
          into v_alert from public.support_messages m join public.support_tickets t on t.id=m.ticket_id
          where m.id=q.support_message_id and not exists(select 1 from public.support_reads r where r.ticket_id=t.id and r.user_id=q.user_id and r.read_at>=m.created_at);
      end if;
      if v_alert is null then continue; end if;
      v_out:=v_out||coalesce((select jsonb_build_array(v_alert||jsonb_build_object('subscriptions',jsonb_agg(jsonb_build_object('id',s.id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,'language',s.language))))
        from dao_private.push_subscriptions s where s.user_id=q.user_id having count(*)>0),'[]'::jsonb);
    exception when others then raise warning 'push alert % skipped: %',q.id,sqlstate;
    end;
  end loop;
  return v_out;
end; $$;

create function public.push_claim_v1(p_limit integer) returns jsonb
language sql security definer set search_path='' as $$ select dao_private.push_claim_v1($1); $$;

-- L'ancien envoi, propre aux photos, est remplacé par la file.
drop function public.push_alert_v1(text,uuid);
drop function dao_private.push_alert_v1(text,uuid);

revoke all on function dao_private.push_queue_notification(),dao_private.push_queue_support(),dao_private.notification_target(text,jsonb),
  dao_private.notification_source(text,jsonb),dao_private.push_allowed(public.notifications),dao_private.push_claim_v1(integer),public.push_claim_v1(integer)
  from public,anon,authenticated;
grant execute on function public.push_claim_v1(integer) to service_role;

notify pgrst,'reload schema';
commit;
