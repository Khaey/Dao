-- Offre privée (sans publication) : « Nouvelle offre reçue » n'avait aucun écran à ouvrir, et la liste entière des notifications du Client
-- devenait illisible (#1027). Elle ouvre désormais les offres du chantier. Les notifications déjà créées sont réparées sans être modifiées.
begin;

create or replace function dao_private.notification_target(p_kind text,p_payload jsonb) returns uuid
language sql immutable set search_path='' as $$
  select dao_private.notification_uuid(p_payload->>case
    when p_kind='project_message' then 'conversation_id'
    when p_kind in ('rfi_question','rfi_clarification') then 'question_id'
    when p_kind in ('invitation_received','invitation_expiring') then 'invitation_id'
    when p_kind='insurance_expiring' then 'file_id'
    when p_kind like 'subscription\_%' then 'subscription_ref'
    when p_kind='bid_received' and p_payload->>'publication_id' is not null then 'publication_id'
    else 'project_id' end);
$$;
create or replace function dao_private.notification_source(p_kind text,p_payload jsonb) returns uuid
language sql immutable set search_path='' as $$
  select dao_private.notification_uuid(p_payload->>case
    when p_kind like 'engineering\_mandate\_%' then 'mandate_id'
    when p_kind like 'engineering\_study\_%' then 'study_id'
    when p_kind like 'engineering\_question\_%' then 'question_id'
    when p_kind like 'engineering\_inspection\_%' or p_kind='engineering_report_available' then 'inspection_id'
    when p_kind like 'material\_choice\_%' then 'choice_id'
    when p_kind like 'site\_photo%' then 'event_id'
    when p_kind='decision_expected' then 'decision_id'
    when p_kind='bid_received' and p_payload->>'publication_id' is null then 'bid_version_id' end);
$$;

notify pgrst,'reload schema';
commit;
