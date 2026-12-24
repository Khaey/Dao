-- #880 — Raccordement des demandes de paiement : boîte Décisions et notifications personnelles.
-- Mêmes signatures (create or replace), branches additives seulement, aucune extension de droits.
begin;

create or replace function dao_private.project_decisions_v1(p_project_id uuid, p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 200);
  v_owner boolean; v_manager boolean; v_client_validates boolean; v_result jsonb;
begin
  if v_uid is null or not dao_private.account_active(v_uid) then
    raise exception using errcode = '42501', message = 'authentication required';
  end if;
  if not dao_private.can_view_project(p_project_id) then
    raise exception using errcode = '42501', message = 'project access required';
  end if;
  v_owner := dao_private.owner(p_project_id);
  v_manager := dao_private.manages_project(p_project_id);
  v_client_validates := v_owner and coalesce((dao_private.resolve_setting('takeoffs.client_validation', v_uid, 'client', p_project_id)->>'value')::boolean, false);

  with rows as (
    -- Modifications de périmètre : décision de la partie qui n'a pas proposé.
    select 'scope_change'::text as kind, c.id, c.award_item_id, ('Modification de périmètre')::text as title,
           c.reason as detail, c.created_at as since, p.party as party,
           (p.party is not null and p.party <> c.proposer_role) as mine, 'scope'::text as target, null::text as effect, null::text as amount
    from public.lot_scope_changes c
    cross join lateral (select dao_private.lot_scope_party(c.award_item_id) as party) p
    where c.project_id = p_project_id and c.state = 'pending' and (p.party is not null or v_manager)
    union all
    -- Métrés soumis : validation par le gestionnaire ou, si le réglage l'autorise, par le Client.
    select 'takeoff', t.id, null, t.label, null, t.updated_at,
           case when v_owner then 'client' else 'manager' end, (v_manager or v_client_validates), 'takeoffs', null, null
    from public.btp_takeoffs t
    where t.project_id = p_project_id and t.status = 'submitted' and (v_owner or v_manager)
    union all
    -- Situations de travaux : revue puis validation technique par le Client ; revue aussi par le gestionnaire.
    select 'situation', s.id, null, 'Situation du ' || s.period_start || ' au ' || s.period_end, null, s.updated_at,
           case when v_owner then 'client' when v_manager then 'manager' else 'contractor' end,
           ((v_owner and s.status in ('submitted','under_review')) or (v_manager and s.status = 'submitted')), 'situations', null, null
    from public.site_work_situations s
    where s.project_id = p_project_id and s.status in ('submitted','under_review')
      and (v_owner or v_manager or exists(select 1 from public.contractor_profiles cp where cp.id = s.contractor_id and cp.user_id = v_uid))
    union all
    -- Réserves : correction déclarée à confirmer par le Client ; correction à déclarer par l'Artisan.
    select 'reserve', r.id, r.award_item_id, r.title, r.description, r.updated_at, a.role,
           ((a.role = 'client' and r.status = 'correction_declared')
            or (a.role = 'contractor' and r.status in ('open','reopened','recheck_requested'))), 'reserves', null, null
    from public.site_technical_reserves r
    cross join lateral (select dao_private.site_technical_actor_role(r.project_id, r.award_item_id) as role) a
    where r.project_id = p_project_id and r.status in ('open','reopened','recheck_requested','correction_declared')
      and a.role is not null
    union all
    -- Incidences prix en attente (#657) : décision de la partie qui n'a pas proposé ; information seule, aucun effet automatique.
    select 'scope_price', pp.id, c.award_item_id, 'Incidence prix d''une modification de périmètre', pp.reason, pp.created_at, p.party,
           (p.party is not null and p.party <> pp.actor_role), 'scope', pp.effect, pp.amount_millimes::text
    from public.lot_scope_changes c
    cross join lateral (select dao_private.lot_scope_party(c.award_item_id) as party) p
    cross join lateral (select * from dao_private.lot_scope_change_pending_price(c.id)) pp
    where c.project_id = p_project_id and c.state in ('pending','accepted') and pp.id is not null and (p.party is not null or v_manager)
    union all
    -- Offres directes soumises (#656) : seul le Client attribue ; l'Artisan voit les siennes, le gestionnaire les lit.
    select 'direct_offer', bi.id, null, 'Offre directe — ' || rv.title, cp.business_name, bv.submitted_at, case when v_owner then 'client' when v_manager then 'manager' else 'contractor' end,
           (v_owner and bv.expires_at > now()), 'offers', null, bi.price_millimes::text
    from public.bids b
    join lateral (select x.* from public.bid_versions x where x.bid_id = b.id and x.submitted_at is not null order by x.version_no desc limit 1) bv on true
    join public.bid_items bi on bi.bid_version_id = bv.id
    join public.project_request_versions rv on rv.id = bi.request_version_id
    join public.contractor_profiles cp on cp.id = b.contractor_id
    where b.project_id = p_project_id and b.direct_request_id is not null and bv.status = 'submitted' and bv.validity = 'current'
      and not exists (select 1 from public.award_items ai where ai.bid_item_id = bi.id and ai.active)
      and (v_owner or v_manager or cp.user_id = v_uid)
    union all
    -- Versements (#850) : l'Artisan répond à une déclaration, le Client traite un désaccord.
    select 'payment', lp.id, lp.award_item_id, case s.state when 'disputed' then 'Versement contesté' else 'Versement déclaré, à confirmer' end,
           rq.title, le.created_at, p.party,
           ((s.state = 'declared' and p.party is not distinct from 'contractor') or (s.state = 'disputed' and p.party is not distinct from 'client')),
           'payments', null, lp.amount_millimes::text
    from public.lot_payments lp
    cross join lateral (select dao_private.lot_payment_state(lp.id) as state) s
    cross join lateral (select dao_private.lot_payment_party(lp.award_item_id) as party) p
    cross join lateral (select max(e.created_at) as created_at from public.lot_payment_events e where e.payment_id = lp.id) le
    cross join lateral (select v.title from public.project_request_versions v join public.award_items ai on ai.id = lp.award_item_id
      where v.request_id = ai.request_id order by v.version_no desc limit 1) rq
    where lp.project_id = p_project_id and s.state in ('declared','disputed') and (p.party is not null or v_manager)
    union all
    -- Demandes de paiement (#880) : le Client règle hors de D.A.O. ou refuse. Ni facture, ni dette.
    select 'payment', q.id, q.award_item_id, 'Demande de paiement à régler', q.label, q.created_at, p.party,
           p.party is not distinct from 'client', 'payments', null, (q.amount_millimes - s.confirmed)::text
    from public.lot_payment_requests q
    cross join lateral (select dao_private.lot_payment_party(q.award_item_id) as party) p
    cross join lateral (select coalesce(sum(lp.amount_millimes) filter (where dao_private.lot_payment_state(lp.id) = 'confirmed'), 0) confirmed
      from public.lot_payments lp where lp.request_id = q.id) s
    where q.project_id = p_project_id and dao_private.lot_payment_request_state(q.id) in ('open','partial')
      and dao_private.lot_award_active(q.award_item_id) and (p.party is not null or v_manager)
    union all
    -- Annulation d'un versement confirmé : l'autre partie répond.
    select 'payment', c.id, lp.award_item_id, 'Annulation d''un versement confirmé', c.reason, c.created_at, p.party,
           (p.party is not null and p.party <> c.actor_role), 'payments', null, lp.amount_millimes::text
    from public.lot_payments lp
    cross join lateral dao_private.lot_payment_pending_cancel(lp.id) c
    cross join lateral (select dao_private.lot_payment_party(lp.award_item_id) as party) p
    where lp.project_id = p_project_id and c.id is not null and (p.party is not null or v_manager)
    union all
    -- Historique attesté complet par une partie : l'autre partie répond.
    select 'payment', ai.id, ai.id, 'Historique des versements à confirmer', null, (h.h->>'at')::timestamptz, p.party,
           (p.party is not null and p.party <> h.h->>'role'), 'payments', null, null
    from public.award_items ai
    cross join lateral (select dao_private.lot_payment_history(ai.id) as h) h
    cross join lateral (select dao_private.lot_payment_party(ai.id) as party) p
    where ai.project_id = p_project_id and h.h->>'state' = 'stated' and (p.party is not null or v_manager)
  ), ranked as (
    select *, row_number() over (order by mine desc, since asc, id) as rn from rows
  )
  select jsonb_build_object(
    'projectId', p_project_id,
    'viewerRole', case when v_owner then 'client' when v_manager then 'manager' else 'contractor' end,
    'total', (select count(*) from ranked),
    'mineCount', (select count(*) from ranked where mine),
    'byKind', coalesce((select jsonb_object_agg(kind, jsonb_build_object('total', n, 'mine', m))
                        from (select kind, count(*) n, count(*) filter (where mine) m from ranked group by kind) k), '{}'::jsonb),
    'limit', v_limit,
    'truncated', (select count(*) from ranked) > v_limit,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', kind, 'id', id, 'awardItemId', award_item_id, 'title', title, 'detail', detail,
        'since', since, 'mine', mine, 'target', target, 'effect', effect, 'amountMillimes', amount) order by rn)
      from ranked where rn <= v_limit), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

-- Notifications : seules les branches payment_request_* sont ajoutées à la version #850.
create or replace function dao_private.notification_visible(n public.notifications) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare workspace text; pid uuid; iid uuid; cid uuid; qid uuid; mid uuid; sid uuid; visit_id uuid;
begin
  if auth.uid() is null or n.user_id is distinct from auth.uid() or not dao_private.account_active(auth.uid()) then return false; end if;
  workspace:=dao_private.notification_workspace();
  if workspace='staff' then return false; end if;
  pid:=dao_private.notification_uuid(n.payload->>'project_id');
  if not exists(select 1 from public.projects where id=pid and status<>'archived') then return false; end if;
  if n.kind='project_message' then
    cid:=dao_private.notification_uuid(n.payload->>'conversation_id');
    return exists(select 1 from public.conversations c join public.projects p on p.id=c.project_id
      where c.id=cid and c.project_id=pid and dao_private.conversation(c.id)
        and workspace=case when p.client_id=auth.uid() then 'client' else 'contractor' end);
  end if;
  if n.payload->>'workspace' is distinct from workspace then return false; end if;
  qid:=dao_private.notification_uuid(n.payload->>'question_id');
  if n.kind='rfi_question' then return workspace='client' and exists(
    select 1 from public.technical_questions q where q.id=qid and q.engineering_study_id is null
      and q.project_id=pid and dao_private.rfi_request_owner(q.publication_request_id)); end if;
  if n.kind='rfi_clarification' then return workspace='contractor' and exists(
    select 1 from public.technical_questions q where q.id=qid and q.engineering_study_id is null
      and q.project_id=pid and q.status='published' and dao_private.rfi_request_eligible(q.publication_request_id)); end if;
  if n.kind in ('review_approved','review_rejected') then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.project_versions v where v.id=dao_private.notification_uuid(n.payload->>'version_id')
      and v.project_id=pid and v.status=case when n.kind='review_approved' then 'approved' else 'rejected' end); end if;
  iid:=dao_private.notification_uuid(n.payload->>'invitation_id');
  if n.kind='invitation_expiring' then return exists(select 1 from public.project_invitations i where i.id=iid
    and i.project_id=pid and i.expected_role=workspace and dao_private.invitation_expiry_reminder_allowed(i,auth.uid(),now()));
  elsif n.kind='invitation_received' then return exists(select 1 from public.project_invitations i
    join auth.users u on u.id=auth.uid()
    join public.project_members sender on sender.project_id=i.project_id and sender.user_id=i.created_by and sender.status='accepted'
    where i.id=iid and i.project_id=pid and i.expected_role=workspace and i.status='pending' and i.expires_at>now()
      and u.email_confirmed_at is not null and lower(u.email)=i.recipient_email and dao_private.account_active(i.created_by)
      and (sender.participation_role<>'contractor' or not exists(select 1 from public.contractor_profiles
        where user_id=i.created_by and verification_status='suspended')));
  elsif n.kind='invitation_accepted' then return exists(select 1 from public.project_invitations i
    join public.projects p on p.id=i.project_id
    join public.project_members recipient on recipient.project_id=p.id and recipient.user_id=auth.uid()
      and recipient.status='accepted' and recipient.participation_role=workspace
    join public.project_members joined on joined.project_id=p.id and joined.user_id=i.accepted_by
      and joined.status='accepted' and joined.participation_role=i.expected_role
    where i.id=iid and p.id=pid and i.status='accepted' and p.initiator_id=auth.uid()
      and i.accepted_by<>auth.uid() and dao_private.account_active(i.accepted_by)
      and exists(select 1 from public.user_roles where user_id=i.accepted_by and role=i.expected_role)
      and (i.expected_role<>'contractor' or not exists(select 1 from public.contractor_profiles
        where user_id=i.accepted_by and verification_status='suspended')));
  end if;

  mid:=dao_private.notification_uuid(n.payload->>'mandate_id');
  sid:=dao_private.notification_uuid(n.payload->>'study_id');
  visit_id:=dao_private.notification_uuid(n.payload->>'inspection_id');
  if n.kind='engineering_mandate_received' then return workspace='contractor' and exists(
    select 1 from public.engineering_mandates m where m.id=mid and m.project_id=pid
      and m.professional_id=auth.uid() and m.status='proposed' and m.starts_at<=now()
      and (m.ends_at is null or m.ends_at>now()) and dao_private.account_active(m.issued_by)
      and exists(select 1 from public.engineering_mandate_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
        and e.mandate_id=m.id and e.action='proposed'));
  elsif n.kind='engineering_mandate_accepted' then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.engineering_mandates m where m.id=mid and m.project_id=pid
      and m.status in ('active','completed') and m.issued_by=auth.uid()
      and exists(select 1 from public.engineering_mandate_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
        and e.mandate_id=m.id and e.action='accepted'));
  elsif n.kind='engineering_mandate_revoked' then return workspace='contractor' and exists(
    select 1 from public.engineering_mandates m where m.id=mid and m.project_id=pid
      and m.professional_id=auth.uid() and m.status='revoked'
      and exists(select 1 from public.engineering_mandate_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
        and e.mandate_id=m.id and e.action='revoked'));
  elsif n.kind='engineering_study_submitted' then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.engineering_studies s join public.engineering_mandates m on m.id=s.mandate_id
      where s.id=sid and s.project_id=pid and s.status in ('submitted','technically_received','completed')
        and m.project_id=pid and m.issued_by=auth.uid()
        and exists(select 1 from public.engineering_study_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
          and e.study_id=s.id and e.action='submitted'));
  elsif n.kind='engineering_study_correction_requested' then return workspace='contractor' and exists(
    select 1 from public.engineering_studies s join public.engineering_mandates m on m.id=s.mandate_id
      where s.id=sid and s.project_id=pid and s.professional_id=auth.uid() and s.status='changes_requested'
        and m.status='active' and m.starts_at<=now() and (m.ends_at is null or m.ends_at>now())
        and exists(select 1 from public.engineering_study_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
          and e.study_id=s.id and e.action='changes_requested'));
  elsif n.kind in ('engineering_question_received','engineering_question_answered') then return exists(
    select 1 from public.technical_questions q where q.id=qid and q.project_id=pid
      and q.engineering_study_id=sid and dao_private.engineering_question_access(q.id)
      and (n.kind<>'engineering_question_received' or q.author_id<>auth.uid())
      and (n.kind<>'engineering_question_answered' or q.author_id=auth.uid()));
  elsif n.kind='engineering_inspection_scheduled' then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.engineering_inspections i join public.engineering_expert_missions x on x.id=i.mission_id
      join public.engineering_mandates m on m.id=x.mandate_id
      where i.id=visit_id and i.project_id=pid and i.visited_at is not null and i.status='draft'
        and x.project_id=pid and m.issued_by=auth.uid() and m.status='active'
        and n.payload->>'mission_id'=x.id::text);
  elsif n.kind='engineering_report_available' then return workspace='client' and dao_private.owner(pid) and exists(
    select 1 from public.engineering_inspections i join public.engineering_expert_missions x on x.id=i.mission_id
      join public.engineering_mandates m on m.id=x.mandate_id
      where i.id=visit_id and i.project_id=pid and i.status='submitted' and x.project_id=pid
        and m.issued_by=auth.uid() and n.payload->>'mission_id'=x.id::text
        and exists(select 1 from public.engineering_inspection_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
          and e.inspection_id=i.id and e.action='submitted'));
  elsif n.kind in ('payment_to_answer','payment_answered') then return workspace in ('client','contractor') and exists(
    select 1 from public.lot_payment_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
      and e.project_id=pid and e.actor_role<>workspace and dao_private.lot_payment_party(e.award_item_id)=workspace);
  elsif n.kind in ('payment_request_received','payment_request_refused') then return workspace in ('client','contractor') and exists(
    select 1 from public.lot_payment_request_events e where e.id=dao_private.notification_uuid(n.payload->>'event_id')
      and e.project_id=pid and e.actor_role<>workspace and dao_private.lot_payment_party(e.award_item_id)=workspace
      and (n.kind='payment_request_refused' or dao_private.lot_payment_request_state(e.request_id)<>'withdrawn'));
  elsif n.kind='decision_expected' then
    -- The Decisions aggregate is intentionally project-member scoped. An awarded
    -- contractor can instead read/decide a scope change through its source RPC,
    -- so authorize that notification against the same active award party.
    if n.payload->>'decision_kind'='scope_change' then return workspace in ('client','contractor') and exists(
      select 1 from public.lot_scope_changes c
      where c.id=dao_private.notification_uuid(n.payload->>'decision_id') and c.project_id=pid
        and c.state='pending' and c.proposer_role<>workspace
        and dao_private.lot_scope_party(c.award_item_id)=workspace);
    elsif n.payload->>'decision_kind'='reserve' and workspace='client' and dao_private.can_view_project(pid) then
      return exists(select 1 from jsonb_array_elements(coalesce(dao_private.project_decisions_v1(pid,200)->'items','[]'::jsonb)) item
        where item->>'kind'='reserve' and item->>'id'=n.payload->>'decision_id' and item->>'mine'='true');
    end if;
    return false;
  end if;
  return false;
end;
$$;

create function dao_private.lot_payment_request_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare recipient uuid;
begin
  -- Le règlement passe par une déclaration de versement, déjà notifiée (#850) ; un retrait ne demande aucune réponse.
  if new.event_type = 'requested' then
    select client_id into recipient from public.projects where id = new.project_id;
    perform dao_private.emit_internal_notification(recipient, 'payment_request_received', 'payment_request_received:' || new.id,
      jsonb_build_object('project_id', new.project_id, 'event_id', new.id, 'workspace', 'client'));
  elsif new.event_type = 'refused' then
    select cp.user_id into recipient from public.award_items ai join public.contractor_profiles cp on cp.id = ai.contractor_id where ai.id = new.award_item_id;
    perform dao_private.emit_internal_notification(recipient, 'payment_request_refused', 'payment_request_refused:' || new.id,
      jsonb_build_object('project_id', new.project_id, 'event_id', new.id, 'workspace', 'contractor'));
  end if;
  return new;
end;
$$;
create trigger lot_payment_request_notification after insert on public.lot_payment_request_events
  for each row execute function dao_private.lot_payment_request_notification();
revoke all on function dao_private.lot_payment_request_notification() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
